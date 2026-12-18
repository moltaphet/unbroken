// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// Where funded capital is traded. The vault TRUSTS the venue: it holds the capital and reports
/// equity. Capital on BNB Chain cannot be forced into a Hyperliquid account and back, so a
/// venue is either a demo (DemoVenue, no real money) or a custodian the LPs trust.
interface IVenue {
    /// The vault has already transferred `amount` to the venue for `trader`.
    function open(address trader, uint256 amount) external;

    /// Current equity of `trader`'s allocation, in asset units.
    function equityOf(address trader) external view returns (uint256);

    /// Ends the allocation and transfers whatever is left back to the vault (msg.sender).
    /// The vault counts what arrives, not what the venue says.
    function close(address trader) external;
}
