// What is asked of Primus, and the checks on what comes back. Pure, so it can be tested offline.

export function proofSpec(usdtIndex) {
  const vo = "$.snapshotVos[0]";
  const json = (keyName, parsePath) => ({ keyName, parseType: "json", parsePath });
  return {
    responseResolves: [
      [json("uidHash", "$.uid")],
      [
        json("updateTime", `${vo}.updateTime`),
        json("asset", `${vo}.data.assets[${usdtIndex}].asset`),
        // walletBalance, not marginBalance: Binance documents the latter as "can ignore".
        json("walletBalance", `${vo}.data.assets[${usdtIndex}].walletBalance`),
      ],
    ],
    // SDK 0.3.8 ignores `op` on a response resolve. Hashing only happens through a condition
    // whose `field` equals the keyName; without this the raw uid would be revealed.
    attConditions: [
      [{ field: "uidHash", op: "SHA256_EX" }],
      ["updateTime", "asset", "walletBalance"].map((field) => ({ field, op: "REVEAL_STRING" })),
    ],
  };
}

/** True if any of the secrets appears anywhere in the value. */
export const leaks = (value, secret) => JSON.stringify(value).includes(String(secret));

/** Throws unless the uid came back hashed. Never puts the uid in the message. */
export function assertUidHidden(attestation, uid) {
  if (leaks(attestation, uid)) throw new Error("the attestation contains the RAW uid; not saved");
  const hash = String(JSON.parse(attestation.data).uidHash ?? "");
  if (!/^(0x)?[0-9a-fA-F]{64}$/.test(hash)) throw new Error("uidHash is not a 32-byte hash; not saved");
}
