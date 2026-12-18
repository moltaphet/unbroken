import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { assertProduction, assertNodes } from "./guard.js";
const good = { PRIMUS_PROXY_URL: "wss://api2.padolabs.org/algorithm-proxy", PRIMUS_MPC_URL: "wss://api2.padolabs.org/algorithm", PROXY_URL: "wss://api2.padolabs.org/algoproxy",
  BASE_SERVICE_URL: "https://api.padolabs.org", BASEAPI: "https://api.padolabs.org", PADO_ADDRESS: "0x5Ed3176045F68617B0958a61ac1868875C98C14d" };
test("accepts production", () => assertProduction(good));
for (const k of Object.keys(good)) test(`rejects a wrong or missing ${k}`, () => {
  for (const v of ["https://api-dev.padolabs.org/x", "https://api2.padolabs.org.evil.example", undefined]) assert.throws(() => assertProduction({ ...good, [k]: v }));
});
test("rejects plaintext schemes", () => {
  for (const [k, v] of [["PRIMUS_PROXY_URL", "ws://api2.padolabs.org/algorithm-proxy"], ["BASEAPI", "http://api.padolabs.org"]]) assert.throws(() => assertProduction({ ...good, [k]: v }));
});
const nodes = { primusProxyUrl: "wss://api2.padolabs.org/algorithm-proxy", primusMpcUrl: "wss://api2.padolabs.org/algorithm", proxyUrl: "wss://api2.padolabs.org/algoproxy" };
test("accepts production nodes", () => assertNodes(nodes));
for (const k of Object.keys(nodes)) test(`rejects a fetched node with a wrong ${k}`, () => {
  for (const v of ["wss://evil.example/algoproxy", "wss://api2.padolabs.org:444/x", "ws://api2.padolabs.org/x", "wss://u@evil.example", undefined]) assert.throws(() => assertNodes({ ...nodes, [k]: v }));
});
test("rejects a missing node list", () => assert.throws(() => assertNodes(undefined)));
test("prove.js checks nodes between init and signing", () => {
  const s = readFileSync(new URL("./prove.js", import.meta.url), "utf8"), at = ["await z.init(", "assertNodes(z.algoUrls)", "z.startAttestation("].map((x) => s.indexOf(x));
  assert.ok(at[0] > 0 && at[0] < at[1] && at[1] < at[2]);
});
