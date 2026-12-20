# Unbroken contracts

Foundry project. Solidity 0.8.30, EVM `shanghai` (BNB Chain).

```bash
forge install foundry-rs/forge-std@v1.18.0 --no-git   # lib/ is not committed
forge test
```

| file | what it does |
|---|---|
| `src/AccountProof.sol` | Recomputes Primus's attestation hash, checks the attestor's signature, pins every signed field, and parses `accountValue` and `time` from `data`. |
| `src/Challenge.sol` | One challenge per account: bond, start, loss proven by anyone (paid from the bond), pass with a 48 h dispute window, expiry, cancel. |
| `src/BondedVault.sol` | LP capital for traders who passed. The trader's bond takes the first loss; profit split 70 / 25 / 5. The constructor refuses a bond below `(1 − vault share) × (loss + gap)`. |
| `src/IVenue.sol` | Where funded capital is traded. **Trusted**: it holds the capital and reports equity. |
| `test/AccountProof.t.sol` | Includes a **real** Primus signature (public BSC testnet tx `0x661c…d4d8`) that our hash must recover to the production attestor `0x5Ed3…c14d`. |
| `test/BondedVault.t.sol` | Loss ordering, profit split, LP pricing during a loss, and the plan's property: a trader with no skill costs the vault nothing on average (fuzzed over loss, gap, vault share and target). |
| `test/RealHyperliquid.t.sol` | A **real** Primus attestation of the Hyperliquid request (HLP, 19 Dec 2026) passes `verify`, and fails for another account or an edited value. |
| `test/Challenge.t.sol` | The flow and the attacks: copied proofs, other accounts, proofs from before the start or after the pass, late loss proofs. |

## BNB Smart Chain testnet

`script/Testnet.s.sol` deploys tUSD, `Challenge` (real Primus attestor, 15-minute minimum and dispute
window), the demo venue and `BondedVault`. The wallet that runs it becomes treasury, curator and venue
operator. Its key goes into forge's own hidden prompt:

```bash
forge script script/Testnet.s.sol --rpc-url https://bsc-testnet.nodereal.io/v1/e9a36765eb8a40b9bd12e680a1fd2bc5 --broadcast --interactives 1
```

## Not proven yet

- **The proven value is the perp account only.** `clearinghouseState.marginSummary.accountValue`
  leaves out spot balances and vault holdings. For HLP it is $3.19M while its total is $135.5M.
  Hyperliquid's `portfolio` gives both (`month` and `perpMonth`); anything shown next to a proof
  must use the perp series.
- **Default mode is a rule the contract cannot check.** In Hyperliquid's unified and portfolio
  margin modes the collateral sits in spot USDC, so the perp value can fall to zero while the money is
  still there; most active traders checked on 19 Dec 2026 hit zero at least once in a month, and a
  watcher could prove that moment as a loss. Primus cannot attest the mode: `userAbstraction` answers
  with a bare JSON string and the Primus parser fails on it (two real tries, `spike/hyperliquid/mode.js`).
  So the app checks the mode from the public API before a challenge opens, and again at the moment of
  opening. Across 30 unified accounts the perp value was never above total equity, so the rule protects
  the trader; breaking it cannot fake a pass or cost backers.
- **Deposits are not detected.** A deposit during the challenge could fake reaching the target,
  so a pass from this contract must not release capital until deposit proofs exist.
- A drawdown nobody proves at the moment it happens is not seen.
- **Capital custody is not trustless.** Money on BNB Chain cannot be forced into a Hyperliquid
  account and back, so the vault trusts its venue. Only a demo venue (no real money) is planned.
  On HyperEVM a contract could control the account itself.
- Until Challenge can see deposits, each funding also needs a curator's approval.
- The no-skill property is before trading costs; with 1% gap and 1% costs the plan's numbers
  show the vault losing about 0.17% on average.
- Not audited. Deployed on BSC testnet only, with test dollars.
