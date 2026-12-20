import { useState, type ReactNode } from "react";

export function useAction(after: () => Promise<void> | void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  async function run(fn: () => Promise<unknown>, doneText = "") {
    setBusy(true);
    setError("");
    setDone("");
    try {
      await fn();
      setDone(doneText);
      await after();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, done, run };
}

type Act = ReturnType<typeof useAction>;

export function Action(p: { act: Act; label: string; hint?: string; disabled?: boolean; quiet?: boolean; onClick: () => Promise<unknown> }) {
  return (
    <div className="action">
      <button className={`btn ${p.quiet ? "btn--quiet" : "btn--primary"}`} disabled={p.disabled || p.act.busy} onClick={() => p.act.run(p.onClick)}>
        {p.act.busy ? "Waiting for the chain…" : p.label}
      </button>
      {p.hint && <p className="action__hint">{p.hint}</p>}
      {p.act.error && <p className="note note--error" role="alert">{p.act.error}</p>}
    </div>
  );
}

export function Stat({ label, value, big, tone }: { label: string; value: ReactNode; big?: boolean; tone?: "floor" | "target" | "bond" }) {
  return (
    <div className={`stat${big ? " stat--big" : ""}${tone ? ` stat--${tone}` : ""}`}>
      <span className="stat__label">{label}</span>
      <span className="stat__value">{value}</span>
    </div>
  );
}

export const span = (s: number) => {
  if (s <= 0) return "now";
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.ceil((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
};

export function Clock({ label, until, now, onSkip }: { label: string; until: number; now: number; onSkip?: () => void }) {
  const left = until - now;
  if (left <= 0) return null;
  return (
    <div className="clock">
      <span>{label} <strong>{span(left)}</strong> of chain time.</span>
      {onSkip && <button className="btn btn--link" onClick={onSkip}>Skip ahead</button>}
    </div>
  );
}
