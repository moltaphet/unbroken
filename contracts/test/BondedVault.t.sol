// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Attest, Harness, MockToken} from "./Helpers.sol";
import {Attestation} from "../src/AccountProof.sol";
import {Challenge, IERC20} from "../src/Challenge.sol";
import {BondedVault} from "../src/BondedVault.sol";
import {IVenue} from "../src/IVenue.sol";

/// Holds allocations and lets the test set equity. Profit is minted, loss stays behind.
contract MockVenue is IVenue {
    MockToken immutable tok;
    mapping(address => uint256) public equityOf;
    mapping(address => uint256) public held;
    uint256 public shortBy; // returns this much less than equity, to test that the vault counts

    constructor(MockToken t) {
        tok = t;
    }

    function open(address trader, uint256 amount) external {
        held[trader] = amount;
        equityOf[trader] = amount;
    }

    function setEquity(address trader, uint256 e) external {
        equityOf[trader] = e;
    }

    function setShortBy(uint256 s) external {
        shortBy = s;
    }

    function close(address trader) external {
        uint256 e = equityOf[trader] - shortBy;
        if (e > held[trader]) tok.mint(address(this), e - held[trader]);
        held[trader] = 0;
        equityOf[trader] = 0;
        tok.transfer(msg.sender, e);
    }
}

