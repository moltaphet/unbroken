// Copies the ABIs the app needs from the Foundry build into src/abi.json.
import { readFileSync, writeFileSync } from "node:fs";
const names = ["Challenge", "BondedVault", "DemoToken", "DemoVenue"];
const out = {};
const code = {};
for (const n of names) {
  const dir = n.startsWith("Demo") ? `demo/${n}` : n;
  const file = new URL(`../../contracts/out/${n}.sol/${n}.json`, import.meta.url);
  try { const j = JSON.parse(readFileSync(file, "utf8")); out[n] = j.abi; code[n] = j.bytecode.object; }
  catch {
    // Hosts without Foundry (Vercel) build from the committed src/abi.json.
    try { readFileSync(new URL("../src/abi.json", import.meta.url)); console.log(`no contracts/out for ${dir}; keeping the committed abi.json`); process.exit(0); }
    catch { throw new Error(`missing ${dir}: run "forge build" in contracts/ first`); }
  }
}
writeFileSync(new URL("../src/abi.json", import.meta.url), JSON.stringify(out));
// Only the local /deploy page uses bytecode; it is rebuilt from contracts/out and not committed.
writeFileSync(new URL("../src/bytecode.json", import.meta.url), JSON.stringify(code));
console.log("abi.json written:", names.join(", "));
