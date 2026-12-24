import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { STATUS } from "./abi.ts";
import type { Chain } from "./chain.ts";
import type { SignerKey } from "./keys.ts";
import { fromHex, type Hex } from "./protocol.ts";
import { SpentStore } from "./spent.ts";

/*
 * What has to be true before the server may accept a credit. An empty or exchanged data folder would make every used credit valid
 * again, and nothing about that is visible from outside. So the list is bound to one chain, escrow, service and its keys; it holds
 * the number of every order this server signed, written down before the signatures leave; and at start that is compared with
 * the orders the contract shows as signed. Anything that does not fit stops the start.
 *
 * What this cannot see: a list restored from a backup made after the last signed order, but before the last used credit.
 */

export const LIST_FILE = "spent.sqlite";

export class StartRefused extends Error {}

export type StartOptions = {
  dataDir: string;
  chainId: number;
  escrow: Hex;
  serviceId: number;
  keys: SignerKey[];
  /** The operator says this service has never run before. */
  firstRun?: boolean;
  /** The operator accepts that credits used so far may be used again; must equal the number of credits the refusal named. */
  acceptLost?: number;
  log?: (line: string) => void;
};

type Reads = Pick<Chain, "keys" | "orderCount" | "orders" | "registered">;
const keyHash = (modulus: Hex) => createHash("sha256").update(fromHex(modulus)).digest("hex");

/** One key, one service: refuses a key the contract knows under another service. */
export async function checkKeys(chain: Reads, serviceId: number, keys: SignerKey[]): Promise<void> {
  for (const k of keys) {
    const at = await chain.registered(k.modulus);
    if (at && at.serviceId !== serviceId) throw new StartRefused(`a key in the keys folder is key ${at.keyId} of service ${at.serviceId}, not of service ${serviceId}. One key belongs to one service: with a shared key, a credit of the cheaper service opens the other. Remove that file and make a new key with keygen.ts.`);
  }
}

export async function openList(chain: Reads, o: StartOptions): Promise<SpentStore> {
  const log = o.log ?? (() => {});
  await checkKeys(chain, o.serviceId, o.keys);
  const chainKeys = await chain.keys();
  const signed: { id: number; count: number }[] = [];
  const total = await chain.orderCount();
  for (let first = 1; first <= total; first += 100) for (const x of await chain.orders(first, 100)) if (x.serviceId === o.serviceId && x.status === STATUS.Fulfilled) signed.push({ id: x.id, count: x.count });

  const file = join(o.dataDir, LIST_FILE);
  const lost = (list: typeof signed) => {
    const credits = list.reduce((n, x) => n + x.count, 0);
    if (!credits) return;
    if (o.acceptLost === credits) return log(`warning: continuing without a record of ${credits} signed credit(s), as told. Any of them that was used before can be used once more.`);
    throw new StartRefused(
      `the contract shows ${credits} credit(s) in ${list.length} order(s) of this service that ${file} knows nothing about. The folder is empty, exchanged, or an old copy, and credits that were already used would be accepted again. Mount the right volume or restore the newest backup. If the list is gone for good, the clean way is a new key without the old one; to accept the loss instead, start with --accept-lost-list=${credits}`,
    );
  };

  const fresh = !existsSync(file);
  if (fresh) {
    lost(signed); // before a file is made, so that a refused start leaves nothing behind
    if (!o.firstRun && !signed.length) throw new StartRefused(`there is no list of used credits in ${o.dataDir}. If this service has never run before, start once with --first-run. If it has, the volume is missing: mount it or restore a backup.`);
  }
  const store = new SpentStore(file);
  try {
    const want = `${o.chainId}:${o.escrow.toLowerCase()}:${o.serviceId}`;
    const have = store.scope();
    if (have === null && store.count() > 0) throw new StartRefused(`${file} holds used credits but does not say of which service.`);
    if (have === null && !o.firstRun && !signed.length) throw new StartRefused(`${file} is empty and belongs to no service. If this service has never run before, start once with --first-run.`);
    if (have !== null && have !== want) throw new StartRefused(`${file} belongs to ${have} (chain:escrow:service), this server is ${want}. Every service needs its own data folder.`);
    const known = store.boundKeys();
    for (const k of chainKeys) if (known.has(k.id) && known.get(k.id) !== keyHash(k.modulus)) throw new StartRefused(`${file} was written for another key ${k.id} than the one in the contract.`);
    const seen = store.signedOrders();
    const missing = signed.filter((x) => !seen.has(x.id));
    if (!fresh) lost(missing);
    store.bind(want, chainKeys.map((k) => ({ id: k.id, hash: keyHash(k.modulus) })), missing.map((x) => x.id));
    return store;
  } catch (e) {
    store.close();
    throw e;
  }
}
