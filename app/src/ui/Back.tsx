import { useState } from "react";
import { send, toUnits, usd, type Deployment } from "../lib/chain";
import type { Desk } from "../lib/desk";
import { Action, Stat, useAction } from "./parts";

const OFFSET = 1_000_000n;

export function Back({ d, desk }: { d: Deployment; desk: Desk }) {
  const act = useAction(desk.refresh);
  const [amount, setAmount] = useState("25000");
  const s = desk.snap;
  if (!s) return null;
  const v = s.vault;
  const price = (Number(v.totalAssets + 1n) / Number(v.totalShares + OFFSET)) * 1e6; // value of one million shares
  const mine = (v.backerShares * (v.totalAssets + 1n)) / (v.totalShares + OFFSET);
  const allocated = v.totalAssets - v.free;

  return (
    <div className="panel panel--back">
      <div className="panel__main">
        <div className="readout">
          <Stat label="Vault capital" value={`$${usd(v.totalAssets, 0)}`} big />
          <Stat label="Unallocated" value={`$${usd(v.free, 0)}`} />
          <Stat label="With traders" value={`$${usd(allocated < 0n ? 0n : allocated, 0)}`} />
          <Stat label="Open runs" value={v.active} />
        </div>

        <div className="order">
          <h3 className="order__title">Who pays a loss</h3>
          <div className="ruler" role="img" aria-label="Of a loss of up to 13%, the trader's bond pays the first 10%; backers pay only the part past 10%.">
            <span className="ruler__seg ruler__seg--bond">Trader’s bond pays</span>
            <span className="ruler__seg ruler__seg--vault">Backers</span>
          </div>
          <div className="ruler__scale" aria-hidden="true"><span>0%</span><span>10% loss: the run stops</span><span>13%</span></div>
          <p className="order__text">
            A run stops at a 10% loss and the bond covers that. Backers pay only when prices jump past the limit before it can stop.
            Profit splits 70% to the trader, 25% to the vault and 5% in fees. The contract will not deploy with a bond too
            small for this to hold on average against a trader with no skill.
          </p>
        </div>
      </div>

      <aside className="panel__side">
        <Stat label="Your position" value={`$${usd(mine)}`} big />
        <p className="action__hint">Losses beyond a bond count in the price at once; profits count when a run closes.</p>
        <label className="field">
          <span className="field__label">Amount</span>
          <input className="field__input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <Action act={act} label={`Back with $${Number(amount || 0).toLocaleString("en-US")}`}
          onClick={() => send("backer", d.vault, "BondedVault", "deposit", [toUnits(amount)])} />
        <Action act={act} label="Withdraw everything" quiet disabled={v.backerShares === 0n}
          hint={mine > v.free ? "Only unallocated capital can leave now. The rest returns as runs close." : undefined}
          onClick={() => send("backer", d.vault, "BondedVault", "withdraw", [v.backerShares])} />
        <p className="wallet">Share value {price.toFixed(4)} per million shares. Backer holds ${usd(s.balances.backer, 0)} test dollars.</p>
      </aside>
    </div>
  );
}
