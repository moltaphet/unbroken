// Two modes, chosen at build time:
//  - local (default): anvil's public test keys stand in for wallets and a demo key signs in place
//    of Primus. Nothing here is safe for real money.
//  - live (VITE_NETWORK=bsc-testnet): BNB Smart Chain testnet, the visitor's own browser wallet,
//    and real Primus proofs from /api/prove. Test dollars only.
import {
  createPublicClient,
  createWalletClient,
  custom,
  fallback,
  http,
  type Address,
  type Hex,
  BaseError,
  ContractFunctionRevertedError,
  formatUnits,
  parseUnits,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet, foundry } from "viem/chains";
import abis from "../abi.json";

export const abi = abis as unknown as {
  Challenge: readonly unknown[];
  BondedVault: readonly unknown[];
  DemoToken: readonly unknown[];
  DemoVenue: readonly unknown[];
};

export type Deployment = {
  chainId: number;
  token: Address;
  challenge: Address;
  vault: Address;
  venue: Address;
  demoAttestor?: Address;
  /** live only: the deployer, who is also curator and demo venue operator */
  operator?: Address;
  /** live only: deployment block, where event scans start */
  block?: number;
};

export const LIVE = import.meta.env.VITE_NETWORK === "bsc-testnet";
const CHAIN = LIVE ? bscTestnet : foundry;
// VITE_RPC lets a local rehearsal point the live build at a local chain with chain id 97.
// Free public RPCs run out of quota or time out, so a failed call moves on to the next one.
const RPCS: string[] = import.meta.env.VITE_RPC
  ? [import.meta.env.VITE_RPC]
  : LIVE
    ? ["https://97.rpc.thirdweb.com", "https://bsc-testnet-rpc.publicnode.com", "https://bsc-testnet.drpc.org", "https://bsc-testnet-dataseed.bnbchain.org"]
    : ["http://127.0.0.1:8545"];
const RPC = RPCS[0];
export const EXPLORER = "https://testnet.bscscan.com";
// Testnet: reads made together go out as one Multicall3 call, so public RPC rate limits hold.
export const pub = createPublicClient({ chain: CHAIN, transport: fallback(RPCS.map((u) => http(u, { timeout: 6_000, retryCount: 0 })), { retryCount: 2 }), batch: LIVE ? { multicall: { wait: 16 } } : undefined });

// anvil accounts 0, 2, 3, 4 (account 1 is the demo attestor)
const KEYS = {
  desk: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  trader: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  backer: "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  watcher: "0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a",
} as const satisfies Record<string, Hex>;
export const DEMO_ATTESTOR_KEY: Hex = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";

export type Role = keyof typeof KEYS;
const local = Object.fromEntries(
  Object.entries(KEYS).map(([r, k]) => [r, privateKeyToAccount(k)]),
) as Record<Role, ReturnType<typeof privateKeyToAccount>>;

/** Who plays each role. Live, every role is the visitor's connected wallet. */
export const accounts: Record<Role, { address: Address }> = LIVE
  ? { desk: { address: "0x" }, trader: { address: "0x" }, backer: { address: "0x" }, watcher: { address: "0x" } }
  : local;

type Eip1193 = { request(a: { method: string; params?: unknown[] }): Promise<unknown>; on?(e: string, f: () => void): void };
const injected = () => (globalThis as { ethereum?: Eip1193 }).ethereum;

export const wallet = (role: Role) =>
  LIVE
    ? createWalletClient({ account: accounts[role].address, chain: CHAIN, transport: custom(injected()!) })
    : createWalletClient({ account: local[role], chain: CHAIN, transport: http(RPC) });

/** Live only: asks the browser wallet for an account on BSC testnet. */
export async function connect(): Promise<Address> {
  const eth = injected();
  if (!eth) throw new Error("No browser wallet found. Install one, such as MetaMask or Rabby, and reload.");
  const [a] = (await eth.request({ method: "eth_requestAccounts" })) as Address[];
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x61" }] });
  } catch (e) {
    if ((e as { code?: number }).code !== 4902) throw new Error("Switch your wallet to BNB Smart Chain testnet and try again.");
    await eth.request({
      method: "wallet_addEthereumChain",
      params: [{ chainId: "0x61", chainName: "BNB Smart Chain Testnet", nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 }, rpcUrls: [RPC], blockExplorerUrls: [EXPLORER] }],
    });
  }
  for (const r of Object.keys(accounts) as Role[]) accounts[r] = { address: a };
  eth.on?.("accountsChanged", () => location.reload());
  eth.on?.("chainChanged", () => location.reload());
  return a;
}

