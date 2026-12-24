/*
 * The credit format, shared by the site and the seller kit. The cryptography is RSABSSA-SHA384-PSS-Randomized (RFC 9474) from
 * @cloudflare/blindrsa-ts (Apache-2.0) and WebCrypto; this file only builds messages, checks sizes and packs bytes.
 *
 * A credit = 32 random bytes || body, plus an RSASSA-PSS signature over it. The body is the same for every credit of one key, so
 * nothing in it tells two buyers apart; the 32 random bytes are the credit's identity on the seller's spent list.
 */
import { RSABSSA } from "@cloudflare/blindrsa-ts";

export type Hex = `0x${string}`;
export type CreditScope = { chainId: number; escrow: Hex; serviceId: number; keyId: number };
export type Credit = CreditScope & { prepared: Uint8Array; signature: Uint8Array };
/** What the buyer's browser keeps between paying and receiving. `inv` is the secret that links an order to its credits. */
export type Blinded = { prepared: Uint8Array; inv: Uint8Array; blinded: Uint8Array };

export const MODULUS_BYTES = 256;
export const PREFIX_BYTES = 32;
const TAG = new TextEncoder().encode("PEGION-CREDIT-v1");
export const BODY_BYTES = TAG.length + 8 + 20 + 8 + 8;
export const PREPARED_BYTES = PREFIX_BYTES + BODY_BYTES;
export const TOKEN_PREFIX = "pegion1_";
const TOKEN_BYTES = PREPARED_BYTES + MODULUS_BYTES;
/** base64url length of a token, without the prefix (no padding). */
export const TOKEN_CHARS = Math.ceil((TOKEN_BYTES * 4) / 3);

const suite = RSABSSA.SHA384.PSS.Randomized();
const PSS = { name: "RSA-PSS", hash: "SHA-384" } as const;

// ------------------------------------------------------------------ bytes

export function toHex(b: Uint8Array): Hex {
  let s = "0x";
  for (const x of b) s += x.toString(16).padStart(2, "0");
  return s as Hex;
}

export function fromHex(h: string): Uint8Array<ArrayBuffer> {
  const s = h.startsWith("0x") ? h.slice(2) : h;
  if (s.length % 2 || !/^[0-9a-fA-F]*$/.test(s)) throw new Error("Not hex.");
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(2 * i, 2 * i + 2), 16);
  return out;
}

