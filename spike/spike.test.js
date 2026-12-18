import test from "node:test";
import assert from "node:assert/strict";
import { dayWindow, snapshotRequest, pickSnapshot, call } from "./binance.js";
import { proofSpec, assertUidHidden } from "./proof.js";

const keys = { apiKey: "KEYID", apiSecret: "SECRET" };
const w = dayWindow();
const vo = (assets, t = w.end - 1) => ({ updateTime: t, data: { assets } });
const usdt = { asset: "USDT", walletBalance: "10", marginBalance: "9" };

test("limit respects Binance's minimum and the secret is not sent", () => {
  const r = snapshotRequest(keys, w);
  assert.ok(Number(new URL(r.url).searchParams.get("limit")) >= 7);
  assert.ok(!JSON.stringify(r).includes("SECRET"));
});
test("rejects impossible, unfinished and expired days", () => {
  for (const d of ["2026-02-30", new Date().toISOString().slice(0, 10), "2020-01-01"]) assert.throws(() => dayWindow(d));
});
test("finds USDT wherever it is", () => assert.equal(pickSnapshot({ snapshotVos: [vo([{ asset: "BNB" }, usdt])] }, w).usdtIndex, 1));
test("rejects none, several, wrong-day and USDT-less snapshots", () => {
  for (const v of [[], [vo([usdt]), vo([usdt])], [vo([usdt], w.end)], [vo([{ asset: "BNB" }])]]) assert.throws(() => pickSnapshot({ snapshotVos: v }, w));
});
test("the uid is hashed by a condition on its keyName, one group per request", () => {
  const s = proofSpec(1);
  assert.equal(s.attConditions.length, s.responseResolves.length);
  assert.deepEqual(s.attConditions[0], [{ field: s.responseResolves[0][0].keyName, op: "SHA256_EX" }]);
  assert.ok(s.responseResolves.flat().every((x) => !("op" in x)));
  assert.match(s.responseResolves[1][2].parsePath, /assets\[1\]\.walletBalance$/);
});
test("a raw uid is refused, and not echoed", () => {
  assert.throws(() => assertUidHidden({ data: JSON.stringify({ uidHash: "354937868" }) }, 354937868), (e) => !e.message.includes("354937868"));
  assert.throws(() => assertUidHidden({ data: "{}" }, 354937868));
  assertUidHidden({ data: JSON.stringify({ uidHash: "ab".repeat(32) }) }, 354937868);
});
test("HTTP errors do not expose the signed URL", async (t) => {
  t.mock.method(globalThis, "fetch", async () => ({ ok: false, status: 400, json: async () => ({ code: -1, msg: "bad" }) }));
  await assert.rejects(call(snapshotRequest(keys, w)), (e) => !e.message.includes("signature"));
});
