// Reads the demo chain every few seconds and holds the simulated Hyperliquid account.
import { useCallback, useEffect, useRef, useState } from "react";
import { maxUint256, type Address } from "viem";
import { LIVE, abi, accounts, chainNow, pub, send, type Deployment, type Role } from "./chain";
import { perpValue, type Point } from "./hl";

export const STATES = ["None", "Opened", "Active", "Passing", "Passed", "Failed", "Expired", "Cancelled"] as const;
export type State = (typeof STATES)[number];

export type Snapshot = {
  now: number; // chain seconds
  challenge: {
    state: State;
    bond: bigint;
    openedAt: number;
    startMs: number;
    passMs: number;
    passClaimedAt: number;
    startValue: number; // dollars
  };
  rules: { maxLossBps: number; targetBps: number; minDuration: number; maxDuration: number; disputeWindow: number; startWindow: number };
  vault: {
    totalAssets: bigint;
    free: bigint;
    totalShares: bigint;
    active: number;
    run: { amount: bigint; bond: bigint; end: number };
    approved: boolean;
    equity: bigint;
    backerShares: bigint;
    passUsed: boolean;
  };
  balances: Record<Role, bigint>;
  /** whether the trader's wallet has approved the challenge and the vault to pull test dollars */
  approvedSpend: boolean;
};

const read = (address: Address, contract: keyof typeof abi, functionName: string, args: readonly unknown[] = []) =>
  pub.readContract({ address, abi: abi[contract] as never, functionName: functionName as never, args: args as never }) as Promise<never>;

async function snapshot(d: Deployment): Promise<Snapshot> {
  const t = accounts.trader.address;
  const [now, run, rules, va, vf, vs, vc, vrun, appr, eq, bs, used, al1, al2, ...bals] = await Promise.all([
    chainNow(),
    read(d.challenge, "Challenge", "runs", [t]),
    Promise.all(["maxLossBps", "targetBps", "minDuration", "maxDuration", "disputeWindow", "startWindow"].map((f) => read(d.challenge, "Challenge", f))),
    read(d.vault, "BondedVault", "totalAssets"),
    read(d.vault, "BondedVault", "free"),
    read(d.vault, "BondedVault", "totalShares"),
    read(d.vault, "BondedVault", "activeCount"),
    read(d.vault, "BondedVault", "runs", [t]),
    read(d.vault, "BondedVault", "approved", [t]),
    read(d.venue, "DemoVenue", "equityOf", [t]),
    read(d.vault, "BondedVault", "sharesOf", [accounts.backer.address]),
    read(d.vault, "BondedVault", "usedPass", [t]),
    read(d.token, "DemoToken", "allowance", [t, d.challenge]),
    read(d.token, "DemoToken", "allowance", [t, d.vault]),
    ...(["desk", "trader", "backer", "watcher"] as Role[]).map((r) => read(d.token, "DemoToken", "balanceOf", [accounts[r].address])),
  ]);
  const r = run as unknown as readonly [number, bigint, bigint, bigint, bigint, bigint, bigint];
  const rl = (rules as unknown as (number | bigint)[]).map(Number);
  const vr = vrun as unknown as readonly [bigint, bigint, bigint];
  return {
    now,
    challenge: {
      state: STATES[Number(r[0])],
      bond: r[1],
      openedAt: Number(r[2]),
      startMs: Number(r[3]),
      passMs: Number(r[4]),
      passClaimedAt: Number(r[5]),
      startValue: Number(r[6]) / 1e6,
    },
    rules: { maxLossBps: rl[0], targetBps: rl[1], minDuration: rl[2], maxDuration: rl[3], disputeWindow: rl[4], startWindow: rl[5] },
    vault: {
      totalAssets: va,
      free: vf,
      totalShares: vs,
      active: Number(vc),
      run: { amount: vr[0], bond: vr[1], end: Number(vr[2]) },
      approved: appr,
      equity: eq,
      backerShares: bs,
      passUsed: Number(used) !== 0 && Number(used) === Number(r[2]),
    },
    balances: { desk: bals[0], trader: bals[1], backer: bals[2], watcher: bals[3] },
    approvedSpend: (al1 as unknown as bigint) > 10n ** 30n && (al2 as unknown as bigint) > 10n ** 30n,
  };
}

