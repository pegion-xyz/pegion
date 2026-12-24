#!/usr/bin/env node
// Checks a PegionEscrow deployment against this repository, using only the chain:
//   node scripts/verify-deployment.mjs --escrow 0x… --tx 0x…
// 1. chain id is 4663;
// 2. the creation transaction's input is this repository's compiled PegionEscrow creation code (src/lib/contracts/bytecode.json,
//    sha256 printed) followed by constructor arguments, and its receipt created exactly --escrow;
// 3. the argument is USDG, and the contract's own getter answers the same;
// 4. the deployed runtime code equals what this creation code produces (eth_call of the same creation input at the latest block).
// RPC: VERIFY_RPC_URL if set (any URL), otherwise the official Robinhood Chain RPC resolved over DNS-over-HTTPS.
// Exit code 0 only when every check passes.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { decodeAbiParameters, decodeFunctionResult, encodeFunctionData } from "viem";
import { rpc as rhRpc } from "./rhrpc.mjs";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, all) => (v.startsWith("--") ? [...acc, [v.slice(2), all[i + 1]]] : acc), []));
const URL_ = process.env.VERIFY_RPC_URL;
const rpc = URL_
  ? async (method, params = []) => {
      const r = await fetch(URL_, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((x) => x.json());
      if (r.error) throw new Error("RPC refused the request");
      return r.result;
    }
  : rhRpc;
const art = JSON.parse(readFileSync(new URL("../src/lib/contracts/bytecode.json", import.meta.url)));
const abi = JSON.parse(readFileSync(new URL("../src/lib/contracts/escrow-abi.json", import.meta.url)));
const USDG = "0x5fc5360d0400a0fd4f2af552add042d716f1d168";

const escrow = (args.escrow ?? "").toLowerCase();
const txh = (args.tx ?? "").toLowerCase();
if (!/^0x[0-9a-f]{40}$/.test(escrow) || !/^0x[0-9a-f]{64}$/.test(txh)) {
  console.error("usage: node scripts/verify-deployment.mjs --escrow 0x… --tx 0x…");
  process.exit(2);
}
let fails = 0;
const check = (name, cond, detail = "") => {
  if (!cond) fails++;
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${detail ? `  (${detail})` : ""}`);
};
const read = async (fn) => decodeFunctionResult({ abi, functionName: fn, data: await rpc("eth_call", [{ to: escrow, data: encodeFunctionData({ abi, functionName: fn }) }, "latest"]) });

const creation = art.PegionEscrow.toLowerCase();
console.log(`creation code sha256 ${createHash("sha256").update(Buffer.from(creation.slice(2), "hex")).digest("hex")} (expected ${art.creationSha256})`);
check("chain id is 4663", Number(BigInt(await rpc("eth_chainId", []))) === 4663);
const tx = await rpc("eth_getTransactionByHash", [txh]);
const rc = await rpc("eth_getTransactionReceipt", [txh]);
check("creation transaction found and succeeded", Boolean(tx && rc && rc.status === "0x1"));
check("it created exactly --escrow", rc?.contractAddress?.toLowerCase() === escrow, rc?.contractAddress ?? "none");
const input = (tx?.input ?? "").toLowerCase();
check("its input starts with this repository's creation code", input.startsWith(creation));
let usdg = "";
try {
  [usdg] = decodeAbiParameters([{ type: "address" }], `0x${input.slice(creation.length)}`);
} catch {
  // reported below
}
check("the constructor argument is USDG on Robinhood Chain", usdg.toLowerCase() === USDG, usdg);
check("usdg() answers the same", (await read("usdg")).toLowerCase() === USDG);
const code = (await rpc("eth_getCode", [escrow, "latest"])).toLowerCase();
const expected = (await rpc("eth_call", [{ data: input }, "latest"])).toLowerCase();
check("deployed runtime equals what this creation input produces", code.length > 2 && code === expected, `${(code.length - 2) / 2} bytes`);
console.log(fails ? `\n${fails} check(s) failed` : "\nall checks passed");
process.exit(fails ? 1 : 0);
