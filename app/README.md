# Unbroken app

A React page with two parts:

- **Live chart.** Any Hyperliquid account's perp value from the public API, between a 10% loss line
  and a 10% target, with warnings when a proof would not see the whole account.
- **The desk.** The contracts used from three roles: Trade (challenge, pass, funding), Back (deposit
  into the vault) and Watch (prove a loss, stop a funded run).

The desk runs in one of two modes, chosen at build time.

| | local (`npm run dev`) | testnet (`npm run build:live`) |
|---|---|---|
| chain | anvil on your machine | BNB Smart Chain testnet |
| wallets | anvil's public test keys | the visitor's browser wallet |
| account value | a slider | the real Hyperliquid account, read every 10 s |
| proofs | a demo key in place of Primus | real Primus attestations from `api/prove.js` |
| time | skip buttons | real time (15 minutes to a pass on testnet) |

Money is test dollars (tUSD, public mint) in both modes.

## Local

```bash
anvil
```

```bash
cd contracts && forge build && forge script script/Demo.s.sol --rpc-url http://127.0.0.1:8545 --broadcast
```

```bash
cd app && npm install && npm run dev
```

## Testnet

1. Deploy, either way writes `src/deployments/97.json`, which the testnet build reads; commit it.
   - From a browser wallet: `npm run dev`, open `/deploy.html`, approve five transactions. No key is
     typed; progress is kept, so a cancelled step resumes. This page is local only.
   - From forge: `contracts/script/Testnet.s.sol` (see `contracts/README.md`).

   The live deployment is in `src/deployments/97.json` (Challenge `0xae63…e783`).
2. Host on Vercel with **root directory** `app`. `vercel.json` sets the build. Add two environment
   variables, `PRIMUS_APP_ID` and `PRIMUS_APP_SECRET`, from your Primus backend project. The secret is
   only read by `api/prove.js` and never reaches the browser.

`api/prove.js` refuses to run unless every Primus endpoint and the attestor are production, checks the
proof it gets back, and allows one proof per visitor every 20 seconds.
