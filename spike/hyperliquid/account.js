// The request for a public account, and every check the contract will have to repeat.
import { encodeAttestation, recover } from "./sig.js";
export const URL_ = "https://api.hyperliquid.xyz/info";
export const ATTESTOR = "0x5ed3176045f68617b0958a61ac1868875c98c14d";
const lower = (a) => { if (!/^0x[0-9a-fA-F]{40}$/.test(a ?? "")) throw new Error("not an address"); return a.toLowerCase(); };
export const bodyFor = (user) => `{"type":"clearinghouseState","user":"${lower(user)}"}`;
export const request = (user) => ({ url: URL_, method: "POST", header: { "Content-Type": "application/json" }, body: bodyFor(user) });
export const resolves = [
  { keyName: "accountValue", parseType: "json", parsePath: "$.marginSummary.accountValue" },
  { keyName: "time", parseType: "json", parsePath: "$.time" },
];
// Seen in a real Primus attestation: parseType blank, and the mode recorded in additionParams.
export const PARAMS = '{"algorithmType":"proxytls"}';
export const CONDITIONS = JSON.stringify(resolves.map((r) => ({ op: "REVEAL_STRING", field: r.parsePath, reveal_id: r.keyName })));
/** Decimal string to an integer in millionths, rounded DOWN so a loss is never understated. */
export function toMicros(s) {
  const m = /^(-?)(\d{1,24})(?:\.(\d{1,18}))?$/.exec(s); if (!m) throw new Error("not a plain decimal");
  const f = (m[3] ?? "").padEnd(18, "0"), x = BigInt(m[2]) * 10n ** 18n + BigInt(f), q = x / 10n ** 12n;
  return m[1] ? -(q + (x % 10n ** 12n ? 1n : 0n)) : q;
}
/** Returns {accountValue, time}, or throws naming the first check that failed. */
export function check(att, { user, recipient, attestor = ATTESTOR, now = Date.now(), maxAge = 900_000 }) {
  const need = (ok, what) => { if (!ok) throw new Error(what); };
  need(att.signatures?.length === 1, "signature count");
  need(recover(encodeAttestation(att), att.signatures[0]) === lower(attestor), "attestor signature");
  need(lower(att.recipient) === lower(recipient), "recipient");
  need(att.request.url === URL_, "url");
  need(att.request.method === "POST", "method");
  // Fields are packed without separators, so header must be pinned too or bytes can move into it.
  need(["", "{}"].includes(att.request.header) || att.request.header === JSON.stringify(request(user).header), "header");
  need(att.request.body === bodyFor(user), "body");
  need(att.reponseResolve.every((r) => ["", "json"].includes(r.parseType)) &&
    JSON.stringify(att.reponseResolve.map((r) => [r.keyName, r.parsePath])) === JSON.stringify(resolves.map((r) => [r.keyName, r.parsePath])), "response paths");
  // What fills each key is decided by the conditions, so they are pinned exactly.
  need(att.attConditions === CONDITIONS, "conditions");
  need(att.additionParams === PARAMS, "additionParams");
  // A real Primus attestation listed its keys in a different order from the resolves, so
  // either order is accepted; the Solidity parser does the same.
  const v = '"accountValue":"(?<v>-?[\\d.]+)"', t = '"time":(?<q>"?)(?<t>\\d{13})\\k<q>';
  const g = (new RegExp(`^\\{${v},${t}\\}$`).exec(att.data) ?? new RegExp(`^\\{${t},${v}\\}$`).exec(att.data))?.groups;
  need(g, "data shape");
  const m = [, g.v, g.t];
  const ts = Number(att.timestamp), time = Number(m[2]);
  need(ts <= now + 300_000 && now - ts <= maxAge, "attestation age");
  need(Math.abs(ts - time) <= 120_000, "response time");
  return { accountValue: toMicros(m[1]), time };
}
