import assert from "node:assert/strict";
import { before, test } from "node:test";
import { blindCredit, blindSign, creditId, decodeCredit, encodeCredit, equal, finalizeCredit, fromHex, modulusProblem, toBase64Url, toHex, verifyCredit, TOKEN_PREFIX, type Credit } from "../src/protocol.ts";
import type { SignerKey } from "../src/keys.ts";
import { newKey, scope } from "./helpers.ts";

let key: SignerKey;
let credit: Credit;
before(async () => {
  key = await newKey();
  const b = await blindCredit(scope(), key.n);
  credit = await finalizeCredit(scope(), key.n, b, await key.sign(b.blinded));
});
const bigToBytes = (v: bigint) => fromHex(v.toString(16).padStart(512, "0"));
const N = () => BigInt(toHex(key.n));

test("a credit survives its text form and verifies", async () => {
  const back = decodeCredit(encodeCredit(credit));
  assert.ok(back);
  assert.deepEqual({ c: back.chainId, s: back.serviceId, k: back.keyId, e: back.escrow }, { c: 4663, s: 1, k: 1, e: scope().escrow });
  assert.equal(await verifyCredit(back, key.n), true);
});

test("what the seller signs shares nothing with the credit it later sees", async () => {
  const a = await blindCredit(scope(), key.n);
  const sig = await key.sign(a.blinded);
  const c = await finalizeCredit(scope(), key.n, a, sig);
  assert.equal(equal(a.blinded, c.signature), false);
  assert.equal(equal(sig, c.signature), false);
  const seen = toHex(a.blinded) + toHex(sig);
  assert.equal(seen.includes(toHex(c.prepared.slice(0, 32)).slice(2)), false);
  // The same message blinded twice looks different each time, and two credits differ only in their 32 random bytes.
  const b = await blindCredit(scope(), key.n);
  assert.equal(equal(a.blinded, b.blinded), false);
  assert.deepEqual(a.prepared.slice(32), b.prepared.slice(32));
});

test("one changed byte anywhere is refused", async () => {
  for (const at of [0, 31, 40, 91]) {
    const prepared = credit.prepared.slice();
    prepared[at] ^= 1;
    assert.equal(await verifyCredit({ prepared, signature: credit.signature }, key.n), false);
  }
  for (const at of [0, 128, 255]) {
    const signature = credit.signature.slice();
    signature[at] ^= 1;
    assert.equal(await verifyCredit({ prepared: credit.prepared, signature }, key.n), false);
  }
  assert.equal(await verifyCredit(credit, (await newKey()).n), false);
});

test("signature encodings: length, zero, one, n - 1, n, s + n", async () => {
  const v = (signature: Uint8Array) => verifyCredit({ prepared: credit.prepared, signature }, key.n);
  const s = BigInt(toHex(credit.signature));
  for (const x of [0n, 1n, N() - 1n, N(), (1n << 2048n) - 1n]) assert.equal(await v(bigToBytes(x)), false);
  if (s + N() < 1n << 2048n) assert.equal(await v(bigToBytes(s + N())), false);
  assert.equal(await v(credit.signature.slice(1)), false);
  assert.equal(await v(new Uint8Array([0, ...credit.signature])), false);
  assert.equal(await v(new Uint8Array(0)), false);
});

test("the signer refuses blinded messages the contract refuses", async () => {
  for (const x of [0n, 1n, N() - 1n, N(), N() + 1n]) await assert.rejects(key.sign(bigToBytes(x)));
  await assert.rejects(key.sign(new Uint8Array(255)));
  await assert.rejects(key.sign(new Uint8Array(257)));
  await key.sign(bigToBytes(2n));
  assert.ok(blindSign);
});

test("tokens have one spelling and one size", () => {
  const t = encodeCredit(credit);
  for (const bad of ["", "pegion1_", t.slice(0, -1), t + "A", t.replace(TOKEN_PREFIX, "pegion2_"), t + "=", ` ${t}`, t.replace(/.$/, "+"), TOKEN_PREFIX + "A".repeat(t.length - TOKEN_PREFIX.length)]) assert.equal(decodeCredit(bad), null);
  // Unused low bits in the last character must be zero.
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const spellings = [...alphabet].filter((c) => decodeCredit(t.slice(0, -1) + c)?.signature.every((b, i) => b === credit.signature[i]));
  assert.equal(spellings.length, 1);
});

test("weak and malformed moduli are named", () => {
  assert.equal(modulusProblem(key.n), null);
  const even = key.n.slice();
  even[255] &= 0xfe;
  assert.match(modulusProblem(even) ?? "", /even/);
  assert.match(modulusProblem(key.n.slice(1)) ?? "", /256 bytes/);
  const short = key.n.slice();
  short[0] &= 0x7f;
  assert.match(modulusProblem(short) ?? "", /shorter/);
  const n = N();
  const by3 = n + (3n - (n % 3n)) + ((n + (3n - (n % 3n))) % 2n === 0n ? 3n : 0n);
  assert.match(modulusProblem(bigToBytes(by3)) ?? "", /small factor/);
});

test("a wrong blind signature never becomes a credit", async () => {
  const b = await blindCredit(scope(), key.n);
  const other = await newKey();
  const sig = await key.sign(b.blinded);
  sig[10] ^= 1;
  await assert.rejects(finalizeCredit(scope(), key.n, b, sig));
  await assert.rejects(finalizeCredit(scope(), key.n, b, new Uint8Array(256)));
  await assert.rejects(finalizeCredit(scope(), key.n, b, other.n));
});

test("the spent id depends on the message only", async () => {
  const a = await creditId(credit);
  assert.equal(a.length, 32);
  assert.deepEqual(await creditId({ prepared: credit.prepared.slice() }), a);
  assert.equal(toBase64Url(a).length, 43);
});