export function toBase64Url(b: Uint8Array): string {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(s: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("Not base64url.");
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function equal(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const u64 = (n: number) => {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error("Number out of range.");
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(n));
  return b;
};

const toBig = (b: Uint8Array) => BigInt(toHex(b));

// ------------------------------------------------------------------- keys

const SMALL_PRIMES = (() => {
  const out: bigint[] = [];
  for (let n = 3; n < 5000; n += 2) if (out.every((p) => BigInt(n) % p !== 0n)) out.push(BigInt(n));
  return out;
})();

/** Why a modulus is refused, or null. It cannot prove that a key was made honestly; nobody can see that from the modulus. */
export function modulusProblem(n: Uint8Array): string | null {
  if (n.length !== MODULUS_BYTES) return `The modulus must be exactly ${MODULUS_BYTES} bytes (RSA-2048).`;
  if (n[0] < 0x80) return "The modulus is shorter than 2048 bits.";
  if ((n[n.length - 1] & 1) === 0) return "The modulus is even.";
  const v = toBig(n);
  if (SMALL_PRIMES.some((p) => v % p === 0n)) return "The modulus has a small factor.";
  return null;
}

/** Public key for a modulus read from the contract. The exponent is 65537, fixed by the contract. */
export function importPublicKey(n: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey("jwk", { kty: "RSA", n: toBase64Url(n), e: "AQAB", alg: "PS384", ext: true }, PSS, true, ["verify"]);
}

// ---------------------------------------------------------------- credits

export function creditBody(s: CreditScope): Uint8Array<ArrayBuffer> {
  const escrow = fromHex(s.escrow);
  if (escrow.length !== 20) throw new Error("Bad escrow address.");
  return concat(TAG, u64(s.chainId), escrow, u64(s.serviceId), u64(s.keyId));
}

/** Buyer, before paying: a fresh message and its blinded form. Only `blinded` ever leaves the browser. */
export async function blindCredit(scope: CreditScope, n: Uint8Array): Promise<Blinded> {
  const bad = modulusProblem(n);
  if (bad) throw new Error(bad);
  const key = await importPublicKey(n);
  const prepared = suite.prepare(creditBody(scope));
  const { blindedMsg, inv } = await suite.blind(key, prepared);
  return { prepared, inv, blinded: blindedMsg };
}

/** Buyer, after the order is fulfilled: removes the blinding and checks the result. Throws when the signature is not valid. */
export async function finalizeCredit(scope: CreditScope, n: Uint8Array, b: Pick<Blinded, "prepared" | "inv">, blindSig: Uint8Array): Promise<Credit> {
  const key = await importPublicKey(n);
  const signature = await suite.finalize(key, b.prepared, blindSig, b.inv);
  return { ...scope, prepared: b.prepared, signature };
}

/** Seller: signs one blinded message with the library's BlindSign. Refuses sizes and values the contract would refuse. */
export async function blindSign(privateKey: CryptoKey, n: Uint8Array, blinded: Uint8Array): Promise<Uint8Array> {
  if (blinded.length !== MODULUS_BYTES || n.length !== MODULUS_BYTES) throw new Error("Blinded message must be 256 bytes.");
  const m = toBig(blinded);
  const N = toBig(n);
  if (m < 2n || m >= N - 1n) throw new Error("Blinded message out of range.");
  return suite.blindSign(privateKey, blinded);
}

export function encodeCredit(c: Pick<Credit, "prepared" | "signature">): string {
  if (c.prepared.length !== PREPARED_BYTES || c.signature.length !== MODULUS_BYTES) throw new Error("Bad credit size.");
  return TOKEN_PREFIX + toBase64Url(concat(c.prepared, c.signature));
}

/** Exact size, exact alphabet, one accepted spelling per credit. Returns null for anything else. */
export function decodeCredit(token: string): Credit | null {
  if (typeof token !== "string" || !token.startsWith(TOKEN_PREFIX) || token.length !== TOKEN_PREFIX.length + TOKEN_CHARS) return null;
  let raw: Uint8Array<ArrayBuffer>;
  try {
    raw = fromBase64Url(token.slice(TOKEN_PREFIX.length));
  } catch {
    return null;
  }
  if (raw.length !== TOKEN_BYTES || TOKEN_PREFIX + toBase64Url(raw) !== token) return null;
  const prepared = raw.slice(0, PREPARED_BYTES);
  const body = prepared.subarray(PREFIX_BYTES);
  if (!equal(body.subarray(0, TAG.length), TAG)) return null;
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const num = (at: number) => {
    const v = view.getBigUint64(at);
    return v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : -1;
  };
  const chainId = num(TAG.length);
  const serviceId = num(TAG.length + 28);
  const keyId = num(TAG.length + 36);
  if (chainId < 0 || serviceId < 0 || keyId < 0) return null;
  return { chainId, escrow: toHex(body.slice(TAG.length + 8, TAG.length + 28)), serviceId, keyId, prepared, signature: raw.slice(PREPARED_BYTES) };
}

/** RSASSA-PSS-VERIFY with the exact salt length, through WebCrypto. False for a wrong size or a value not below n. */
export async function verifyCredit(c: Pick<Credit, "prepared" | "signature">, n: Uint8Array): Promise<boolean> {
  if (c.signature.length !== n.length || toBig(c.signature) >= toBig(n)) return false;
  return suite.verify(await importPublicKey(n), c.signature, c.prepared);
}

/** The credit's entry on the spent list: SHA-256 of the signed message (not of the signature or the text form). */
export async function creditId(c: Pick<Credit, "prepared">): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", c.prepared.slice().buffer));
}
