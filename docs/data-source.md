# Data source: what is proven, and how

Status: **design, not yet tested.** `spike/` is the test that answers the open questions below.

## What a daily proof has to show

For each day *d* of a challenge, the contract needs:

| fact | why |
|---|---|
| the Binance account (uid) | binds the proof to the registered account (nullifier) |
| equity of that account at Binance's daily snapshot for day *d* | the number the challenge rules run on |
| the snapshot time | proves which day it is; set by Binance, not the trader |
| the wallet that submits it | stops a proof being copied from the mempool |

## Where the numbers come from

Binance's REST API, called with the trader's own **read-only** API key:

| request | used for | fields read |
|---|---|---|
| `GET https://api.binance.com/api/v3/account` | the account's uid | `$.uid` |
| `GET https://api.binance.com/sapi/v1/accountSnapshot?type=FUTURES&startTime=…&endTime=…&limit=1` | the futures snapshot for one day | `$.snapshotVos[0].updateTime`, `$.snapshotVos[0].data.assets[0].asset`, `$.snapshotVos[0].data.assets[0].marginBalance` |

Both are signed with HMAC-SHA256 (`X-MBX-APIKEY` header plus a `signature` query
parameter). Both requests go into **one** attestation, so the uid and the snapshot
are proven to come from the same key, and so from the same account.

The snapshot is taken by Binance once a day at a fixed time and kept for about a
month. The trader therefore does not need to be online every day: one session can
prove the last seven days, one attestation per day.

## How it is proven

Primus zkTLS **core SDK** (`@primuslabs/zktls-core-sdk`, Node.js ≥ 18, no browser
extension). It attests any HTTPS request, with custom headers, and multiple requests
in one attestation:

```js
const { PrimusCoreTLS } = require("@primuslabs/zktls-core-sdk");
const zkTLS = new PrimusCoreTLS();
await zkTLS.init(appId, appSecret);
const req = zkTLS.generateRequestParams([uidRequest, snapshotRequest],
  [[{ keyName: "uid", parsePath: "$.uid" }], [/* snapshot fields */]],
  { userAddress: wallet });
req.setAttMode({ algorithmType: "proxytls" });
const attestation = await zkTLS.startAttestation(req);
zkTLS.verifyAttestation(attestation); // attestor signature only
```

The uid is revealed as `SHA256` only, so the raw uid never reaches the chain.

## Known exposure: the API key id

The attestation's `request` field carries the request headers, and the attestation
goes on-chain. That means the **API key id** (`X-MBX-APIKEY`) becomes public. The
secret never leaves the trader's machine, and the signature in the URL is valid for
one request only. To keep this safe:

- the key is **read-only** (no trading, no withdrawals);
- the key is **IP-restricted** to the trader's machine;
- the app tells the trader to delete the key when the challenge ends.

To confirm with Primus: whether headers can be left out of the signed attestation,
or replaced with a hash.

## Open questions (answered by `spike/`)

1. Does Binance accept the request when it goes through the Primus attestor (proxy
   mode), or does the IP restriction / `recvWindow` reject it? If proxy mode fails,
   does `mpctls` with `noProxy: true` work?
2. Does `/api/v3/account` return `uid` for this account?
3. What does the futures snapshot look like for this account: which assets, and is
   `assets[0]` always USDT? If not, the contract has to check `asset` and the parse
   path has to be fixed per account.
4. How long does one attestation take, and can seven run back to back?
5. Exactly which header fields appear in the attestation.

## Not covered yet

- Sub-accounts: one person can own several uids. Open.
- Deposits during a challenge: equity alone cannot tell a deposit from a profit.
  Next step is to add `/sapi/v1/asset/transfer` or `/fapi/v1/income` to the
  same attestation.
