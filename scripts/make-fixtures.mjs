#!/usr/bin/env node
// Writes test data:
//   src/lib/credits/rfc9474.json          the four published test vectors of RFC 9474, Appendix A (copied from the RFC text)
//   contracts/test/fixtures/rfc9474.json  the same fields as 0x hex for forge
//   contracts/test/fixtures/keys.json     three throwaway RSA-2048 test keys (with d) and one credit made by the library
//   node scripts/make-fixtures.mjs <path to rfc9474.txt>
// The keys here exist only for tests. Never register them for a real service.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { RSABSSA } from "@cloudflare/blindrsa-ts";

const at = (p) => new URL(`../${p}`, import.meta.url);
const text = readFileSync(process.argv[2], "utf8").replace(/\r/g, "");
const names = [
  ["A.1", "RSABSSA-SHA384-PSS-Randomized"],
  ["A.2", "RSABSSA-SHA384-PSSZERO-Randomized"],
  ["A.3", "RSABSSA-SHA384-PSS-Deterministic"],
  ["A.4", "RSABSSA-SHA384-PSSZERO-Deterministic"],
];
const fields = ["p", "q", "n", "e", "d", "msg", "msg_prefix", "prepared_msg", "salt", "inv", "blinded_msg", "blind_sig", "sig"];
const vectors = names.map(([sec, name], i) => {
  const from = text.lastIndexOf(`\n${sec}.  ${name} Test Vector`);
  const next = names[i + 1] ? text.lastIndexOf(`\n${names[i + 1][0]}.  ${names[i + 1][1]} Test Vector`) : text.lastIndexOf("\nAcknowledgments");
  if (from < 0 || next < 0) throw new Error(`section ${sec} not found`);
  const body = text.slice(from, next);
  const v = { section: sec, name };
  for (const f of fields) {
    const m = new RegExp(`\\n   ${f} =((?:\\s+(?!\\w+ =)[0-9a-f]+(?=\\s))+)`).exec(body);
    v[f] = m ? m[1].replace(/\s/g, "") : "";
  }
  for (const f of ["n", "e", "msg", "inv", "blinded_msg", "blind_sig", "sig"]) if (!v[f] || v[f].length % 2) throw new Error(`${sec} ${f} missing`);
  return v;
});
mkdirSync(at("contracts/test/fixtures"), { recursive: true });
mkdirSync(at("src/lib/credits"), { recursive: true });
writeFileSync(at("src/lib/credits/rfc9474.json"), JSON.stringify({ source: "RFC 9474, Appendix A", vectors }, null, 1) + "\n");
const hex = Object.fromEntries(vectors.map((v) => [v.section.replace(".", ""), Object.fromEntries(["n", "blinded_msg", "blind_sig", "sig"].map((f) => [f, `0x${v[f]}`]))]));
writeFileSync(at("contracts/test/fixtures/rfc9474.json"), JSON.stringify(hex, null, 1) + "\n");

const suite = RSABSSA.SHA384.PSS.Randomized();
const b64 = (s) => `0x${Buffer.from(s, "base64url").toString("hex")}`;
const pad = (h) => `0x${h.slice(2).padStart(512, "0")}`;
const keys = {};
for (const k of ["A", "B", "C"]) {
  const pair = await suite.generateKey({ modulusLength: 2048, publicExponent: Uint8Array.of(1, 0, 1) });
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  keys[k] = { n: pad(b64(jwk.n)), d: pad(b64(jwk.d)) };
  if (k === "A") {
    const msg = suite.prepare(new TextEncoder().encode("fixture credit"));
    const { blindedMsg, inv } = await suite.blind(pair.publicKey, msg);
    const blindSig = await suite.blindSign(pair.privateKey, blindedMsg);
    const sig = await suite.finalize(pair.publicKey, msg, blindSig, inv);
    const h = (u) => `0x${Buffer.from(u).toString("hex")}`;
    keys.credit = { msg: h(msg), blinded: h(blindedMsg), blindSig: h(blindSig), sig: h(sig) };
  }
}
writeFileSync(at("contracts/test/fixtures/keys.json"), JSON.stringify(keys, null, 1) + "\n");
console.log(vectors.map((v) => `${v.section} ${v.name} n=${v.n.length * 4} bits prefix=${v.msg_prefix.length / 2} salt=${v.salt.length / 2}`).join("\n"));
