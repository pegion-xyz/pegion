import { RSABSSA } from "@cloudflare/blindrsa-ts";
import { equal, fromHex, toBase64Url } from "@kit/protocol";
import data from "./rfc9474.json";

/* The four published test vectors of RFC 9474, appendix A, run through the same library the site uses. */

export type Vector = (typeof data.vectors)[number];
export const VECTORS: Vector[] = data.vectors;
const suites = { "RSABSSA-SHA384-PSS-Randomized": RSABSSA.SHA384.PSS.Randomized(), "RSABSSA-SHA384-PSSZERO-Randomized": RSABSSA.SHA384.PSSZero.Randomized(), "RSABSSA-SHA384-PSS-Deterministic": RSABSSA.SHA384.PSS.Deterministic(), "RSABSSA-SHA384-PSSZERO-Deterministic": RSABSSA.SHA384.PSSZero.Deterministic() } as const;
export const suiteOf = (v: Vector) => suites[v.name as keyof typeof suites];

export const vectorPublicKey = (v: Vector) => crypto.subtle.importKey("jwk", { kty: "RSA", n: toBase64Url(fromHex(v.n)), e: toBase64Url(fromHex(v.e)), alg: "PS384", ext: true }, { name: "RSA-PSS", hash: "SHA-384" }, true, ["verify"]);

export type VectorResult = { name: string; unblinds: boolean; verifies: boolean; refusesChange: boolean };

/** Unblinds the published blind signature, compares it with the published signature, verifies it, and tries one changed byte. */
export async function runVector(v: Vector): Promise<VectorResult> {
  const suite = suiteOf(v);
  const key = await vectorPublicKey(v);
  const prepared = fromHex(v.prepared_msg);
  const sig = await suite.finalize(key, prepared, fromHex(v.blind_sig), fromHex(v.inv));
  const changed = fromHex(v.sig);
  changed[changed.length >> 1] ^= 1;
  return { name: v.name, unblinds: equal(sig, fromHex(v.sig)), verifies: await suite.verify(key, fromHex(v.sig), prepared), refusesChange: !(await suite.verify(key, changed, prepared)) };
}
