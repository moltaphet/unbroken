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
| `app/` | web app: live Hyperliquid chart and all three roles, on a local chain or BSC testnet |
| `docs/submission/` | the submission PDF's source |

## Status

Live on BNB Smart Chain testnet with test dollars: **https://unbroken-sigma.vercel.app**
(Challenge `0xae63302419d2bc07D251055637e4DAf1F2Ebe783`, addresses in `app/src/deployments/97.json`).
Proofs are real Primus attestations from the production attestor, made by the app's server function.
65 Foundry tests; not audited. What is not proven yet is listed in `contracts/README.md`.

Submission: `docs/Unbroken-Primus-Builder-Submission.pdf` (source `docs/submission/`, render with
`node docs/submission/render.mjs`).

## License

MIT
