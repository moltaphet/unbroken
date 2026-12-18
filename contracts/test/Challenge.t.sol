// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Attest, Harness, MockToken} from "./Helpers.sol";
import {AccountProof, Attestation} from "../src/AccountProof.sol";
import {Challenge, IERC20} from "../src/Challenge.sol";

contract ChallengeTest is Attest {
    Harness h = new Harness();
    MockToken tok = new MockToken();
    Challenge c;
    address trader = makeAddr("trader");
    address watcher = makeAddr("watcher");
    address vault = makeAddr("vault");
    uint256 constant BOND = 1000e18; // 10% of a 10,000 dollar account

    function setUp() public {
        vm.warp(1_800_000_000);
        c = new Challenge(
            Challenge.Config({
                token: IERC20(address(tok)),
                beneficiary: vault,
                spec: spec(),
                maxLossBps: 1000,
                targetBps: 1000,
                bondBps: 1000,
                rewardBps: 1000,
                startWindow: 1 hours,
                minDuration: 7 days,
                maxDuration: 30 days,
                disputeWindow: 48 hours
            })
        );
        tok.mint(trader, 10_000e18);
        vm.prank(trader);
        tok.approve(address(c), type(uint256).max);
    }

    function nowMs() internal view returns (uint64) {
        return uint64(block.timestamp) * 1000;
    }

    function proof(string memory value, address recipient) internal view returns (Attestation memory) {
        return sign(draft(trader, value, nowMs(), recipient), h);
    }

    function started() internal {
        vm.startPrank(trader);
        c.open(BOND);
        vm.warp(block.timestamp + 60);
        c.start(proof("10000", trader));
        vm.stopPrank();
    }

    function state() internal view returns (Challenge.State s) {
        (s,,,,,,) = c.runs(trader);
    }

    // ---- The happy path -------------------------------------------------------------------
    function test_passReturnsBondAfterDisputeWindow() public {
        started();
        vm.warp(block.timestamp + 7 days);
        vm.prank(trader);
        c.claimPass(proof("11000", trader));
        assertEq(uint8(state()), uint8(Challenge.State.Passing));

        vm.expectRevert(Challenge.TooEarly.selector);
        c.finalize(trader);
        vm.warp(block.timestamp + 48 hours);
        c.finalize(trader);
        assertEq(uint8(state()), uint8(Challenge.State.Passed));
        assertEq(tok.balanceOf(trader), 10_000e18);
    }

    // ---- Anyone can prove a loss -------------------------------------------------------------
    function test_watcherProvesLossAndIsPaid() public {
        started();
        vm.warp(block.timestamp + 3 days);
        vm.prank(watcher);
        c.proveBreach(trader, proof("8999.999999", watcher));
        assertEq(uint8(state()), uint8(Challenge.State.Failed));
        assertEq(tok.balanceOf(watcher), 100e18);
        assertEq(tok.balanceOf(vault), 900e18);
        assertEq(tok.balanceOf(address(c)), 0);
    }

    function test_exactlyAtFloorIsNotALoss() public {
        started();
        vm.prank(watcher);
        vm.expectRevert(Challenge.NotBelowFloor.selector);
        c.proveBreach(trader, proof("9000", watcher));
    }

    function test_copiedLossProofPaysNobodyElse() public {
        started();
        Attestation memory a = proof("5000", watcher); // seen in the mempool
        vm.prank(makeAddr("frontrunner"));
        vm.expectRevert(Challenge.NotRecipient.selector);
        c.proveBreach(trader, a);
    }

    function test_lossBeforeThePassOverturnsIt() public {
        started();
        vm.warp(block.timestamp + 3 days);
        Attestation memory loss = proof("8000", watcher); // taken on day 3, sent late
        vm.warp(block.timestamp + 5 days);
        vm.prank(trader);
        c.claimPass(proof("11000", trader));
        vm.warp(block.timestamp + 47 hours);
        vm.prank(watcher);
        c.proveBreach(trader, loss);
        assertEq(uint8(state()), uint8(Challenge.State.Failed));
    }

    function test_lossAfterThePassDoesNotCount() public {
        started();
        vm.warp(block.timestamp + 8 days);
        vm.prank(trader);
        c.claimPass(proof("11000", trader));
        vm.warp(block.timestamp + 1 hours);
        vm.prank(watcher);
        vm.expectRevert(Challenge.OutOfWindow.selector);
        c.proveBreach(trader, proof("8000", watcher));
    }

    function test_lossBeforeTheStartDoesNotCount() public {
        vm.prank(trader);
        c.open(BOND);
        Attestation memory early = proof("8000", watcher);
        vm.warp(block.timestamp + 60);
        vm.prank(trader);
        c.start(proof("10000", trader));
        vm.prank(watcher);
        vm.expectRevert(Challenge.OutOfWindow.selector);
        c.proveBreach(trader, early);
    }

    function test_lossProofOfAnotherAccountIsRejected() public {
        started();
        Attestation memory other = sign(draft(watcher, "1", nowMs(), watcher), h);
        vm.prank(watcher);
        vm.expectRevert(AccountProof.WrongBody.selector);
        c.proveBreach(trader, other);
    }

    // ---- Start ---------------------------------------------------------------------------------
    function test_startNeedsAReadingTakenAfterOpening() public {
        Attestation memory old = proof("10000", trader);
        vm.warp(block.timestamp + 10);
        vm.startPrank(trader);
        c.open(BOND);
        vm.expectRevert(Challenge.OutOfWindow.selector);
        c.start(old);
        vm.stopPrank();
    }

    function test_startNeedsEnoughBond() public {
        vm.startPrank(trader);
        c.open(BOND);
        vm.expectRevert(abi.encodeWithSelector(Challenge.BondTooSmall.selector, 1000.0001e18));
        c.start(proof("10000.001", trader));
        vm.stopPrank();
    }

    function test_startCannotUseSomeoneElsesAccount() public {
        vm.startPrank(trader);
        c.open(BOND);
        vm.expectRevert(AccountProof.WrongBody.selector);
        c.start(sign(draft(watcher, "10000", nowMs(), trader), h));
        vm.stopPrank();
    }

    function test_unstartedChallengeCanBeCancelledAfterWindow() public {
        vm.startPrank(trader);
        c.open(BOND);
        vm.expectRevert(Challenge.TooEarly.selector);
        c.cancel();
        vm.warp(block.timestamp + 1 hours + 1);
        vm.expectRevert(Challenge.TooLate.selector);
        c.start(proof("10000", trader));
        c.cancel();
        vm.stopPrank();
        assertEq(tok.balanceOf(trader), 10_000e18);
    }

    // ---- Pass and expiry -----------------------------------------------------------------------
    function test_passRules() public {
        started();
        vm.startPrank(trader);
        vm.warp(block.timestamp + 7 days - 120);
        vm.expectRevert(Challenge.TooEarly.selector);
        c.claimPass(proof("20000", trader));
        vm.warp(block.timestamp + 120);
        vm.expectRevert(Challenge.BelowTarget.selector);
        c.claimPass(proof("10999.999999", trader));
        vm.stopPrank();
        vm.prank(watcher);
        vm.expectRevert(abi.encodeWithSelector(Challenge.WrongState.selector, Challenge.State.Active));
        c.finalize(trader);
    }

    function test_onlyTheTraderClaimsAPass() public {
        started();
        vm.warp(block.timestamp + 8 days);
        Attestation memory a = proof("11000", trader);
        vm.prank(watcher);
        vm.expectRevert(abi.encodeWithSelector(Challenge.WrongState.selector, Challenge.State.None));
        c.claimPass(a);
    }

    function test_expiryReturnsBondButWaitsForLateLossProofs() public {
        started();
        vm.warp(block.timestamp + 30 days);
        Attestation memory loss = proof("1", watcher);
        vm.warp(block.timestamp + 48 hours - 120);
        vm.expectRevert(Challenge.TooEarly.selector);
        c.expire(trader);
        vm.warp(block.timestamp + 240);
        c.expire(trader);
        assertEq(tok.balanceOf(trader), 10_000e18);
        vm.prank(watcher);
        vm.expectRevert(abi.encodeWithSelector(Challenge.WrongState.selector, Challenge.State.Expired));
        c.proveBreach(trader, loss);
    }

    function test_oneChallengeAtATime() public {
        started();
        vm.prank(trader);
        vm.expectRevert(abi.encodeWithSelector(Challenge.WrongState.selector, Challenge.State.Active));
        c.open(BOND);
    }

    function test_canReopenAfterFailing() public {
        started();
        vm.prank(watcher);
        c.proveBreach(trader, proof("1", watcher));
        vm.prank(trader);
        c.open(BOND);
        assertEq(uint8(state()), uint8(Challenge.State.Opened));
    }

    // ---- Configuration -------------------------------------------------------------------------
    function test_bondFormula() public view {
        assertEq(c.requiredBond(10_000e6), 1000e18);
        assertEq(c.requiredBond(1), 1e11); // rounded up, never below 10%
        assertEq(c.floorOf(10_000e6), 9000e6);
        assertEq(c.targetOf(10_000e6), 11_000e6);
    }

    function test_rejectsBadConfig() public {
        Challenge.Config memory k = Challenge.Config({
            token: IERC20(address(tok)),
            beneficiary: vault,
            spec: spec(),
            maxLossBps: 10_000,
            targetBps: 1000,
            bondBps: 1000,
            rewardBps: 1000,
            startWindow: 1 hours,
            minDuration: 7 days,
            maxDuration: 30 days,
            disputeWindow: 48 hours
        });
        vm.expectRevert(Challenge.BadConfig.selector);
        new Challenge(k);
    }
}
