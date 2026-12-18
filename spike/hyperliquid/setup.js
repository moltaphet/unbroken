// Asks for the three values and writes .env (mode 600). The secret is not echoed, sent or logged.
// Takes an optional output path so it can be tested without touching the real .env.
import { writeFileSync, renameSync } from "node:fs";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const { ethers } = createRequire(import.meta.url)("ethers");
if (!process.stdin.isTTY) { console.error("Run this in a terminal."); process.exit(1); }

let hidden = false;
const out = new Writable({ write(c, e, cb) { if (!hidden) process.stdout.write(c, e); cb(); } });
const rl = createInterface({ input: process.stdin, output: out, terminal: true, historySize: 0 });
rl.on("SIGINT", () => { console.log("\nCancelled, nothing written."); process.exit(1); });
async function ask(label, ok, hint, secret) {
  for (;;) {
    // readline clears the line before its prompt, so a visible prompt must be its own.
    if (secret) process.stdout.write(`${label} (hidden while typing): `);
    hidden = !!secret;
    const v = (await new Promise((r) => rl.question(secret ? "" : `${label}: `, r))).trim();
    hidden = false;
    if (secret) process.stdout.write("\n");
    if (ok(v)) return v;
    console.log(`  ${hint}`);
  }
}
const addr = (v) => /^0x[0-9a-fA-F]{40}$/.test(v) && !/^0x0{40}$/.test(v);
const id = await ask("Primus App ID", addr, "Expected 0x and 40 hex characters.");
const recipient = await ask("Your wallet ADDRESS (public)", addr, "Expected 0x and 40 hex characters. Not a private key.");
const keyAddress = (v) => { try { return ethers.utils.computeAddress(v.startsWith("0x") ? v : `0x${v}`).toLowerCase(); } catch { return null; } };
const secret = await ask("Primus App Secret", (v) => /^(0x)?[0-9a-fA-F]{64}$/.test(v) && keyAddress(v) && keyAddress(v) !== recipient.toLowerCase(),
  "Rejected: not 64 hex characters, or it is the private key of your own wallet. Use the App Secret from Primus.", true);
rl.close();
const file = process.argv[2] ?? fileURLToPath(new URL("./.env", import.meta.url));
writeFileSync(`${file}.tmp`, `PRIMUS_APP_ID=${id}\nPRIMUS_APP_SECRET=${secret}\nRECIPIENT=${recipient}\nACCOUNT=0xdfc24b077bc1425ad1dea75bcb6f8158e10df303\n`, { mode: 0o600 });
renameSync(`${file}.tmp`, file);
console.log("Saved. Nothing was sent anywhere.");
