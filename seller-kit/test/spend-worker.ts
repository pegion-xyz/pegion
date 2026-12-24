/* Child process for spent.test.ts: tries to redeem the given ids with its own pass, starting at a shared moment. */
import { SpentStore } from "../src/spent.ts";

const [file, seed, startAt, ids] = process.argv.slice(2);
const store = new SpentStore(file);
const pass = (i: number) => {
  const b = new Uint8Array(32).fill(Number(seed));
  b[31] = i;
  return b;
};
while (Date.now() < Number(startAt)) {
  // start together
}
const won: number[] = [];
for (let i = 0; i < Number(ids); i++) if (store.redeem(new Uint8Array(32).fill(i + 1), 1, pass(i), 1).status === "accepted") won.push(i);
store.close();
console.log(JSON.stringify(won));
