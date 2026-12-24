import { chmodSync, closeSync, existsSync, fsyncSync, openSync, renameSync, unlinkSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const rows = (db: DatabaseSync) => Number((db.prepare("SELECT count(*) AS n FROM spent").get() as { n: number }).n);

/**
 * Writes a complete copy of the list to a new file, also while the server runs. The newest entries live in the -wal file next to
 * the list, so copying spent.sqlite alone loses them; VACUUM INTO reads both. The copy is checked before it gets its name.
 */
export function backupList(file: string, to: string): number {
  if (!existsSync(file)) throw new Error(`${file} does not exist.`);
  if (existsSync(to)) throw new Error(`${to} exists already. Give every backup a new name.`);
  const part = `${to}.part`;
  if (existsSync(part)) unlinkSync(part);
  const db = new DatabaseSync(file);
  let least: number;
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    least = rows(db);
    closeSync(openSync(part, "wx", 0o600)); // SQLite accepts an empty file, and this one is private from the start
    db.prepare("VACUUM INTO ?").run(part);
  } finally {
    db.close();
  }
  const copy = new DatabaseSync(part, { readOnly: true });
  let have: number;
  try {
    const ok = (copy.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check;
    have = rows(copy);
    if (ok !== "ok" || have < least) throw new Error("The copy did not pass its check. Nothing was written.");
  } finally {
    copy.close();
  }
  chmodSync(part, 0o600);
  const fd = openSync(part, "r");
  fsyncSync(fd);
  closeSync(fd);
  renameSync(part, to);
  return have;
}
