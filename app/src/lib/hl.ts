// Public Hyperliquid data, read straight from the API. No key, no account.
export type Point = { t: number; v: number };
export type Period = "day" | "week" | "month" | "allTime";

export const HLP = "0xdfc24b077bc1425ad1dea75bcb6f8158e10df303";

async function info<T>(body: object): Promise<T> {
  const r = await fetch("https://api.hyperliquid.xyz/info", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`Hyperliquid answered ${r.status}`);
  return r.json() as Promise<T>;
}

/** Account value over a period, oldest first. Empty for an account with no history. */
export async function history(user: string, period: Period): Promise<Point[]> {
  const rows = await info<[string, { accountValueHistory: [number, string][] }][]>({ type: "portfolio", user });
  const row = rows.find(([p]) => p === period);
  return (row?.[1].accountValueHistory ?? []).map(([t, v]) => ({ t, v: Number(v) })).filter((p) => p.v > 0);
}

/** First moment the series falls below `floor`, if it does. */
export function firstBreach(points: Point[], floor: number): Point | null {
  return points.find((p) => p.v < floor) ?? null;
}
