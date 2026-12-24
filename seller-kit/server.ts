/*
 * Seller server: signs paid orders of one PEGION service, checks credits, keeps the spent list, serves the paid resource.
 *   node server.ts            (Node 24 or newer; configuration in the repository README)
 *   --first-run               only for the very first start of a service (or PEGION_FIRST_RUN=1)
 *   --accept-lost-list=<n>    only when a refused start named n credits and their list is gone (or PEGION_ACCEPT_LOST_LIST=<n>)
 * Secrets are read from files whose paths are given in the environment; nothing secret is printed.
 */
import { accessSync, constants, readFileSync } from "node:fs";
import { rpcChain } from "./src/chain.ts";
import { createKitServer } from "./src/http.ts";
import { loadKeys } from "./src/keys.ts";
import { Signer } from "./src/signer.ts";
import type { SpentStore } from "./src/spent.ts";
import { StartRefused, openList } from "./src/start.ts";
import { stockResource } from "./src/stocks.ts";
import type { Hex } from "./src/protocol.ts";

const need = (name: string, ok: RegExp) => {
  const v = process.env[name] ?? "";
  if (!ok.test(v)) {
    console.error(`${name} is missing or not in the expected format (see "Run a seller server" in the repository README).`);
    process.exit(2);
  }
  return v;
};
const log = (s: string) => console.log(`${new Date().toISOString()} ${s}`);

const escrow = need("PEGION_ESCROW", /^0x[0-9a-fA-F]{40}$/) as Hex;
const serviceId = Number(need("PEGION_SERVICE_ID", /^[1-9]\d{0,9}$/));
const keysDir = need("PEGION_KEYS_DIR", /./);
const dataDir = need("PEGION_DATA_DIR", /./);
const walletFile = need("PEGION_WALLET_KEY_FILE", /./);
const rpc = process.env.PEGION_RPC_URL || "https://rpc.mainnet.chain.robinhood.com";
const chainId = Number(process.env.PEGION_CHAIN_ID || 4663);
const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || "0.0.0.0";
const passSeconds = Number(process.env.PEGION_PASS_SECONDS || 86_400);
const pollMs = Math.max(1_000, Number(process.env.PEGION_POLL_MS || 3_000));

const clientIpHeader = process.env.PEGION_CLIENT_IP_HEADER ?? "";
if (clientIpHeader && !/^[A-Za-z0-9-]{1,60}$/.test(clientIpHeader)) {
  console.error("PEGION_CLIENT_IP_HEADER is not a header name.");
  process.exit(2);
}
const hopsText = process.env.PEGION_PROXY_HOPS ?? (process.env.NODE_ENV === "production" && !clientIpHeader ? "" : "0");
if (!/^[0-9]$/.test(hopsText)) {
  console.error("PEGION_PROXY_HOPS must say how many trusted proxies are in front of this server: 0 for none, 1 for one (see the repository README).");
  process.exit(2);
}
const proxyHops = Number(hopsText);
const firstRun = process.argv.includes("--first-run") || process.env.PEGION_FIRST_RUN === "1";
const lostText = process.argv.find((a) => a.startsWith("--accept-lost-list="))?.split("=")[1] ?? process.env.PEGION_ACCEPT_LOST_LIST ?? "";
const acceptLost = /^\d+$/.test(lostText) ? Number(lostText) : undefined;

accessSync(dataDir, constants.W_OK); // without a writable data folder no credit may be accepted, so do not start
const privateKey = readFileSync(walletFile, "utf8").trim();
if (!/^0x[0-9a-fA-F]{64}$/.test(privateKey)) {
  console.error("PEGION_WALLET_KEY_FILE does not hold a 0x private key.");
  process.exit(2);
}
const { keys, warnings } = await loadKeys(keysDir);
if (!keys.length) {
  console.error("PEGION_KEYS_DIR holds no .pem file. Make one with: node keygen.ts <file>");
  process.exit(2);
}
warnings.forEach((w) => log(`warning: ${w}`));

const chain = rpcChain({ rpc, chainId, escrow, serviceId, privateKey: privateKey as Hex });
// The list is opened only after it was compared with the contract. A chain that does not answer is waited for, never skipped.
let opened: SpentStore | null = null;
while (!opened) {
  try {
    opened = await openList(chain, { dataDir, chainId, escrow, serviceId, keys, firstRun, acceptLost, log });
  } catch (e) {
    if (e instanceof StartRefused) {
      console.error(`Not started: ${e.message}`);
      process.exit(3);
    }
    log(`waiting: the contract could not be compared with the list yet: ${String((e as Error).message).split("\n")[0].slice(0, 160)}`);
    await new Promise((r) => setTimeout(r, 5_000));
  }
}
const spent = opened;
const signer = new Signer(chain, keys, { log, releaseMs: Number(process.env.PEGION_RELEASE_MS || 5_000), onSign: (id) => spent.markSigned(id) });
log(`service ${serviceId} on ${escrow}, sending wallet ${chain.address}, ${keys.length} key(s), ${spent.count()} credit(s) already used`);

const server = createKitServer(
  {
    chainId,
    escrow,
    serviceId,
    passSeconds,
    resourcePath: "/v1/stocks",
    resource: stockResource(rpc),
    keys: () => (signer.keysRead ? signer.keyIds : null),
    proxyHops,
    clientIpHeader,
    log,
    health: () => {
      const fresh = signer.state.lastPass !== null && Date.now() - signer.state.lastPass < Math.max(60_000, pollMs * 10);
      return { ok: true, chainId, escrow, serviceId, passSeconds, resource: "/v1/stocks", keyIds: [...signer.keyIds.keys()], activeKey: signer.state.activeKey, selling: fresh && signer.state.ready, reasons: fresh ? signer.state.reasons : ["the signer has not read the chain recently"] };
    },
  },
  spent,
);
server.listen(port, host, () => log(`listening on ${host}:${port}`));

let stopping = false;
const loop = async () => {
  while (!stopping) {
    await signer.pass(serviceId).catch((e) => log(`pass failed: ${String((e as Error).message).split("\n")[0].slice(0, 160)}`));
    await new Promise((r) => setTimeout(r, pollMs));
  }
};
const running = loop();
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    if (stopping) return;
    stopping = true;
    server.close();
    void running.then(() => {
      spent.close();
      process.exit(0);
    });
  });
}
