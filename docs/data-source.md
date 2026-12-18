> **Superseded on 2026-11-30.** Binance was dropped because of the two problems below. The current
> design is `plan.html`; `spike/` still tests the old Binance source.

# Data source: what is proven, and how

Status: **not proven to work. Two design problems are unsolved** (below). Nothing has been run
against Binance or Primus. Facts marked [B] are from Binance's docs, [S] from the Primus core
SDK source (types at 0.3.8, code at `main`), read on 2026-11-30.

## What the spike asks for

| request | fields |
|---|---|
| `GET /api/v3/account` | `uid`, hashed. The response carries it [B] |
| `GET /sapi/v1/accountSnapshot?type=FUTURES` | `updateTime`, `asset`, `walletBalance` for USDT |

- The snapshot's `limit` is 7 to 30, and only the last month is served [B]. The day is chosen
  with `startTime`/`endTime`. Each call costs IP weight 2400 [B].
- The docs show no FUTURES example, so array order is not assumed: the USDT index is looked up.
- `op` on a response resolve is ignored; hashing needs an `attConditions` entry whose `field`
  is the keyName [S]. `prove.js` refuses to save anything containing the raw uid.

## Unsolved problem 1: the snapshot is not equity

`marginBalance` is documented as "Not real-time data, can ignore", and a position's
`unRealizedProfit` as only the value when the position was opened [B]. That leaves
`walletBalance`, which excludes open profit and loss. A trader could keep a losing position
open and never show the loss, so the drawdown rules cannot be enforced from this endpoint.

`GET /fapi/v3/account` has current unrealized profit [B] but no history, so the trader would
choose the moment. Options: require flat positions at the snapshot and prove it; or require
proofs at times the contract picks, which means being online.

## Unsolved problem 2: binding the balance to the uid

The snapshot has no uid, and none of the endpoints read has both a uid and a futures balance
[B]. Two requests in one attestation do **not** prove one account: each can be signed with a
different account's key. That would let a trader register one account and prove another.

Comparing the key id in both attested requests would close it only if the attestation really
carries the headers. The SDK hashes `request.header` into the signature [S], but Primus's
example attestation shows it as an empty string, so this is unknown until the spike runs.

## Other open questions

1. Which IP Binance sees. In proxy mode the attestor forwards the TLS traffic, so an
   IP-restricted key is expected to fail. `noProxy` only applies to `mpctls` [S].
2. Who sees the request. The app-signed request includes headers and the full URL [S].
   The API secret is not in it.
3. Does Primus's hash match the one the contract would compute?
4. `init` needs the Primus `appSecret` to sign. Traders must not have it; a real product
   needs a signing backend, which would then see the key id.
5. Deposits and withdrawals; sub-accounts.
