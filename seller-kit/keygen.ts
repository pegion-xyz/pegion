/* node keygen.ts <new file.pem>   writes an RSA-2048 private key (mode 600) and prints the public modulus to register. */
import { writeFileSync } from "node:fs";
import { generateKeyPem } from "./src/keys.ts";

const file = process.argv[2];
if (!file || !file.endsWith(".pem")) {
  console.error("usage: node keygen.ts <new file.pem>");
  process.exit(2);
}
const { pem, modulus } = await generateKeyPem();
writeFileSync(file, pem, { mode: 0o600, flag: "wx" }); // never overwrites a key
console.log(`private key written to ${file}\npublic modulus (paste into the seller page, and show it to nobody before that):\n${modulus}\nOne key, one service: never register or use it for a second one.`);
