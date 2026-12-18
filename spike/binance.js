// Builds the two signed Binance requests a daily proof needs. The API secret is used here
// for the HMAC only; it never goes into a request.
import { createHmac } from "node:crypto";

const SPOT = "https://api.binance.com";

/** UTC day window [start, end) in ms for a YYYY-MM-DD string; defaults to yesterday. */
export function dayWindow(day) {
  const d = day ? new Date(`${day}T00:00:00Z`) : new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() - 1));
  if (Number.isNaN(d.getTime())) throw new Error(`DAY must be YYYY-MM-DD, got "${day}"`);
  if (day && d.toISOString().slice(0, 10) !== day) throw new Error(`DAY is not a real date: "${day}"`);
  const start = d.getTime();
  if (start + 86_400_000 > Date.now()) throw new Error("DAY must be a finished UTC day");
  if (Date.now() - start > 29 * 86_400_000) throw new Error("DAY is too old: Binance serves the last month only");
  return { day: d.toISOString().slice(0, 10), start, end: start + 86_400_000 };
}

function signed(path, params, { apiKey, apiSecret }) {
  const query = new URLSearchParams({ ...params, recvWindow: "60000", timestamp: String(Date.now()) }).toString();
  const signature = createHmac("sha256", apiSecret).update(query).digest("hex");
  return { url: `${SPOT}${path}?${query}&signature=${signature}`, method: "GET", header: { "X-MBX-APIKEY": apiKey }, body: "" };
}

/** GET /api/v3/account: carries the account's uid. */
export const accountRequest = (keys) => signed("/api/v3/account", { omitZeroBalances: "true" }, keys);

/** GET /sapi/v1/accountSnapshot: Binance's own daily futures snapshot for one day.
 *  Binance's minimum limit is 7, so the day is selected by the time window, not by limit. */
export const snapshotRequest = (keys, { start, end }) =>
  signed("/sapi/v1/accountSnapshot", { type: "FUTURES", startTime: String(start), endTime: String(end - 1), limit: "7" }, keys);

export function keysFromEnv(env) {
  const apiKey = env.BINANCE_API_KEY?.trim();
  const apiSecret = env.BINANCE_API_SECRET?.trim();
  if (!apiKey || !apiSecret) throw new Error("Set BINANCE_API_KEY and BINANCE_API_SECRET in spike/.env (read-only key)");
  return { apiKey, apiSecret };
}

/** The one snapshot inside the window and its USDT position in assets[], or an error. */
export function pickSnapshot(body, { start, end }) {
  const vos = body?.snapshotVos ?? [];
  if (vos.length !== 1) throw new Error(`expected exactly 1 snapshot in the window, got ${vos.length}`);
  const t = Number(vos[0].updateTime);
  if (!(t >= start && t < end)) throw new Error("snapshot updateTime is outside the requested day");
  const i = (vos[0].data?.assets ?? []).findIndex((a) => a.asset === "USDT");
  if (i < 0) throw new Error("no USDT asset in the futures snapshot");
  return { usdtIndex: i, snapshot: vos[0] };
}

/** Direct call, no zkTLS. Errors never include the URL, which carries a signature. */
export async function call(req) {
  const res = await fetch(req.url, { headers: req.header });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${new URL(req.url).pathname}: HTTP ${res.status} ${body.code ?? ""} ${body.msg ?? ""}`);
  return body;
}
