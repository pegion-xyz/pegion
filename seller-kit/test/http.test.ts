import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { callerNetwork, networkOf } from "../src/address.ts";
import { createKitServer, passEnd, type KitConfig } from "../src/http.ts";
import type { SignerKey } from "../src/keys.ts";
import { blindCredit, encodeCredit, finalizeCredit, toHex, type CreditScope } from "../src/protocol.ts";
import { SpentStore } from "../src/spent.ts";
import { ESCROW_ADDR, newKey, scope, tmp } from "./helpers.ts";

let key: SignerKey;
let server: Server;
let store: SpentStore;
let base: string;
let now = 1_900_000_000_000;
const dbFile = join(tmp(), "s.sqlite");
const cfg = (): KitConfig => ({ chainId: 4663, escrow: ESCROW_ADDR, serviceId: 1, passSeconds: 60, resourcePath: "/v1/stocks", resource: async () => ({ hello: 1 }), keys: () => new Map([[1, key]]), health: () => ({ ok: true }), perMinute: 10_000 });
const listen = (s: Server) => new Promise<string>((ok) => s.listen(0, "127.0.0.1", () => ok(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)));

before(async () => {
  key = await newKey();
  store = new SpentStore(dbFile);
  server = createKitServer(cfg(), store, () => now);
  base = await listen(server);
});
after(() => {
  server.close();
  store.close();
});

const credit = async (s: CreditScope = scope(), k = key) => {
  const b = await blindCredit(s, k.n);
  return encodeCredit(await finalizeCredit(s, k.n, b, await k.sign(b.blinded)));
};
const pass = async () => {
  const secret = crypto.getRandomValues(new Uint8Array(32));
  return { bearer: toHex(secret).slice(2), hash: toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", secret))).slice(2) };
};
const redeem = async (c: unknown, passHash: unknown, at = base) => {
  const r = await fetch(`${at}/redeem`, { method: "POST", body: JSON.stringify({ credit: c, passHash }) });
  return { status: r.status, body: (await r.json()) as Record<string, unknown> };
};

test("credit in, pass out, resource open, pass ends", async () => {
  const p = await pass();
  const c = await credit();
  const r = await redeem(c, p.hash);
  assert.equal(r.status, 200);
  const get = (h?: string) => fetch(`${base}/v1/stocks`, h ? { headers: { authorization: h } } : {});
  assert.equal((await get()).status, 401);
  assert.equal((await get(`Bearer ${"0".repeat(64)}`)).status, 401);
  assert.equal((await get(`Bearer ${p.hash}`)).status, 401, "the hash alone must not open anything");
  const ok = await get(`Bearer ${p.bearer}`);
  assert.equal(ok.status, 200);
  assert.deepEqual(((await ok.json()) as { data: unknown }).data, { hello: 1 });
  assert.equal((await redeem(c, p.hash)).body.repeated, true);
  assert.equal((await redeem(c, (await pass()).hash)).status, 409);
  now += 60_000; // at least the promised time
  assert.equal((await get(`Bearer ${p.bearer}`)).status, 200);
  now = Number(r.body.expiresAt);
  assert.equal((await get(`Bearer ${p.bearer}`)).status, 401);
});

test("fifty simultaneous attempts on one credit: one accepted", async () => {
  const c = await credit();
  const out = await Promise.all(Array.from({ length: 50 }, async () => (await redeem(c, (await pass()).hash)).status));
  assert.equal(out.filter((s) => s === 200).length, 1);
  assert.equal(out.filter((s) => s === 409).length, 49);
});

test("still spent after the server restarts", async () => {
  const c = await credit();
  assert.equal((await redeem(c, (await pass()).hash)).status, 200);
  const s2 = new SpentStore(dbFile);
  const again = createKitServer(cfg(), s2, () => now);
  const at = await listen(again);
  assert.equal((await redeem(c, (await pass()).hash, at)).status, 409);
  again.close();
  s2.close();
});

test("refusals", async () => {
  const p = (await pass()).hash;
  const good = await credit();
  assert.equal((await redeem(await credit(scope(1, 2)), p)).body.error, "other_service");
  assert.equal((await redeem(await credit({ ...scope(), chainId: 1 }), p)).body.error, "other_service");
  assert.equal((await redeem(await credit({ ...scope(), escrow: "0x0000000000000000000000000000000000000001" }), p)).body.error, "other_service");
  assert.equal((await redeem(await credit(scope(2)), p)).body.error, "unknown_key");
  assert.equal((await redeem(await credit(scope(), await newKey()), p)).body.error, "bad_signature");
  const i = good.length - 20;
  assert.equal((await redeem(good.slice(0, i) + (good[i] === "A" ? "B" : "A") + good.slice(i + 1), p)).body.error, "bad_signature");
  assert.equal((await redeem("pegion1_x", p)).body.error, "not_a_credit");
  assert.equal((await redeem(good, p.toUpperCase() + "0")).body.error, "bad_request");
  assert.equal((await redeem([good], p)).body.error, "bad_request");
  assert.equal((await fetch(`${base}/redeem`, { method: "POST", body: "null" })).status, 400);
  assert.equal((await fetch(`${base}/redeem`, { method: "POST", body: "{" })).status, 400);
  assert.equal((await fetch(`${base}/redeem`, { method: "POST", body: "x".repeat(5000) })).status, 413);
  assert.equal((await fetch(`${base}/nothing`)).status, 404);
  assert.equal((await redeem(good, p)).status, 200, "a refused attempt must not spend the credit");
});

test("a broken disk is an error, not an acceptance", async () => {
  const s = new SpentStore(join(tmp(), "s.sqlite"));
  const srv = createKitServer(cfg(), s, () => now);
  const at = await listen(srv);
  const c = await credit();
  s.close();
  assert.equal((await redeem(c, (await pass()).hash, at)).status, 503);
  srv.close();
});

test("rate limit", async () => {
  const srv = createKitServer({ ...cfg(), perMinute: 3 }, store, () => now);
  const at = await listen(srv);
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await fetch(`${at}/health`)).status);
  assert.deepEqual(codes, [200, 200, 200, 429, 429]);
  srv.close();
});

