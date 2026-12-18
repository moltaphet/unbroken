// One real Primus attestation of a PUBLIC Hyperliquid account. No exchange key involved.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { assertProduction, assertNodes } from "./guard.js";
import { request, resolves, check } from "./account.js";
// Order matters: the guard runs before .env is read and before any SDK code is loaded.
assertProduction(createRequire(import.meta.url)("@primuslabs/zktls-core-sdk/dist/config/env.js"));
await import("dotenv/config");
const { default: primus } = await import("@primuslabs/zktls-core-sdk");
const { PRIMUS_APP_ID, PRIMUS_APP_SECRET, RECIPIENT, ACCOUNT } = process.env;
if (!PRIMUS_APP_ID || !PRIMUS_APP_SECRET || !RECIPIENT || !ACCOUNT) throw new Error("fill in spike/hyperliquid/.env");
const z = new primus.PrimusCoreTLS();
await z.init(PRIMUS_APP_ID, PRIMUS_APP_SECRET, "wasm");
assertNodes(z.algoUrls); // init() may have swapped the URLs; nothing has been signed yet
const r = z.generateRequestParams(request(ACCOUNT), resolves, { userAddress: RECIPIENT });
r.setAttMode({ algorithmType: "proxytls" });
const t = Date.now(), att = await z.startAttestation(r);
mkdirSync("out", { recursive: true }); writeFileSync("out/attestation.json", JSON.stringify(att, null, 2));
console.log("seconds ", (Date.now() - t) / 1000);
console.log("request ", JSON.stringify(att.request)); console.log("resolve ", JSON.stringify(att.reponseResolve));
console.log("conds   ", att.attConditions); console.log("data    ", att.data); console.log("params  ", JSON.stringify(att.additionParams)); console.log("attestor", JSON.stringify(att.attestors));
try { console.log("GO  ", check(att, { user: ACCOUNT, recipient: RECIPIENT })); }
catch (e) { console.log("STOP: check failed on:", e.message); process.exitCode = 2; }