/** Demo setup on first load: test dollars for each role and token approvals. */
async function prepare(d: Deployment) {
  for (const r of ["trader", "backer", "watcher"] as Role[]) {
    const bal = (await read(d.token, "DemoToken", "balanceOf", [accounts[r].address])) as unknown as bigint;
    if (bal === 0n) await send("desk", d.token, "DemoToken", "mint", [accounts[r].address, 100_000n * 10n ** 18n]);
    for (const spender of [d.challenge, d.vault]) {
      const a = (await read(d.token, "DemoToken", "allowance", [accounts[r].address, spender])) as unknown as bigint;
      if (a === 0n) await send(r, d.token, "DemoToken", "approve", [spender, maxUint256]);
    }
  }
}

/** Live: test dollars and approvals for the connected wallet, each a wallet prompt. */
export async function setupLive(d: Deployment) {
  const me = accounts.trader.address;
  const bal = (await read(d.token, "DemoToken", "balanceOf", [me])) as unknown as bigint;
  if (bal < 1000n * 10n ** 18n) await send("trader", d.token, "DemoToken", "mint", [me, 100_000n * 10n ** 18n]);
  for (const spender of [d.challenge, d.vault]) {
    const a = (await read(d.token, "DemoToken", "allowance", [me, spender])) as unknown as bigint;
    if (a < 10n ** 30n) await send("trader", d.token, "DemoToken", "approve", [spender, maxUint256]);
  }
}

export function useDesk(d: Deployment | null, me = "") {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  // The trader's Hyperliquid account is simulated on the demo chain.
  const [value, setValueRaw] = useState(10_000);
  const [trail, setTrail] = useState<Point[]>([]);
  // The funded allocation's equity, as the demo venue reports it.
  const [fundTrail, setFundTrail] = useState<Point[]>([]);
  const ready = useRef(false);
  const lastLive = useRef(0);

  const refresh = useCallback(async () => {
    if (!d || (LIVE && !me)) return;
    try {
      if (LIVE && Date.now() - lastLive.current > 10_000) {
        // The real Hyperliquid account, read from the public API. Proofs carry their own value.
        lastLive.current = Date.now();
        const v = await perpValue(me).catch(() => NaN);
        if (Number.isFinite(v)) {
          setValueRaw(v);
          setTrail((tr) => [...tr, { t: Date.now(), v }].slice(-400));
        }
      }
      if (!LIVE && !ready.current) {
        await prepare(d);
        ready.current = true;
      }
      const s = await snapshot(d);
      setSnap(s);
      const eq = Number(s.vault.equity) / 1e18;
      setFundTrail((ft) => {
        if (s.vault.run.amount === 0n) return ft.length ? [] : ft;
        const last = ft.at(-1);
        if (last && last.v === eq) return ft;
        return [...ft, { t: Math.max(s.now * 1000, (last?.t ?? 0) + 1), v: eq }].slice(-400);
      });
      setError("");
      if (!LIVE) setTrail((tr) => (tr.length && tr.at(-1)!.t === s.now * 1000 ? tr : [...tr, { t: s.now * 1000, v: tr.at(-1)?.v ?? 10_000 }].slice(-400)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [d, me]);

  useEffect(() => {
    refresh();
    const look = () => { if (!document.hidden) refresh(); };
    const id = setInterval(look, LIVE ? 10_000 : 3000);
    document.addEventListener("visibilitychange", look);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", look); };
  }, [refresh]);

  const setValue = useCallback((v: number) => {
    const x = Math.max(0, Math.round(v * 100) / 100);
    setValueRaw(x);
    setTrail((tr) => {
      const t = (tr.at(-1)?.t ?? Date.now()) + 1;
      return [...tr, { t, v: x }].slice(-400);
    });
  }, []);

  const restartTrail = useCallback((fromMs: number) => setTrail([{ t: fromMs, v: value }]), [value]);

  return { snap, error, refresh, value, setValue, trail, restartTrail, fundTrail };
}

export type Desk = ReturnType<typeof useDesk>;
