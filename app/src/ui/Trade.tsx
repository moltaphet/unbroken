import { useEffect, useState } from "react";
import { LIVE, accounts, send, skip, toUnits, usd, type Deployment } from "../lib/chain";
import { demoAttestation, liveAttestation } from "../lib/attest";
import type { Desk } from "../lib/desk";
import { Corridor } from "./Corridor";
import { eligible, mode } from "../lib/hl";
import { Action, Clock, Stat, span, useAction } from "./parts";

const fmt = (v: number) => `$${v.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const asValue = (v: number) => v.toFixed(2);

const STEPS = ["Open", "Prove the start", "Trade", "Claim the pass", "Dispute window", "Funded"] as const;

export function Trade({ d, desk }: { d: Deployment; desk: Desk }) {
  const { snap, value, setValue, trail, refresh, restartTrail } = desk;
  const act = useAction(refresh);
  const [traderMode, setTraderMode] = useState<string | null>(null);
  const [modeFailed, setModeFailed] = useState(false);
  useEffect(() => {
    let live = true;
    mode(accounts.trader.address).then((m) => live && setTraderMode(m)).catch(() => live && setModeFailed(true));
    return () => { live = false; };
  }, []);
  const modeState = modeFailed ? "error" : traderMode === null ? "checking" : eligible(traderMode) ? "ok" : "no";
  const [amount, setAmount] = useState("10000");
  if (!snap) return null;
  const c = snap.challenge, v = snap.vault, rules = snap.rules;
  const trader = accounts.trader.address;
  const funded = v.run.amount > 0n;
  const nowMs = snap.now * 1000;

  const ended = c.state === "Failed" || c.state === "Expired" || c.state === "Cancelled" || (c.state === "Passed" && v.passUsed && !funded);
  const step =
    funded ? 5
    : ended ? 0
    : c.state === "Passed" ? 5
    : c.state === "Passing" ? 4
    : c.state === "Active" ? (value >= c.startValue * (1 + rules.targetBps / 1e4) ? 3 : 2)
    : c.state === "Opened" ? 1
    : 0;

  const start = c.state === "None" || c.state === "Opened" || c.state === "Failed" || c.state === "Expired" || c.state === "Cancelled" ? value : c.startValue;
  const floor = start * (1 - rules.maxLossBps / 1e4), target = start * (1 + rules.targetBps / 1e4);
  const bondNeeded = Math.ceil(value * 0.1 * 100) / 100;
  const proof = (recipient = trader) => (LIVE ? liveAttestation(trader, recipient) : demoAttestation(trader, asValue(value), nowMs, recipient));
  const isOperator = !LIVE || trader.toLowerCase() === d.operator?.toLowerCase();
  const skipTo = (t: number) => (LIVE ? undefined : () => act.run(() => skip(t - snap.now + 5)));
  const about = LIVE ? "about " : "";
  const proofHint = LIVE ? "Primus proves your account value now. It takes 10 to 30 seconds." : "Signs a proof of your account value now.";
  const minPassAt = c.startMs / 1000 + rules.minDuration;
  const finalAt = c.passClaimedAt + rules.disputeWindow;

  return (
    <div className="panel panel--trade">
      <div className="panel__main">
        {funded ? (
          <>
            <div className="readout">
              <Stat label="Funded equity" value={fmt(Number(v.equity) / 1e18)} big />
              <Stat label="Limit" value={fmt(Number(v.run.amount) / 1e18 * 0.9)} tone="floor" />
              <Stat label="Target" value={fmt(Number(v.run.amount) / 1e18 * 1.1)} tone="target" />
            </div>
            <Corridor
              points={desk.fundTrail.length > 1 ? desk.fundTrail : [{ t: nowMs - 1, v: Number(v.equity) / 1e18 }, { t: nowMs, v: Number(v.equity) / 1e18 }]}
              start={Number(v.run.amount) / 1e18} floor={Number(v.run.amount) / 1e18 * 0.9} target={Number(v.run.amount) / 1e18 * 1.1}
              format={fmt} height={260} />
          </>
        ) : (
          <>
          <div className="readout">
            <Stat label="Your Hyperliquid account" value={fmt(value)} big />
            <Stat label="Loss line" value={fmt(floor)} tone="floor" />
            <Stat label="Target" value={fmt(target)} tone="target" />
          </div>
          <Corridor points={trail.length > 1 ? trail : [{ t: nowMs - 1, v: value }, { t: nowMs, v: value }]}
            start={start} floor={floor} target={target} format={fmt} height={260}
            end={c.state === "Failed" ? { point: trail.at(-1) ?? { t: nowMs, v: value }, kind: "breach" } : null} />
          </>
        )}
        {!funded && LIVE && <p className="sim__hint live-note">Your real Hyperliquid perp account, read every 10 seconds. A proof carries its own value.</p>}
        {!funded && !LIVE && <div className="sim">
          <label htmlFor="sim" className="sim__label">
            Simulated account value <span className="sim__hint">On the demo chain there is no real Hyperliquid account, so set it here.</span>
          </label>
          <div className="sim__row">
            <button className="btn btn--quiet" onClick={() => setValue(value * 0.97)}>−3%</button>
            <input id="sim" type="range" min={Math.round(start * 0.8)} max={Math.round(start * 1.2)} step={1}
              value={value} onChange={(e) => setValue(Number(e.target.value))} className="sim__range" />
            <button className="btn btn--quiet" onClick={() => setValue(value * 1.03)}>+3%</button>
          </div>
        </div>}
      </div>

      <aside className="panel__side">
        <ol className="steps">
          {STEPS.map((s, i) => (
            <li key={s} className="steps__item" data-state={ended && i === 0 ? "current" : i < step ? "done" : i === step ? "current" : "todo"}>
              {s}
            </li>
          ))}
        </ol>

        {ended && (
          <p className="note note--strong">
            {c.state === "Failed" ? "A loss was proven. The bond went to the prover and the vault." : c.state === "Expired" ? "The challenge ran out of time. The bond came back." : c.state === "Passed" ? "Your funded run has ended. Each pass funds once, so the next one starts with a new challenge." : "The challenge was cancelled. The bond came back."} You can open a new one.
          </p>
        )}

        {step === 0 && (
          <>
            <p className={`mode-check mode-check--${modeState}`}>
              {modeState === "checking" ? "Checking your account mode on Hyperliquid…"
                : modeState === "ok" ? "Account mode: default. Challenges need default mode."
                : modeState === "no" ? `Account mode: ${traderMode}. Switch to default mode on Hyperliquid first: in unified mode a proof can show a loss that did not happen.`
                : "Could not reach Hyperliquid to check your account mode. Reload to try again."}
            </p>
            <Action act={act} label={`Open with a ${fmt(bondNeeded)} bond`} disabled={modeState !== "ok"}
              hint="The bond is 10% of your account. It goes back to you unless someone proves a loss."
              onClick={async () => {
                // Checked again at the moment of opening: the mode can change.
                const m = await mode(accounts.trader.address);
                if (!eligible(m)) { setTraderMode(m); throw new Error(`Your account is in ${m} mode. Challenges need default mode.`); }
                await send("trader", d.challenge, "Challenge", "open", [toUnits(bondNeeded.toFixed(2))]);
                restartTrail(nowMs);
              }} />
          </>
        )}

        {step === 1 && (
          <Action act={act} label={`Prove the start at ${about}${fmt(value)}`}
            hint={`${proofHint} Floor and target are set from it.`}
            onClick={async () => send("trader", d.challenge, "Challenge", "start", [await proof()])} />
        )}

        {step === 2 && (
          <p className="note">Trading. Reach {fmt(target)} to claim a pass. Below {fmt(floor)}, anyone can end the challenge from the Watch tab.</p>
        )}

        {step === 3 && (
          <>
            {snap.now < minPassAt && <Clock label="A pass can be claimed in" until={minPassAt} now={snap.now} onSkip={skipTo(minPassAt)} />}
            <Action act={act} label={`Claim the pass at ${about}${fmt(value)}`} disabled={snap.now < minPassAt}
              hint={`Needs at least ${span(rules.minDuration)} of trading. ${LIVE ? proofHint : ""}`}
              onClick={async () => send("trader", d.challenge, "Challenge", "claimPass", [await proof()])} />
          </>
        )}

        {step === 4 && (
          <>
            <p className="note">Any loss proven from before your pass can still overturn it until the window closes.</p>
            <Clock label="Final in" until={finalAt} now={snap.now} onSkip={skipTo(finalAt)} />
            <Action act={act} label="Make the pass final" disabled={snap.now < finalAt}
              onClick={() => send("trader", d.challenge, "Challenge", "finalize", [trader])} />
          </>
        )}

        {step === 5 && !funded && (
          <>
            {!v.approved ? (
              <>
                <p className="note">Passed. Until deposits can be detected, a curator confirms each pass before capital moves.{isOperator ? "" : " Waiting for the curator."}</p>
                {isOperator && <Action act={act} label={LIVE ? "Approve as curator" : "Approve as curator (demo)"} quiet
                  onClick={() => send("desk", d.vault, "BondedVault", "approve", [trader, true])} />}
              </>
            ) : (
              <>
                <label className="field">
                  <span className="field__label">Capital to take</span>
                  <input className="field__input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
                </label>
                <Action act={act} label={`Take ${fmt(Number(amount) || 0)} and post ${fmt((Number(amount) || 0) * 0.1)}`}
                  hint={`Unallocated in the vault: $${usd(v.free, 0)}`}
                  onClick={() => send("trader", d.vault, "BondedVault", "fund", [toUnits(amount)])} />
              </>
            )}
          </>
        )}

        {funded && <Funded d={d} desk={desk} act={act} operator={isOperator} />}

        <p className="wallet">{LIVE ? "Your wallet" : "Trader"} <code>{trader.slice(0, 6)}…{trader.slice(-4)}</code> holds ${usd(snap.balances.trader, 0)} test dollars</p>
      </aside>
    </div>
  );
}

function Funded({ d, desk, act, operator }: { d: Deployment; desk: Desk; act: ReturnType<typeof useAction>; operator: boolean }) {
  const v = desk.snap!.vault;
  const amt = Number(v.run.amount) / 1e18, eq = Number(v.equity) / 1e18;
  const pnl = eq - amt;
  return (
    <div className="funded">
      <Stat label="Funded capital" value={fmt(amt)} />
      <Stat label="Equity now" value={fmt(eq)} tone={pnl < 0 ? "floor" : "target"} />
      <p className="note">
        {pnl >= 0
          ? `If you stop now you keep 70% of ${fmt(pnl)}, the vault 25%.`
          : `If you stop now your bond pays ${fmt(Math.min(-pnl, Number(v.run.bond) / 1e18))}${-pnl > Number(v.run.bond) / 1e18 ? ", backers the rest" : " and backers lose nothing"}.`}
      </p>
      {operator && <div className="sim__row">
        <button className="btn btn--quiet" onClick={() => act.run(() => send("desk", d.venue, "DemoVenue", "setEquity", [accounts.trader.address, BigInt(Math.round(eq * 0.96 * 100)) * 10n ** 16n]))}>−4%</button>
        <span className="sim__hint">Demo venue equity</span>
        <button className="btn btn--quiet" onClick={() => act.run(() => send("desk", d.venue, "DemoVenue", "setEquity", [accounts.trader.address, BigInt(Math.round(eq * 1.04 * 100)) * 10n ** 16n]))}>+4%</button>
      </div>}
      {!operator && <p className="sim__hint">Funded capital sits in a demo venue. Its operator moves the equity.</p>}
      <Action act={act} label="Stop and settle" onClick={() => send("trader", d.vault, "BondedVault", "stop", [accounts.trader.address])} />
    </div>
  );
}
