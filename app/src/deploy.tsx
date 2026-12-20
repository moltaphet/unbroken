// LOCAL ONLY (served by `npm run dev`, not part of the hosted build): deploys Unbroken to BNB Smart
// Chain testnet from the visitor's browser wallet, so no private key is typed anywhere. Same contracts
// and settings as contracts/script/Testnet.s.sol. Saves the addresses to src/deployments/97.json.
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  createPublicClient,
  createWalletClient,
  custom,
  encodeDeployData,
  encodeFunctionData,
  http,
  keccak256,
  stringToHex,
  type Address,
  type Hex,
} from "viem";
import { bscTestnet } from "viem/chains";
import abis from "./abi.json";
import "./styles.css";

const PRIMUS: Address = "0x5Ed3176045F68617B0958a61ac1868875C98C14d";
const CONDITIONS =
  '[{"op":"REVEAL_STRING","field":"$.marginSummary.accountValue","reveal_id":"accountValue"},{"op":"REVEAL_STRING","field":"$.time","reveal_id":"time"}]';
const PARAMS = '{"algorithmType":"proxytls"}';
const abi = abis as unknown as Record<string, readonly unknown[]>;
// Bytecode is written by `npm run abi` from contracts/out and not committed; a hosted build without it
// still compiles, and this local page then says what to run.
const found = import.meta.glob<{ default: Record<string, Hex> }>("./bytecode.json", { eager: true });
const bytecode: Record<string, Hex> = Object.values(found)[0]?.default ?? {};

type Eip1193 = {
  request(a: { method: string; params?: unknown[] }): Promise<unknown>;
};
const eth = () => (globalThis as { ethereum?: Eip1193 }).ethereum;

const STEPS = [
  "Test dollars (tUSD)",
  "Challenge",
  "Demo venue",
  "Bonded vault",
  "Link the venue to the vault",
];

