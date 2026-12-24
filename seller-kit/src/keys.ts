import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { MODULUS_BYTES, blindSign, fromBase64Url, importPublicKey, modulusProblem, toHex, type Hex } from "./protocol.ts";

const PSS = { name: "RSA-PSS", hash: "SHA-384" } as const;

/** First and last line of a PKCS#8 file. */
const armor = (edge: "BEGIN" | "END") => `-----${edge} PRIVATE KEY-----`;

export type SignerKey = { modulus: Hex; n: Uint8Array; publicKey: CryptoKey; sign: (blinded: Uint8Array) => Promise<Uint8Array> };

function leftPad(b: Uint8Array): Uint8Array {
  if (b.length >= MODULUS_BYTES) return b;
  const out = new Uint8Array(MODULUS_BYTES);
  out.set(b, MODULUS_BYTES - b.length);
  return out;
}

/** Reads one PKCS#8 PEM file. The private key stays in this process. */
export async function loadKey(file: string): Promise<SignerKey> {
  const pem = readFileSync(file, "utf8");
  const m = new RegExp(`${armor("BEGIN")}([\\s\\S]+?)${armor("END")}`).exec(pem);
  if (!m) throw new Error(`${file}: expected a PKCS#8 PEM ("BEGIN PRIVATE KEY").`);
  const der = Uint8Array.from(Buffer.from(m[1].replace(/\s/g, ""), "base64"));
  const privateKey = await crypto.subtle.importKey("pkcs8", der, PSS, true, ["sign"]);
  const jwk = await crypto.subtle.exportKey("jwk", privateKey);
  if (jwk.e !== "AQAB") throw new Error(`${file}: the public exponent must be 65537.`);
  const n = leftPad(fromBase64Url(jwk.n ?? ""));
  const bad = modulusProblem(n);
  if (bad) throw new Error(`${file}: ${bad}`);
  return { modulus: toHex(n), n, publicKey: await importPublicKey(n), sign: (b) => blindSign(privateKey, n, b) };
}

/** Every *.pem in a folder. Keep retired keys there for as long as you honour their credits. */
export async function loadKeys(dir: string): Promise<{ keys: SignerKey[]; warnings: string[] }> {
  const warnings: string[] = [];
  const keys: SignerKey[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".pem")).sort()) {
    const path = join(dir, f);
    if (statSync(path).mode & 0o077) warnings.push(`${f} can be read by other users of this machine; chmod 600 it.`);
    keys.push(await loadKey(path));
  }
  return { keys, warnings };
}

/** A new RSA-2048 key, e = 65537, from WebCrypto. */
export async function generateKeyPem(): Promise<{ pem: string; modulus: Hex }> {
  const pair = (await crypto.subtle.generateKey({ ...PSS, modulusLength: 2048, publicExponent: Uint8Array.of(1, 0, 1) }, true, ["sign", "verify"])) as CryptoKeyPair;
  const der = Buffer.from(await crypto.subtle.exportKey("pkcs8", pair.privateKey)).toString("base64");
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  return { pem: `${armor("BEGIN")}\n${der.match(/.{1,64}/g)!.join("\n")}\n${armor("END")}\n`, modulus: toHex(leftPad(fromBase64Url(jwk.n ?? ""))) };
}
