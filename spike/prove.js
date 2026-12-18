// Step 2: one Primus attestation of the hashed uid and one day's USDT futures wallet balance.
// Default is mpctls with no proxy, for use with an IP-restricted key. ATT_MODE=proxytls routes
// the TLS traffic through the attestor, so expect an IP-restricted key to be refused.
import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import { PrimusCoreTLS } from "@primuslabs/zktls-core-sdk";
import { accountRequest, snapshotRequest, dayWindow, keysFromEnv, call, pickSnapshot } from "./binance.js";
import { proofSpec, assertUidHidden, leaks } from "./proof.js";

const { PRIMUS_APP_ID, PRIMUS_APP_SECRET, WALLET, DAY, ATT_MODE = "mpctls" } = process.env;
if (!PRIMUS_APP_ID || !PRIMUS_APP_SECRET) throw new Error("Set PRIMUS_APP_ID and PRIMUS_APP_SECRET in spike/.env");
if (!/^0x[0-9a-fA-F]{40}$/.test(WALLET ?? "") || /^0x0{40}$/.test(WALLET)) throw new Error("Set WALLET in spike/.env to your address");
if (!["mpctls", "proxytls"].includes(ATT_MODE)) throw new Error("ATT_MODE must be mpctls or proxytls");

const keys = keysFromEnv(process.env);
const window = dayWindow(DAY);
const { uid } = await call(accountRequest(keys));
if (uid === undefined) throw new Error("/api/v3/account returned no uid");
const { usdtIndex } = pickSnapshot(await call(snapshotRequest(keys, window)), window);

const zkTLS = new PrimusCoreTLS();
await zkTLS.init(PRIMUS_APP_ID, PRIMUS_APP_SECRET);
const { responseResolves, attConditions } = proofSpec(usdtIndex);
// Sign the Binance requests last: they are only valid for recvWindow (60 s).
const req = zkTLS.generateRequestParams([accountRequest(keys), snapshotRequest(keys, window)], responseResolves, { userAddress: WALLET });
req.setAttMode({ algorithmType: ATT_MODE });
req.setAttConditions(attConditions);
if (ATT_MODE === "mpctls") req.setNoProxy(true);

console.log(`attesting ${window.day} in ${ATT_MODE} mode`);
const t0 = Date.now();
const attestation = await zkTLS.startAttestation(req);
const seconds = ((Date.now() - t0) / 1000).toFixed(1);
assertUidHidden(attestation, uid);
if (leaks(attestation, keys.apiSecret)) throw new Error("the attestation contains the API secret; not saved");
if (!zkTLS.verifyAttestation(attestation)) throw new Error("attestor signature did not verify; not saved");

mkdirSync("out", { recursive: true, mode: 0o700 });
const file = `out/attestation-${window.day}-${ATT_MODE}.json`;
writeFileSync(file, JSON.stringify(attestation, null, 2), { mode: 0o600 });
console.log("took              ", seconds, "s");
console.log("recipient matches ", String(attestation.recipient).toLowerCase() === WALLET.toLowerCase());
console.log("data              ", attestation.data);
console.log("key id in request 1", leaks(attestation.request, keys.apiKey));
console.log("key id in request 2", leaks(attestation.additionParams ?? "", keys.apiKey));
console.log("If either is false, nothing here shows both requests used the same account.");
console.log(`saved ${file}; treat it as private`);
