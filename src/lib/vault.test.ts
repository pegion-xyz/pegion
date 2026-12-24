import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { blindCredit, creditId, encodeCredit, finalizeCredit, fromHex, toHex, type Hex } from "@kit/protocol";
import type { SignerKey } from "../../seller-kit/src/keys";
import { newKey, scope } from "../../seller-kit/test/helpers";
import { age, parseUsdg, usdg } from "./format";
import { spendCredit } from "./redeem";
import { claimCredit, dayOf, dropCredit, dropPending, exportVault, finishOrder, importVault, listCredits, listPending, mergeCredit, packItems, parseBackup, savePending, settleCredit, updatePending, type Pending, type SavedCredit } from "./vault";

test("amounts are exact", () => {
  assert.equal(usdg(1_000_000), "1");
  assert.equal(usdg("1500000"), "1.50");
  assert.equal(usdg("1234567890"), "1,234.56789");
  assert.equal(parseUsdg("0.01"), 10_000n);
  assert.equal(parseUsdg("10000"), 10_000_000_000n);
  for (const bad of ["", "-1", "1.1234567", "1e3", "0x1", "1,5"]) assert.equal(parseUsdg(bad), null);
  assert.equal(age(3_700), "1 h 1 min");
});

test("a backup with the wrong shape is refused or filtered", () => {
  for (const bad of ["", "{}", '{"kind":"other"}', '{"kind":"pegion-backup","credits":1,"pending":[]}']) assert.throws(() => parseBackup(bad));
  const r = parseBackup(JSON.stringify({ kind: "pegion-backup", credits: [{ id: "0x" + "00".repeat(32), token: "pegion1_x", state: "ready" }, null], pending: [{ hash: "0x12" }, null] }));
  assert.deepEqual(r, { pending: [], credits: [] });
});

const P1 = "11".repeat(32);
const P2 = "22".repeat(32);
const HOUR = 3_600_000;
let key: SignerKey;
before(async () => {
  key = await newKey();
});
beforeEach(async () => {
  for (const c of await listCredits()) await dropCredit(c.id);
  for (const p of await listPending()) await dropPending(p.hash);
});
const mint = async (more: Partial<SavedCredit> = {}): Promise<SavedCredit> => {
  const b = await blindCredit(scope(), key.n);
  const c = await finalizeCredit(scope(), key.n, b, await key.sign(b.blinded));
  return { id: toHex(await creditId(c)), token: encodeCredit(c), serviceId: 1, keyId: 1, readyAt: dayOf(Date.now()), state: "ready", ...more };
};
const file = (credits: SavedCredit[], pending: Pending[] = []) => JSON.stringify({ kind: "pegion-backup", version: 1, pending, credits });
const order = async (n: number, count = 2) => {
  const items = packItems(await Promise.all(Array.from({ length: count }, () => blindCredit(scope(), key.n))));
  const p: Pending = { hash: toHex(new Uint8Array(32).fill(n)), scope: scope(), modulus: toHex(key.n), items, createdAt: 1, tx: "0xab", orderId: n };
  const sigs = await Promise.all(items.map(async (i) => toHex(await key.sign(fromHex(i.blinded)))));
  return { p, sigs };
};
const only = async () => (await listCredits())[0];

test("importing an older backup never touches an open pass or a pending try", async () => {
  const c = await mint();
  await importVault(file([c]));
  const old = await exportVault();
  await settleCredit(c.id, P1, Date.now() + HOUR);
  assert.equal(await importVault(old), 0);
  assert.deepEqual([(await only()).state, (await only()).pass], ["used", P1]);
  const d = await mint();
  await importVault(file([d]));
  await claimCredit(d.id, P2);
  assert.equal(await importVault(file([d, { ...d, state: "used", pass: P1, expiresAt: Date.now() - 1 }])), 0);
  assert.equal((await listCredits()).find((x) => x.id === d.id)!.pass, P2);
  assert.equal((await listCredits()).length, 2, "nothing is removed");
});

test("importing a newer backup brings its open pass", async () => {
  const c = await mint();
  for (const here of [c, { ...c, state: "used" as const }, { ...c, state: "trying" as const, pass: P2 }, { ...c, state: "used" as const, pass: P2, expiresAt: Date.now() - HOUR }]) {
    await dropCredit(c.id);
    await importVault(file([here]));
    await importVault(file([{ ...c, state: "used", pass: P1, expiresAt: Date.now() + HOUR }]));
    assert.equal((await only()).pass, P1, here.state);
  }
});

test("merging: an open pass wins from either side, and used never turns unused", () => {
  const base = { id: "0x00" as Hex, token: "", serviceId: 1, keyId: 1, readyAt: 0 };
  const open: SavedCredit = { ...base, state: "used", pass: P1, expiresAt: 2_000 };
  const others: SavedCredit[] = [{ ...base, state: "ready" }, { ...base, state: "trying", pass: P2 }, { ...base, state: "used" }, { ...base, state: "used", pass: P2, expiresAt: 500 }];
  for (const o of others) {
    assert.equal(mergeCredit(open, o, 1_000), open);
    assert.equal(mergeCredit(o, open, 1_000), open);
  }
  assert.equal(mergeCredit(others[2], others[0], 1_000).state, "used");
  assert.equal(mergeCredit(others[0], others[2], 1_000).state, "used");
});

