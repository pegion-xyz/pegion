import assert from "node:assert/strict";
import { test } from "node:test";
import { fromHex, toBase64Url, toHex } from "@kit/protocol";
import { VECTORS, runVector, suiteOf, type Vector } from "./vectors";

const big = (h: string) => BigInt("0x" + h.replace(/^0x/, ""));
const pow = (b: bigint, e: bigint, n: bigint) => {
  let r = 1n;
  for (b %= n; e; e >>= 1n, b = (b * b) % n) if (e & 1n) r = (r * b) % n;
  return r;
};
async function secretKey(v: Vector) {
  const [p, q, d] = [big(v.p), big(v.q), big(v.d)];
  const b64 = (x: bigint) => toBase64Url(fromHex(x.toString(16).padStart(x.toString(16).length + (x.toString(16).length % 2), "0")));
  const inverse = pow(q, p - 2n, p);
  return crypto.subtle.importKey("jwk", { kty: "RSA", n: b64(big(v.n)), e: b64(big(v.e)), d: b64(d), p: b64(p), q: b64(q), dp: b64(d % (p - 1n)), dq: b64(d % (q - 1n)), qi: b64(inverse), alg: "PS384", ext: true }, { name: "RSA-PSS", hash: "SHA-384" }, true, ["sign"]);
}

test("there are four vectors, one per variant", () => {
  assert.equal(new Set(VECTORS.map((v) => v.name)).size, 4);
});

for (const v of VECTORS) {
  test(`${v.name}: unblind, verify, refuse a changed byte`, async () => {
    assert.deepEqual(await runVector(v), { name: v.name, unblinds: true, verifies: true, refusesChange: true });
  });
  test(`${v.name}: the seller side produces the published blind signature`, async () => {
    assert.equal(toHex(await suiteOf(v).blindSign(await secretKey(v), fromHex(v.blinded_msg))), "0x" + v.blind_sig.replace(/^0x/, ""));
  });
  test(`${v.name}: blind_sig^e = blinded message, and the blinding is what separates it from the signature`, () => {
    const n = big(v.n);
    assert.equal(pow(big(v.blind_sig), 65537n, n), big(v.blinded_msg));
    assert.equal((big(v.blinded_msg) * pow(big(v.inv), 65537n, n)) % n, pow(big(v.sig), 65537n, n));
  });
}
