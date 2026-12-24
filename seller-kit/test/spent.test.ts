import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { SpentStore } from "../src/spent.ts";
import { tmp } from "./helpers.ts";

const id = (n: number) => new Uint8Array(32).fill(n);
const worker = fileURLToPath(new URL("./spend-worker.ts", import.meta.url));

test("a credit is accepted once; the same pass may ask again", () => {
  const s = new SpentStore(join(tmp(), "s.sqlite"));
  assert.deepEqual(s.redeem(id(1), 1, id(9), 1000), { status: "accepted", expiresAt: 1000 });
  assert.deepEqual(s.redeem(id(1), 1, id(9), 5000), { status: "repeated", expiresAt: 1000 }, "a repeat must not extend the pass");
  assert.deepEqual(s.redeem(id(1), 1, id(8), 5000), { status: "spent" });
  assert.equal(s.passEnds(id(9)), 1000);
  assert.equal(s.passEnds(id(8)), null);
  assert.equal(s.count(), 1);
  s.close();
});

test("one pass cannot cover two credits", () => {
  const s = new SpentStore(join(tmp(), "s.sqlite"));
  s.redeem(id(1), 1, id(9), 1000);
  assert.throws(() => s.redeem(id(2), 1, id(9), 1000)); // refused before anything is spent
  assert.equal(s.redeem(id(2), 1, id(7), 1000).status, "accepted");
  s.close();
});

test("the list survives a restart", () => {
  const file = join(tmp(), "s.sqlite");
  const a = new SpentStore(file);
  a.redeem(id(1), 1, id(9), 1000);
  a.close();
  const b = new SpentStore(file);
  assert.equal(b.redeem(id(1), 1, id(8), 1000).status, "spent");
  assert.equal(b.passEnds(id(9)), 1000);
  b.close();
});

test("the list survives a killed process", async () => {
  const file = join(tmp(), "s.sqlite");
  const code = `import { SpentStore } from ${JSON.stringify(new URL("../src/spent.ts", import.meta.url).href)};
    const s = new SpentStore(${JSON.stringify(file)}); let i = 0;
    const id = (n) => { const b = new Uint8Array(32); new DataView(b.buffer).setUint32(0, n); return b; };
    for (;;) { i++; const p = id(i); p[31] = 1; s.redeem(id(i), 1, p, 1); process.stdout.write(i + "\\n"); }`;
  const child = spawn(process.execPath, ["--input-type=module-typescript", "-e", code], { stdio: ["ignore", "pipe", "ignore"] });
  let text = "";
  await new Promise<void>((done) => {
    child.stdout.on("data", (c) => {
      text += c;
      if (text.split("\n").length > 60) child.kill("SIGKILL");
    });
    child.on("close", () => done());
  });
  const said = Number(text.trim().split("\n").at(-1));
  assert.ok(said >= 50);
  const s = new SpentStore(file);
  for (let i = 1; i <= said; i++) {
    const b = new Uint8Array(32);
    new DataView(b.buffer).setUint32(0, i);
    assert.equal(s.redeem(b, 1, new Uint8Array(32).fill(77), 1).status, "spent", `credit ${i} was answered and then forgotten`);
  }
  s.close();
});

test("six processes racing for forty credits: each credit has exactly one winner", async () => {
  const file = join(tmp(), "s.sqlite");
  new SpentStore(file).close();
  const start = String(Date.now() + 1500);
  const runs = await Promise.all(
    [1, 2, 3, 4, 5, 6].map((n) => new Promise<number[]>((ok, no) => execFile(process.execPath, [worker, file, String(100 + n), start, "40"], (e, out) => (e ? no(e) : ok(JSON.parse(out)))))),
  );
  const won = runs.flat().sort((a, b) => a - b);
  assert.deepEqual(won, Array.from({ length: 40 }, (_, i) => i));
  const s = new SpentStore(file);
  assert.equal(s.count(), 40);
  s.close();
});

test("a store that cannot be written throws instead of accepting", () => {
  const s = new SpentStore(join(tmp(), "s.sqlite"));
  s.close();
  assert.throws(() => s.redeem(id(1), 1, id(9), 1000));
});
