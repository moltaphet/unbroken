# Unbroken

**Every day proven. Capital earned.**

Unbroken is an on-chain prop firm. A trader proves their skill by trading on their
own Binance account, and every day of the challenge is proven with Primus zkTLS.
A trader who passes gets real capital from an on-chain vault, which they trade
under risk limits that the contracts enforce.

## Rules

1. **Commit first.** The account is registered before the challenge starts. Only
   days after registration count.
2. **Every day.** Every day of the challenge has to be proven from Binance's own
   daily snapshot. A missing day fails the challenge.
3. **One account, one wallet.** A nullifier built from the hashed Binance uid binds
   each account to one wallet. The raw uid never goes on-chain.
4. **Capital follows proof.** Passing unlocks capital from the vault, held in an
   on-chain risk account that halts trading at the loss limit.

## Layout

| path | contents |
|---|---|
| `docs/plan.html` | the design plan: flow, defences against cherry-picking, contracts, economics, MVP, open questions |
| `docs/data-source.md` | which Binance data is proven, and how |
| `contracts/` | Solidity contracts (to come) |
| `app/` | web app (to come) |

## Status

This is the design stage. The first open question is the data source: whether
Primus zkTLS can prove Binance's daily account snapshot. See `docs/data-source.md`.

## License

MIT
