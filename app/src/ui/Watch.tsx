import { accounts, send, usd, type Deployment } from "../lib/chain";
import { demoAttestation } from "../lib/attest";
import type { Desk } from "../lib/desk";
import { Action, useAction } from "./parts";

const fmt = (v: number) => `$${v.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

export function Watch({ d, desk }: { d: Deployment; desk: Desk }) {
  const act = useAction(desk.refresh);
  const stopAct = useAction(desk.refresh);
  const s = desk.snap;
  if (!s) return null;
  const c = s.challenge, v = s.vault, trader = accounts.trader.address, watcher = accounts.watcher.address;
  const watching = c.state === "Active" || c.state === "Passing";
  const floor = c.startValue * (1 - s.rules.maxLossBps / 1e4);
  const gap = ((desk.value - floor) / floor) * 100;
  const below = watching && desk.value < floor;
  const reward = Number(c.bond) / 1e18 * 0.1;

  const amt = Number(v.run.amount) / 1e18, eq = Number(v.equity) / 1e18;
  const limit = amt * 0.9, funded = v.run.amount > 0n;

  return (
    <div className="panel panel--watch">
      <div className="panel__main">
        <p className="watch__intro">
          Anyone can watch. If an account drops below its loss line, a proof of that moment ends the challenge and pays
          the prover 10% of the bond. Proofs name their sender, so a copied proof pays nobody else.
        </p>
        <table className="watchlist">
          <thead>
            <tr><th scope="col">Account</th><th scope="col">Stage</th><th scope="col">Value</th><th scope="col">Loss line</th><th scope="col">Distance</th></tr>
          </thead>
          <tbody>
            {watching ? (
              <tr data-alert={below ? "" : undefined}>
                <td><code>{trader.slice(0, 6)}…{trader.slice(-4)}</code></td>
                <td>{c.state === "Passing" ? "Pass claimed" : "Trading"}</td>
                <td className="num">{fmt(desk.value)}</td>
                <td className="num">{fmt(floor)}</td>
                <td className="num">{below ? "Below the line" : `${gap.toFixed(1)}% above`}</td>
              </tr>
            ) : !funded && (
              <tr><td colSpan={5} className="watchlist__empty">Nothing is running. Open a challenge from the Trade tab.</td></tr>
            )}
            {funded && (
              <tr data-alert={eq <= limit ? "" : undefined}>
                <td><code>{trader.slice(0, 6)}…{trader.slice(-4)}</code></td>
                <td>Funded</td>
                <td className="num">{fmt(eq)}</td>
                <td className="num">{fmt(limit)}</td>
                <td className="num">{eq <= limit ? "At the limit" : `${(((eq - limit) / limit) * 100).toFixed(1)}% above`}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <aside className="panel__side">
        {below ? (
          <Action act={act} label={`Prove the loss and earn ${fmt(reward)}`}
            hint="Signs a proof of the account’s value now, naming you as recipient."
            onClick={async () => send("watcher", d.challenge, "Challenge", "proveBreach",
              [trader, await demoAttestation(trader, desk.value.toFixed(2), s.now * 1000, watcher)])} />
        ) : (
          <p className="note">{watching ? "Nothing to prove. The account is above its loss line." : funded ? "No challenge is running." : "Nothing to watch yet."}</p>
        )}
        {funded && (
          <Action act={stopAct} label="Stop the funded run" quiet={eq > limit}
            hint="Allowed for anyone once it reaches its loss limit, its target or its end."
            onClick={() => send("watcher", d.vault, "BondedVault", "stop", [trader])} />
        )}
        <p className="wallet">Watcher <code>{watcher.slice(0, 6)}…{watcher.slice(-4)}</code> holds ${usd(s.balances.watcher, 0)} test dollars</p>
      </aside>
    </div>
  );
}
