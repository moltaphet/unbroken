# spike: can Primus zkTLS prove a Binance daily snapshot?

Answers the open questions in `../docs/data-source.md`. Nothing here goes on-chain.

1. Create a **read-only** Binance API key, IP-restricted to this machine.
2. `cp .env.example .env` and fill it in yourself. Never share `.env` or commit it.
3. `npm install`
4. `npm run peek`: calls Binance directly (no zkTLS) and shows the response shape.
5. `npm run prove`: one zkTLS attestation of the hashed uid and that day's snapshot.
   If Binance rejects proxy mode, run `ATT_MODE=mpctls npm run prove`.
6. Delete the API key when you are done.

The attestation in `out/` contains your API key id. Do not share it.
