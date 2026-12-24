"use client";

import { VAULT_DB } from "@/config/storage";
import { decodeCredit, encodeCredit, finalizeCredit, fromHex, toHex, creditId, verifyCredit, type Blinded, type CreditScope, type Hex } from "@kit/protocol";

/*
 * Where this browser keeps credits (IndexedDB, never sent anywhere).
 *   pending: written BEFORE the wallet opens, so a paid order can always be finished even if the tab closes. Keyed by the
 *            hash the contract stores for the order.
 *   credits: finished credits. When an order is finished its pending entry, the only thing linking order and credits, is
 *            deleted in the same database transaction.
 *
 * Several tabs share this store, and a backup may be older or newer than it. Two rules hold everywhere: a pass that may still
 * be open is never overwritten or dropped, and every decision about a credit is made inside the transaction that writes it.
 */

export type Pending = { hash: Hex; scope: CreditScope; modulus: Hex; items: { prepared: Hex; inv: Hex; blinded: Hex }[]; createdAt: number; tx?: string; orderId?: number };
export type SavedCredit = { id: Hex; token: string; serviceId: number; keyId: number; readyAt: number; state: "ready" | "trying" | "used"; pass?: string; expiresAt?: number };

/** Days, not seconds: the exact moment a credit was finished would point back at its order. */
export const dayOf = (ms: number) => Math.floor(ms / 86_400_000) * 86_400;
/** A used credit whose pass still opens the service. */
export const isOpen = (c: SavedCredit, now = Date.now()) => c.state === "used" && Boolean(c.pass) && (c.expiresAt ?? 0) > now;

const listeners = new Set<() => void>();
export function onVaultChange(f: () => void) {
  listeners.add(f);
  const ch = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(VAULT_DB);
  if (ch) ch.onmessage = f;
  return () => {
    listeners.delete(f);
    ch?.close();
  };
}
function changed() {
  listeners.forEach((f) => f());
  if (typeof BroadcastChannel !== "undefined") {
    const ch = new BroadcastChannel(VAULT_DB);
    ch.postMessage(1);
    ch.close();
  }
}

function open(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(VAULT_DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("pending", { keyPath: "hash" });
      r.result.createObjectStore("credits", { keyPath: "id" });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(new Error("This browser does not let the site store credits (private window?). Nothing was paid."));
  });
}

async function run<T>(mode: IDBTransactionMode, work: (tx: IDBTransaction) => IDBRequest<T> | (() => T) | void): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((ok, no) => {
      const tx = db.transaction(["pending", "credits"], mode, { durability: "strict" });
      const req = work(tx);
      tx.oncomplete = () => ok((typeof req === "function" ? req() : req ? req.result : undefined) as T);
      tx.onerror = tx.onabort = () => no(new Error("The browser could not save the credits. Free some space and try again."));
    });
  } finally {
    db.close();
    if (mode === "readwrite") changed();
  }
}

export const listPending = () => run<Pending[]>("readonly", (t) => t.objectStore("pending").getAll());
export const listCredits = () => run<SavedCredit[]>("readonly", (t) => t.objectStore("credits").getAll());
export const savePending = (p: Pending) => run<IDBValidKey>("readwrite", (t) => t.objectStore("pending").put(p));
export const dropPending = (hash: Hex) => run<undefined>("readwrite", (t) => t.objectStore("pending").delete(hash));
/** Adds the order number or transaction to an entry that is still there. An order another tab has finished is not brought back. */
export const updatePending = (p: Pending) =>
  run<undefined>("readwrite", (t) => {
    const store = t.objectStore("pending");
    const have = store.getKey(p.hash);
    have.onsuccess = () => have.result !== undefined && store.put(p);
  });
export const dropCredit = (id: Hex) => run<undefined>("readwrite", (t) => t.objectStore("credits").delete(id));

export const packItems = (list: Blinded[]) => list.map((b) => ({ prepared: toHex(b.prepared), inv: toHex(b.inv), blinded: toHex(b.blinded) }));

/** Turns the seller's signatures into credits, checks each one, saves them and forgets the order, all or nothing. */
export async function finishOrder(p: Pending, blindSigs: Hex[]): Promise<number> {
  if (blindSigs.length !== p.items.length) throw new Error("The number of signatures does not match the order.");
  const n = fromHex(p.modulus);
  const done: SavedCredit[] = [];
  for (let i = 0; i < p.items.length; i++) {
    const c = await finalizeCredit(p.scope, n, { prepared: fromHex(p.items[i].prepared), inv: fromHex(p.items[i].inv) }, fromHex(blindSigs[i]));
    done.push({ id: toHex(await creditId(c)), token: encodeCredit(c), serviceId: p.scope.serviceId, keyId: p.scope.keyId, readyAt: dayOf(Date.now()), state: "ready" });
  }
  return mergeInto([], done, p.hash);
}

/** Which of two records of one credit to keep. */
export function mergeCredit(have: SavedCredit | undefined, more: SavedCredit, now = Date.now()): SavedCredit {
  if (!have) return more;
  if (isOpen(have, now)) return have;
  if (isOpen(more, now)) return more;
  // A try without an answer may have been accepted, and then its pass is the only one that opens the service.
  if (have.state === "trying" && have.pass) return have;
  if (more.state === "trying" && more.pass && !have.pass) return more;
  const rank = { ready: 0, trying: 1, used: 2 };
  return rank[more.state] > rank[have.state] ? more : have;
}