test("a backup leaves out what is used up and carries no exact times", async () => {
  const [a, b, c] = [await mint(), await mint({ state: "used", pass: P1, expiresAt: Date.now() - 1 }), await mint({ state: "used", pass: P2, expiresAt: Date.now() + HOUR })];
  await importVault(file([{ ...a, readyAt: 1_766_000_123 }, b, c]));
  const out = JSON.parse(await exportVault()) as { credits: SavedCredit[] };
  assert.deepEqual(out.credits.map((x) => x.id).sort(), [a.id, c.id].sort());
  for (const x of out.credits) assert.equal(x.readyAt % 86_400, 0);
});

test("a file cannot give a credit another number or service than its text says", async () => {
  const [a, b] = [await mint(), await mint()];
  assert.equal(await importVault(file([{ ...a, id: b.id }, { ...b, serviceId: 9, pass: "x", state: "trying" }])), 1);
  assert.deepEqual([(await only()).serviceId, (await only()).state], [1, "ready"]);
});

test("finishing an order twice keeps the credit that was used in between, and the finished order stays gone", async () => {
  const { p, sigs } = await order(1);
  await savePending(p);
  const backup = await exportVault();
  assert.equal(await finishOrder(p, sigs), 2);
  assert.equal((await listPending()).length, 0);
  const used = (await only()).id;
  await settleCredit(used, P1, Date.now() + HOUR);
  await updatePending({ ...p, tx: "0xcd" }); // a slower tab
  assert.equal((await listPending()).length, 0);
  assert.equal(await finishOrder(p, sigs), 0);
  await importVault(backup); // an old backup brings the order back; finishing it again harms nothing
  assert.equal(await finishOrder(p, sigs), 0);
  assert.equal((await listCredits()).find((c) => c.id === used)!.pass, P1);
  for (const c of await listCredits()) assert.equal(c.readyAt % 86_400, 0);
});

/** A service with the real rule: first pass wins, the same pass may ask again. */
const service = (delay = () => 0) => {
  const won = new Map<string, string>();
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    const { credit, passHash } = JSON.parse(String(init.body)) as { credit: string; passHash: string };
    asked.push(passHash);
    const mine = won.get(credit) ?? passHash;
    won.set(credit, mine);
    await new Promise((r) => setTimeout(r, delay()));
    return mine === passHash ? Response.json({ expiresAt: Date.now() + HOUR }) : Response.json({ error: "already_used" }, { status: 409 });
  }) as typeof fetch;
  return { asked, won, stop: () => void (globalThis.fetch = real) };
};
const hashOf = async (pass: string) => toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", fromHex(pass)))).slice(2);

for (const locks of [true, false])
  test(`many tabs using one credit at once end with the pass that won (${locks ? "with" : "without"} browser locks)`, async () => {
    const had = Object.getOwnPropertyDescriptor(navigator, "locks") ?? Object.getOwnPropertyDescriptor(Object.getPrototypeOf(navigator), "locks");
    if (!locks) Object.defineProperty(navigator, "locks", { value: undefined, configurable: true });
    const s = service(() => Math.random() * 15);
    try {
      for (let round = 0; round < 5; round++) {
        const c = await mint();
        await importVault(file([c]));
        const passes = await Promise.all(Array.from({ length: 6 }, () => spendCredit(c.id)));
        assert.equal(new Set(passes).size, 1);
        const now = (await listCredits()).find((x) => x.id === c.id)!;
        assert.deepEqual([now.state, now.pass], ["used", passes[0]]);
        assert.equal(await hashOf(now.pass!), s.won.get(c.token));
        const before = s.asked.length;
        assert.equal(await spendCredit(c.id), passes[0]);
        assert.equal(s.asked.length, before, "an open credit is not sent again");
      }
    } finally {
      s.stop();
      if (!locks) {
        delete (navigator as { locks?: unknown }).locks;
        if (had && !("locks" in navigator)) Object.defineProperty(navigator, "locks", had);
      }
    }
  });

test("a refusal marks a credit used, but only for the pass that was refused", async () => {
  const s = service();
  try {
    const c = await mint();
    await importVault(file([c]));
    s.won.set(c.token, "somebody else");
    await assert.rejects(spendCredit(c.id), /already used/);
    assert.deepEqual([(await only()).state, (await only()).pass], ["used", undefined]);
    await assert.rejects(spendCredit(c.id), /already used/);
    const d = await mint();
    await importVault(file([{ ...d, state: "used", pass: P1, expiresAt: Date.now() + HOUR }]));
    await settleCredit(d.id, P2, null);
    assert.equal((await listCredits()).find((x) => x.id === d.id)!.pass, P1);
  } finally {
    s.stop();
  }
});

test("a lost answer is asked for again with the same pass", async () => {
  const c = await mint();
  await importVault(file([c]));
  const real = globalThis.fetch;
  globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;
  await assert.rejects(spendCredit(c.id), /did not answer/);
  globalThis.fetch = real;
  const kept = (await only()).pass!;
  assert.equal((await only()).state, "trying");
  const s = service();
  try {
    assert.equal(await spendCredit(c.id), kept);
  } finally {
    s.stop();
  }
});
