import { useEffect, useState } from "react";
import { EXPLORER, LIVE, connect, loadDeployment, skip, type Deployment } from "./lib/chain";
import { setupLive, useDesk } from "./lib/desk";
import { Action, useAction } from "./ui/parts";
import { Hero } from "./ui/Hero";
import { Trade } from "./ui/Trade";
import { Back } from "./ui/Back";
import { Watch } from "./ui/Watch";

const TABS = [
  { id: "trade", label: "Trade", who: "Take a challenge with your own account." },
  { id: "back", label: "Back", who: "Put capital behind traders who passed." },
  { id: "watch", label: "Watch", who: "Prove losses and get paid for it." },
] as const;
type Tab = (typeof TABS)[number]["id"];

export function App() {
  const [d, setD] = useState<Deployment | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>("trade");
  const [me, setMe] = useState("");
  const [connectError, setConnectError] = useState("");
  const desk = useDesk(d ?? null, me);
  const setup = useAction(desk.refresh);

  useEffect(() => {
    loadDeployment().then(setD);
  }, []);

  return (
    <>
      <nav className="top">
        <a className="wordmark" href="#">Unbroken</a>
        <a className="top__link" href="https://github.com/primus-labs" rel="noreferrer">Proofs by Primus zkTLS</a>
      </nav>

      <Hero />

      <main className="desk" id="desk">
        <div className="desk__head">
          <h2 className="desk__title">{LIVE ? "Try it on BNB Chain testnet" : "Try it on a local chain"}</h2>
          <p className="desk__note">
            {LIVE
              ? "Your own wallet and your real Hyperliquid account, proven by Primus. Money is test dollars only."
              : "Test dollars and a demo signer that stands in for Primus. The contracts are the real ones."}
          </p>
        </div>

        {d === undefined && <p className="note">Looking for the local chain…</p>}
        {d === null && LIVE && <p className="note note--strong">This build has no testnet deployment yet.</p>}
        {d === null && !LIVE && (
          <div className="note note--strong">
            <p>The local chain is not running, or the contracts are not deployed on it. In two terminals:</p>
            <pre className="code">anvil</pre>
            <pre className="code">cd contracts && forge script script/Demo.s.sol --rpc-url http://127.0.0.1:8545 --broadcast</pre>
            <p>Then reload this page.</p>
          </div>
        )}

        {d && LIVE && !me && (
          <div className="connect">
            <p className="connect__text">
              Connect the wallet whose address is your Hyperliquid account. It needs a little tBNB for gas, free from the
              {" "}<a href="https://www.bnbchain.org/en/testnet-faucet" rel="noreferrer">BNB Chain testnet faucet</a>.
            </p>
            <button className="btn btn--primary" onClick={() => connect().then(setMe, (e) => setConnectError(e instanceof Error ? e.message : String(e)))}>
              Connect wallet
            </button>
            {connectError && <p className="note note--error" role="alert">{connectError}</p>}
          </div>
        )}

        {d && LIVE && me && desk.snap && (desk.snap.balances.trader < 1000n * 10n ** 18n || !desk.snap.approvedSpend) && (
          <div className="connect">
            <p className="connect__text">First, get 100,000 test dollars and let the contracts use them. Up to three wallet prompts, once.</p>
            <Action act={setup} label="Get test dollars" onClick={() => setupLive(d)} />
          </div>
        )}

        {d && (!LIVE || me) && (
          <>
            <div className="tabs" role="tablist" aria-label="Role">
              {TABS.map((t) => (
                <button key={t.id} role="tab" id={`tab-${t.id}`} aria-selected={tab === t.id} aria-controls="tabpanel"
                  className="tabs__tab" onClick={() => setTab(t.id)}>
                  <span className="tabs__name">{t.label}</span>
                  <span className="tabs__who">{t.who}</span>
                </button>
              ))}
            </div>

            {desk.error && <p className="note note--error" role="alert">{desk.error}</p>}

            <section id="tabpanel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
              {tab === "trade" && <Trade d={d} desk={desk} />}
              {tab === "back" && <Back d={d} desk={desk} />}
              {tab === "watch" && <Watch d={d} desk={desk} />}
            </section>

            {desk.snap && LIVE && (
              <div className="time">
                <span>Contracts on <a href={`${EXPLORER}/address/${d.challenge}`} rel="noreferrer">BscScan</a>. Proofs signed by Primus’s production attestor.</span>
              </div>
            )}
            {desk.snap && !LIVE && (
              <div className="time">
                <span>Chain time {new Date(desk.snap.now * 1000).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</span>
                <span className="time__skips">
                  {[["1 hour", 3600], ["1 day", 86400], ["7 days", 604800]].map(([l, s]) => (
                    <button key={l} className="btn btn--link" onClick={async () => { await skip(s as number); await desk.refresh(); }}>
                      Skip {l}
                    </button>
                  ))}
                </span>
              </div>
            )}
          </>
        )}
      </main>

      <footer className="foot">
        <p>
          {LIVE ? "Unbroken runs on BNB Chain testnet with test dollars. Not audited, no real money." : "Unbroken is a design and a test build. Not audited, no real money."} Live charts read Hyperliquid’s
          public API; nothing on this page is investment advice.
        </p>
      </footer>
    </>
  );
}
