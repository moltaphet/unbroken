# Unbroken app

A React page with two parts:

- **Live chart.** Any Hyperliquid account's history from the public API, shown between a 10% loss line
  and a 10% target. It opens on Hyperliquid's HLP vault.
- **Local demo.** The real contracts on a local anvil chain, used from three roles: Trade (challenge,
  pass, funding), Back (deposit into the vault) and Watch (prove a loss, stop a funded run). A demo key
  signs in place of Primus, and the account value is set with a slider.

## Run

You need Foundry and Node.

```bash
anvil
```

```bash
cd contracts && forge build && forge script script/Demo.s.sol --rpc-url http://127.0.0.1:8545 --broadcast
```

```bash
cd app && npm install && npm run abi && npm run dev
```

Then open http://localhost:5173. The deploy script writes `app/public/deployment.json`; run it again
after restarting anvil.

## Not real

Test dollars, anvil's public test keys, and a demo attestor. Nothing here touches a live chain or Primus.
