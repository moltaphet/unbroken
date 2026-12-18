// Copies the ABIs the app needs from the Foundry build into src/abi.json.
import { readFileSync, writeFileSync } from "node:fs";
const names = ["Challenge", "BondedVault", "DemoToken", "DemoVenue"];
const out = {};
for (const n of names) {
  const dir = n.startsWith("Demo") ? `demo/${n}` : n;
  const file = new URL(`../../contracts/out/${n}.sol/${n}.json`, import.meta.url);
  try { out[n] = JSON.parse(readFileSync(file, "utf8")).abi; }
  catch { throw new Error(`missing ${dir}: run "forge build" in contracts/ first`); }
}
writeFileSync(new URL("../src/abi.json", import.meta.url), JSON.stringify(out));
console.log("abi.json written:", names.join(", "));
