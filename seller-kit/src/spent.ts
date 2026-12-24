import { DatabaseSync, type StatementSync } from "node:sqlite";
import { chmodSync, closeSync, mkdirSync, openSync } from "node:fs";
import { dirname } from "node:path";

/*
 * The spent list: one SQLite file. A credit is accepted by inserting its id under a PRIMARY KEY inside a write transaction with
 * synchronous=FULL, so of any number of simultaneous attempts, in one process or several, exactly one inserts; and an accepted
 * credit is on disk before the answer is sent. The list has to outlive the key: never delete or reset this file while a key it
 * covers still answers.
 *
 * Losing the answer must not lose the credit: the client picks a secret pass and sends its hash. Repeating the same credit with
 * the same hash gets the same answer again; with another hash it is refused as already used.
 *
 * What is written for a used credit: its id, the key, the pass hash and when the pass ends, rounded by the caller. No address, no
 * order, no IP. Separately: which service the list belongs to, its keys, and the numbers of the orders this server signed (public
 * on chain). Nothing connects those to a credit. See start.ts for why they are there.
 */

export type RedeemResult = { status: "accepted" | "repeated"; expiresAt: number } | { status: "spent" };

export class SpentStore {
  private readonly db: DatabaseSync;
  private readonly insert: StatementSync;
  private readonly find: StatementSync;
  private readonly pass: StatementSync;
  private readonly total: StatementSync;

  constructor(file: string) {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    closeSync(openSync(file, "a", 0o600)); // SQLite gives the -wal and -shm files the mode of this one
    try {
      chmodSync(file, 0o600);
    } catch {
      // Not every volume has modes.
    }
    this.db = new DatabaseSync(file);
    this.db.exec("PRAGMA busy_timeout = 5000");
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec("PRAGMA synchronous = FULL");
    this.db.exec(`CREATE TABLE IF NOT EXISTS spent (
      id BLOB PRIMARY KEY NOT NULL CHECK (length(id) = 32),
      key_id INTEGER NOT NULL,
      pass_hash BLOB NOT NULL CHECK (length(pass_hash) = 32),
      expires_at INTEGER NOT NULL
    ) STRICT, WITHOUT ROWID`);
    this.db.exec("CREATE UNIQUE INDEX IF NOT EXISTS spent_pass ON spent (pass_hash)");
    this.db.exec("CREATE TABLE IF NOT EXISTS belongs_to (one INTEGER PRIMARY KEY CHECK (one = 1), scope TEXT NOT NULL) STRICT");
    this.db.exec("CREATE TABLE IF NOT EXISTS bound_keys (key_id INTEGER PRIMARY KEY, modulus_sha256 TEXT NOT NULL) STRICT");
    this.db.exec("CREATE TABLE IF NOT EXISTS signed_orders (order_id INTEGER PRIMARY KEY) STRICT");
    this.insert = this.db.prepare("INSERT INTO spent (id, key_id, pass_hash, expires_at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO NOTHING");
    this.find = this.db.prepare("SELECT pass_hash, expires_at FROM spent WHERE id = ?");
    this.pass = this.db.prepare("SELECT expires_at FROM spent WHERE pass_hash = ?");
    this.total = this.db.prepare("SELECT count(*) AS n FROM spent");
  }

  /** Accepts a credit once. Throws when the disk does; the caller must then answer "try again", never "accepted". */
  redeem(id: Uint8Array, keyId: number, passHash: Uint8Array, expiresAt: number): RedeemResult {
    this.db.exec("BEGIN IMMEDIATE");
    let out: RedeemResult;
    try {
      const added = this.insert.run(id, keyId, passHash, expiresAt);
      if (Number(added.changes) === 1) out = { status: "accepted", expiresAt };
      else {
        const row = this.find.get(id) as { pass_hash: Uint8Array; expires_at: number };
        out = Buffer.compare(Buffer.from(row.pass_hash), Buffer.from(passHash)) === 0 ? { status: "repeated", expiresAt: Number(row.expires_at) } : { status: "spent" };
      }
      this.db.exec("COMMIT");
    } catch (e) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        // already rolled back
      }
      throw e;
    }
    return out;
  }

  /** When the pass with this hash ends (ms), or null when there is none. */
  passEnds(passHash: Uint8Array): number | null {
    const row = this.pass.get(passHash) as { expires_at: number } | undefined;
    return row ? Number(row.expires_at) : null;
  }

  /** "chain:escrow:service" this list was made for, or null for a new one. */
  scope(): string | null {
    return (this.db.prepare("SELECT scope FROM belongs_to").get() as { scope: string } | undefined)?.scope ?? null;
  }

  boundKeys(): Map<number, string> {
    return new Map((this.db.prepare("SELECT key_id, modulus_sha256 FROM bound_keys").all() as { key_id: number; modulus_sha256: string }[]).map((r) => [Number(r.key_id), r.modulus_sha256]));
  }

  signedOrders(): Set<number> {
    return new Set((this.db.prepare("SELECT order_id FROM signed_orders").all() as { order_id: number }[]).map((r) => Number(r.order_id)));
  }

  /** Written before the signatures of an order leave this server. Throws when the disk does; then nothing may be sent. */
  markSigned(orderId: number) {
    this.db.prepare("INSERT INTO signed_orders (order_id) VALUES (?) ON CONFLICT DO NOTHING").run(orderId);
  }

  bind(scope: string, keys: { id: number; hash: string }[], orders: number[]) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("INSERT INTO belongs_to (one, scope) VALUES (1, ?) ON CONFLICT DO NOTHING").run(scope);
      for (const k of keys) this.db.prepare("INSERT INTO bound_keys (key_id, modulus_sha256) VALUES (?, ?) ON CONFLICT DO NOTHING").run(k.id, k.hash);
      for (const id of orders) this.markSigned(id);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  count(): number {
    return Number((this.total.get() as { n: number }).n);
  }

  close() {
    this.db.close();
  }
}
