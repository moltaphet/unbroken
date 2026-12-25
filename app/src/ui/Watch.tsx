import { useCallback, useEffect, useRef, useState } from "react";
import { parseAbiItem, type Address } from "viem";
import { LIVE, abi, accounts, pub, send, usd, type Deployment } from "../lib/chain";
import { demoAttestation, liveAttestation, proofValue } from "../lib/attest";
import { STATES } from "../lib/desk";
import { perpValue } from "../lib/hl";
import type { Desk } from "../lib/desk";
import { Action, useAction } from "./parts";

const fmt = (v: number) => `$${v.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

export function Watch({ d, desk }: { d: Deployment; desk: Desk }) {
  return LIVE ? <WatchLive d={d} desk={desk} /> : <WatchLocal d={d} desk={desk} />;
}

function WatchLocal({ d, desk }: { d: Deployment; desk: Desk }) {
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

type Row = { account: Address; state: string; startValue: number; value: number | null };

const RECENT_BLOCKS = 8_000; // about an hour

/** Live: accounts that recently opened a challenge, the visitor's own, and any they add,
 *  with each one's real Hyperliquid value, and a real proof. */
function WatchLive({ d, desk }: { d: Deployment; desk: Desk }) {
  const me = accounts.watcher.address;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [extra, setExtra] = useState("");
  const [msg, setMsg] = useState("");
  const act = useAction(desk.refresh);
  const scan = useRef({ next: 0, seen: new Set<string>() });
  const s = desk.snap;
  const floorOf = (r: Row) => r.startValue * (1 - (s?.rules.maxLossBps ?? 1000) / 1e4);

  const load = useCallback(async () => {
    // Free RPCs serve logs 1,000 blocks at a time, so read the recent past once, then only new blocks.
    const head = Number(await pub.getBlockNumber());
    const sc = scan.current;
    if (!sc.next) sc.next = Math.max(d.block ?? 0, head - RECENT_BLOCKS);
    while (sc.next <= head) {
      // One at a time: a burst of log reads gets the page rate-limited.
      const to = Math.min(sc.next + 999, head);
      const logs = await pub.getLogs({
        address: d.challenge,
        event: parseAbiItem("event Opened(address indexed account, uint256 bond)"),
        fromBlock: BigInt(sc.next),
        toBlock: BigInt(to),
      }).catch(() => null);
      if (!logs) break; // the next round starts again from the same block
      for (const l of logs) if (l.args.account) sc.seen.add(l.args.account.toLowerCase());
      sc.next = to + 1;
    }
    const seen = new Set(sc.seen);
    // `me` is just "0x" until a wallet connects
    for (const a of [me, extra.trim()]) if (/^0x[0-9a-fA-F]{40}$/.test(a)) seen.add(a.toLowerCase());
    const out: Row[] = [];
    for (const a of seen) {
      const r = (await pub.readContract({ address: d.challenge, abi: abi.Challenge as never, functionName: "runs" as never, args: [a] as never })) as unknown as readonly [number, bigint, bigint, bigint, bigint, bigint, bigint];
      if (Number(r[0]) === 0 && a !== extra.trim().toLowerCase()) continue;
      out.push({ account: a as Address, state: STATES[Number(r[0])], startValue: Number(r[6]) / 1e6, value: await perpValue(a).catch(() => null) });
    }
    // An unfinished scan must not read as "nobody opened one".
    if (out.length || sc.next > head) setRows(out.sort((x, y) => Number(y.state === "Active") - Number(x.state === "Active")));
  }, [d, extra, me]);

  useEffect(() => {
    load();
    const id = setInterval(() => { if (!document.hidden) load(); }, 30_000);
    return () => clearInterval(id);
  }, [load]);

  const prove = (r: Row) => act.run(async () => {
    setMsg("Asking Primus for a proof of this account’s value now…");
    const att = await liveAttestation(r.account, me);
    const v = proofValue(att);
    if (!(v < floorOf(r))) { setMsg(""); throw new Error(`The proof shows ${fmt(v)}, which is not below the loss line of ${fmt(floorOf(r))}. Nothing was sent.`); }
    setMsg("");
    await send("watcher", d.challenge, "Challenge", "proveBreach", [r.account, att]);
    await load();
  });

  const watching = (r: Row) => r.state === "Active" || r.state === "Passing";
  return (
    <div className="panel panel--watch">
      <div className="panel__main">
        <p className="watch__intro">
          Accounts that opened a challenge in the last hour, and yours, with their real Hyperliquid perp value. Add
          any other by its address. If one drops
          below its loss line, ask Primus for a proof of that moment and submit it: the challenge ends and you earn 10% of
          the bond. Proofs name the wallet that asked, so a copied proof pays nobody else.
        </p>
        <table className="watchlist">
          <thead>
            <tr><th scope="col">Account</th><th scope="col">Stage</th><th scope="col">Value now</th><th scope="col">Loss line</th><th scope="col"></th></tr>
          </thead>
          <tbody>
            {rows === null && <tr><td colSpan={5} className="watchlist__empty">Reading the chain…</td></tr>}
            {rows?.length === 0 && <tr><td colSpan={5} className="watchlist__empty">No challenge opened in the last hour. Open one from the Trade tab, or add an account to watch.</td></tr>}
            {rows?.map((r) => {
              const below = watching(r) && r.value !== null && r.value < floorOf(r);
              return (
                <tr key={r.account} data-alert={below ? "" : undefined}>
                  <td><code>{r.account.slice(0, 6)}…{r.account.slice(-4)}</code></td>
                  <td>{r.state === "Active" ? "Trading" : r.state === "Passing" ? "Pass claimed" : r.state}</td>
                  <td className="num">{r.value === null ? "–" : fmt(r.value)}</td>
                  <td className="num">{watching(r) ? fmt(floorOf(r)) : "–"}</td>
                  <td>{watching(r) && (
                    <button className={`btn ${below ? "btn--primary" : "btn--quiet"}`} disabled={act.busy} onClick={() => prove(r)}>
                      {below ? "Prove the loss" : "Check with a proof"}
                    </button>
                  )}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <aside className="panel__side">
        {msg && <p className="note">{msg}</p>}
        {act.error && <p className="note note--error" role="alert">{act.error}</p>}
        <label className="field">
          <span className="field__label">Add an account to watch</span>
          <input className="field__input lookup__input" value={extra} spellCheck={false} placeholder="0x…" onChange={(e) => setExtra(e.target.value)} />
        </label>
        <p className="action__hint">A proof costs no gas until you submit it. Submitting one that is not below the line would fail, so the app checks first.</p>
        {s && <p className="wallet">Your wallet <code>{me.slice(0, 6)}…{me.slice(-4)}</code> holds ${usd(s.balances.watcher, 0)} test dollars</p>}
      </aside>
    </div>
  );
}
