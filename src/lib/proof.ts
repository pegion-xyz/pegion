import { MODEXP } from "@/config/chainfacts";
import { ESCROW_ADDRESS, EVIDENCE_CREDIT, escrowLive } from "@/config/contracts";
import { blindSignaturesOf, blindedMessagesOf, callOf, decodeEscrow, readCounts, readKeys, readOrders } from "@/lib/escrow";
import { rpcBatchLoose, rpcCall } from "@/lib/client";
import { decodeCredit, equal, fromHex, toHex, verifyCredit } from "@kit/protocol";

/*
 * The one-click check. Nothing here is prepared in advance: the browser verifies, then Robinhood Chain computes
 * signature^65537 mod n by eth_call, once with the signature as it is and once with one byte changed.
 */

export type ProofRow = { what: string; where: string; expected: "accepted" | "refused"; got: "accepted" | "refused"; detail: string };
export type Proof = { rows: ProofRow[]; good: Uint8Array; bad: Uint8Array; subject: string };

const flip = (b: Uint8Array) => {
  const c = b.slice();
  c[c.length >> 1] ^= 1;
  return c;
};
const word = (ok: boolean) => (ok ? "accepted" : "refused") as ProofRow["got"];

/** signature^65537 mod n, computed by the chain's precompile. */
export async function chainPublicOp(n: Uint8Array, sig: Uint8Array): Promise<Uint8Array> {
  const len = (x: number) => x.toString(16).padStart(64, "0");
  const data = `0x${len(sig.length)}${len(3)}${len(n.length)}${toHex(sig).slice(2)}010001${toHex(n).slice(2)}`;
  const out = fromHex(await rpcCall<string>("eth_call", [{ to: MODEXP, data }, "latest"]));
  if (out.length !== n.length) throw new Error("The chain did not answer the check.");
  return out;
}

async function askContract(fn: string, args: unknown[]): Promise<boolean> {
  const c = callOf(fn, args);
  const r = decodeEscrow<boolean>(fn, await rpcCall<string>(c.method, c.params));
  if (r === null) throw new Error("The contract did not answer the check.");
  return r;
}

export async function runProof(): Promise<Proof> {
  const { VECTORS, runVector } = await import("@/lib/credits/vectors");
  const v = VECTORS[0];
  const [n, sig, msg] = [fromHex(v.n), fromHex(v.blind_sig), fromHex(v.blinded_msg)];
  const local = await runVector(v);
  const rows: ProofRow[] = [
    { what: "Finished credit signature", where: "this browser", expected: "accepted", got: word(local.unblinds && local.verifies), detail: "Unblinds to the published signature and verifies." },
    { what: "Same signature, one byte changed", where: "this browser", expected: "refused", got: word(!local.refusesChange), detail: "RSASSA-PSS verification." },
  ];
  const [good, bad] = await Promise.all([chainPublicOp(n, sig), chainPublicOp(n, flip(sig))]);
  if (escrowLive()) {
    const [a, b] = await Promise.all([askContract("checkRaw", [v.n.startsWith("0x") ? v.n : `0x${v.n}`, toHex(sig), toHex(msg)]), askContract("checkRaw", [v.n.startsWith("0x") ? v.n : `0x${v.n}`, toHex(flip(sig)), toHex(msg)])]);
    rows.push({ what: "Blind signature", where: `PegionEscrow ${ESCROW_ADDRESS}`, expected: "accepted", got: word(a), detail: "checkRaw by eth_call" }, { what: "Blind signature, one byte changed", where: `PegionEscrow ${ESCROW_ADDRESS}`, expected: "refused", got: word(b), detail: "checkRaw by eth_call" });
  } else {
    rows.push({ what: "Blind signature", where: `Robinhood Chain precompile ${MODEXP}`, expected: "accepted", got: word(equal(good, msg)), detail: "sig^65537 mod n equals the blinded message" }, { what: "Blind signature, one byte changed", where: `Robinhood Chain precompile ${MODEXP}`, expected: "refused", got: word(equal(bad, msg)), detail: "the result no longer equals the blinded message" });
  }
  return { rows, good, bad, subject: "the published test credit of RFC 9474, appendix A.1" };
}

/** The same check on the newest paid order in the contract, and on the credit the team published. Null while there is none. */
export async function runLiveProof(): Promise<ProofRow[] | null> {
  if (!escrowLive()) return null;
  const counts = await readCounts(rpcBatchLoose);
  if (!counts) throw new Error("The contract could not be read.");
  const first = Math.max(1, counts.orders - 99);
  const list = counts.orders ? await readOrders(rpcBatchLoose, first, 100) : [];
  if (!list) throw new Error("The orders could not be read.");
  const order = [...list].reverse().find((o) => o.status === 2);
  const rows: ProofRow[] = [];
  if (order) {
    const [msgs, sigs] = await Promise.all([blindedMessagesOf(rpcBatchLoose, order), blindSignaturesOf(rpcBatchLoose, order)]);
    const sig = fromHex(sigs[0]);
    const [a, b] = await Promise.all([askContract("checkBlindSignature", [BigInt(order.keyId), msgs[0], toHex(sig)]), askContract("checkBlindSignature", [BigInt(order.keyId), msgs[0], toHex(flip(sig))])]);
    const where = `PegionEscrow, key ${order.keyId}`;
    rows.push({ what: `Order ${order.id}, first signature`, where, expected: "accepted", got: word(a), detail: "checkBlindSignature by eth_call" }, { what: `Order ${order.id}, one byte changed`, where, expected: "refused", got: word(b), detail: "checkBlindSignature by eth_call" });
  }
  const credit = EVIDENCE_CREDIT ? decodeCredit(EVIDENCE_CREDIT) : null;
  if (credit) {
    const [key] = await readKeys(rpcBatchLoose, [credit.keyId]);
    if (key) {
      const n = fromHex(key.modulus);
      const where = `this browser, with key ${credit.keyId} read from the contract`;
      rows.push({ what: "The team's used credit", where, expected: "accepted", got: word(await verifyCredit(credit, n)), detail: "RSASSA-PSS verification" }, { what: "The same credit, one byte changed", where, expected: "refused", got: word(await verifyCredit({ prepared: credit.prepared, signature: flip(credit.signature) }, n)), detail: "RSASSA-PSS verification" });
    }
  }
  return rows.length ? rows : null;
}