contract BondedVaultTest is Attest {
    Harness h = new Harness();
    MockToken tok = new MockToken();
    MockVenue venue = new MockVenue(tok);
    Challenge ch;
    BondedVault v;
    address trader = makeAddr("trader");
    address lp = makeAddr("lp");
    address lp2 = makeAddr("lp2");
    address curator = makeAddr("curator");
    address treasury = makeAddr("treasury");
    address watcher = makeAddr("watcher");
    uint256 constant A = 10_000e18; // allocation
    uint256 constant B = 1000e18; // 10% bond

    function setUp() public {
        vm.warp(1_800_000_000);
        ch = new Challenge(
            Challenge.Config({
                token: IERC20(address(tok)),
                beneficiary: makeAddr("challengeVault"),
                spec: spec(),
                maxLossBps: 1000,
                targetBps: 1000,
                bondBps: 1000,
                rewardBps: 1000,
                startWindow: 1 hours,
                minDuration: 1 days,
                maxDuration: 30 days,
                disputeWindow: 48 hours
            })
        );
        v = new BondedVault(cfg(1000, 0, 1000, 2500));
        for (uint256 i; i < 3; ++i) {
            address who = [trader, lp, lp2][i];
            tok.mint(who, 100_000e18);
            vm.startPrank(who);
            tok.approve(address(ch), type(uint256).max);
            tok.approve(address(v), type(uint256).max);
            vm.stopPrank();
        }
        vm.prank(lp);
        v.deposit(50_000e18);
    }

    function cfg(uint16 loss, uint16 gap, uint16 bond, uint16 vaultShare)
        internal
        view
        returns (BondedVault.Config memory)
    {
        return BondedVault.Config({
            asset: IERC20(address(tok)),
            challenge: ch,
            venue: venue,
            treasury: treasury,
            curator: curator,
            lossBps: loss,
            targetBps: 1000,
            gapBps: gap,
            bondBps: bond,
            traderShareBps: 7000,
            vaultShareBps: vaultShare,
            maxDuration: 30 days,
            maxAllocation: 20_000e18,
            maxActive: 3
        });
    }

    function proof(string memory value) internal view returns (Attestation memory) {
        return sign(draft(trader, value, uint64(block.timestamp) * 1000, trader), h);
    }

    function pass() internal {
        vm.startPrank(trader);
        ch.open(1000e18);
        ch.start(proof("10000"));
        vm.warp(block.timestamp + 1 days);
        ch.claimPass(proof("11000"));
        vm.stopPrank();
        vm.warp(block.timestamp + 48 hours);
        ch.finalize(trader);
    }

    function funded() internal {
        pass();
        vm.prank(curator);
        v.approve(trader, true);
        vm.prank(trader);
        v.fund(A);
    }

    // ---- Funding gates ------------------------------------------------------------------------
    function test_fundNeedsAPassedChallenge() public {
        vm.prank(curator);
        v.approve(trader, true);
        vm.prank(trader);
        vm.expectRevert(BondedVault.NotPassed.selector);
        v.fund(A);
    }

    function test_fundNeedsCuratorWhileDepositsAreUnseen() public {
        pass();
        vm.prank(trader);
        vm.expectRevert(BondedVault.NotApproved.selector);
        v.fund(A);
        vm.prank(trader);
        vm.expectRevert(BondedVault.NotCurator.selector);
        v.approve(trader, true);
    }

    function test_onePassFundsOnce() public {
        funded();
        vm.prank(trader);
        v.stop(trader);
        vm.prank(curator);
        v.approve(trader, true);
        vm.prank(trader);
        vm.expectRevert(BondedVault.PassAlreadyUsed.selector);
        v.fund(A);
    }

    function test_fundLimits() public {
        pass();
        vm.prank(curator);
        v.approve(trader, true);
        vm.startPrank(trader);
        vm.expectRevert(BondedVault.TooLarge.selector);
        v.fund(20_000e18 + 1);
        vm.stopPrank();
    }

    function test_fundMovesCapitalAndTakesBond() public {
        uint256 before = tok.balanceOf(trader);
        funded();
        assertEq(tok.balanceOf(address(venue)), A);
        assertEq(before - tok.balanceOf(trader), B); // challenge bond came back on pass; vault bond taken
        assertEq(v.free(), 40_000e18);
        assertEq(v.totalAssets(), 50_000e18);
    }

    // ---- Loss ordering ------------------------------------------------------------------------
    function test_lossWithinBondCostsLPsNothing() public {
        funded();
        venue.setEquity(trader, A - 600e18);
        vm.prank(trader);
        v.stop(trader);
        assertEq(v.free(), 50_000e18);
        assertEq(tok.balanceOf(trader), 100_000e18 - 600e18); // lost 600 of the 1000 bond; challenge bond came back
    }

    function test_lossBeyondBondIsSharedByLPs() public {
        funded();
        venue.setEquity(trader, A - 1300e18); // a 3% gap past the 10% limit
        vm.prank(watcher);
        v.stop(trader);
        assertEq(v.free(), 50_000e18 - 300e18);
        assertEq(tok.balanceOf(trader), 100_000e18 - 1000e18);
    }

    function test_profitSplit() public {
        funded();
        venue.setEquity(trader, A + 1000e18);
        vm.prank(watcher);
        v.stop(trader);
        assertEq(tok.balanceOf(trader), 100_000e18 + 700e18);
        assertEq(tok.balanceOf(treasury), 50e18);
        assertEq(v.free(), 50_000e18 + 250e18);
    }

    function test_vaultCountsWhatArrivesNotWhatVenueSays() public {
        funded();
        venue.setShortBy(500e18);
        vm.prank(trader);
        v.stop(trader); // venue says A, sends A - 500: the bond pays
        assertEq(v.free(), 50_000e18);
        assertEq(tok.balanceOf(trader), 100_000e18 - 500e18);
    }

    // ---- Who can stop ---------------------------------------------------------------------------
    function test_othersStopOnlyAtLimitTargetOrTime() public {
        funded();
        venue.setEquity(trader, A - 999e18);
        vm.prank(watcher);
        vm.expectRevert(BondedVault.CannotStopYet.selector);
        v.stop(trader);
        venue.setEquity(trader, A - 1000e18);
        vm.prank(watcher);
        v.stop(trader);
    }

    function test_othersStopAfterTime() public {
        funded();
        vm.warp(block.timestamp + 30 days);
        vm.prank(watcher);
        v.stop(trader);
        assertEq(v.activeCount(), 0);
    }

    // ---- LP pricing ------------------------------------------------------------------------------
    function test_lpLeavingDuringALossBearsIt() public {
        vm.prank(lp2);
        v.deposit(50_000e18);
        funded();
        venue.setEquity(trader, A - 3000e18); // vault exposed to 2000 beyond the bond
        assertEq(v.totalAssets(), 100_000e18 - 2000e18);
        uint256 s = v.sharesOf(lp2);
        vm.prank(lp2);
        uint256 got = v.withdraw(s);
        assertApproxEqAbs(got, 49_000e18, 1e9);
    }

    function test_lpJoiningDuringALossPaysTheMarkedPrice() public {
        funded();
        venue.setEquity(trader, A - 3000e18);
        vm.prank(lp2);
        v.deposit(48_000e18); // vault worth 48,000 now, so lp2 gets about half
        venue.setEquity(trader, A - 3000e18);
        vm.prank(watcher);
        v.stop(trader);
        assertApproxEqRel(v.sharesOf(lp2), v.sharesOf(lp), 1e9);
    }

    function test_donationDoesNotMoveThePrice() public {
        tok.mint(address(v), 1_000_000e18);
        assertEq(v.totalAssets(), 50_000e18);
        vm.prank(lp2);
        assertGt(v.deposit(1e18), 0);
    }

    function test_withdrawOnlyFromFree() public {
        funded();
        uint256 s = v.sharesOf(lp);
        vm.prank(lp);
        vm.expectRevert(BondedVault.NotEnoughFree.selector);
        v.withdraw(s);
    }

    // ---- The plan's economic property -------------------------------------------------------------
    /// A trader with no skill makes fair bets until the run ends at +W or at -(L + gap). For a fair
    /// walk P(win) = (L+g)/(L+g+W). With the bond at the constructor's minimum, the vault's
    /// expected result, computed from the contract's own payout code, must not be negative.
    function test_noSkillTraderCostsTheVaultNothingOnAverage(uint16 loss, uint16 gap, uint16 vaultShare, uint16 tgt, uint96 amt)
        public
    {
        loss = uint16(bound(loss, 100, 3000));
        gap = uint16(bound(gap, 0, 500));
        vaultShare = uint16(bound(vaultShare, 0, 3000));
        tgt = uint16(bound(tgt, 100, 5000));
        uint256 need = (BPS - vaultShare) * (uint256(loss) + gap);
        BondedVault x = new BondedVault(cfg(loss, gap, uint16((need + BPS - 1) / BPS), vaultShare));
        int256 ev = _ev(x, bound(amt, 1e18, 1e30), loss + gap, tgt);
        assertGe(ev, -int256(uint256(loss) + gap + tgt) * 2); // rounding only
    }

    /// P(win) * gainWin + P(lose) * gainLose, multiplied through by (L + g + W).
    function _ev(BondedVault x, uint256 a, uint256 down, uint256 up) private view returns (int256) {
        uint256 b = x.requiredBond(a);
        (,, uint256 vWin) = x.settle(a, b, a * (BPS + up) / BPS);
        (,, uint256 vLose) = x.settle(a, b, a * (BPS - down) / BPS);
        return int256(down) * (int256(vWin) - int256(a)) + int256(up) * (int256(vLose) - int256(a));
    }

    function test_bondBelowTheRuleIsRefused() public {
        // V = 25%, L = 10%, gap = 1%: the rule needs 8.25%
        vm.expectRevert(BondedVault.BadConfig.selector);
        new BondedVault(cfg(1000, 100, 824, 2500));
        new BondedVault(cfg(1000, 100, 825, 2500));
    }

    function testFuzz_settleConservesMoney(uint128 amount, uint128 bond, uint128 returned) public view {
        (uint256 t, uint256 f, uint256 k) = v.settle(amount, bond, returned);
        assertEq(t + f + k, uint256(returned) + bond);
        if (returned >= amount) assertGe(k, amount); // a profit never costs the vault
    }

    uint256 constant BPS = 10_000;
}
