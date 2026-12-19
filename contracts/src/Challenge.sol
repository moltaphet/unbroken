// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {AccountProof, Attestation} from "./AccountProof.sol";

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function decimals() external view returns (uint8);
    function balanceOf(address who) external view returns (uint256);
}

/// One trading challenge per public Hyperliquid account, backed by the trader's own bond.
///
/// - The trader opens with a bond, then proves the starting account value.
/// - Anyone can prove a loss below the floor at any moment of the challenge. The prover is
///   paid from the bond and the rest goes to the beneficiary (the vault).
/// - The trader claims a pass with a proof at or above the target. The pass only becomes final
///   after a dispute window, during which loss proofs from before the pass still count.
///
/// The account must be the caller's own address: on Hyperliquid the account is an ordinary
/// EVM address, so the same key controls both.
///
/// NOT YET HANDLED, so a pass here must not release capital:
/// - Deposits into the account during the challenge, which could fake reaching the target.
///   The plan's answer is a proof that a deposit happened; that needs a second attestation
///   format (a ledger endpoint) that has not been designed or run.
/// - A short drawdown that nobody proves at the time it happens is not seen.
contract Challenge {
    using AccountProof for Attestation;

    enum State {
        None,
        Opened, // bond in, start value not proven yet
        Active,
        Passing, // pass claimed, dispute window running
        Passed,
        Failed,
        Expired,
        Cancelled
    }

    struct Config {
        IERC20 token;
        address beneficiary;
        AccountProof.Spec spec;
        uint16 maxLossBps; // floor = start * (1 - maxLoss)
        uint16 targetBps; // target = start * (1 + target)
        uint16 bondBps; // bond >= start * bondBps, in token units
        uint16 rewardBps; // share of the bond paid to whoever proves a loss
        uint32 startWindow; // seconds after opening to prove the start value
        uint32 minDuration; // seconds before a pass can be claimed
        uint32 maxDuration; // seconds after start before the challenge expires
        uint32 disputeWindow; // seconds a claimed pass can still be overturned
    }

    struct Run {
        State state;
        uint256 bond;
        uint64 openedAt; // block time, seconds
        uint64 startMs; // Hyperliquid time of the start reading
        uint64 passMs; // Hyperliquid time of the pass reading
        uint64 passClaimedAt; // block time, seconds
        int256 startValue; // micros
    }

    error BadConfig();
    error WrongState(State state);
    error TooLate();
    error TooEarly();
    error OutOfWindow();
    error BondTooSmall(uint256 required);
    error NotBelowFloor();
    error BelowTarget();
    error NotRecipient();
    error TransferFailed();

    event Opened(address indexed account, uint256 bond);
    event Started(address indexed account, int256 startValue, uint64 startMs);
    event Breached(address indexed account, address indexed prover, int256 value, uint64 timeMs, uint256 reward);
    event PassClaimed(address indexed account, int256 value, uint64 timeMs);
    event Passed(address indexed account);
    event Ended(address indexed account, State state);

    uint256 private constant BPS = 10_000;

    IERC20 public immutable token;
    address public immutable beneficiary;
    address public immutable attestor;
    bytes32 public immutable conditionsHash;
    bytes32 public immutable paramsHash;
    uint16 public immutable maxLossBps;
    uint16 public immutable targetBps;
    uint16 public immutable bondBps;
    uint16 public immutable rewardBps;
    uint32 public immutable startWindow;
    uint32 public immutable minDuration;
    uint32 public immutable maxDuration;
    uint32 public immutable disputeWindow;
    /// token units per micro-dollar of account value
    uint256 public immutable scale;

    mapping(address account => Run) public runs;
    bool private locked;

    modifier nonReentrant() {
        require(!locked);
        locked = true;
        _;
        locked = false;
    }

    constructor(Config memory c) {
        uint8 dec = c.token.decimals();
        if (
            address(c.token) == address(0) || c.beneficiary == address(0) || c.spec.attestor == address(0)
                || c.maxLossBps == 0 || c.maxLossBps >= BPS || c.targetBps == 0 || c.rewardBps > BPS
                || c.minDuration > c.maxDuration || c.disputeWindow == 0 || c.startWindow == 0 || dec < 6 || dec > 36
        ) revert BadConfig();
        token = c.token;
        beneficiary = c.beneficiary;
        attestor = c.spec.attestor;
        conditionsHash = c.spec.conditionsHash;
        paramsHash = c.spec.paramsHash;
        maxLossBps = c.maxLossBps;
        targetBps = c.targetBps;
        bondBps = c.bondBps;
        rewardBps = c.rewardBps;
        startWindow = c.startWindow;
        minDuration = c.minDuration;
        maxDuration = c.maxDuration;
        disputeWindow = c.disputeWindow;
        scale = 10 ** (dec - 6);
    }

    function spec() public view returns (AccountProof.Spec memory) {
        return AccountProof.Spec(attestor, conditionsHash, paramsHash);
    }

    function requiredBond(int256 startValue) public view returns (uint256) {
        return startValue <= 0 ? 0 : (uint256(startValue) * bondBps * scale + BPS - 1) / BPS;
    }

    function floorOf(int256 startValue) public view returns (int256) {
        return startValue * int256(BPS - maxLossBps) / int256(BPS);
    }

    function targetOf(int256 startValue) public view returns (int256) {
        return startValue * int256(BPS + targetBps) / int256(BPS);
    }

    /// Opens a challenge for the caller's own account.
    /// @dev Rule, not checked here: the account must be in Hyperliquid's default mode. In unified or
    /// portfolio-margin mode the perp value can read zero while the collateral sits in spot, and a
    /// watcher could prove a loss that did not happen. Primus cannot attest `userAbstraction` (its
    /// answer is a bare JSON string), so the app checks the mode before opening. Real data showed the
    /// perp value never above true equity in unified mode, so breaking the rule can only hurt the trader.
    function open(uint256 bond) external nonReentrant {
        State s = runs[msg.sender].state;
        if (s != State.None && s < State.Passed) revert WrongState(s);
        runs[msg.sender] = Run(State.Opened, bond, uint64(block.timestamp), 0, 0, 0, 0);
        emit Opened(msg.sender, bond);
        _pull(msg.sender, bond);
    }

    /// Proves the start value with a reading taken after opening.
    function start(Attestation calldata a) external {
        Run storage r = _run(msg.sender, State.Opened);
        if (block.timestamp > r.openedAt + startWindow) revert TooLate();
        AccountProof.Reading memory x = a.verify(spec(), msg.sender);
        if (x.timeMs < uint256(r.openedAt) * 1000 || x.timeMs > block.timestamp * 1000 + AccountProof.MAX_SKEW_MS) {
            revert OutOfWindow();
        }
        uint256 need = requiredBond(x.valueMicros);
        if (x.valueMicros <= 0 || r.bond < need) revert BondTooSmall(need);
        r.state = State.Active;
        r.startValue = x.valueMicros;
        r.startMs = x.timeMs;
        emit Started(msg.sender, x.valueMicros, x.timeMs);
    }

    /// Anyone: proves the account was below the floor at some moment of the challenge.
    /// The attestation must name the caller as recipient, so a copied proof pays nobody else.
    function proveBreach(address account, Attestation calldata a) external nonReentrant {
        Run storage r = runs[account];
        if (r.state != State.Active && r.state != State.Passing) revert WrongState(r.state);
        if (a.recipient != msg.sender) revert NotRecipient();
        AccountProof.Reading memory x = a.verify(spec(), account);
        uint64 last = r.state == State.Passing ? r.passMs : r.startMs + uint64(maxDuration) * 1000;
        if (x.timeMs < r.startMs || x.timeMs > last) revert OutOfWindow();
        if (x.valueMicros >= floorOf(r.startValue)) revert NotBelowFloor();

        uint256 bond = r.bond;
        uint256 reward = bond * rewardBps / BPS;
        r.state = State.Failed;
        r.bond = 0;
        emit Breached(account, msg.sender, x.valueMicros, x.timeMs, reward);
        emit Ended(account, State.Failed);
        _push(msg.sender, reward);
        _push(beneficiary, bond - reward);
    }

    /// The trader claims a pass with a reading at or above the target.
    function claimPass(Attestation calldata a) external {
        Run storage r = _run(msg.sender, State.Active);
        AccountProof.Reading memory x = a.verify(spec(), msg.sender);
        if (x.timeMs < r.startMs + uint64(minDuration) * 1000) revert TooEarly();
        if (x.timeMs > r.startMs + uint64(maxDuration) * 1000) revert OutOfWindow();
        if (x.valueMicros < targetOf(r.startValue)) revert BelowTarget();
        r.state = State.Passing;
        r.passMs = x.timeMs;
        r.passClaimedAt = uint64(block.timestamp);
        emit PassClaimed(msg.sender, x.valueMicros, x.timeMs);
    }

    /// Anyone, after the dispute window: the pass is final and the bond goes back.
    function finalize(address account) external nonReentrant {
        Run storage r = _run(account, State.Passing);
        if (block.timestamp < r.passClaimedAt + disputeWindow) revert TooEarly();
        _close(account, r, State.Passed);
        emit Passed(account);
    }

    /// Anyone, once the challenge ran out without a claimed pass: the bond goes back.
    /// Not reaching the target is not a loss; only a proven breach takes the bond. The same
    /// dispute window applies, so a loss proven near the end can still be submitted.
    function expire(address account) external nonReentrant {
        Run storage r = _run(account, State.Active);
        if (block.timestamp * 1000 <= r.startMs + (uint256(maxDuration) + disputeWindow) * 1000) revert TooEarly();
        _close(account, r, State.Expired);
    }

    /// The trader, if the start was never proven in time: the bond goes back.
    function cancel() external nonReentrant {
        Run storage r = _run(msg.sender, State.Opened);
        if (block.timestamp <= r.openedAt + startWindow) revert TooEarly();
        _close(msg.sender, r, State.Cancelled);
    }

    function _close(address account, Run storage r, State to) private {
        uint256 bond = r.bond;
        r.state = to;
        r.bond = 0;
        emit Ended(account, to);
        _push(account, bond);
    }

    function _run(address account, State want) private view returns (Run storage r) {
        r = runs[account];
        if (r.state != want) revert WrongState(r.state);
    }

    function _pull(address from, uint256 amount) private {
        _call(abi.encodeCall(IERC20.transferFrom, (from, address(this), amount)));
    }

    function _push(address to, uint256 amount) private {
        if (amount != 0) _call(abi.encodeCall(IERC20.transfer, (to, amount)));
    }

    /// Accepts tokens that return true or nothing (as BSC-USD and USDT do).
    function _call(bytes memory data) private {
        (bool ok, bytes memory ret) = address(token).call(data);
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool))) || address(token).code.length == 0) {
            revert TransferFailed();
        }
    }
}
