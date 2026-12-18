// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Challenge, IERC20} from "./Challenge.sol";
import {IVenue} from "./IVenue.sol";

/// LP capital for traders who passed a Challenge, with the trader's bond taking the first loss.
///
/// A funded run ends when the allocation's equity reaches the loss limit or the target, when it
/// runs out of time (anyone can stop it then), or whenever the trader stops it. Then:
/// - loss: the bond pays first, LPs pay only what the bond does not cover;
/// - profit: trader `traderShareBps`, vault `vaultShareBps`, treasury the rest.
///
/// The constructor enforces the plan's rule bond >= (1 - vaultShare) * (loss + gap): with that,
/// a trader with no skill (fair bets until the limit or the target) costs the vault nothing on
/// average, before trading costs. See test_noSkillTraderCostsTheVaultNothingOnAverage.
///
/// Trust and gaps, stated plainly:
/// - The venue holds the capital and reports equity. It is trusted.
/// - Challenge does not yet detect deposits, so a pass alone could be faked. Until it can, each
///   funding also needs the curator's approval.
/// - Unrealized profit is not counted in the share price (losses are), so LPs who join while a
///   run is in profit share in it. The number of open runs is capped to bound the gas of pricing.
contract BondedVault {
    struct Config {
        IERC20 asset;
        Challenge challenge;
        IVenue venue;
        address treasury;
        address curator;
        uint16 lossBps; // run stops at allocation * (1 - loss)
        uint16 targetBps; // run can be stopped at allocation * (1 + target)
        uint16 gapBps; // allowance for prices jumping past the limit
        uint16 bondBps; // bond = allocation * bond
        uint16 traderShareBps;
        uint16 vaultShareBps;
        uint32 maxDuration; // seconds
        uint256 maxAllocation;
        uint8 maxActive;
    }

    struct Run {
        uint256 amount;
        uint256 bond;
        uint64 end;
    }

    error BadConfig();
    error NotPassed();
    error PassAlreadyUsed();
    error NotApproved();
    error TooLarge();
    error NotEnoughFree();
    error TooManyActive();
    error AlreadyFunded();
    error NotFunded();
    error CannotStopYet();
    error ZeroAmount();
    error NotCurator();
    error TransferFailed();

    event Deposited(address indexed lp, uint256 assets, uint256 shares);
    event Withdrawn(address indexed lp, uint256 assets, uint256 shares);
    event Approved(address indexed trader, bool ok);
    event Funded(address indexed trader, uint256 amount, uint256 bond);
    event Settled(address indexed trader, uint256 returned, uint256 toTrader, uint256 toTreasury, uint256 toVault);

    uint256 private constant BPS = 10_000;
    uint256 private constant OFFSET = 1e6; // virtual shares, against first-deposit rounding games

    IERC20 public immutable asset;
    Challenge public immutable challenge;
    IVenue public immutable venue;
    address public immutable treasury;
    address public immutable curator;
    uint16 public immutable lossBps;
    uint16 public immutable targetBps;
    uint16 public immutable bondBps;
    uint16 public immutable traderShareBps;
    uint16 public immutable vaultShareBps;
    uint32 public immutable maxDuration;
    uint256 public immutable maxAllocation;
    uint8 public immutable maxActive;

    /// LP assets held here and not allocated. Tokens sent directly to the vault are not counted.
    uint256 public free;
    uint256 public totalShares;
    mapping(address lp => uint256) public sharesOf;
    mapping(address trader => Run) public runs;
    mapping(address trader => bool) public approved;
    /// openedAt of the challenge run that last funded each trader: one funding per pass.
    mapping(address trader => uint64) public usedPass;
    address[] public active;
    bool private locked;

    modifier nonReentrant() {
        require(!locked);
        locked = true;
        _;
        locked = false;
    }

    constructor(Config memory c) {
        if (
            address(c.asset) == address(0) || address(c.challenge) == address(0) || address(c.venue) == address(0)
                || c.treasury == address(0) || c.curator == address(0) || address(c.challenge.token()) != address(c.asset)
                || c.lossBps == 0 || c.lossBps >= BPS || c.targetBps == 0
                || uint256(c.traderShareBps) + c.vaultShareBps > BPS || c.maxDuration == 0 || c.maxActive == 0
                || c.maxAllocation == 0
                // the plan's bond rule: bond >= (1 - V)(L + g)
                || uint256(c.bondBps) * BPS < (BPS - c.vaultShareBps) * (uint256(c.lossBps) + c.gapBps)
        ) revert BadConfig();
        asset = c.asset;
        challenge = c.challenge;
        venue = c.venue;
        treasury = c.treasury;
        curator = c.curator;
        lossBps = c.lossBps;
        targetBps = c.targetBps;
        bondBps = c.bondBps;
        traderShareBps = c.traderShareBps;
        vaultShareBps = c.vaultShareBps;
        maxDuration = c.maxDuration;
        maxAllocation = c.maxAllocation;
        maxActive = c.maxActive;
    }

    // ---- LPs -----------------------------------------------------------------------------

    /// Free assets plus, for each open run, what the vault would get back if it ended now:
    /// min(amount, equity + bond). Losses beyond the bond count; profits do not.
    function totalAssets() public view returns (uint256 total) {
        total = free;
        for (uint256 i; i < active.length; ++i) {
            Run storage r = runs[active[i]];
            uint256 cover = venue.equityOf(active[i]) + r.bond;
            total += cover < r.amount ? cover : r.amount;
        }
    }

    function deposit(uint256 assets) external nonReentrant returns (uint256 shares) {
        if (assets == 0) revert ZeroAmount();
        shares = assets * (totalShares + OFFSET) / (totalAssets() + 1);
        if (shares == 0) revert ZeroAmount();
        totalShares += shares;
        sharesOf[msg.sender] += shares;
        free += assets;
        emit Deposited(msg.sender, assets, shares);
        _pull(msg.sender, assets);
    }

    /// Only free assets can leave; an LP may have to wait for runs to end.
    function withdraw(uint256 shares) external nonReentrant returns (uint256 assets) {
        assets = shares * (totalAssets() + 1) / (totalShares + OFFSET);
        if (assets == 0) revert ZeroAmount();
        if (assets > free) revert NotEnoughFree();
        sharesOf[msg.sender] -= shares;
        totalShares -= shares;
        free -= assets;
        emit Withdrawn(msg.sender, assets, shares);
        _push(msg.sender, assets);
    }

    // ---- Traders -----------------------------------------------------------------------------

    /// Stopgap while Challenge cannot see deposits: a person confirms each pass.
    function approve(address trader, bool ok) external {
        if (msg.sender != curator) revert NotCurator();
        approved[trader] = ok;
        emit Approved(trader, ok);
    }

    function requiredBond(uint256 amount) public view returns (uint256) {
        return (amount * bondBps + BPS - 1) / BPS;
    }

    /// A trader whose latest challenge passed takes an allocation and posts the bond.
    function fund(uint256 amount) external nonReentrant {
        (Challenge.State s,, uint64 openedAt,,,,) = challenge.runs(msg.sender);
        if (s != Challenge.State.Passed) revert NotPassed();
        if (usedPass[msg.sender] == openedAt) revert PassAlreadyUsed();
        if (!approved[msg.sender]) revert NotApproved();
        if (runs[msg.sender].amount != 0) revert AlreadyFunded();
        if (amount == 0 || amount > maxAllocation) revert TooLarge();
        if (amount > free) revert NotEnoughFree();
        if (active.length >= maxActive) revert TooManyActive();

        uint256 bond = requiredBond(amount);
        usedPass[msg.sender] = openedAt;
        approved[msg.sender] = false;
        free -= amount;
        runs[msg.sender] = Run(amount, bond, uint64(block.timestamp) + maxDuration);
        active.push(msg.sender);
        emit Funded(msg.sender, amount, bond);

        _pull(msg.sender, bond);
        _push(address(venue), amount);
        venue.open(msg.sender, amount);
    }

    /// The trader at any time; anyone else once the run hit its limit or target or ran out of time.
    function stop(address trader) external nonReentrant {
        Run memory r = runs[trader];
        if (r.amount == 0) revert NotFunded();
        if (msg.sender != trader) {
            uint256 eq = venue.equityOf(trader);
            bool atLimit = eq * BPS <= r.amount * (BPS - lossBps);
            bool atTarget = eq * BPS >= r.amount * (BPS + targetBps);
            if (!atLimit && !atTarget && block.timestamp < r.end) revert CannotStopYet();
        }
        delete runs[trader];
        _removeActive(trader);

        uint256 before = asset.balanceOf(address(this));
        venue.close(trader);
        uint256 returned = asset.balanceOf(address(this)) - before;

        (uint256 toTrader, uint256 toTreasury, uint256 toVault) = settle(r.amount, r.bond, returned);
        free += toVault;
        emit Settled(trader, returned, toTrader, toTreasury, toVault);
        _push(trader, toTrader);
        _push(treasury, toTreasury);
    }

    /// How `returned` plus the bond is split. The three parts always add up to returned + bond.
    function settle(uint256 amount, uint256 bond, uint256 returned)
        public
        view
        returns (uint256 toTrader, uint256 toTreasury, uint256 toVault)
    {
        if (returned < amount) {
            uint256 loss = amount - returned;
            uint256 cover = loss < bond ? loss : bond;
            return (bond - cover, 0, returned + cover);
        }
        uint256 profit = returned - amount;
        uint256 traderPart = profit * traderShareBps / BPS;
        uint256 fee = profit * (BPS - traderShareBps - vaultShareBps) / BPS;
        return (bond + traderPart, fee, returned - traderPart - fee);
    }

    function activeCount() external view returns (uint256) {
        return active.length;
    }

    function _removeActive(address trader) private {
        uint256 n = active.length;
        for (uint256 i; i < n; ++i) {
            if (active[i] == trader) {
                active[i] = active[n - 1];
                active.pop();
                return;
            }
        }
    }

    function _pull(address from, uint256 amount) private {
        _call(abi.encodeCall(IERC20.transferFrom, (from, address(this), amount)));
    }

    function _push(address to, uint256 amount) private {
        if (amount != 0) _call(abi.encodeCall(IERC20.transfer, (to, amount)));
    }

    function _call(bytes memory data) private {
        (bool ok, bytes memory ret) = address(asset).call(data);
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool))) || address(asset).code.length == 0) {
            revert TransferFailed();
        }
    }
}
