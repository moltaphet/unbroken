// LOCAL DEMO wiring: anvil's public test keys stand in for wallets, and a demo key signs
// attestations in place of Primus. Nothing here is safe for real money.
import {
  createPublicClient,
  createWalletClient,
  http,
  type Address,
  type Hex,
  BaseError,
  ContractFunctionRevertedError,
  formatUnits,
  parseUnits,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { foundry } from "viem/chains";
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
  demoAttestor: Address;
};

const RPC = "http://127.0.0.1:8545";
export const pub = createPublicClient({ chain: foundry, transport: http(RPC) });

// anvil accounts 0, 2, 3, 4 (account 1 is the demo attestor)
const KEYS = {
  desk: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  trader: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  backer: "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  watcher: "0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a",
} as const satisfies Record<string, Hex>;
export const DEMO_ATTESTOR_KEY: Hex = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";

export type Role = keyof typeof KEYS;
export const accounts = Object.fromEntries(
  Object.entries(KEYS).map(([r, k]) => [r, privateKeyToAccount(k)]),
) as Record<Role, ReturnType<typeof privateKeyToAccount>>;

export const wallet = (role: Role) =>
  createWalletClient({ account: accounts[role], chain: foundry, transport: http(RPC) });

export async function loadDeployment(): Promise<Deployment | null> {
  try {
    const r = await fetch("/deployment.json", { cache: "no-store" });
    if (!r.ok) return null;
    const d = (await r.json()) as Deployment;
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
      account: accounts[role],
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
    if (e.message.includes("fetch") || e.message.includes("HTTP request failed")) {
      return "The local chain is not running. Start it with the command in the README.";
    }
    return e.shortMessage;
  }
  return e instanceof Error ? e.message : String(e);
}

/** Moves the local chain's clock forward. */
export async function skip(seconds: number) {
  await pub.request({ method: "evm_increaseTime" as never, params: [seconds] as never });
  await pub.request({ method: "evm_mine" as never, params: [] as never });
}

export async function chainNow(): Promise<number> {
  return Number((await pub.getBlock()).timestamp);
}

export const usd = (x: bigint, digits = 2) =>
  Number(formatUnits(x, 18)).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const toUnits = (s: string) => parseUnits(s || "0", 18);
