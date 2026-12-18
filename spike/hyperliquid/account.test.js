import test from "node:test";
import assert from "node:assert/strict";
import { keccak256, signForTest, addressOf, encodeAttestation } from "./sig.js";
import { check, request, bodyFor, resolves, toMicros, URL_, PARAMS, CONDITIONS } from "./account.js";
const A = "0x" + "ab".repeat(20), B = "0x" + "cd".repeat(20), K = 0x1234567890abcdefn, attestor = addressOf(K), now = 1796036980565;
const make = (edit = () => {}, key = K) => {
  const a = { recipient: B, request: { url: URL_, header: "", method: "POST", body: bodyFor(A) }, reponseResolve: structuredClone(resolves),
    data: `{"accountValue":"12.5","time":"${now}"}`, attConditions: CONDITIONS, timestamp: now, additionParams: PARAMS };
  edit(a); a.signatures = [signForTest(encodeAttestation(a), key, 987654321n)]; return a;
};
const opt = { user: A, recipient: B, attestor, now };
test("known vectors", () => {
  assert.equal(keccak256(Buffer.from("")).toString("hex"), "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470");
  assert.equal(addressOf(1n), "0x7e5f4552091a69125d5dfcb7b8c2659029395bdf");
});
test("accepts an honest proof", () => assert.deepEqual(check(make(), opt), { accountValue: 12500000n, time: now }));
for (const [name, edit] of Object.entries({
  body: (a) => (a.request.body = bodyFor(B)), "body ": (a) => (a.request.body = a.request.body.replace("}", `,"user":"${B}"}`)), "body  ": (a) => (a.request.body = ""),
  url: (a) => (a.request.url += "?x"), method: (a) => (a.request.method = "GET"), recipient: (a) => (a.recipient = A),
  "response paths": (a) => (a.reponseResolve[0].parsePath = "$.marginSummary.totalNtlPos"), additionParams: (a) => (a.additionParams = PARAMS.replace("proxytls", "mpctls")),
  conditions: (a) => (a.attConditions = CONDITIONS.replace("$.marginSummary.accountValue", "$.marginSummary.totalNtlPos")),
  "conditions ": (a) => (a.attConditions = CONDITIONS.replace('"reveal_id":"time"', '"reveal_id":"accountValue"')),
  "conditions  ": (a) => (a.attConditions = "[]"),
  header: (a) => (a.request.header = "X-Other: 1"),
  "data shape": (a) => (a.data = `{"accountValue":"1","accountValue":"99","time":"${now}"}`),
  "attestation age": (a) => (a.timestamp -= 901_000), "response time": (a) => (a.data = a.data.replace(String(now), String(now - 121_000))),
})) test(`rejects a validly signed proof with a bad ${name.trim()} ${name.length - name.trim().length || ""}`, () => assert.throws(() => check(make(edit), opt), new RegExp(`^Error: ${name.trim()}$`)));
test("rejects bytes moved between header, method and body under the same signature", () => {
  const a = make(); const e = encodeAttestation(a).toString("hex");
  a.request.header = "PO"; a.request.method = "ST"; assert.equal(encodeAttestation(a).toString("hex"), e);
  assert.throws(() => check(a, opt), /method|header/);
});
test("rejects edits after signing, another signer, and a malleated signature", () => {
  const a = make(); a.data = a.data.replace("12.5", "99"); assert.throws(() => check(a, opt), /attestor signature|bad r/);
  assert.throws(() => check(make(undefined, K + 1n), opt), /attestor signature/);
  const m = make(), N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n, s = m.signatures[0];
  m.signatures = [s.slice(0, 66) + (N - BigInt("0x" + s.slice(66, 130))).toString(16).padStart(64, "0") + (s.endsWith("1b") ? "1c" : "1b")];
  assert.throws(() => check(m, opt), /malleable/);
});
test("losses round down and junk is refused", () => {
  assert.equal(toMicros("-0.0000001"), -1n); assert.equal(toMicros("0.0000019"), 1n);
  for (const x of ["", "1e9", "1.", "+1", " 1", "1,0", "0x1"]) assert.throws(() => toMicros(x));
});
test("address case does not change the request", () => assert.equal(request("0x" + "AB".repeat(20)).body, request(A).body));
test("rejects a missing or a second signature", () => {
  const a = make(); a.signatures.push(a.signatures[0]); assert.throws(() => check(a, opt), /signature count/);
  a.signatures = []; assert.throws(() => check(a, opt), /signature count/);
});

test("data keys in either order, time quoted or not; mismatched quotes rejected", () => {
  for (const d of ['{"accountValue":"1.5","time":TT}', '{"time":TT,"accountValue":"1.5"}', '{"time":"TT","accountValue":"1.5"}', '{"accountValue":"1.5","time":"TT"}'])
    assert.equal(check(make((a) => { a.data = d.replaceAll("TT", String(a.timestamp)); }), opt).accountValue, 1_500_000n);
  for (const d of ['{"accountValue":"1.5","time":"TT}', '{"time":TT,"accountValue":"1.5","x":"1"}'])
    assert.throws(() => check(make((a) => { a.data = d.replaceAll("TT", String(a.timestamp)); }), opt), /data shape/);
});
