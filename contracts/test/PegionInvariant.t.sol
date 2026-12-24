// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {PegionEscrow} from "../src/PegionEscrow.sol";
import {PegionBase} from "./PegionBase.sol";
import {MockUSDG} from "./mocks/Mocks.sol";

/// @dev Random buys, fulfilments (good, bad, late), refunds (early, double), rotations, gifts, pauses, wipes and time jumps.
///      A broken rule is written to `broken`, because a revert in here would only skip the call.
contract PegionHandler is PegionBase {
    uint256[] public services;
    mapping(uint256 => uint256) public seedOf;
    mapping(uint256 => uint256) public countOf;
    mapping(bytes32 => bytes) internal _d;
    uint256 public paidToSellers;
    uint256 public refunded;
    uint256 public fulfilled;
    uint256 public refunds;
    uint256 public gifts;
    uint256 public bought;
    uint256 public refusedWhileShort;
    string public broken;

    constructor(PegionEscrow e, MockUSDG u) {
        PegionBase.setUp();
        escrow = e;
        usdg = u;
        _d[keccak256(nA)] = dA;
        _d[keccak256(nB)] = dB;
        _d[keccak256(nC)] = dC;
        usdg.mint(buyer, 1_000_000_000e6);
        vm.prank(buyer);
        usdg.approve(address(escrow), type(uint256).max);
        (uint256 sid,) = _add();
        services.push(sid);
        vm.prank(other);
        (sid,) = escrow.addService(3e6, nB, "https://other.example");
        services.push(sid);
    }

    function setUp() public override {}

    function buy(uint256 seed, uint8 c, uint8 which) external {
        uint256 sid = services[which % services.length];
        uint256 count = bound(c, 1, 4);
        bytes[] memory m = _msgs(seed, count);
        uint256 kid = escrow.activeKeyOf(sid);
        bool covered = usdg.balanceOf(address(escrow)) >= escrow.openAmount();
        vm.prank(buyer);
        try escrow.buy(sid, kid, m) returns (uint256 oid) {
            seedOf[oid] = seed;
            countOf[oid] = count;
            bought++;
            if (!covered) broken = "sold while the escrow was short";
            if (usdg.balanceOf(address(escrow)) < escrow.openAmount()) broken = "not covered after a purchase";
        } catch (bytes memory why) {
            if (bytes4(why) == PegionEscrow.EscrowShort.selector) refusedWhileShort++;
            if (covered && !usdg.paused()) broken = "a covered escrow refused a buyer";
        }
    }

    function fulfill(uint256 which, bool tamper) external {
        uint256 n = escrow.orderCount();
        if (n == 0) return;
        uint256 oid = bound(which, 1, n);
        PegionEscrow.Order memory o = escrow.getOrder(oid);
        (, bytes memory mod) = escrow.getKey(o.keyId);
        bytes[] memory s = _sign(_msgs(seedOf[oid], countOf[oid]), _d[keccak256(mod)], mod);
        if (tamper) s[0][255] = bytes1(uint8(s[0][255]) ^ 2);
        try escrow.fulfill(oid, s) {
            if (tamper) broken = "tampered signature paid";
            if (block.timestamp >= uint256(o.orderedAt) + 24 hours) broken = "paid late";
            paidToSellers += o.amount;
            fulfilled++;
        } catch {}
    }

    function refund(uint256 which) external {
        uint256 n = escrow.orderCount();
        if (n == 0) return;
        uint256 oid = bound(which, 1, n);
        PegionEscrow.Order memory o = escrow.getOrder(oid);
        try escrow.refund(oid) {
            if (block.timestamp < uint256(o.orderedAt) + 24 hours) broken = "refunded early";
            refunded += o.amount;
            refunds++;
        } catch {}
    }

    function rotate(bool cancel) external {
        vm.startPrank(seller);
        if (cancel) try escrow.cancelKey(services[0]) {} catch {}
        else try escrow.announceKey(services[0], nC) {} catch {}
        vm.stopPrank();
    }

    /// Anybody can send USDG to the escrow.
    function gift(uint32 v) external {
        gifts += v;
        usdg.mint(address(escrow), v);
    }

    function pause(bool p) external {
        usdg.setPaused(p);
    }

    /// Issuer only. Used by the second suite.
    function wipe(uint8 dice) external {
        if (dice % 4 == 0) usdg.wipe(address(escrow));
    }

    function warp(uint32 dt) external {
        vm.warp(block.timestamp + bound(dt, 1, 9 hours));
    }
}

abstract contract PegionInvariantBase is PegionBase {
    PegionHandler h;

    function _target(bool withWipe) internal {
        super.setUp();
        h = new PegionHandler(escrow, usdg);
        targetContract(address(h));
        bytes4[] memory sel = new bytes4[](withWipe ? 8 : 7);
        sel[0] = PegionHandler.buy.selector;
        sel[1] = PegionHandler.fulfill.selector;
        sel[2] = PegionHandler.refund.selector;
        sel[3] = PegionHandler.rotate.selector;
        sel[4] = PegionHandler.pause.selector;
        sel[5] = PegionHandler.warp.selector;
        sel[6] = PegionHandler.gift.selector;
        if (withWipe) sel[7] = PegionHandler.wipe.selector;
        targetSelector(FuzzSelector({addr: address(h), selectors: sel}));
    }

    function _open() internal view returns (uint256 open, uint256 ever) {
        PegionEscrow.Order[] memory all = escrow.getOrders(1, type(uint256).max);
        for (uint256 i; i < all.length; ++i) {
            ever += all[i].amount;
            if (all[i].status == PegionEscrow.Status.Ordered) open += all[i].amount;
        }
    }
}

/// Everything buyers, sellers and strangers can do, plus issuer pauses. The escrow is always covered and never refuses a buyer.
contract PegionInvariantTest is PegionInvariantBase {
    function setUp() public override {
        _target(false);
    }

    function invariant_balance_equals_open_orders() public view {
        (uint256 open, uint256 ever) = _open();
        assertEq(usdg.balanceOf(address(escrow)), open + h.gifts(), "balance");
        assertEq(escrow.openAmount(), open, "openAmount");
        assertEq(h.paidToSellers() + h.refunded() + open, ever, "money in = money out + open");
    }

    function invariant_sellers_got_only_fulfilled_orders() public view {
        assertEq(usdg.balanceOf(seller) + usdg.balanceOf(other), h.paidToSellers());
    }

    function invariant_no_rule_broken_and_nobody_can_block_purchases() public view {
        assertEq(h.broken(), "");
        assertEq(h.refusedWhileShort(), 0);
    }
}

/// The same with an issuer that wipes the escrow's balance now and then.
contract PegionWipeInvariantTest is PegionInvariantBase {
    function setUp() public override {
        _target(true);
    }

    function invariant_no_purchase_while_short() public view {
        (uint256 open,) = _open();
        assertEq(escrow.openAmount(), open, "openAmount");
        assertEq(h.broken(), "");
    }
}
