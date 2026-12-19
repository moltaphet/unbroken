// One real Primus attestation of an account's MODE (userAbstraction): "default", "unifiedAccount", ...
// The answer is a bare JSON string, so the open question is whether Primus can reveal the root "$".
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { assertProduction, assertNodes } from "./guard.js";
import { URL_ } from "./account.js";
assertProduction(createRequire(import.meta.url)("@primuslabs/zktls-core-sdk/dist/config/env.js"));
await import("dotenv/config");
const { default: primus } = await import("@primuslabs/zktls-core-sdk");
const { PRIMUS_APP_ID, PRIMUS_APP_SECRET, RECIPIENT } = process.env;
const user = (process.argv[2] ?? "0x7178cc2d79160d524858c843e350ed8207de0854").toLowerCase();
const path = process.argv[3] ?? "$";
const z = new primus.PrimusCoreTLS();
await z.init(PRIMUS_APP_ID, PRIMUS_APP_SECRET, "wasm");
assertNodes(z.algoUrls);
const req = { url: URL_, method: "POST", header: { "Content-Type": "application/json" }, body: `{"type":"userAbstraction","user":"${user}"}` };
const r = z.generateRequestParams(req, [{ keyName: "mode", parseType: process.argv[4] ?? "json", parsePath: path }], { userAddress: RECIPIENT });
r.setAttMode({ algorithmType: "proxytls" });
const att = await z.startAttestation(r);
mkdirSync("out", { recursive: true }); writeFileSync("out/mode.json", JSON.stringify(att, null, 2));
for (const k of ["request", "reponseResolve", "attConditions", "data", "timestamp", "additionParams", "attestors"]) console.log(k.padEnd(14), JSON.stringify(att[k]));
