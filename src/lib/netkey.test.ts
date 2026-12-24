import assert from "node:assert/strict";
import { test } from "node:test";
import { DIRECT, UNPARSED, clientIp } from "./netkey";

test("the visitor's address comes from the trusted hop only, never from another header", () => {
  delete process.env.VERCEL;
  const ask = (xff?: string) => clientIp(new Request("http://x/", { headers: { "cf-connecting-ip": "6.6.6.6", "x-real-ip": "6.6.6.6", "true-client-ip": "6.6.6.6", ...(xff ? { "x-forwarded-for": xff } : {}) } }));
  try {
    delete process.env.TRUST_PROXY_HEADERS;
    assert.equal(ask("1.2.3.4"), DIRECT);
    process.env.TRUST_PROXY_HEADERS = "1";
    assert.equal(ask("6.6.6.6, 1.2.3.4"), "n4:1.2.3.4");
    assert.equal(ask(), UNPARSED);
    process.env.TRUSTED_PROXY_HOPS = "2";
    assert.equal(ask("6.6.6.6, 1.2.3.4, 172.68.0.9"), "n4:1.2.3.4");
    assert.equal(ask("6.6.6.6"), UNPARSED, "reached without the outer proxy");
  } finally {
    for (const k of ["CLIENT_IP_HEADER", "TRUST_PROXY_HEADERS", "TRUSTED_PROXY_HOPS"]) delete process.env[k];
  }
});

test("a header named in CLIENT_IP_HEADER is read instead of the hops, only while proxies are trusted", () => {
  const before = { ...process.env };
  delete process.env.VERCEL;
  process.env.CLIENT_IP_HEADER = "cf-connecting-ip";
  const req = new Request("http://x/", { headers: { "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "198.51.100.1" } });
  process.env.TRUST_PROXY_HEADERS = "1";
  const named = clientIp(req);
  delete process.env.CLIENT_IP_HEADER;
  assert.notEqual(named, clientIp(req));
  assert.match(named, /203\.0\.113\.9/);
  process.env.CLIENT_IP_HEADER = "cf-connecting-ip";
  delete process.env.TRUST_PROXY_HEADERS;
  assert.doesNotMatch(clientIp(req), /203/);
  process.env = before;
});
