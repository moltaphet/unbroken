// Step 1, no zkTLS: calls Binance directly and checks the response shape prove.js relies on.
// Prints your own balances; prints the uid only as presence.
import "dotenv/config";
import { accountRequest, snapshotRequest, dayWindow, keysFromEnv, call, pickSnapshot } from "./binance.js";

const keys = keysFromEnv(process.env);
const window = dayWindow(process.env.DAY);
const account = await call(accountRequest(keys));
console.log("uid present   ", account.uid !== undefined);
const body = await call(snapshotRequest(keys, window));
const { usdtIndex, snapshot } = pickSnapshot(body, window);
console.log("day           ", window.day);
console.log("updateTime    ", new Date(snapshot.updateTime).toISOString());
console.log("assets        ", JSON.stringify(snapshot.data.assets));
console.log("USDT index    ", usdtIndex);
console.log("open positions", (snapshot.data.position ?? []).length);
