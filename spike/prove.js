// Step 2: proves the uid (hashed) and one day's futures snapshot in a single Primus zkTLS
// attestation, bound to WALLET. Writes the attestation to out/ and prints what it contains.
// Set ATT_MODE=mpctls to try MPC mode if proxy mode is rejected by Binance.
import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import { PrimusCoreTLS } from "@primuslabs/zktls-core-sdk";
import { accountRequest, snapshotRequest, dayWindow, keysFromEnv } from "./binance.js";

const { PRIMUS_APP_ID, PRIMUS_APP_SECRET, WALLET, DAY, ATT_MODE = "proxytls" } = process.env;
if (!PRIMUS_APP_ID || !PRIMUS_APP_SECRET) throw new Error("Set PRIMUS_APP_ID and PRIMUS_APP_SECRET in spike/.env");
if (!/^0x[0-9a-fA-F]{40}$/.test(WALLET ?? "")) throw new Error("Set WALLET in spike/.env to a 0x address");

const keys = keysFromEnv(process.env);
const window = dayWindow(DAY);

const zkTLS = new PrimusCoreTLS();
console.log("init", await zkTLS.init(PRIMUS_APP_ID, PRIMUS_APP_SECRET));

const snapshot = "$.snapshotVos[0]";
const req = zkTLS.generateRequestParams(
  [accountRequest(keys), snapshotRequest(keys, window)],
  [
    [{ keyName: "uidHash", parseType: "json", parsePath: "$.uid", op: "SHA256" }],
    [
      { keyName: "updateTime", parseType: "json", parsePath: `${snapshot}.updateTime` },
      { keyName: "asset", parseType: "json", parsePath: `${snapshot}.data.assets[0].asset` },
      { keyName: "marginBalance", parseType: "json", parsePath: `${snapshot}.data.assets[0].marginBalance` },
    ],
  ],
  { userAddress: WALLET }
);
req.setAttMode(ATT_MODE === "mpctls" ? { algorithmType: "mpctls" } : { algorithmType: "proxytls" });
if (ATT_MODE === "mpctls") req.setNoProxy(true);

console.log(`attesting ${window.day} in ${ATT_MODE} mode…`);
const t0 = Date.now();
const attestation = await zkTLS.startAttestation(req);
const seconds = ((Date.now() - t0) / 1000).toFixed(1);

const ok = zkTLS.verifyAttestation(attestation);
mkdirSync("out", { recursive: true });
const file = `out/attestation-${window.day}-${ATT_MODE}.json`;
writeFileSync(file, JSON.stringify(attestation, null, 2));

console.log(`\nattestor signature valid  ${ok}`);
console.log(`took                      ${seconds} s`);
console.log(`recipient                 ${attestation.recipient}`);
console.log(`timestamp                 ${new Date(Number(attestation.timestamp)).toISOString()}`);
console.log(`data                      ${attestation.data}`);
console.log(`attConditions             ${attestation.attConditions}`);
console.log(`request.url               ${String(attestation.request?.url).split("?")[0]} (query omitted here)`);
const header = JSON.stringify(attestation.request?.header ?? "");
console.log(`request.header            ${header.includes(keys.apiKey) ? "CONTAINS the API key id" : `does not contain the API key id (${header.length} chars)`}`);
console.log(`additionParams has key id ${String(attestation.additionParams).includes(keys.apiKey)}`);
console.log(`\nsaved ${file}. It contains your API key id: do not share it.`);
