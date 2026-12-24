// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @dev Stand-in for ArbSys on a chain without Nitro precompiles (forge, anvil).
contract MockArbSys {
    function arbBlockNumber() external view returns (uint256) {
        return block.number;
    }
}

/// @dev Six-decimal token with the issuer powers the real USDG has (pause, freeze, wipe) plus hostile modes.
contract MockUSDG {
    string public constant symbol = "USDG";
    uint8 public decimals = 6;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => bool) public frozen;
    bool public paused;
    uint256 public feeBps;
    uint8 public mode; // 0 normal, 1 returns false, 2 returns nothing, 3 returns junk, 4 calls back
    address public target;
    bytes public payload;
    bool public callbackOk;
    bytes public callbackData;

    function mint(address to, uint256 v) external {
        balanceOf[to] += v;
    }

    function setDecimals(uint8 d) external {
        decimals = d;
    }

    function setPaused(bool p) external {
        paused = p;
    }

    function setFrozen(address a, bool f) external {
        frozen[a] = f;
    }

    function wipe(address a) external {
        balanceOf[a] = 0;
    }

    function setFee(uint256 bps) external {
        feeBps = bps;
    }

    function setMode(uint8 m, address t, bytes calldata p) external {
        mode = m;
        target = t;
        payload = p;
    }

    function approve(address s, uint256 v) external returns (bool) {
        allowance[msg.sender][s] = v;
        return true;
    }

    function transfer(address to, uint256 v) external {
        _move(msg.sender, to, v);
    }

    function transferFrom(address from, address to, uint256 v) external {
        require(allowance[from][msg.sender] >= v, "allowance");
        allowance[from][msg.sender] -= v;
        _move(from, to, v);
    }

    function _move(address from, address to, uint256 v) internal {
        require(!paused, "paused");
        require(!frozen[from] && !frozen[to], "frozen");
        if (mode == 4) (callbackOk, callbackData) = target.call(payload);
        if (mode != 1) {
            require(balanceOf[from] >= v, "balance");
            balanceOf[from] -= v;
            balanceOf[to] += v - (v * feeBps) / 10_000;
        }
        uint256 m = mode;
        assembly {
            if eq(m, 2) { return(0, 0) }
            mstore(0, 1)
            if eq(m, 1) { mstore(0, 0) }
            if eq(m, 3) { mstore(0, 2) }
            return(0, 32)
        }
    }
}
