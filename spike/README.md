# spike: can Primus zkTLS prove a Binance daily snapshot?

Answers the open questions in `../docs/data-source.md`. Nothing here goes on-chain.

1. Create a **read-only** Binance API key, IP-restricted to this machine.
2. `cp .env.example .env` and fill it in yourself. Never share `.env` or commit it.
3. `npm install`
4. `npm run peek`: calls Binance directly (no zkTLS) and shows the response shape.
5. `npm run prove`: one zkTLS attestation of the hashed uid and that day's snapshot.
   It uses `mpctls` with no proxy. Whether Binance then sees this machine's IP is part of
   the test. If it is refused, stop; do not widen the key's permissions to get past it.
6. Delete the API key when you are done.

`npm test` runs offline, with no keys. `npm install` builds a native addon on Apple Silicon
(`node-gyp rebuild`). The signed request, including the key id, is sent to Primus; the secret
is not. Treat the attestation in `out/` as private.
