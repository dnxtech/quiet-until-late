// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { FHE, ebool, euint64 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaBscConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

/// Local stand-in for the deployed cUSDCMock: operator transfers that move the whole amount or nothing.
/// An account that never held the token moves nothing and does not revert, as observed on chain 97.
contract TestConfidentialToken is ZamaBscConfig {
    mapping(address => euint64) private _balances;
    mapping(address => mapping(address => uint48)) private _operators;

    error NotOperator();
    error NotAllowed();

    function mint(address to, uint64 amount) external {
        _set(to, FHE.add(_balances[to], FHE.asEuint64(amount)));
    }

    function setOperator(address operator, uint48 until) external {
        _operators[msg.sender][operator] = until;
    }

    function confidentialBalanceOf(address account) external view returns (euint64) {
        return _balances[account];
    }

    function confidentialTransferFrom(address from, address to, euint64 amount) external returns (euint64 moved) {
        if (msg.sender != from && _operators[from][msg.sender] < block.timestamp) revert NotOperator();
        if (!FHE.isSenderAllowed(amount)) revert NotAllowed();
        euint64 balance = _balances[from];
        ebool enough = FHE.le(amount, balance);
        moved = FHE.select(enough, amount, FHE.asEuint64(0));
        _set(from, FHE.sub(balance, moved));
        _set(to, FHE.add(_balances[to], moved));
        FHE.allowTransient(moved, msg.sender);
        FHE.allow(moved, from);
        FHE.allow(moved, to);
    }

    function _set(address account, euint64 value) private {
        _balances[account] = value;
        FHE.allowThis(value);
        FHE.allow(value, account);
    }
}
