// Public Hyperliquid data, read straight from the API. No key, no account.
export type Point = { t: number; v: number };
export type Period = "day" | "week" | "month" | "allTime";

/** A trader in default mode with nothing outside perp and no transfers in the month to 19 Dec 2026. */
export const EXAMPLE = "0x7178cc2d79160d524858c843e350ed8207de0854";

async function info<T>(body: object): Promise<T> {
  const r = await fetch("https://api.hyperliquid.xyz/info", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`Hyperliquid answered ${r.status}`);
  return r.json() as Promise<T>;
}

export type Account = {
  /** The perp account value: the number a Primus proof of clearinghouseState reads. */
  points: Point[];
  /** True when money sits outside the perp account (spot, vaults or unified mode), so a proof misses part of it. */
  outside: boolean;
  /** True when the perp value touched zero, which a proof would report as a total loss. */
  touchedZero: boolean;
  /** Deposits, withdrawals and transfers during the period. Unbroken cannot tell these from trading yet. */
  transfers: number;
};

const PERP: Record<Period, string> = { day: "perpDay", week: "perpWeek", month: "perpMonth", allTime: "perpAllTime" };

export async function account(user: string, period: Period): Promise<Account> {
  const [rows, mode] = await Promise.all([
    info<[string, { accountValueHistory: [number, string][] }][]>({ type: "portfolio", user }),
    info<string>({ type: "userAbstraction", user }).catch(() => "default"),
  ]);
  const series = (k: string) => (rows.find(([p]) => p === k)?.[1].accountValueHistory ?? []).map(([t, v]) => ({ t, v: Number(v) }));
  const perp = series(PERP[period]), total = series(period);
  const first = perp.findIndex((p) => p.v > 0); // ignore the time before the account was funded
  const points = first < 0 ? [] : perp.slice(first);
  const totalAt = new Map(total.map((p) => [p.t, p.v]));
  const outside = mode === "unifiedAccount" || mode === "portfolioMargin" ||
    points.some((p) => Math.abs((totalAt.get(p.t) ?? p.v) - p.v) > Math.max(1, p.v * 0.01));
  const ledger = points.length ? await info<unknown[]>({ type: "userNonFundingLedgerUpdates", user, startTime: points[0].t }) : [];
  return { points, outside, touchedZero: points.some((p) => p.v <= 0), transfers: ledger.length };
}

/** First moment the series falls below `floor`, if it does. */
export function firstBreach(points: Point[], floor: number): Point | null {
  return points.find((p) => p.v < floor) ?? null;
}
