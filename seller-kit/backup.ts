/* node backup.ts <new file>   writes a complete copy of the list of used credits; safe while the server runs. */
import { join } from "node:path";
import { backupList } from "./src/backup.ts";
import { LIST_FILE } from "./src/start.ts";

const to = process.argv[2];
const dir = process.env.PEGION_DATA_DIR;
if (!to || !dir) {
  console.error("usage: PEGION_DATA_DIR=<folder> node backup.ts <new file>");
  process.exit(2);
}
try {
  console.log(`${backupList(join(dir, LIST_FILE), to)} used credit(s) written to ${to}. Move it off this machine, and make a new one often: a restored copy forgets every credit used after it was made.`);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
