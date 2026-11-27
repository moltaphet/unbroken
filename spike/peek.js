// Step 1, no zkTLS: calls the two Binance endpoints directly and prints their shape, so the
// parse paths in prove.js can be checked against this account's real responses.
// The uid is printed only as a SHA-256 hash; balances are printed because they are yours.
import "dotenv/config";
import { createHash } from "node:crypto";
import { accountRequest, snapshotRequest, dayWindow, keysFromEnv } from "./binance.js";

const keys = keysFromEnv(process.env);
const window = dayWindow(process.env.DAY);

async function call(req) {
  const res = await fetch(req.url, { headers: req.header });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${new URL(req.url).pathname} → HTTP ${res.status}: ${JSON.stringify(body)}`);
  return body;
}

const account = await call(accountRequest(keys));
console.log("account");
console.log("  uid present      ", account.uid !== undefined);
if (account.uid !== undefined) console.log("  sha256(uid)      ", createHash("sha256").update(String(account.uid)).digest("hex"));
console.log("  accountType      ", account.accountType);
console.log("  canTrade         ", account.canTrade, "(a read-only key still reports the account's own permission)");

const snap = await call(snapshotRequest(keys, window));
const vo = snap.snapshotVos?.[0];
console.log(`\nfutures snapshot for ${window.day}`);
if (!vo) {
  console.log("  none returned. Binance only keeps about a month, and only for accounts with a futures wallet.");
  console.log("  raw:", JSON.stringify(snap));
} else {
  console.log("  updateTime       ", vo.updateTime, new Date(vo.updateTime).toISOString());
  console.log("  type             ", vo.type);
  console.log("  assets           ", JSON.stringify(vo.data?.assets));
  console.log("  positions        ", (vo.data?.position ?? []).length);
  console.log("  assets[0] is USDT", vo.data?.assets?.[0]?.asset === "USDT");
}
