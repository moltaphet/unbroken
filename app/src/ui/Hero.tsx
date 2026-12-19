import { useEffect, useMemo, useState } from "react";
import { Corridor } from "./Corridor";
import { EXAMPLE, account, eligible, type Account, type Period } from "../lib/hl";

const PERIODS: { id: Period; label: string }[] = [
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
  { id: "allTime", label: "All time" },
];

export const money = (v: number) => {
  const a = Math.abs(v);
  const s = a >= 1e9 ? `${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e4 ? `${(a / 1e3).toFixed(1)}K` : a.toFixed(2);
  return `${v < 0 ? "−" : ""}$${s}`;
};
const day = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "long" });

export function Hero() {
  const [user, setUser] = useState(EXAMPLE);
  const [draft, setDraft] = useState(EXAMPLE);
  const [period, setPeriod] = useState<Period>("month");
  const [acct, setAcct] = useState<Account | null>(null);
  const points = acct?.points ?? null;
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    setAcct(null);
    setError("");
    account(user, period)
      .then((a) => live && setAcct(a))
      .catch(() => live && setError("Could not reach Hyperliquid. Check your connection and try again."));
    return () => { live = false; };
  }, [user, period]);

  const run = useMemo(() => {
    if (!points || points.length < 2) return null;
    const start = points[0].v, floor = start * 0.9, target = start * 1.1;
    const hit = points.find((p) => p.v < floor || p.v >= target) ?? null;
    const end = hit ? { point: hit, kind: hit.v < floor ? ("breach" as const) : ("pass" as const) } : null;
    return { start, floor, target, end, last: points.at(-1)! };
  }, [points]);

  const isExample = user.toLowerCase() === EXAMPLE;
  let verdict = "";
  if (run?.end?.kind === "breach") verdict = `It broke its loss line on ${day(run.end.point.t)}, at ${money(run.end.point.v)}. Anyone could have proved it, and the bond would have paid first.`;
  else if (run?.end?.kind === "pass") verdict = `It reached its target on ${day(run.end.point.t)}, at ${money(run.end.point.v)}.`;
  else if (run) {
    const d = ((run.last.v - run.start) / run.start) * 100;
    verdict = `Still inside the corridor at ${money(run.last.v)}, ${Math.abs(d).toFixed(1)}% ${d >= 0 ? "above" : "below"} where it started.`;
  }

  return (
    <header className="hero">
      <div className="hero__copy">
        <h1 className="hero__title">Every loss visible. Capital bonded.</h1>
        <p className="hero__lede">
          A prop firm on chain. Traders trade their own public Hyperliquid account. Anyone can prove a loss,
          and the trader’s bond pays it before backers lose anything.
        </p>
      </div>

      <section className="hero__chart" aria-labelledby="hero-caption">
        <div className="hero__controls">
          <div className="seg" role="group" aria-label="Period">
            {PERIODS.map((p) => (
              <button key={p.id} className="seg__btn" aria-pressed={period === p.id} onClick={() => setPeriod(p.id)}>
                {p.label}
              </button>
            ))}
          </div>
          <form className="lookup" onSubmit={(e) => { e.preventDefault(); if (/^0x[0-9a-fA-F]{40}$/.test(draft.trim())) setUser(draft.trim().toLowerCase()); }}>
            <label className="lookup__label" htmlFor="lookup">Any Hyperliquid account</label>
            <input id="lookup" className="lookup__input" value={draft} spellCheck={false}
              onChange={(e) => setDraft(e.target.value)} placeholder="0x…" />
            <button className="btn btn--quiet" type="submit">Show</button>
          </form>
        </div>

        {error && <p className="note note--error">{error}</p>}
        {!error && points && points.length < 2 && <p className="note">This account has no history for that period. Try another period or account.</p>}
        {run && points && (
          <Corridor points={points} start={run.start} floor={run.floor} target={run.target} end={run.end} animate format={money} height={340} />
        )}
        {!points && !error && <div className="corridor corridor--loading" aria-busy="true" />}

        <p id="hero-caption" className="hero__caption">
          {isExample ? "A real Hyperliquid trader" : "This account"}, live from the public API: the perp account value,
          which is the number a Primus proof reads, run as a challenge with a 10% loss line and a 10% target from
          the first point. {verdict}
        </p>
        {acct && (
          <p className={`hero__mode ${eligible(acct.mode) ? "hero__mode--ok" : "hero__mode--no"}`}>
            {eligible(acct.mode)
              ? "Default mode, so this account could take a challenge."
              : acct.mode === "unknown"
                ? "Could not read this account’s mode, so it could not open a challenge right now."
                : `${acct.mode === "unifiedAccount" ? "Unified" : acct.mode === "portfolioMargin" ? "Portfolio margin" : acct.mode} mode, so this account cannot take a challenge. Its collateral sits in spot, where a proof does not look.`}
          </p>
        )}
        {acct && (acct.outside || acct.touchedZero || acct.transfers > 0) && (
          <ul className="hero__caveats">
            {acct.outside && <li>This account keeps money outside its perp account, in spot, vaults or unified mode. A proof reads only the perp part, so a challenge would not see the whole account.</li>}
            {acct.touchedZero && <li>Its perp value touched zero, usually from moving money to spot. A proof at that moment would look like a total loss.</li>}
            {acct.transfers > 0 && <li>{acct.transfers === 1 ? "One deposit, withdrawal or transfer" : `${acct.transfers >= 2000 ? "2,000 or more" : acct.transfers} deposits, withdrawals or transfers`} in this period. Unbroken cannot yet tell these from trading.</li>}
          </ul>
        )}
      </section>
    </header>
  );
}
