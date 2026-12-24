import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPem, loadKey, type SignerKey } from "../src/keys.ts";

export const ESCROW_ADDR = "0x00000000000000000000000000000000000e5c70" as const;
export const scope = (keyId = 1, serviceId = 1) => ({ chainId: 4663, escrow: ESCROW_ADDR, serviceId, keyId });
export const tmp = () => mkdtempSync(join(tmpdir(), "pegion-kit-"));

export async function newKey(): Promise<SignerKey> {
  const file = join(tmp(), "k.pem");
  writeFileSync(file, (await generateKeyPem()).pem, { mode: 0o600 });
  return loadKey(file);
}
