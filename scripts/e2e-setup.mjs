#!/usr/bin/env node
// Local chain only. On an anvil node forking Robinhood Chain:
//   anvil --port 7501 --chain-id 4663 --hardfork osaka --fork-url http://127.0.0.1:49501
// installs a stand-in for the ArbSys precompile (anvil has no Nitro precompiles), deploys PegionEscrow with the real USDG,
// registers service 1 with a fresh key, gives the buyers USDG from a holder on the fork, measures gas for every call, and writes
// the seller kit's key files into <dir>. Prints JSON for scripts/e2e-browser.mjs. Refuses any RPC that is not on localhost.
//   node scripts/e2e-setup.mjs <dir> [http://127.0.0.1:7501]
import { createPublicClient, createWalletClient, http, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { generateKeyPem, loadKeys } from "../seller-kit/src/keys.ts";
import { blindCredit, fromHex, toHex } from "../seller-kit/src/protocol.ts";

const dir = process.argv[2];
const url = process.argv[3] ?? "http://127.0.0.1:7501";
if (!dir) throw new Error("usage: node scripts/e2e-setup.mjs <dir> [rpc]");
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url)) throw new Error("local RPC only");
// Printed by anvil itself on every start.
const DEV = ["0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80", "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a", "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6"].map(privateKeyToAccount);
const DEV2_KEY = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a";
const [deployer, seller, courier, buyer] = DEV;
const UI = "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65"; // anvil account 4, the browser's wallet
const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
const HOLDER = "0x9D53d5E3bd5E8d4Cbfa6DB1ca238AEA02E651010";
const ERC20 = parseAbi(["function transfer(address,uint256) returns (bool)", "function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)"]);
const chain = { id: 4663, name: "anvil-4663", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [url] } } };
const pub = createPublicClient({ chain, transport: http(url, { timeout: 60_000 }) });
const wal = (account) => createWalletClient({ chain, transport: http(url, { timeout: 60_000 }), account });
const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const art = read("../src/lib/contracts/bytecode.json");
const abi = read("../src/lib/contracts/escrow-abi.json");
const mock = read("./lib/mock-arbsys.json");
const gas = {};
const mined = async (label, hash) => {
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${label} reverted`);
  if (label) gas[label] = Number(r.gasUsed);
  return r;
};

const keysDir = join(dir, "keys");
mkdirSync(keysDir, { recursive: true });
mkdirSync(join(dir, "data"), { recursive: true });
const pems = [];
for (let i = 0; i < 3; i++) pems.push(await generateKeyPem());
writeFileSync(join(keysDir, "a.pem"), pems[0].pem, { mode: 0o600 });
writeFileSync(join(keysDir, "b.pem"), pems[1].pem, { mode: 0o600 });
writeFileSync(join(dir, "gas-wallet.key"), DEV2_KEY, { mode: 0o600 });

await pub.request({ method: "anvil_setCode", params: ["0x0000000000000000000000000000000000000064", mock.runtime] });
const dep = await mined("deploy", await wal(deployer).deployContract({ abi, bytecode: art.PegionEscrow, args: [USDG] }));
const escrow = dep.contractAddress;
const write = async (label, account, functionName, args) => mined(label, await wal(account).writeContract({ address: escrow, abi, functionName, args }));

await pub.request({ method: "anvil_impersonateAccount", params: [HOLDER] });
await pub.request({ method: "anvil_setBalance", params: [HOLDER, "0xde0b6b3a7640000"] });
for (const to of [buyer.address, UI]) await mined("", await wal(HOLDER).writeContract({ address: USDG, abi: ERC20, functionName: "transfer", args: [to, 100_000_000n] }));
await pub.request({ method: "anvil_stopImpersonatingAccount", params: [HOLDER] });

await write("addService", seller, "addService", [1_000_000n, pems[0].modulus, "https://api.pegion.xyz"]);
await mined("approve", await wal(buyer).writeContract({ address: USDG, abi: ERC20, functionName: "approve", args: [escrow, 50_000_000n] }));
const { keys } = await loadKeys(keysDir);
const key = keys.find((k) => toHex(k.n).toLowerCase() === pems[0].modulus.toLowerCase());
const scope = { chainId: 4663, escrow: escrow.toLowerCase(), serviceId: 1, keyId: 1 };
let order = 0n;
for (const n of [1, 10]) {
  for (const round of ["first", "again"]) {
    const items = await Promise.all(Array.from({ length: n }, () => blindCredit(scope, fromHex(pems[0].modulus))));
    const blinded = items.map((i) => toHex(i.blinded));
    await write(`buy ${n} (${round})`, buyer, "buy", [1n, 1n, blinded]);
    order++;
    const sigs = await Promise.all(items.map((i) => key.sign(i.blinded)));
    await write(`fulfill ${n} (${round})`, courier, "fulfill", [order, sigs.map(toHex)]);
  }
}
const one = await blindCredit(scope, fromHex(pems[0].modulus));
await write("", buyer, "buy", [1n, 1n, [toHex(one.blinded)]]);
order++;
await pub.request({ method: "evm_increaseTime", params: [86_400] });
await pub.request({ method: "evm_mine", params: [] });
await write("refund", buyer, "refund", [order]);
console.log(JSON.stringify({ rpc: url, escrow: escrow.toLowerCase(), deployTx: dep.transactionHash, deployBlock: Number(dep.blockNumber), wallet: UI, seller: seller.address, nextModulus: pems[1].modulus, spareModulus: pems[2].modulus, gas }, null, 1));
