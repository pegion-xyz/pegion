// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {PegionEscrow, PegionRsa} from "../src/PegionEscrow.sol";
import {PegionBase} from "./PegionBase.sol";
import {MockUSDG} from "./mocks/Mocks.sol";

contract PegionEscrowTest is PegionBase {
    // -------------------------------------------------------- published vectors

    function test_rfc9474_all_four_vectors_blind_step() public view {
        string memory j = vm.readFile("test/fixtures/rfc9474.json");
        string[4] memory ids = [".A1", ".A2", ".A3", ".A4"];
        for (uint256 i; i < 4; ++i) {
            bytes memory n = vm.parseJsonBytes(j, string.concat(ids[i], ".n"));
            bytes memory blinded = vm.parseJsonBytes(j, string.concat(ids[i], ".blinded_msg"));
            bytes memory blindSig = vm.parseJsonBytes(j, string.concat(ids[i], ".blind_sig"));
            assertEq(n.length, 512);
            assertTrue(escrow.checkRaw(n, blindSig, blinded), ids[i]);
            // The finished signature is not a signature of the blinded message.
            assertFalse(escrow.checkRaw(n, vm.parseJsonBytes(j, string.concat(ids[i], ".sig")), blinded));
            for (uint256 b = 0; b < 512; b += 73) {
                bytes memory bad = bytes.concat(blindSig);
                bad[b] = bytes1(uint8(bad[b]) ^ 1);
                assertFalse(escrow.checkRaw(n, bad, blinded), "changed byte accepted");
            }
        }
    }

    function test_library_credit_through_the_whole_order() public {
        (uint256 sid, uint256 kid) = _add();
        bytes[] memory m = new bytes[](1);
        bytes[] memory s = new bytes[](1);
        m[0] = vm.parseJsonBytes(keysJson, ".credit.blinded");
        s[0] = vm.parseJsonBytes(keysJson, ".credit.blindSig");
        vm.prank(buyer);
        uint256 oid = escrow.buy(sid, kid, m);
        escrow.fulfill(oid, s);
        assertEq(uint8(_status(oid)), uint8(PegionEscrow.Status.Fulfilled));
        assertTrue(escrow.checkBlindSignature(kid, m[0], s[0]));
        // The chain saw the blinded pair only; the finished credit is a different signature.
        assertFalse(escrow.checkBlindSignature(kid, m[0], vm.parseJsonBytes(keysJson, ".credit.sig")));
    }

    // ------------------------------------------------------------- happy paths

    function test_buy_then_fulfill_pays_seller_and_counts() public {
        (uint256 sid, uint256 kid) = _add();
        (uint256 oid, bytes[] memory m) = _buy(sid, 1, 5);
        assertEq(usdg.balanceOf(address(escrow)), 5e6);
        assertEq(escrow.openAmount(), 5e6);
        PegionEscrow.Order memory o = escrow.getOrder(oid);
        assertEq(o.buyer, buyer);
        assertEq(o.count, 5);
        assertEq(o.orderedBlock, 1000);
        vm.roll(1007);
        bytes[] memory s = _sign(m, dA, nA);
        vm.prank(other); // anyone may deliver
        escrow.fulfill(oid, s);
        assertEq(usdg.balanceOf(seller), 5e6);
        assertEq(usdg.balanceOf(other), 0);
        assertEq(usdg.balanceOf(address(escrow)), 0);
        assertEq(escrow.openAmount(), 0);
        assertEq(escrow.getOrder(oid).closedBlock, 1007);
        (PegionEscrow.Key memory k,) = escrow.getKey(kid);
        assertEq(k.sold, 5);
        assertEq(k.buyers, 1);
        (oid, m) = _buy(sid, 2, 1);
        escrow.fulfill(oid, _sign(m, dA, nA));
        (k,) = escrow.getKey(kid);
        assertEq(k.sold, 6);
        assertEq(k.buyers, 1, "same wallet counted twice");
    }

    function test_ten_credits() public {
        (uint256 sid,) = _add();
        (uint256 oid, bytes[] memory m) = _buy(sid, 9, 10);
        escrow.fulfill(oid, _sign(m, dA, nA));
        assertEq(usdg.balanceOf(seller), 10e6);
    }

    // ------------------------------------------------------- refund boundary

    function test_boundary_last_second_for_the_seller() public {
        (uint256 sid,) = _add();
        (uint256 oid, bytes[] memory m) = _buy(sid, 1, 1);
        uint256 t0 = block.timestamp;
        vm.warp(t0 + 24 hours - 1);
        vm.expectRevert(abi.encodeWithSelector(PegionEscrow.TooEarly.selector, t0 + 24 hours));
        escrow.refund(oid);
        escrow.fulfill(oid, _sign(m, dA, nA));
        assertEq(usdg.balanceOf(seller), 1e6);
    }

    function test_boundary_first_second_for_the_buyer() public {
        (uint256 sid,) = _add();
        (uint256 oid, bytes[] memory m) = _buy(sid, 1, 3);
        uint256 t0 = block.timestamp;
        bytes[] memory s = _sign(m, dA, nA);
        uint256 had = usdg.balanceOf(buyer);
        vm.warp(t0 + 24 hours);
        vm.expectRevert(abi.encodeWithSelector(PegionEscrow.TooLate.selector, t0 + 24 hours));
        escrow.fulfill(oid, s);
        vm.prank(other); // anyone may send it, the buyer gets the money
        escrow.refund(oid);
        assertEq(usdg.balanceOf(buyer), had + 3e6);
        assertEq(usdg.balanceOf(other), 0);
        assertEq(uint8(_status(oid)), uint8(PegionEscrow.Status.Refunded));
    }

    function testFuzz_exactly_one_side_is_open_at_any_second(uint32 dt) public {
        (uint256 sid,) = _add();
        (uint256 oid, bytes[] memory m) = _buy(sid, 1, 1);
        bytes[] memory s = _sign(m, dA, nA);
        vm.warp(block.timestamp + dt);
        uint256 snap = vm.snapshotState();
        (bool f,) = address(escrow).call(abi.encodeCall(escrow.fulfill, (oid, s)));
        vm.revertToState(snap);
        (bool r,) = address(escrow).call(abi.encodeCall(escrow.refund, (oid)));
        assertTrue(f != r);
        assertEq(f, dt < 24 hours);
    }

    function test_closed_orders_stay_closed() public {
        (uint256 sid,) = _add();
        (uint256 a, bytes[] memory ma) = _buy(sid, 1, 1);
        (uint256 b, bytes[] memory mb) = _buy(sid, 2, 1);
        bytes[] memory sa = _sign(ma, dA, nA);
        bytes[] memory sb = _sign(mb, dA, nA);
        escrow.fulfill(a, sa);
        vm.expectRevert(abi.encodeWithSelector(PegionEscrow.NotOpen.selector, PegionEscrow.Status.Fulfilled));
        escrow.fulfill(a, sa);
        vm.warp(block.timestamp + 24 hours);
        vm.expectRevert(abi.encodeWithSelector(PegionEscrow.NotOpen.selector, PegionEscrow.Status.Fulfilled));
        escrow.refund(a);
        escrow.refund(b);
        vm.expectRevert(abi.encodeWithSelector(PegionEscrow.NotOpen.selector, PegionEscrow.Status.Refunded));
        escrow.refund(b);
        vm.expectRevert(abi.encodeWithSelector(PegionEscrow.NotOpen.selector, PegionEscrow.Status.Refunded));
        escrow.fulfill(b, sb);
        vm.expectRevert(PegionEscrow.NoSuchOrder.selector);
        escrow.refund(99);
        vm.expectRevert(PegionEscrow.NoSuchOrder.selector);
        escrow.fulfill(0, sb);
    }

    // ------------------------------------------------------------ signatures

    function test_wrong_signatures_revert_and_keep_the_order_open() public {
        (uint256 sid,) = _add();
        (uint256 oid, bytes[] memory m) = _buy(sid, 1, 2);
        bytes[] memory good = _sign(m, dA, nA);
        bytes[] memory s;

        s = _sign(m, dB, nB); // other key (may be >= n of key A, then BadSignature)
        vm.expectRevert();
        escrow.fulfill(oid, s);

        s = _sign(m, dA, nA);
        (s[0], s[1]) = (s[1], s[0]); // swapped
        vm.expectRevert(PegionEscrow.SignatureMismatch.selector);
        escrow.fulfill(oid, s);

        s = _sign(m, dA, nA);
        s[1][200] = bytes1(uint8(s[1][200]) ^ 1);
        vm.expectRevert(PegionEscrow.SignatureMismatch.selector);
        escrow.fulfill(oid, s);

        s = new bytes[](1);
        s[0] = good[0];
        vm.expectRevert(PegionEscrow.BadCount.selector);
        escrow.fulfill(oid, s);
        vm.expectRevert(PegionEscrow.BadCount.selector);
        escrow.fulfill(oid, new bytes[](0));

        assertEq(uint8(_status(oid)), uint8(PegionEscrow.Status.Ordered));
        assertEq(usdg.balanceOf(seller), 0);
        escrow.fulfill(oid, good);
    }

    function test_signature_encodings() public {
        (uint256 sid,) = _add();
        (uint256 oid, bytes[] memory m) = _buy(sid, 1, 1);
        bytes[] memory s = _sign(m, dA, nA);
        bytes memory good = s[0];
        bytes[6] memory bad = [
            nA, // sig == n
            _add1(nA, 1), // sig > n
            _filled(0xff),
            _cut(good, 255),
            bytes.concat(good, hex"00"),
            bytes.concat(hex"00", good)
        ];
        for (uint256 i; i < bad.length; ++i) {
            s[0] = bad[i];
            vm.expectRevert(abi.encodeWithSelector(PegionEscrow.BadSignature.selector, 0));
            escrow.fulfill(oid, s);
        }
        for (uint256 v; v < 3; ++v) {
            s[0] = v == 2 ? _add1(nA, -1) : _const(v); // 0, 1, n - 1 are fixed points of the map, never the ordered message
            vm.expectRevert(PegionEscrow.SignatureMismatch.selector);
            escrow.fulfill(oid, s);
        }
        s[0] = "";
        vm.expectRevert(abi.encodeWithSelector(PegionEscrow.BadSignature.selector, 0));
        escrow.fulfill(oid, s);
    }

    function test_blinded_message_encodings() public {
        (uint256 sid, uint256 kid) = _add();
        bytes[] memory m = new bytes[](2);
        m[0] = _msg(1);
        bytes memory ok = _msg(2);
        bytes[9] memory bad = [
            _const(0),
            _const(1),
            _add1(nA, -1),
            nA,
            _add1(nA, 1),
            _filled(0xff),
            _cut(ok, 255),
            bytes.concat(ok, hex"00"),
            bytes("")
        ];
        vm.startPrank(buyer);
        for (uint256 i; i < bad.length; ++i) {
            m[1] = bad[i];
            vm.expectRevert(abi.encodeWithSelector(PegionEscrow.BadBlindedMessage.selector, 1));
            escrow.buy(sid, kid, m);
        }
        m[1] = _const(2); // smallest accepted
        escrow.buy(sid, kid, m);
        m[1] = _add1(nA, -2); // largest accepted
        escrow.buy(sid, kid, m);
        vm.stopPrank();
    }

    function test_checkRaw_shapes() public {
        bytes memory m = _msg(5);
        bytes memory s = _expmod(m, dA, nA);
        assertTrue(escrow.checkRaw(nA, s, m));
        assertFalse(escrow.checkRaw(nA, _cut(s, 255), m));
        assertFalse(escrow.checkRaw(nA, nA, m));
        vm.expectRevert(PegionEscrow.BadLength.selector);
        escrow.checkRaw(nA, s, _cut(m, 255));
        vm.expectRevert(PegionEscrow.BadLength.selector);
        escrow.checkRaw(_cut(nA, 128), _cut(s, 128), _cut(m, 128));
        bytes memory big = new bytes(544);
        vm.expectRevert(PegionEscrow.BadLength.selector);
        escrow.checkRaw(big, big, big);
        vm.expectRevert(PegionEscrow.NoSuchKey.selector);
        escrow.checkBlindSignature(7, m, s);
    }

    function test_missing_precompile_is_never_an_answer() public {
        (uint256 sid,) = _add();
        (uint256 oid, bytes[] memory m) = _buy(sid, 1, 1);
        bytes[] memory s = _sign(m, dA, nA);
        vm.mockCall(address(5), bytes(""), bytes("")); // success, no data: a chain without the precompile
        vm.expectRevert(PegionRsa.PrecompileFailed.selector);
        escrow.fulfill(oid, s);
        vm.mockCallRevert(address(5), bytes(""), bytes(""));
        vm.expectRevert(PegionRsa.PrecompileFailed.selector);
        escrow.fulfill(oid, s);
        vm.clearMockedCalls();
        escrow.fulfill(oid, s);
    }

    function testFuzz_low_gas_never_pays_or_closes(uint256 g) public {
        (uint256 sid,) = _add();
        (uint256 oid, bytes[] memory m) = _buy(sid, 1, 2);
        bytes[] memory s = _sign(m, dA, nA);
        g = bound(g, 20_000, 400_000);
        (bool ok,) = address(escrow).call{gas: g}(abi.encodeCall(escrow.fulfill, (oid, s)));
        assertEq(usdg.balanceOf(seller), ok ? 2e6 : 0);
        assertEq(uint8(_status(oid)), uint8(ok ? PegionEscrow.Status.Fulfilled : PegionEscrow.Status.Ordered));
    }

    // ---------------------------------------------------------------- moduli

    function test_moduli() public {
        vm.startPrank(seller);
        bytes[7] memory bad = [
            _add1(nA, -1), // even
            _cut(nA, 255),
            bytes.concat(nA, hex"01"),
            bytes.concat(hex"00", nA),
            _const(3), // short, padded
            _halved(nA), // 2047 bits
            bytes("")
        ];
        for (uint256 i; i < bad.length; ++i) {
            vm.expectRevert(PegionEscrow.BadModulus.selector);
            escrow.addService(PRICE, bad[i], "https://a.example");
        }
        escrow.addService(PRICE, nA, "https://a.example");
        vm.expectRevert(PegionEscrow.ModulusAlreadyUsed.selector);
        escrow.addService(2 * PRICE, nA, "https://a.example");
        vm.stopPrank();
    }

    function test_one_modulus_belongs_to_one_service_for_good() public {
        (uint256 sid, uint256 k1) = _add();
        assertEq(escrow.keyIdOf(keccak256(nA)), k1);
        assertEq(escrow.keyIdOf(keccak256(nB)), 0);
        vm.startPrank(other); // another wallet, another price, the same key
        vm.expectRevert(PegionEscrow.ModulusAlreadyUsed.selector);
        escrow.addService(PRICE / 100, nA, "https://b.example");
        (uint256 sid2,) = escrow.addService(PRICE, nB, "https://b.example");
        vm.expectRevert(PegionEscrow.ModulusAlreadyUsed.selector);
        escrow.announceKey(sid2, nA);
        vm.stopPrank();
        vm.startPrank(seller);
        vm.expectRevert(PegionEscrow.ModulusAlreadyUsed.selector);
        escrow.announceKey(sid, nB);
        uint256 k3 = escrow.announceKey(sid, nC);
        escrow.cancelKey(sid);
        vm.expectRevert(PegionEscrow.ModulusAlreadyUsed.selector);
        escrow.announceKey(sid, nC); // a withdrawn key stays used
        vm.stopPrank();
        assertEq(escrow.keyIdOf(keccak256(nC)), k3);
        assertEq(escrow.serviceCount(), 2);
        assertEq(escrow.keyCount(), 3);
    }

    function test_service_parameters() public {
        vm.startPrank(seller);
        uint96[3] memory bad = [uint96(0), uint96(9_999), uint96(10_000e6 + 1)];
        for (uint256 i; i < 3; ++i) {
            vm.expectRevert(PegionEscrow.BadPrice.selector);
            escrow.addService(bad[i], nA, "https://a.example");
        }
        string[4] memory urls = ["", "has space", unicode"https://pаy", string(new bytes(129))];
        for (uint256 i; i < 4; ++i) {
            vm.expectRevert(PegionEscrow.BadUrl.selector);
            escrow.addService(PRICE, nA, urls[i]);
        }
        (uint256 sid,) = escrow.addService(PRICE, nA, "https://a.example");
        escrow.setUrl(sid, "https://c.example");
        assertEq(escrow.urlOf(sid), "https://c.example");
        vm.stopPrank();
        vm.startPrank(other);
        vm.expectRevert(PegionEscrow.NotSeller.selector);
        escrow.setUrl(sid, "https://evil.example");
        vm.expectRevert(PegionEscrow.NotSeller.selector);
        escrow.setOpen(sid, false);
        vm.expectRevert(PegionEscrow.NotSeller.selector);
        escrow.announceKey(sid, nB);
        vm.expectRevert(PegionEscrow.NotSeller.selector);
        escrow.cancelKey(sid);
        vm.expectRevert(PegionEscrow.NoSuchService.selector);
        escrow.setOpen(44, false);
        vm.stopPrank();
    }

    // -------------------------------------------------------------- rotation

    function test_rotation_waits_48_hours_and_open_orders_keep_their_key() public {
        (uint256 sid, uint256 k1) = _add();
        vm.prank(seller);
        uint256 k2 = escrow.announceKey(sid, nB);
        uint256 t = block.timestamp + 48 hours;
        vm.warp(t - 1);
        assertEq(escrow.activeKeyOf(sid), k1);
        (uint256 oid, bytes[] memory m) = _buy(sid, 1, 2); // bought one second before the switch
        bytes[] memory next = _msgs(2, 1);
        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(PegionEscrow.KeyChanged.selector, k1));
        escrow.buy(sid, k2, next);
        vm.warp(t);
        assertEq(escrow.activeKeyOf(sid), k2);
        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(PegionEscrow.KeyChanged.selector, k2));
        escrow.buy(sid, k1, next);
        escrow.fulfill(oid, _sign(m, dA, nA)); // old order, old key
        (uint256 oid2, bytes[] memory m2) = _buy(sid, 3, 1);
        bytes[] memory sigs = _sign(m2, dB, nB);
        escrow.fulfill(oid2, sigs);
        (PegionEscrow.Key memory a,) = escrow.getKey(k1);
        (PegionEscrow.Key memory b,) = escrow.getKey(k2);
        assertEq(a.sold, 2);
        assertEq(b.sold, 1);
        assertEq(b.previousKey, k1);
    }

    function test_one_pending_key_cancel_and_roll() public {
        (uint256 sid, uint256 k1) = _add();
        vm.startPrank(seller);
        vm.expectRevert(PegionEscrow.NothingPending.selector);
        escrow.cancelKey(sid);
        uint256 k2 = escrow.announceKey(sid, nB);
        bytes memory nC = _add1(nB, 2);
        vm.expectRevert(PegionEscrow.KeyAlreadyPending.selector);
        escrow.announceKey(sid, nC);
        escrow.cancelKey(sid);
        vm.expectRevert(PegionEscrow.ModulusAlreadyUsed.selector);
        escrow.announceKey(sid, nB); // a modulus is registered once
        uint256 k3 = escrow.announceKey(sid, nC);
        vm.warp(block.timestamp + 48 hours);
        assertEq(escrow.activeKeyOf(sid), k3);
        vm.expectRevert(PegionEscrow.NothingPending.selector);
        escrow.cancelKey(sid); // too late: it is active
        bytes memory nD = _add1(nB, 4);
        uint256 k4 = escrow.announceKey(sid, nD);
        assertEq(escrow.activeKeyOf(sid), k3);
        (PegionEscrow.Key memory key,) = escrow.getKey(k4);
        assertEq(key.previousKey, k3);
        (key,) = escrow.getKey(k3);
        assertEq(key.previousKey, k1);
        (key,) = escrow.getKey(k2);
        assertTrue(key.cancelled);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------- buy

    function test_buy_refusals() public {
        (uint256 sid, uint256 kid) = _add();
        vm.startPrank(buyer);
        bytes[] memory m = _msgs(1, 1);
        vm.expectRevert(PegionEscrow.NoSuchService.selector);
        escrow.buy(9, kid, m);
        vm.expectRevert(PegionEscrow.BadCount.selector);
        escrow.buy(sid, kid, new bytes[](0));
        bytes[] memory eleven = _msgs(1, 11);
        vm.expectRevert(PegionEscrow.BadCount.selector);
        escrow.buy(sid, kid, eleven);
        vm.stopPrank();
        vm.prank(other); // no allowance, no balance
        vm.expectRevert(PegionEscrow.TransferFailed.selector);
        escrow.buy(sid, kid, m);
        vm.prank(seller);
        escrow.setOpen(sid, false);
        vm.prank(buyer);
        vm.expectRevert(PegionEscrow.ServiceClosed.selector);
        escrow.buy(sid, kid, m);
        assertEq(escrow.orderCount(), 0);
    }

    function test_closing_a_service_does_not_touch_open_orders() public {
        (uint256 sid,) = _add();
        (uint256 a, bytes[] memory ma) = _buy(sid, 1, 1);
        (uint256 b,) = _buy(sid, 2, 1);
        vm.prank(seller);
        escrow.setOpen(sid, false);
        escrow.fulfill(a, _sign(ma, dA, nA));
        vm.warp(block.timestamp + 24 hours);
        escrow.refund(b);
    }

    // ------------------------------------------------------- token behaviour

    function test_issuer_pause_blocks_and_recovers() public {
        (uint256 sid,) = _add();
        (uint256 oid, bytes[] memory m) = _buy(sid, 1, 1);
        bytes[] memory s = _sign(m, dA, nA);
        usdg.setPaused(true);
        vm.expectRevert(PegionEscrow.TransferFailed.selector);
        escrow.fulfill(oid, s);
        vm.warp(block.timestamp + 24 hours);
        vm.expectRevert(PegionEscrow.TransferFailed.selector);
        escrow.refund(oid);
        assertEq(uint8(_status(oid)), uint8(PegionEscrow.Status.Ordered));
        usdg.setPaused(false);
        escrow.refund(oid); // nothing was lost while paused
    }

    function test_frozen_buyer_seller_or_escrow() public {
        (uint256 sid,) = _add();
        (uint256 a, bytes[] memory ma) = _buy(sid, 1, 1);
        bytes[] memory s = _sign(ma, dA, nA);
        usdg.setFrozen(seller, true);
        vm.expectRevert(PegionEscrow.TransferFailed.selector);
        escrow.fulfill(a, s);
        vm.warp(block.timestamp + 24 hours);
        usdg.setFrozen(buyer, true);
        vm.expectRevert(PegionEscrow.TransferFailed.selector);
        escrow.refund(a);
        usdg.setFrozen(buyer, false);
        usdg.setFrozen(address(escrow), true); // every open order waits
        vm.expectRevert(PegionEscrow.TransferFailed.selector);
        escrow.refund(a);
        usdg.setFrozen(address(escrow), false);
        escrow.refund(a);
    }

    function test_a_new_buyer_never_pays_for_a_wiped_balance() public {
        (uint256 sid, uint256 kid) = _add();
        (uint256 a,) = _buy(sid, 1, 6);
        usdg.wipe(address(escrow)); // the issuer took it all
        bytes[] memory m = _msgs(2, 1);
        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(PegionEscrow.EscrowShort.selector, 0, 6e6));
        escrow.buy(sid, kid, m);
        usdg.mint(address(escrow), 6e6 - 1); // one unit short is still short
        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(PegionEscrow.EscrowShort.selector, 6e6 - 1, 6e6));
        escrow.buy(sid, kid, m);
        usdg.mint(address(escrow), 1); // anybody may fill the gap; then the shop is open again
        (uint256 b,) = _buy(sid, 2, 1);
        vm.warp(block.timestamp + 24 hours);
        escrow.refund(a);
        escrow.refund(b);
        assertEq(usdg.balanceOf(buyer), 1_000_000e6);
        assertEq(usdg.balanceOf(address(escrow)), 0);
    }

    function testFuzz_a_stranger_cannot_make_the_escrow_short(uint96 gift, uint8 orders, bool pay) public {
        (uint256 sid,) = _add();
        uint256 n = bound(orders, 1, 5);
        usdg.mint(other, uint256(gift) + 1_000e6);
        vm.startPrank(other);
        usdg.approve(address(escrow), type(uint256).max);
        usdg.transfer(address(escrow), gift); // extra money only ever adds cover
        (uint256 own,) = escrow.addService(10_000, nB, "https://stranger.example");
        uint256 first = escrow.orderCount() + 1;
        for (uint256 i; i < n; ++i) escrow.buy(own, escrow.activeKeyOf(own), _msgs(100 + i, 1));
        vm.stopPrank();
        if (pay) {
            for (uint256 i; i < n; ++i) escrow.fulfill(first + i, _sign(_msgs(100 + i, 1), dB, nB));
        } else {
            vm.warp(block.timestamp + 24 hours);
            for (uint256 i; i < n; ++i) escrow.refund(first + i);
        }
        assertGe(usdg.balanceOf(address(escrow)), escrow.openAmount());
        (uint256 oid, bytes[] memory m) = _buy(sid, 1, 2);
        escrow.fulfill(oid, _sign(m, dA, nA));
        assertEq(usdg.balanceOf(seller), 2e6);
    }

    function test_short_or_lying_token_is_refused() public {
        (uint256 sid, uint256 kid) = _add();
        bytes[] memory m = _msgs(1, 1);
        usdg.setFee(1);
        vm.prank(buyer);
        vm.expectRevert(PegionEscrow.TransferFailed.selector);
        escrow.buy(sid, kid, m);
        usdg.setFee(0);
        for (uint8 mode = 1; mode <= 3; mode += 2) {
            usdg.setMode(mode, address(0), "");
            vm.prank(buyer);
            vm.expectRevert(PegionEscrow.TransferFailed.selector);
            escrow.buy(sid, kid, m);
        }
        usdg.setMode(2, address(0), ""); // no return value is accepted, the balance is measured
        vm.prank(buyer);
        escrow.buy(sid, kid, m);
    }

    function test_reentry_is_refused_everywhere() public {
        (uint256 sid, uint256 kid) = _add();
        (uint256 a, bytes[] memory ma) = _buy(sid, 1, 1);
        (uint256 b,) = _buy(sid, 2, 1);
        bytes[] memory sa = _sign(ma, dA, nA);
        bytes[3] memory calls = [
            abi.encodeCall(escrow.fulfill, (a, sa)),
            abi.encodeCall(escrow.refund, (b)),
            abi.encodeCall(escrow.buy, (sid, kid, _msgs(5, 1)))
        ];
        for (uint256 i; i < 3; ++i) {
            usdg.setMode(4, address(escrow), calls[i]);
            _buy(sid, 10 + i, 1);
            assertFalse(usdg.callbackOk());
            assertEq(bytes4(usdg.callbackData()), PegionEscrow.Reentered.selector);
        }
        usdg.setMode(4, address(escrow), abi.encodeCall(escrow.fulfill, (a, sa)));
        escrow.fulfill(a, sa);
        assertFalse(usdg.callbackOk());
        assertEq(usdg.balanceOf(seller), 1e6);
        vm.warp(block.timestamp + 24 hours);
        usdg.setMode(4, address(escrow), abi.encodeCall(escrow.refund, (b)));
        escrow.refund(b);
        assertFalse(usdg.callbackOk());
        assertEq(usdg.balanceOf(address(escrow)), escrow.openAmount());
    }

    function test_constructor_wants_a_six_decimal_token() public {
        vm.expectRevert(PegionEscrow.BadToken.selector);
        new PegionEscrow(address(0));
        MockUSDG t = new MockUSDG();
        t.setDecimals(18);
        vm.expectRevert(PegionEscrow.BadToken.selector);
        new PegionEscrow(address(t));
    }

    // ----------------------------------------------------------------- views

    function test_order_pages() public {
        (uint256 sid,) = _add();
        for (uint256 i; i < 5; ++i) _buy(sid, i, 1);
        assertEq(escrow.getOrders(1, 100).length, 5);
        assertEq(escrow.getOrders(4, 100).length, 2);
        assertEq(escrow.getOrders(2, 2).length, 2);
        assertEq(escrow.getOrders(6, 10).length, 0);
        assertEq(escrow.getOrders(0, 10).length, 0);
        assertEq(escrow.getOrders(1, 0).length, 0);
        assertEq(escrow.getOrders(5, type(uint256).max).length, 1);
        vm.expectRevert(PegionEscrow.NoSuchService.selector);
        escrow.getService(2);
        vm.expectRevert(PegionEscrow.NoSuchKey.selector);
        escrow.getKey(2);
    }

    // ------------------------------------------------------------------ fuzz

    function testFuzz_roundtrip(uint256 seed, uint8 c, uint96 price) public {
        uint256 count = bound(c, 1, 10);
        price = uint96(bound(price, 10_000, 1_000e6));
        vm.prank(seller);
        (uint256 sid,) = escrow.addService(price, nA, "https://seller.example");
        (uint256 oid, bytes[] memory m) = _buy(sid, seed, count);
        escrow.fulfill(oid, _sign(m, dA, nA));
        assertEq(usdg.balanceOf(seller), uint256(price) * count);
    }

    function testFuzz_one_changed_bit_never_pays(uint256 seed, uint16 bit) public {
        (uint256 sid,) = _add();
        (uint256 oid, bytes[] memory m) = _buy(sid, seed, 1);
        bytes[] memory s = _sign(m, dA, nA);
        uint256 at = bound(bit, 0, 2047);
        s[0][at / 8] = bytes1(uint8(s[0][at / 8]) ^ uint8(1 << (at % 8)));
        vm.expectRevert();
        escrow.fulfill(oid, s);
        assertEq(usdg.balanceOf(seller), 0);
    }

    function testFuzz_lt(uint256 a, uint256 b, uint256 c, uint256 d) public pure {
        bool want = a < b || (a == b && c < d);
        assertEq(PegionRsa.lt(abi.encodePacked(a, c), abi.encodePacked(b, d)), want);
    }

    // --------------------------------------------------------------- helpers

    function _filled(uint8 v) internal pure returns (bytes memory b) {
        b = new bytes(256);
        for (uint256 i; i < 256; ++i) b[i] = bytes1(v);
    }

    function _cut(bytes memory a, uint256 len) internal pure returns (bytes memory b) {
        b = new bytes(len);
        for (uint256 i; i < len; ++i) b[i] = a[i];
    }

    function _halved(bytes memory a) internal pure returns (bytes memory b) {
        b = bytes.concat(a);
        b[0] = bytes1(uint8(b[0]) & 0x7f);
    }
}
