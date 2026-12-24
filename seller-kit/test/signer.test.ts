import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import type { SignerKey } from "../src/keys.ts";
import { finalizeCredit, fromHex } from "../src/protocol.ts";
import { Signer } from "../src/signer.ts";
import { FakeChain } from "./fake-chain.ts";
import { newKey, scope } from "./helpers.ts";

const DAY = 86_400;
let a: SignerKey;
let b: SignerKey;
before(async () => {
  a = await newKey();
  b = await newKey();
});

let chain: FakeChain;
const make = (keys: SignerKey[], extra = {}) => new Signer(chain, keys, { wait: async () => {}, ...extra });
beforeEach(() => {
  chain = new FakeChain();
  chain.chainKeys = [{ id: 1, serviceId: 1, modulus: a.modulus, activeFrom: 0, cancelled: false }];
});

test("signs an order and the buyer can finish every credit", async () => {
  const made = await chain.buy(a, 1, 3);
  const s = make([a]);
  await s.pass(1);
  assert.equal(s.state.ready, true);
  assert.equal(chain.sent.length, 1);
  for (let i = 0; i < 3; i++) await finalizeCredit(scope(), a.n, made[i], fromHex(chain.sent[0].sigs[i]));
  await s.pass(1);
  assert.equal(chain.sent.length, 1, "answered twice");
});

test("leaves orders of other services alone", async () => {
  await chain.buy(a, 1, 1, 2);
  await make([a]).pass(1);
  assert.equal(chain.sent.length, 0);
});

test("never publishes signatures close to or after the refund time", async () => {
  for (const [age, want] of [[DAY - 14_401, 1], [DAY - 14_400, 0], [DAY - 1, 0], [DAY, 0], [DAY + 5, 0]] as const) {
    chain.list = [];
    chain.sent = [];
    await chain.buy(a, 1);
    chain.time += age;
    const s = make([a]);
    await s.pass(1);
    assert.equal(chain.sent.length, want, `age ${age}`);
    assert.equal(s.state.missed, want ? 0 : 1);
  }
});

test("checks the time again after waiting for the release tick", async () => {
  await chain.buy(a, 1);
  chain.time += DAY - 14_500;
  await make([a], { wait: async () => void (chain.time += 200) }).pass(1);
  assert.equal(chain.sent.length, 0);
});

test("a refused dry run keeps the signatures private and retries later", async () => {
  await chain.buy(a, 1);
  chain.refuse = true;
  const s = make([a]);
  await s.pass(1);
  assert.equal(chain.sent.length, 0);
  chain.refuse = false;
  await s.pass(1);
  assert.equal(chain.sent.length, 1);
});

test("an order open across a rotation is signed with the key it was bought under", async () => {
  const old = await chain.buy(a, 1);
  chain.chainKeys = [{ id: 2, serviceId: 1, modulus: b.modulus, activeFrom: 1, cancelled: false }, ...chain.chainKeys];
  chain.active = 2;
  const fresh = await chain.buy(b, 2);
  const s = make([a, b]);
  await s.pass(1);
  assert.deepEqual([...s.keyIds.keys()].sort(), [1, 2]);
  await finalizeCredit(scope(1), a.n, old[0], fromHex(chain.sent[0].sigs[0]));
  await finalizeCredit(scope(2), b.n, fresh[0], fromHex(chain.sent[1].sigs[0]));
});

test("not ready without the active key, without gas, or with an unknown announced key", async () => {
  const s = make([b]);
  await s.pass(1);
  assert.equal(s.state.ready, false);
  chain.eth = 0n;
  const t = make([a]);
  await t.pass(1);
  assert.match(t.state.reasons.join(), /ETH/);
  chain.eth = 10n ** 18n;
  chain.chainKeys = [{ id: 2, serviceId: 1, modulus: b.modulus, activeFrom: chain.time + 100, cancelled: false }, ...chain.chainKeys];
  await t.pass(1);
  assert.match(t.state.reasons.join(), /next key/);
});

test("signatures leave on the release clock, once per pass", async () => {
  await chain.buy(a, 1);
  await chain.buy(a, 1);
  const waits: number[] = [];
  await make([a], { clock: () => 12_345, releaseMs: 5_000, wait: async (ms: number) => void waits.push(ms) }).pass(1);
  assert.deepEqual(waits, [2_655]);
  assert.equal(chain.sent.length, 2);
});

test("a finished order does not have to be read again, an open one does", async () => {
  await chain.buy(a, 1);
  await chain.buy(b, 7); // a key nobody holds here: stays open
  await chain.buy(a, 1);
  const s = make([a]);
  await s.pass(1);
  assert.deepEqual(chain.sent.map((x) => x.id), [1, 3]);
  await s.pass(1); // sees order 1 closed and moves on
  const firsts: number[] = [];
  const orig = chain.orders;
  chain.orders = async (f, m) => (firsts.push(f), orig(f, m));
  await s.pass(1);
  assert.deepEqual(firsts, [2]);
});

test("the order is written down before its signatures leave, and nothing leaves when that fails", async () => {
  await chain.buy(a, 1);
  const seen: string[] = [];
  const dry = chain.dryRun;
  chain.dryRun = async () => (seen.push("dry run"), dry());
  await make([a], { onSign: (id: number) => void seen.push(`written ${id}`) }).pass(1);
  assert.deepEqual(seen, ["written 1", "dry run"]);
  await chain.buy(a, 1);
  await make([a], { onSign: () => { throw new Error("disk full"); } }).pass(1);
  assert.equal(chain.sent.length, 1);
  assert.equal(seen.length, 2, "a dry run already shows the signatures to the RPC");
});

test("a transaction held up for hours still lands before the refund time", async () => {
  await chain.buy(a, 1);
  chain.time += DAY - 14_401; // the last second the kit would sign
  const s = make([a]);
  await s.pass(1);
  assert.equal(chain.sent.length, 1);
  assert.ok(chain.sent[0].at + 4 * 3600 < chain.list[0].orderedAt + DAY);
});
