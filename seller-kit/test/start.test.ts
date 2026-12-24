import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { before, beforeEach, test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { backupList } from "../src/backup.ts";
import type { SignerKey } from "../src/keys.ts";
import { Signer } from "../src/signer.ts";
import { SpentStore } from "../src/spent.ts";
import { LIST_FILE, StartRefused, openList, type StartOptions } from "../src/start.ts";
import { FakeChain } from "./fake-chain.ts";
import { ESCROW_ADDR, newKey, tmp } from "./helpers.ts";

const id = (n: number) => new Uint8Array(32).fill(n);
let a: SignerKey;
let b: SignerKey;
let chain: FakeChain;
let dir: string;
before(async () => {
  a = await newKey();
  b = await newKey();
});
beforeEach(() => {
  chain = new FakeChain();
  chain.chainKeys = [{ id: 1, serviceId: 1, modulus: a.modulus, activeFrom: 0, cancelled: false }];
  dir = tmp();
});
const open = (more: Partial<StartOptions> = {}) => openList(chain, { dataDir: dir, chainId: 4663, escrow: ESCROW_ADDR, serviceId: 1, keys: [a], ...more });
const refused = (more: Partial<StartOptions>, words: RegExp) => assert.rejects(open(more), (e: Error) => e instanceof StartRefused && words.test(e.message));
/** One order bought, signed by the kit with this list, as in the running server. */
const sell = async (list: SpentStore, count = 1) => {
  await chain.buy(a, 1, count);
  await new Signer(chain, [a], { wait: async () => {}, onSign: (x) => list.markSigned(x) }).pass(1);
};

test("the first start needs the flag, later ones do not", async () => {
  await refused({}, /--first-run/);
  assert.deepEqual(readdirSync(dir), [], "a refused start leaves nothing behind");
  (await open({ firstRun: true })).close();
  (await open()).close();
});

test("an emptied folder is refused once credits were signed, with or without the first-run flag", async () => {
  const list = await open({ firstRun: true });
  await sell(list, 3);
  await sell(list, 2);
  list.redeem(id(1), 1, id(9), 1000);
  list.close();
  (await open()).close(); // nothing lost: starts
  for (const f of readdirSync(dir)) rmSync(join(dir, f));
  await refused({}, /5 credit\(s\) in 2 order\(s\)/);
  await refused({ firstRun: true }, /--accept-lost-list=5/);
  await refused({ firstRun: true, acceptLost: 4 }, /accept-lost-list=5/);
  assert.deepEqual(readdirSync(dir), []);
  const said: string[] = [];
  const again = await open({ acceptLost: 5, log: (l) => said.push(l) });
  assert.equal(said.length, 1);
  await sell(again);
  again.close();
  (await open({ acceptLost: 5 })).close();
  for (const f of readdirSync(dir)) rmSync(join(dir, f));
  await refused({ acceptLost: 5 }, /accept-lost-list=6/); // the flag left in the settings does not work a second time
});

test("an empty database, a foreign one and one of another service, escrow, chain or key are refused", async () => {
  writeFileSync(join(dir, LIST_FILE), "");
  await refused({}, /belongs to no service/);
  (await open({ firstRun: true })).close();
  await refused({ serviceId: 2, keys: [], firstRun: true }, /belongs to 4663:.*:1 .*4663:.*:2/);
  await refused({ escrow: "0x0000000000000000000000000000000000000001", firstRun: true }, /belongs to/);
  await refused({ chainId: 1, firstRun: true }, /belongs to/);
  chain.chainKeys = [{ ...chain.chainKeys[0], modulus: b.modulus }];
  await refused({ keys: [b], firstRun: true }, /another key 1/);
  const other = tmp();
  const s = new SpentStore(join(other, LIST_FILE));
  s.redeem(id(1), 1, id(9), 1000);
  s.close();
  await refused({ dataDir: other, firstRun: true }, /does not say of which service/);
});

test("an old copy is refused when orders were signed after it", async () => {
  const list = await open({ firstRun: true });
  await sell(list);
  const copy = join(tmp(), "old.sqlite");
  backupList(join(dir, LIST_FILE), copy);
  await sell(list, 4);
  list.close();
  const restored = tmp();
  copyFileSync(copy, join(restored, LIST_FILE));
  await refused({ dataDir: restored }, /4 credit\(s\) in 1 order\(s\)/);
});

test("a crash between writing an order down and sending it does not block the next start", async () => {
  const list = await open({ firstRun: true });
  await chain.buy(a, 1);
  list.markSigned(1); // written, never sent
  list.close();
  (await open()).close();
});

test("orders of other services do not count, unanswered chain reads are not a refusal", async () => {
  await chain.buy(b, 7, 3, 2);
  chain.list[0].status = 2;
  chain.elsewhere = [{ id: 7, serviceId: 2, modulus: b.modulus, activeFrom: 0, cancelled: false }];
  (await open({ firstRun: true })).close();
  chain.orderCount = async () => { throw new Error("RPC down"); };
  await assert.rejects(open(), (e: Error) => !(e instanceof StartRefused));
});

test("one key, one service: a key of another service stops the start", async () => {
  chain.elsewhere = [{ id: 7, serviceId: 2, modulus: b.modulus, activeFrom: 0, cancelled: false }];
  await refused({ keys: [a, b], firstRun: true }, /key 7 of service 2.*One key belongs to one service/);
  chain.elsewhere = [];
  (await open({ keys: [a, b], firstRun: true })).close(); // a prepared key that is not registered yet is fine
});

test("the backup holds what is still in the -wal file; a plain copy of the list does not", async () => {
  const list = await open({ firstRun: true });
  for (let i = 1; i <= 20; i++) list.redeem(id(i), 1, id(100 + i), 1000);
  const file = join(dir, LIST_FILE);
  const plain = join(tmp(), "plain.sqlite");
  copyFileSync(file, plain);
  let rows = 0;
  try {
    rows = Number((new DatabaseSync(plain).prepare("SELECT count(*) AS n FROM spent").get() as { n: number }).n);
  } catch {
    // not even the table is there yet
  }
  assert.equal(rows, 0, "this is why there is a backup command");

  const to = join(tmp(), "backup.sqlite");
  assert.equal(backupList(file, to), 20);
  assert.equal(statSync(to).mode & 0o777, 0o600);
  assert.throws(() => backupList(file, to), /exists already/);
  assert.throws(() => backupList(join(tmp(), "none.sqlite"), `${to}.2`), /does not exist/);
  assert.equal(list.redeem(id(21), 1, id(121), 1000).status, "accepted", "the server keeps running");
  list.close();

  // Restore as the README says: a new folder with the copy under its usual name.
  const restored = join(tmp(), "data");
  mkdirSync(restored);
  copyFileSync(to, join(restored, LIST_FILE));
  const back = await open({ dataDir: restored });
  for (let i = 1; i <= 20; i++) assert.equal(back.redeem(id(i), 1, id(200), 1000).status, "spent");
  assert.equal(back.passEnds(id(101)), 1000, "passes that were open stay open");
  back.close();
});

test("the list and its -wal and -shm files are private", async () => {
  const old = process.umask(0o022);
  try {
    const list = await open({ firstRun: true });
    list.redeem(id(1), 1, id(9), 1000);
    for (const f of ["", "-wal", "-shm"]) {
      assert.ok(existsSync(join(dir, LIST_FILE + f)));
      assert.equal(statSync(join(dir, LIST_FILE + f)).mode & 0o777, 0o600, f);
    }
    list.close();
  } finally {
    process.umask(old);
  }
});
