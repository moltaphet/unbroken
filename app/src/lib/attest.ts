// Builds an attestation in exactly the shape AccountProof checks, signed by the DEMO attestor.
// With Primus, this object comes from the Primus SDK instead and is signed by Primus.
import { concat, encodePacked, keccak256, stringToHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { DEMO_ATTESTOR_KEY } from "./chain";

const CONDITIONS =
  '[{"op":"REVEAL_STRING","field":"$.marginSummary.accountValue","reveal_id":"accountValue"},{"op":"REVEAL_STRING","field":"$.time","reveal_id":"time"}]';
const PARAMS = '{"algorithmType":"proxytls"}';
const URL = "https://api.hyperliquid.xyz/info";

export const bodyFor = (account: Address) =>
  `{"type":"clearinghouseState","user":"${account.toLowerCase()}"}`;

/** `value` in dollars as shown, e.g. "10432.50"; `timeMs` is the chain's clock. */
export async function demoAttestation(account: Address, value: string, timeMs: number, recipient: Address) {
  const request = { url: URL, header: "", method: "POST", body: bodyFor(account) };
  const reponseResolve = [
    { keyName: "accountValue", parseType: "", parsePath: "$.marginSummary.accountValue" },
    { keyName: "time", parseType: "", parsePath: "$.time" },
  ];
  const data = `{"accountValue":"${value}","time":${timeMs}}`;
  const timestamp = BigInt(timeMs + 1500);
  const resolves = concat(reponseResolve.flatMap((r) => [r.keyName, r.parseType, r.parsePath]).map((s) => stringToHex(s)));
  const hash = keccak256(
    encodePacked(
      ["address", "bytes32", "bytes32", "string", "string", "uint64", "string"],
      [
        recipient,
        keccak256(encodePacked(["string", "string", "string", "string"], [request.url, request.header, request.method, request.body])),
        keccak256(resolves),
        data,
        CONDITIONS,
        timestamp,
        PARAMS,
      ],
    ),
  );
  const signer = privateKeyToAccount(DEMO_ATTESTOR_KEY);
  const signature: Hex = await signer.sign({ hash });
  return {
    recipient,
    request,
    reponseResolve,
    data,
    attConditions: CONDITIONS,
    timestamp,
    additionParams: PARAMS,
    attestors: [{ attestorAddr: signer.address, url: "demo" }],
    signatures: [signature],
  };
}

/** Live: a real Primus attestation from /api/prove, bound to `recipient`. Takes 10 to 30 seconds. */
export async function liveAttestation(account: Address, recipient: Address) {
  const r = await fetch("/api/prove", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ account, recipient }),
  });
  const j = await r.json().catch(() => ({ error: `The proof service answered ${r.status}.` }));
  if (!r.ok) throw new Error(j.error ?? `The proof service answered ${r.status}.`);
  type Resolve = { keyName: string; parseType: string; parsePath: string };
  return {
    recipient: j.recipient as Address,
    request: { url: j.request.url as string, header: j.request.header as string, method: j.request.method as string, body: j.request.body as string },
    reponseResolve: (j.reponseResolve as Resolve[]).map((x) => ({ keyName: x.keyName, parseType: x.parseType, parsePath: x.parsePath })),
    data: j.data as string,
    attConditions: j.attConditions as string,
    timestamp: BigInt(j.timestamp),
    additionParams: j.additionParams as string,
    attestors: (j.attestors as { attestorAddr: Address; url: string }[]).map((a) => ({ attestorAddr: a.attestorAddr, url: a.url })),
    signatures: j.signatures as Hex[],
  };
}

/** The value a live proof carries, in dollars. */
export function proofValue(att: { data: string }): number {
  return Number(/"accountValue":"(-?[\d.]+)"/.exec(att.data)?.[1] ?? NaN);
}
