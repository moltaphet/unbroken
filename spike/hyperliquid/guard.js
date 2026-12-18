// SDK 0.3.8 was published pointing at Primus's TEST servers and a different attestor. Refuse to
// run, before the SDK or the app secret is touched, unless every endpoint is production.
import { ATTESTOR } from "./account.js";

// Compare scheme and host: ws:// to the right host would still be wrong.
const origin = (u) => { try { const x = new URL(u); return `${x.protocol}//${x.host}`; } catch { return String(u); } };
function pin(obj, keys, want) {
  for (const k of keys) if (origin(obj?.[k]) !== want) throw new Error(`${k} is not production: ${origin(obj?.[k])}`);
}

/** Static config, checked before any SDK code runs. */
export function assertProduction(env) {
  pin(env, ["PRIMUS_PROXY_URL", "PRIMUS_MPC_URL", "PROXY_URL"], "wss://api2.padolabs.org");
  pin(env, ["BASE_SERVICE_URL", "BASEAPI"], "https://api.padolabs.org");
  if (String(env.PADO_ADDRESS).toLowerCase() !== ATTESTOR) throw new Error(`unexpected attestor: ${env.PADO_ADDRESS}`);
}

/** init() replaces the static URLs with a list fetched from the network, so check them again
 *  after init and before anything is signed or sent. */
export function assertNodes(algoUrls) {
  pin(algoUrls, ["primusProxyUrl", "primusMpcUrl", "proxyUrl"], "wss://api2.padolabs.org");
}
