// Independent check of a Primus signature: keccak256, secp256k1 recovery and the encoding used
// by PrimusZKTLS.sol. Deliberately does not use the SDK, so it cannot inherit an SDK mistake.
const M = (1n << 64n) - 1n;
const rot = (x, n) => (n ? ((x << BigInt(n)) | (x >> BigInt(64 - n))) & M : x);
const RC = [], R = Array(25).fill(0);
{ let r = 1; for (let i = 0; i < 24; i++) { let c = 0n; for (let j = 0; j < 7; j++) { if (r & 1) c |= 1n << BigInt((1 << j) - 1); r = (r << 1) ^ (r & 0x80 ? 0x171 : 0); } RC.push(c); } }
{ let x = 1, y = 0; for (let t = 0; t < 24; t++) { R[x + 5 * y] = (((t + 1) * (t + 2)) / 2) % 64; [x, y] = [y, (2 * x + 3 * y) % 5]; } }
export function keccak256(bytes) {
  const rate = 136, n = Math.floor(bytes.length / rate) * rate + rate, b = Buffer.alloc(n);
  Buffer.from(bytes).copy(b); b[bytes.length] ^= 1; b[n - 1] ^= 0x80;
  let s = Array(25).fill(0n);
  for (let o = 0; o < n; o += rate) {
    for (let i = 0; i < 17; i++) s[i] ^= b.readBigUInt64LE(o + i * 8);
    for (const rc of RC) {
      const c = [0, 1, 2, 3, 4].map((x) => s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20]);
      s = s.map((v, i) => v ^ c[((i % 5) + 4) % 5] ^ rot(c[((i % 5) + 1) % 5], 1));
      const p = Array(25);
      for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) p[y + 5 * ((2 * x + 3 * y) % 5)] = rot(s[x + 5 * y], R[x + 5 * y]);
      s = p.map((v, i) => { const y = i - (i % 5); return v ^ (~p[y + ((i + 1) % 5)] & M & p[y + ((i + 2) % 5)]); });
      s[0] ^= rc;
    }
  }
  const out = Buffer.alloc(32); for (let i = 0; i < 4; i++) out.writeBigUInt64LE(s[i], i * 8); return out;
}
const P = 2n ** 256n - 2n ** 32n - 977n, N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const G = [0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n, 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n];
const mod = (a, m = P) => ((a % m) + m) % m;
const pow = (b, e, m = P) => { let r = 1n; for (b = mod(b, m); e; e >>= 1n, b = (b * b) % m) if (e & 1n) r = (r * b) % m; return r; };
const inv = (a, m = P) => pow(a, m - 2n, m);
const add = (a, b) => {
  if (!a) return b; if (!b) return a;
  if (a[0] === b[0] && mod(a[1] + b[1]) === 0n) return null;
  const l = a[0] === b[0] ? mod(3n * a[0] * a[0] * inv(2n * a[1])) : mod((b[1] - a[1]) * inv(mod(b[0] - a[0])));
  const x = mod(l * l - a[0] - b[0]); return [x, mod(l * (a[0] - x) - a[1])];
};
export const mul = (p, k) => { let r = null; for (; k; k >>= 1n, p = add(p, p)) if (k & 1n) r = add(r, p); return r; };
const b32 = (x) => Buffer.from(x.toString(16).padStart(64, "0"), "hex");
export const address = ([x, y]) => "0x" + keccak256(Buffer.concat([b32(x), b32(y)])).subarray(12).toString("hex");
export function recover(hash, sig) {
  if (!/^0x[0-9a-fA-F]{130}$/.test(sig)) throw new Error("signature must be 65 bytes");
  const r = BigInt("0x" + sig.slice(2, 66)), s = BigInt("0x" + sig.slice(66, 130)); let v = parseInt(sig.slice(130), 16); if (v >= 27) v -= 27;
  if (v > 1 || !r || !s || r >= N || s > N / 2n) throw new Error("invalid or malleable signature");
  let y = pow(r ** 3n + 7n, (P + 1n) / 4n); if (mod(y * y) !== mod(r ** 3n + 7n)) throw new Error("bad r"); if (Number(y & 1n) !== v) y = P - y;
  const i = inv(r, N); return address(add(mul(G, mod(-BigInt("0x" + hash.toString("hex")) * i, N)), mul([r, y], mod(s * i, N))));
}
/** Test helper: deterministic nonce supplied by the caller. Never use with a real key. */
export function signForTest(hash, d, k) {
  const p = mul(G, k), r = mod(p[0], N); let s = mod(inv(k, N) * (BigInt("0x" + hash.toString("hex")) + r * d), N), v = Number(p[1] & 1n);
  if (s > N / 2n) { s = N - s; v ^= 1; }
  return "0x" + b32(r).toString("hex") + b32(s).toString("hex") + (27 + v).toString(16);
}
export const addressOf = (d) => address(mul(G, d));
const str = (s) => { if (typeof s !== "string") throw new Error("signed field is not a string"); return Buffer.from(s); };
export function encodeAttestation(a) {
  const q = a.request, u = Buffer.alloc(8); u.writeBigUInt64BE(BigInt(a.timestamp));
  const resolves = a.reponseResolve.flatMap((r) => [r.keyName, r.parseType, r.parsePath].map(str));
  return keccak256(Buffer.concat([Buffer.from(a.recipient.slice(2), "hex"),
    keccak256(Buffer.concat([q.url, q.header, q.method, q.body].map(str))), keccak256(Buffer.concat(resolves)),
    str(a.data), str(a.attConditions), u, str(a.additionParams)]));
}