function Deploy() {
  const [me, setMe] = useState<Address | null>(null);
  const [done, setDone] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<Record<string, unknown> | null>(null);

  async function connect() {
    setError("");
    const e = eth();
    if (!e)
      return setError(
        "No browser wallet found. Open this page in the browser that has MetaMask.",
      );
    try {
      const [a] = (await e.request({
        method: "eth_requestAccounts",
      })) as Address[];
      try {
        await e.request({
          method: "wallet_switchEthereumChain",
          params: [{ chainId: "0x61" }],
        });
      } catch (x) {
        if ((x as { code?: number }).code !== 4902) throw x;
        await e.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: "0x61",
              chainName: "BNB Smart Chain Testnet",
              nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 },
              rpcUrls: [
                "https://bsc-testnet.nodereal.io/v1/e9a36765eb8a40b9bd12e680a1fd2bc5",
              ],
              blockExplorerUrls: ["https://testnet.bscscan.com"],
            },
          ],
        });
      }
      setMe(a);
    } catch (x) {
      setError(x instanceof Error ? x.message : String(x));
    }
  }

  async function deploy() {
    if (!me) return;
    if (!bytecode.Challenge) return setError("No contract bytecode. Run `forge build` in contracts, then `npm run dev` again.");
    setBusy(true);
    setError("");
    setDone([]);
    try {
      const transport = custom(eth()!);
      const w = createWalletClient({
        account: me,
        chain: bscTestnet,
        transport,
      });
      const p = createPublicClient({
        chain: bscTestnet,
        transport: http(
          import.meta.env.VITE_DEPLOY_RPC ??
            "https://bsc-testnet.nodereal.io/v1/e9a36765eb8a40b9bd12e680a1fd2bc5",
        ),
      });
      if ((await w.getChainId()) !== 97)
        throw new Error("Your wallet is not on BNB Smart Chain testnet.");
      // Gas limits are measured from a rehearsal run plus a margin (some public RPCs refuse eth_estimateGas);
      // price and nonce come from our RPC, so the wallet's own RPC only has to broadcast.
      const GAS: Record<string, bigint> = {
        DemoToken: 500_000n,
        Challenge: 3_300_000n,
        DemoVenue: 500_000n,
        BondedVault: 2_000_000n,
      };
      const gasPrice = await p.getGasPrice();
      let nonce = await p.getTransactionCount({
        address: me,
        blockTag: "pending",
      });
      // Progress is kept per wallet, so a cancelled or failed step resumes instead of deploying again.
      const KEY = `unbroken-deploy-${me.toLowerCase()}`;
      const got: Record<string, string> = JSON.parse(
        localStorage.getItem(KEY) ?? "{}",
      );
      const keep = (k: string, v: string) => {
        got[k] = v;
        localStorage.setItem(KEY, JSON.stringify(got));
      };
      const make = async (name: string, args: unknown[], label: string) => {
        if (got[name]) {
          setDone((d) => [...d, label]);
          return {
            contractAddress: got[name] as Address,
            blockNumber: BigInt(got[`${name}Block`] ?? 0),
          };
        }
        const data = encodeDeployData({
          abi: abi[name],
          bytecode: bytecode[name],
          args,
        } as never);
        const gas = GAS[name];
        const hash = await w.sendTransaction({
          data,
          gas,
          gasPrice,
          nonce: nonce++,
          type: "legacy",
        } as never);
        const r = await p.waitForTransactionReceipt({ hash });
        if (!r.contractAddress || r.status !== "success")
          throw new Error(`${label} failed in ${hash}`);
        keep(name, r.contractAddress);
        keep(`${name}Block`, String(r.blockNumber));
        setDone((d) => [...d, label]);
        return r;
      };

      const token = (await make("DemoToken", [], STEPS[0])).contractAddress!;
      const chR = await make(
        "Challenge",
        [
          {
            token,
            beneficiary: me,
            spec: {
              attestor: PRIMUS,
              conditionsHash: keccak256(stringToHex(CONDITIONS)),
              paramsHash: keccak256(stringToHex(PARAMS)),
            },
            maxLossBps: 1000,
            targetBps: 1000,
            bondBps: 1000,
            rewardBps: 1000,
            startWindow: 3600,
            minDuration: 900,
            maxDuration: 30 * 86400,
            disputeWindow: 900,
          },
        ],
        STEPS[1],
      );
      const challenge = chR.contractAddress!;
      const venue = (await make("DemoVenue", [token], STEPS[2]))
        .contractAddress!;
      const vault = (
        await make(
          "BondedVault",
          [
            {
              asset: token,
              challenge,
              venue,
              treasury: me,
              curator: me,
              lossBps: 1000,
              targetBps: 1000,
              gapBps: 100,
              bondBps: 1000,
              traderShareBps: 7000,
              vaultShareBps: 2500,
              maxDuration: 30 * 86400,
              maxAllocation: 50_000n * 10n ** 18n,
              maxActive: 10,
            },
          ],
          STEPS[3],
        )
      ).contractAddress!;
      // setVault runs once; a wallet may have sent it even when the page saw a cancel.
      const linked = (await p.readContract({
        address: venue,
        abi: abi.DemoVenue as never,
        functionName: "vault" as never,
      })) as Address;
      if (linked.toLowerCase() === vault.toLowerCase())
        setDone((d) => [...d, STEPS[4]]);
      else {
        const link = encodeFunctionData({
          abi: abi.DemoVenue,
          functionName: "setVault",
          args: [vault],
        } as never);
        const linkGas = 100_000n;
        const hash = await w.sendTransaction({
          to: venue,
          data: link,
          gas: linkGas,
          gasPrice,
          nonce: nonce++,
          type: "legacy",
        } as never);
        const lr = await p.waitForTransactionReceipt({ hash });
        if (lr.status !== "success")
          throw new Error(`Linking failed in ${hash}`);
        setDone((d) => [...d, STEPS[4]]);
      }

      const out = {
        attestor: PRIMUS,
        block: Number(chR.blockNumber),
        chainId: 97,
        challenge,
        operator: me,
        token,
        vault,
        venue,
      };
      const r = await fetch("/api/save-deployment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(out),
      });
      if (!r.ok)
        throw new Error(
          `Deployed, but saving the addresses failed: ${await r.text()}`,
        );
      localStorage.removeItem(KEY);
      setSaved(out);
    } catch (x) {
      const m = x instanceof Error ? x.message : String(x);
      setError(
        /User (rejected|denied)/.test(m)
          ? "You cancelled it in your wallet. Start again when ready."
          : m,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="desk deploy">
      <h1 className="desk__title">Deploy Unbroken to BNB Chain testnet</h1>
      <p className="desk__note">
        Five transactions from your wallet, each approved in MetaMask. About
        0.001 tBNB in gas. Your wallet becomes the curator and the demo venue’s
        operator. No key is typed on this page.
      </p>
      <ol className="steps deploy__steps">
        {STEPS.map((s, i) => (
          <li
            key={s}
            className="steps__item"
            data-state={
              done.includes(s)
                ? "done"
                : busy && done.length === i
                  ? "current"
                  : "todo"
            }
          >
            {s}
          </li>
        ))}
      </ol>
      {!me ? (
        <button className="btn btn--primary" onClick={connect}>
          Connect wallet
        </button>
      ) : saved ? (
        <div className="note note--strong">
          <p>
            Deployed and saved to <code>app/src/deployments/97.json</code>. Tell
            Claude it is done.
          </p>
          <pre className="code">{JSON.stringify(saved, null, 2)}</pre>
        </div>
      ) : (
        <button className="btn btn--primary" disabled={busy} onClick={deploy}>
          {busy
            ? "Approve each transaction in your wallet…"
            : `Deploy from ${me.slice(0, 6)}…${me.slice(-4)}`}
        </button>
      )}
      {error && (
        <p className="note note--error" role="alert">
          {error}
        </p>
      )}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Deploy />
  </StrictMode>,
);