test("the stored end of a pass is a full hour, so it does not give away when a credit was used", () => {
  const at = Date.UTC(2026, 11, 24, 10, 17, 33, 421);
  assert.equal(passEnd(at, 86_400), Date.UTC(2026, 11, 25, 11));
  assert.equal(passEnd(Date.UTC(2026, 11, 24, 10), 86_400), Date.UTC(2026, 11, 25, 10));
  for (let i = 0; i < 500; i++) {
    const t = at + i * 7_919_337;
    const end = passEnd(t, 86_400);
    assert.ok(end % 3_600_000 === 0 && end - t >= 86_400_000 && end - t < 90_000_000);
  }
});

test("before the contract was read a valid credit is asked to wait, not refused", async () => {
  let keys: Map<number, SignerKey> | null = null;
  const srv = createKitServer({ ...cfg(), keys: () => keys }, store, () => now);
  const at = await listen(srv);
  const c = await credit();
  const p = (await pass()).hash;
  assert.deepEqual(await redeem(c, p, at), { status: 503, body: { error: "starting" } });
  keys = new Map([[1, key]]);
  assert.equal((await redeem(c, p, at)).status, 200);
  srv.close();
});

const req = (remoteAddress: string, headers: Record<string, string> = {}) => ({ headers, socket: { remoteAddress } }) as unknown as Parameters<typeof callerNetwork>[0];

test("the caller's address comes from the trusted hop only", () => {
  const forged = { "cf-connecting-ip": "6.6.6.6", "x-real-ip": "6.6.6.6", forwarded: "for=6.6.6.6", "true-client-ip": "6.6.6.6" };
  assert.deepEqual(callerNetwork(req("10.0.0.2", { ...forged, "x-forwarded-for": "6.6.6.6" }), 0), { network: "10.0.0.2", short: false });
  assert.deepEqual(callerNetwork(req("10.0.0.2", { ...forged, "x-forwarded-for": "6.6.6.6, 1.2.3.4" }), 1), { network: "1.2.3.4", short: false });
  assert.deepEqual(callerNetwork(req("10.0.0.2", { ...forged, "x-forwarded-for": "6.6.6.6,1.2.3.4, 172.68.0.9" }), 2), { network: "1.2.3.4", short: false });
  // Reached without the outer proxy: too few entries, so nothing in the header counts.
  assert.deepEqual(callerNetwork(req("10.0.0.2", { ...forged, "x-forwarded-for": "6.6.6.6" }), 2), { network: "10.0.0.2", short: true });
  assert.deepEqual(callerNetwork(req("10.0.0.2", forged), 1), { network: "10.0.0.2", short: true });
  assert.deepEqual(callerNetwork(req("10.0.0.2", { "x-forwarded-for": "not an address" }), 1), { network: "10.0.0.2", short: true });
});

test("an IPv6 /64 is one caller however it is written", () => {
  for (const x of ["2001:db8:1:2::1", "2001:0db8:0001:0002:ffff:0:0:9", "2001:DB8:1:2:3::"]) assert.equal(networkOf(x), "2001:db8:1:2/64");
  assert.equal(networkOf("2001:db8::1"), "2001:db8:0:0/64");
  assert.equal(networkOf("::1"), "0:0:0:0/64");
  assert.equal(networkOf("::ffff:1.2.3.4"), "1.2.3.4");
  assert.equal(networkOf("::ffff:102:304"), "1.2.3.4");
  assert.equal(networkOf("1.2.3"), null);
});

test("a forged header neither escapes the limit nor uses up somebody else's", async () => {
  const said: string[] = [];
  const srv = createKitServer({ ...cfg(), perMinute: 3, proxyHops: 1, log: (l) => said.push(l) }, store, () => now);
  const at = await listen(srv);
  const ask = async (h: Record<string, string>) => (await fetch(`${at}/v1/stocks`, { headers: h })).status;
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push(await ask({ "x-forwarded-for": `9.9.9.${i}, 1.2.3.4`, "cf-connecting-ip": `8.8.8.${i}` }));
  assert.deepEqual(codes, [401, 401, 401, 429, 429]);
  assert.equal(await ask({ "x-forwarded-for": "1.2.3.4, 5.6.7.8" }), 401, "another caller is not locked out");
  assert.equal(said.length, 0);
  await ask({});
  assert.equal(said.length, 1);
  assert.doesNotMatch(said[0], /\d+\.\d+\.\d+/);
  srv.close();
});

test("a named header replaces the hops; without it the connection's own address counts", () => {
  const h = { "cf-connecting-ip": "1.2.3.4", "x-forwarded-for": "172.68.0.9" };
  assert.deepEqual(callerNetwork(req("10.0.0.2", h), 0, "CF-Connecting-IP"), { network: "1.2.3.4", short: false });
  assert.deepEqual(callerNetwork(req("10.0.0.2", { "x-forwarded-for": "6.6.6.6" }), 1, "cf-connecting-ip"), { network: "10.0.0.2", short: true });
  assert.deepEqual(callerNetwork(req("10.0.0.2", { "cf-connecting-ip": "1.2.3.4, 5.6.7.8" }), 0, "cf-connecting-ip"), { network: "10.0.0.2", short: true });
});