/** Adds entries in one transaction, each compared with what is stored at that moment. Returns how many are new. */
function mergeInto(pending: Pending[], credits: SavedCredit[], finished?: Hex): Promise<number> {
  return run<number>("readwrite", (t) => {
    let added = 0;
    const ps = t.objectStore("pending");
    const cs = t.objectStore("credits");
    for (const p of pending) {
      const have = ps.get(p.hash) as IDBRequest<Pending | undefined>;
      have.onsuccess = () => {
        if (!have.result) added++;
        ps.put({ ...p, ...have.result });
      };
    }
    for (const c of credits) {
      const have = cs.get(c.id) as IDBRequest<SavedCredit | undefined>;
      have.onsuccess = () => {
        if (!have.result) added++;
        cs.put(mergeCredit(have.result, c));
      };
    }
    if (finished) ps.delete(finished);
    return () => added;
  });
}

/** One tab at a time per credit, where the browser has locks. The claim below is safe without them as well. */
export function alone<T>(id: Hex, work: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  return locks ? (locks.request(`${VAULT_DB}-${id}`, work) as Promise<T>) : work();
}

/** Marks a credit as being tried and says with which pass. The first pass ever stored is kept, so two tabs send the same one. */
export function claimCredit(id: Hex, pass: string): Promise<SavedCredit | null> {
  return run<SavedCredit | null>("readwrite", (t) => {
    const store = t.objectStore("credits");
    const get = store.get(id) as IDBRequest<SavedCredit | undefined>;
    let out: SavedCredit | null = null;
    get.onsuccess = () => {
      const c = get.result;
      if (!c) return;
      out = c.state === "used" ? c : { ...c, state: "trying", pass: c.pass ?? pass };
      if (out !== c) store.put(out);
    };
    return () => out;
  });
}

/** Writes down the service's answer: accepted until `expiresAt`, or (null) refused because another pass has used it. */
export function settleCredit(id: Hex, pass: string, expiresAt: number | null): Promise<undefined> {
  return run<undefined>("readwrite", (t) => {
    const store = t.objectStore("credits");
    const get = store.get(id) as IDBRequest<SavedCredit | undefined>;
    get.onsuccess = () => {
      const c = get.result;
      if (!c) return;
      if (expiresAt !== null) store.put({ ...c, state: "used", pass, expiresAt });
      else if (!isOpen(c) && (c.pass === undefined || c.pass === pass)) store.put({ ...c, state: "used", pass: undefined, expiresAt: undefined });
    };
  });
}

/** Adds a credit from its text form. The caller has read the key's modulus from the contract. */
export async function addToken(token: string, modulus: Uint8Array): Promise<SavedCredit> {
  const c = decodeCredit(token.trim());
  if (!c) throw new Error("That is not a PEGION credit.");
  if (!(await verifyCredit(c, modulus))) throw new Error("The seller's key did not sign this credit.");
  const id = toHex(await creditId(c));
  const have = (await listCredits()).find((x) => x.id === id);
  if (have) return have;
  const saved: SavedCredit = { id, token: token.trim(), serviceId: c.serviceId, keyId: c.keyId, readyAt: dayOf(Date.now()), state: "ready" };
  await mergeInto([], [saved]);
  return saved;
}

/** Credits that are used up stay out: they open nothing, and a list of them is only a record of what somebody did. */
export async function exportVault(): Promise<string> {
  const credits = (await listCredits()).filter((c) => c.state !== "used" || isOpen(c));
  return JSON.stringify({ kind: "pegion-backup", version: 1, pending: await listPending(), credits }, null, 1);
}

const isHex = (v: unknown, bytes?: number): v is Hex => typeof v === "string" && /^0x[0-9a-f]*$/.test(v) && (bytes === undefined || v.length === 2 + bytes * 2);

/** Checks the shape of a backup before anything is stored. What a credit says about itself comes from its text, not from the file. */
export function parseBackup(text: string): { pending: Pending[]; credits: SavedCredit[] } {
  let j: { kind?: string; pending?: Pending[]; credits?: SavedCredit[] };
  try {
    j = JSON.parse(text) as typeof j;
  } catch {
    throw new Error("That file is not a PEGION backup.");
  }
  if (j?.kind !== "pegion-backup" || !Array.isArray(j.pending) || !Array.isArray(j.credits)) throw new Error("That file is not a PEGION backup.");
  const pending = j.pending.filter((p) => isHex(p?.hash, 32) && isHex(p.modulus, 256) && p.scope && Array.isArray(p.items) && p.items.length > 0 && p.items.length <= 10 && p.items.every((i) => isHex(i?.prepared) && isHex(i.inv) && isHex(i.blinded, 256)));
  const credits = j.credits.flatMap((c): SavedCredit[] => {
    const parsed = typeof c?.token === "string" ? decodeCredit(c.token) : null;
    if (!parsed || !isHex(c.id, 32) || !["ready", "trying", "used"].includes(c.state)) return [];
    const pass = typeof c.pass === "string" && /^[0-9a-f]{64}$/.test(c.pass) ? c.pass : undefined;
    const readyAt = Number.isFinite(c.readyAt) ? dayOf(c.readyAt * 1000) : dayOf(Date.now());
    const state = c.state === "trying" && !pass ? "ready" : c.state;
    return [{ id: c.id, token: c.token, serviceId: parsed.serviceId, keyId: parsed.keyId, readyAt, state, ...(pass && state !== "ready" ? { pass } : {}), ...(state === "used" && Number.isFinite(c.expiresAt) ? { expiresAt: c.expiresAt } : {}) }];
  });
  return { pending, credits };
}

/** Merges a backup into this browser. Returns the number of entries it did not have. */
export async function importVault(text: string): Promise<number> {
  const b = parseBackup(text);
  const credits: SavedCredit[] = [];
  for (const c of b.credits) if (toHex(await creditId(decodeCredit(c.token)!)) === c.id) credits.push(c);
  return mergeInto(b.pending, credits);
}
