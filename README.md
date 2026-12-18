# Unbroken

**Every loss visible. Capital bonded.**

Unbroken is a design for an on-chain prop firm. A trader's public Hyperliquid account is read with
Primus zkTLS, anyone can prove a loss, and the trader's own bond takes the first loss.

## Layout

| path | contents |
|---|---|
| `docs/plan.html` | the design plan: flow, defences against cherry-picking, contracts, economics, MVP, open questions |
| `docs/data-source.md` | the abandoned Binance source, and why |
| `docs/evidence/` | scripts behind the numbers in the plan |
| `spike/hyperliquid/` | the Primus attestation test for the current design |
| `spike/` | test for the abandoned Binance source |
| `contracts/` | Solidity contracts: `AccountProof`, `Challenge`, `BondedVault` (Foundry) |
| `app/` | web app: live Hyperliquid chart and a working demo of all three roles on a local chain |

## Status

Version 2 design (`docs/plan.html`). `AccountProof`, `Challenge` and `BondedVault` are written and tested (62 Foundry tests),
not audited and not deployed. No real Primus attestation of the Hyperliquid request has been made yet;
until it has, the exact signed text the contracts expect is unconfirmed.

## License

MIT