const deployments = import.meta.glob<{ default: Deployment }>("../deployments/*.json", { eager: true });

export async function loadDeployment(): Promise<Deployment | null> {
  try {
    let d: Deployment;
    if (LIVE) {
      const m = deployments["../deployments/97.json"];
      if (!m) return null;
      // The committed file is the record of the testnet deployment; a busy public RPC must not hide it.
      return m.default;
    } else {
      const r = await fetch("/deployment.json", { cache: "no-store" });
      if (!r.ok) return null;
      d = (await r.json()) as Deployment;
    }
    const code = await pub.getCode({ address: d.vault });
    return code && code !== "0x" ? d : null;
  } catch {
    return null;
  }
}

/** Sends a transaction and waits for it. Throws an Error with a plain message on revert. */
export async function send(
  role: Role,
  address: Address,
  contract: keyof typeof abi,
  functionName: string,
  args: readonly unknown[] = [],
) {
  try {
    const { request } = await pub.simulateContract({
      account: LIVE ? accounts[role].address : local[role],
      address,
      abi: abi[contract] as never,
      functionName: functionName as never,
      args: args as never,
    });
    const hash = await wallet(role).writeContract(request as never);
    await pub.waitForTransactionReceipt({ hash });
    return hash;
  } catch (e) {
    throw new Error(explain(e));
  }
}

const MESSAGES: Record<string, string> = {
  WrongState: "That step is not available in the current state.",
  TooEarly: "Too early. Skip ahead in time and try again.",
  TooLate: "The window for this step has closed.",
  OutOfWindow: "This proof was taken outside the time this step accepts.",
  BondTooSmall: "The bond is below 10% of the starting value.",
  NotBelowFloor: "The account is not below its loss line, so there is no loss to prove.",
  BelowTarget: "The account has not reached its target yet.",
  NotRecipient: "This proof names someone else as its recipient.",
  NotPassed: "Only a trader whose challenge has passed can take capital.",
  PassAlreadyUsed: "This pass has already been used for funding.",
  NotApproved: "The curator has not approved this trader yet.",
  NotEnoughFree: "Not enough unallocated capital in the vault.",
  TooLarge: "That amount is above the vault's limit per trader.",
  CannotStopYet: "This run has not reached its loss limit, its target, or its end.",
  AlreadyFunded: "This trader already has an open allocation.",
  WrongBody: "This proof is for a different account.",
  WrongAttestor: "This proof was not signed by the expected attestor.",
  TimeMismatch: "The proof's timestamp and the account's time disagree.",
};

export function explain(e: unknown): string {
  if (e instanceof BaseError) {
    const rev = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (rev instanceof ContractFunctionRevertedError) {
      const name = rev.data?.errorName ?? "";
      return MESSAGES[name] ?? (name ? `Refused by the contract: ${name}.` : rev.shortMessage);
    }
    if (e.message.includes("User rejected") || e.message.includes("User denied")) return "You cancelled it in your wallet.";
    if (e.message.includes("insufficient funds")) return "Your wallet needs a little tBNB for gas. The BNB Chain testnet faucet gives it free.";
    if (e.message.includes("fetch") || e.message.includes("HTTP request failed")) {
      return LIVE ? "Could not reach BNB Smart Chain testnet. Try again in a moment." : "The local chain is not running. Start it with the command in the README.";
    }
    return e.shortMessage;
  }
  return e instanceof Error ? e.message : String(e);
}

/** Moves the local chain's clock forward. Live, time is real and this is not offered. */
export async function skip(seconds: number) {
  if (LIVE) throw new Error("On testnet time is real. Come back when the clock runs out.");
  await pub.request({ method: "evm_increaseTime" as never, params: [seconds] as never });
  await pub.request({ method: "evm_mine" as never, params: [] as never });
}

export async function chainNow(): Promise<number> {
  return Number((await pub.getBlock()).timestamp);
}

export const usd = (x: bigint, digits = 2) =>
  Number(formatUnits(x, 18)).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const toUnits = (s: string) => parseUnits(s || "0", 18);
