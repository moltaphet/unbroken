// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IVenue} from "../IVenue.sol";
import {DemoToken} from "./DemoToken.sol";

/// DEMO ONLY: a venue whose equity the operator sets by hand, to show the vault's settlement.
/// It does not trade. Profit is minted in demo dollars; loss stays here.
contract DemoVenue is IVenue {
    DemoToken public immutable token;
    address public immutable operator;
    address public vault;
    mapping(address => uint256) public equityOf;
    mapping(address => uint256) public held;

    constructor(DemoToken t) {
        token = t;
        operator = msg.sender;
    }

    function setVault(address v) external {
        require(msg.sender == operator && vault == address(0));
        vault = v;
    }

    function setEquity(address trader, uint256 e) external {
        require(msg.sender == operator && held[trader] != 0);
        equityOf[trader] = e;
    }

    function open(address trader, uint256 amount) external {
        require(msg.sender == vault);
        held[trader] = amount;
        equityOf[trader] = amount;
    }

    function close(address trader) external {
        require(msg.sender == vault);
        uint256 e = equityOf[trader];
        if (e > held[trader]) token.mint(address(this), e - held[trader]);
        held[trader] = 0;
        equityOf[trader] = 0;
        token.transfer(vault, e);
    }
}
