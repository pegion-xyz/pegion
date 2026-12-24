// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {PegionEscrow} from "../src/PegionEscrow.sol";
import {MockArbSys, MockUSDG} from "./mocks/Mocks.sol";

abstract contract PegionBase is Test {
    PegionEscrow escrow;
    MockUSDG usdg;
    address seller = makeAddr("seller");
    address buyer = makeAddr("buyer");
    address other = makeAddr("other");
    uint96 constant PRICE = 1e6;
    bytes nA;
    bytes dA;
    bytes nB;
    bytes dB;
    bytes nC;
    bytes dC;
    string keysJson;

    function setUp() public virtual {
        vm.etch(address(0x64), address(new MockArbSys()).code);
        vm.warp(1_800_000_000);
        vm.roll(1000);
        usdg = new MockUSDG();
        escrow = new PegionEscrow(address(usdg));
        keysJson = vm.readFile("test/fixtures/keys.json");
        nA = vm.parseJsonBytes(keysJson, ".A.n");
        dA = vm.parseJsonBytes(keysJson, ".A.d");
        nB = vm.parseJsonBytes(keysJson, ".B.n");
        dB = vm.parseJsonBytes(keysJson, ".B.d");
        nC = vm.parseJsonBytes(keysJson, ".C.n");
        dC = vm.parseJsonBytes(keysJson, ".C.d");
        usdg.mint(buyer, 1_000_000e6);
        vm.prank(buyer);
        usdg.approve(address(escrow), type(uint256).max);
    }

    function _add() internal returns (uint256 sid, uint256 kid) {
        vm.prank(seller);
        return escrow.addService(PRICE, nA, "https://seller.example");
    }

    /// Any value below 2^2047 is below both test moduli.
    function _msg(uint256 seed) internal pure returns (bytes memory m) {
        for (uint256 i; i < 8; ++i) m = bytes.concat(m, keccak256(abi.encode(seed, i)));
        m[0] = bytes1(uint8(m[0]) & 0x7f);
    }

    function _msgs(uint256 seed, uint256 count) internal pure returns (bytes[] memory a) {
        a = new bytes[](count);
        for (uint256 i; i < count; ++i) a[i] = _msg(uint256(keccak256(abi.encode(seed, "m", i))));
    }

    function _expmod(bytes memory b, bytes memory e, bytes memory n) internal view returns (bytes memory out) {
        (bool ok, bytes memory r) = address(5).staticcall(abi.encodePacked(b.length, e.length, n.length, b, e, n));
        require(ok, "modexp");
        return r;
    }

    function _sign(bytes[] memory m, bytes memory d, bytes memory n) internal view returns (bytes[] memory s) {
        s = new bytes[](m.length);
        for (uint256 i; i < m.length; ++i) s[i] = _expmod(m[i], d, n);
    }

    function _buy(uint256 sid, uint256 seed, uint256 count) internal returns (uint256 oid, bytes[] memory m) {
        m = _msgs(seed, count);
        uint256 kid = escrow.activeKeyOf(sid);
        vm.prank(buyer);
        oid = escrow.buy(sid, kid, m);
    }

    function _status(uint256 oid) internal view returns (PegionEscrow.Status) {
        return escrow.getOrder(oid).status;
    }

    function _add1(bytes memory a, int256 delta) internal pure returns (bytes memory b) {
        b = bytes.concat(a);
        assembly {
            let p := add(b, mload(b))
            mstore(p, add(mload(p), delta))
        }
    }

    function _const(uint256 v) internal pure returns (bytes memory b) {
        b = new bytes(256);
        assembly {
            mstore(add(b, 256), v)
        }
    }
}
