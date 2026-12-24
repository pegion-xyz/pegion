// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {PegionEscrow} from "../src/PegionEscrow.sol";
import {PegionBase} from "./PegionBase.sol";
import {MockArbSys, MockUSDG} from "./mocks/Mocks.sol";

interface IIssuer {
    function defaultAdmin() external view returns (address);
    function grantRole(bytes32 role, address account) external;
    function pause() external;
    function unpause() external;
    function freeze(address a) external;
    function unfreeze(address a) external;
    function wipeFrozenAddress(address a) external;
}

/// @dev Robinhood Chain state with the real USDG. Run with FORK=1 and --fork-url; skipped otherwise.
contract PegionForkTest is PegionBase {
    address constant USDG = 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168;
    address constant HOLDER = 0x9D53d5E3bd5E8d4Cbfa6DB1ca238AEA02E651010; // a lending market holding USDG
    bytes32 constant PAUSE_ROLE = 0x139c2898040ef16910dc9f44dc697df79363da767d8bc92f2e310312b816e46d;
    bytes32 constant FREEZE_ROLE = 0xe3e4f9d7569515307c0cdec302af069a93c9e33f325269bac70e6e22465a9796;
    uint256 sid;
    uint256 kid;

    function setUp() public override {
        if (!vm.envOr("FORK", false)) return;
        assertEq(block.chainid, 4663);
        vm.etch(address(0x64), address(new MockArbSys()).code); // forge has no Nitro precompiles
        usdg = MockUSDG(USDG);
        keysJson = vm.readFile("test/fixtures/keys.json");
        nA = vm.parseJsonBytes(keysJson, ".A.n");
        dA = vm.parseJsonBytes(keysJson, ".A.d");
        nB = vm.parseJsonBytes(keysJson, ".B.n");
        dB = vm.parseJsonBytes(keysJson, ".B.d");
        nC = vm.parseJsonBytes(keysJson, ".C.n");
        dC = vm.parseJsonBytes(keysJson, ".C.d");
        escrow = new PegionEscrow(USDG);
        vm.prank(HOLDER);
        usdg.transfer(buyer, 100e6);
        assertEq(usdg.balanceOf(buyer), 100e6);
        vm.prank(buyer);
        usdg.approve(address(escrow), type(uint256).max);
        (sid, kid) = _add();
    }

    modifier onFork() {
        vm.skip(!vm.envOr("FORK", false));
        _;
    }

    function test_fork_buy_fulfill_refund_with_real_usdg() public onFork {
        (uint256 a, bytes[] memory m) = _buy(sid, 1, 5);
        (uint256 b,) = _buy(sid, 2, 2);
        assertEq(usdg.balanceOf(address(escrow)), 7e6);
        escrow.fulfill(a, _sign(m, dA, nA));
        assertEq(usdg.balanceOf(seller), 5e6);
        vm.warp(block.timestamp + 24 hours);
        escrow.refund(b);
        assertEq(usdg.balanceOf(buyer), 95e6);
        assertEq(usdg.balanceOf(address(escrow)), 0);
    }

    function test_fork_issuer_pause_and_freeze() public onFork {
        IIssuer issuer = IIssuer(USDG);
        address admin = issuer.defaultAdmin();
        vm.startPrank(admin);
        issuer.grantRole(PAUSE_ROLE, address(this));
        issuer.grantRole(FREEZE_ROLE, address(this));
        vm.stopPrank();
        (uint256 a, bytes[] memory m) = _buy(sid, 1, 1);
        bytes[] memory s = _sign(m, dA, nA);

        issuer.pause();
        vm.expectRevert(PegionEscrow.TransferFailed.selector);
        escrow.fulfill(a, s);
        issuer.unpause();

        issuer.freeze(address(escrow));
        vm.expectRevert(PegionEscrow.TransferFailed.selector);
        escrow.fulfill(a, s);
        vm.warp(block.timestamp + 24 hours);
        vm.expectRevert(PegionEscrow.TransferFailed.selector);
        escrow.refund(a);
        uint256 snap = vm.snapshotState();
        issuer.unfreeze(address(escrow));
        escrow.refund(a);
        vm.revertToState(snap);
        issuer.wipeFrozenAddress(address(escrow)); // the issuer can also destroy a frozen balance
        issuer.unfreeze(address(escrow));
        assertEq(usdg.balanceOf(address(escrow)), 0);
        vm.expectRevert(PegionEscrow.TransferFailed.selector);
        escrow.refund(a);
        bytes[] memory next = _msgs(2, 1);
        vm.prank(buyer); // the real USDG after a real wipe: no new buyer can cover the hole
        vm.expectRevert(abi.encodeWithSelector(PegionEscrow.EscrowShort.selector, 0, 1e6));
        escrow.buy(sid, kid, next);
        vm.prank(HOLDER);
        usdg.transfer(address(escrow), 1e6);
        _buy(sid, 2, 1);
        escrow.refund(a);
        assertEq(usdg.balanceOf(address(escrow)), 1e6);
    }

    function test_fork_gas() public onFork {
        bytes[] memory first = _msgs(77, 1);
        vm.prank(buyer);
        uint256 g = gasleft();
        escrow.buy(sid, kid, first);
        emit log_named_uint("buy 1 (execution)", g - gasleft());
    }
}
