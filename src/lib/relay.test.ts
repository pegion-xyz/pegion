import assert from "node:assert/strict";
import { test } from "node:test";
import { USDG } from "@/config/chainfacts";
import { callOf, erc20Data, escrowData } from "./escrow";
import { isNeutral } from "./neutral";
import { MAX_CALL_DATA, PERSONAL, checkBatch, runRelay } from "./relay";

const ESCROW = "0x" + "ab".repeat(20);
const WALLET = "0x" + "cd".repeat(20);
const MODEXP = "0x0000000000000000000000000000000000000005";
const topic = "0x" + "11".repeat(32);
const one = (method: string, ...params: unknown[]) => checkBatch([{ method, params }], ESCROW);
const okay = (r: ReturnType<typeof checkBatch>) => "units" in r;
const view = (fn: string, args: unknown[] = []) => ({ to: ESCROW, data: escrowData(fn, args) });

test("neutral reads pass", () => {
  for (const [fn, args] of [["serviceCount", []], ["orderCount", []], ["openAmount", []], ["getService", [1n]], ["getKey", [1n]], ["checkRaw", ["0x01", "0x02", "0x03"]]] as [string, unknown[]][]) assert.ok(okay(one("eth_call", view(fn, args), "latest")), fn);
  assert.ok(okay(one("eth_call", { to: MODEXP, data: "0x" + "00".repeat(4000) }, "latest")));
  assert.ok(okay(one("eth_getBlockByNumber", "latest", false)));
  assert.ok(okay(one("eth_chainId")));
});

test("nothing that names a wallet, a transaction or an order gets through, alone or inside a batch", () => {
  const personal: [string, unknown[]][] = [
    ["eth_getBalance", [WALLET, "latest"]],
    ["eth_call", [{ to: USDG, data: erc20Data("balanceOf", [WALLET]) }, "latest"]],
    ["eth_call", [{ to: USDG, data: erc20Data("allowance", [WALLET, ESCROW]) }, "latest"]],
    ["eth_call", [{ to: USDG, data: erc20Data("isFrozen", [WALLET]) }, "latest"]],
    ["eth_call", [{ from: WALLET, ...view("getService", [1n]) }, "latest"]],
    ["eth_call", [{ FROM: WALLET, ...view("getService", [1n]) }, "latest"]],
    ["eth_call", [view("getOrder", [1n]), "latest"]],
    ["eth_call", [view("getOrders", [1n, 100n]), "latest"]],
    ["eth_call", [view("boughtUnderKey", [1n, WALLET]), "latest"]],
    ["eth_call", [view("refund", [1n]), "latest"]],
    ["eth_estimateGas", [{ from: WALLET, ...view("refund", [1n]) }, "latest"]],
    ["eth_getTransactionReceipt", [topic]],
    ["eth_getTransactionByHash", [topic]],
    ["eth_getTransactionCount", [WALLET, "latest"]],
    ["eth_getLogs", [{ address: ESCROW, topics: [topic], fromBlock: "0x10", toBlock: "0x10" }]],
    ["eth_sendRawTransaction", ["0x00"]],
  ];
  for (const [method, params] of personal) {
    assert.equal(isNeutral({ method, params }, ESCROW), false, method);
    assert.deepEqual(one(method, ...params), { error: PERSONAL }, method);
    assert.ok("error" in checkBatch([{ method: "eth_chainId" }, { method, params }], ESCROW), `${method} in a batch`);
  }
});

test("other shapes are refused", () => {
  const no = [
    one("constructor"),
    one("eth_call", { to: WALLET, data: "0x" }),
    one("eth_call", { ...view("getKey", [1n]), TO: WALLET }),
    one("eth_call", view("getKey", [1n]), "latest", {}),
    one("eth_call", { ...view("getKey", [1n]), input: "0x13" }),
    one("eth_call", { ...view("getKey", [1n]), value: "0x1" }),
    one("eth_call", { ...view("getKey", [1n]), gas: "0xffffffff" }),
    one("eth_call", { to: MODEXP, data: "0x" + "0".repeat(MAX_CALL_DATA) }),
    one("eth_call", { to: MODEXP }),
    one("eth_call", view("getKey", [1n]), WALLET),
    one("eth_getBlockByNumber", "latest", true),
    one("eth_getBlockByNumber", "latest", false, WALLET),
    one("eth_chainId", WALLET),
    checkBatch([], ESCROW),
    checkBatch(Array(21).fill({ method: "eth_chainId" }), ESCROW),
    checkBatch([{ method: "eth_call", params: [view("getKey", [1n])] }], ""),
  ];
  no.forEach((r, i) => assert.ok("error" in r, `case ${i} passed`));
});

test("a refused or unpaid request never reaches the RPC", async () => {
  let asked = 0;
  const deps = { charge: async () => null as string | null, one: async () => (asked++, { result: 1 }), many: async () => (asked++, []) };
  assert.equal((await runRelay({ method: "eth_getBalance", params: [WALLET, "latest"] }, deps, ESCROW)).status, 400);
  assert.equal((await runRelay({ method: "eth_chainId" }, { ...deps, charge: async () => "no" }, ESCROW)).status, 429);
  assert.equal(asked, 0);
  assert.equal((await runRelay({ method: "eth_chainId", id: 7 }, deps, ESCROW)).status, 200);
  assert.equal(asked, 1);
});

test("the browser sends personal reads to the chain and never to this site", async () => {
  const { precheck, prepareTx, rpcBatchLoose, rpcCall, waitForReceipt } = await import("./client");
  const real = globalThis.fetch;
  const sent: { url: string; body: string }[] = [];
  let down = "";
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, body: String(init.body) });
    if (down && url.includes(down)) throw new Error("offline");
    const j = JSON.parse(String(init.body)) as { id: number; method: string } | { id: number; method: string }[];
    const answer = (c: { id: number; method: string }) => {
      if (c.method === "eth_getLogs" && url.includes("publicnode")) return { id: c.id, error: { code: -32602, message: "archive" } };
      if (c.method === "eth_getTransactionReceipt") return { id: c.id, result: { status: "0x1", blockNumber: "0x1", contractAddress: null, logs: [] } };
      return { id: c.id, result: c.method === "eth_getBlockByNumber" ? { baseFeePerGas: "0x1" } : c.method === "eth_getBalance" ? "0xffffffffffffffff" : "0x10" };
    };
    return new Response(JSON.stringify(Array.isArray(j) ? j.map(answer) : answer(j)), { status: 200 });
  }) as typeof fetch;
  try {
    const call = { from: WALLET, to: USDG, data: erc20Data("approve", [ESCROW, 1n]) };
    for (const off of ["", "rpc.mainnet", "publicnode"]) {
      down = off;
      await prepareTx(call);
      await precheck(WALLET, USDG, call.data);
      await rpcCall("eth_getBalance", [WALLET, "latest"]);
      await rpcBatchLoose([{ method: "eth_chainId", params: [] }, { method: "eth_call", params: [{ to: USDG, data: erc20Data("balanceOf", [WALLET]) }, "latest"] }]);
      await waitForReceipt(topic);
      const logs = await rpcBatchLoose([{ method: "eth_getLogs", params: [{ address: ESCROW, topics: [topic], fromBlock: "0x1", toBlock: "0x1" }] }]);
      assert.deepEqual(logs, ["0x10"], "an endpoint that refuses old logs is followed by the next one");
    }
    const here = sent.filter((r) => r.url.startsWith("/"));
    assert.ok(sent.length - here.length > 10);
    for (const r of here) assert.doesNotMatch(r.body.toLowerCase(), /cdcdcdcd|11111111|eth_getlogs|eth_estimategas/);
    down = "";
    sent.length = 0;
    await rpcBatchLoose([callOf("serviceCount")].map((c) => ({ ...c, params: [{ to: MODEXP, data: "0x" }, "latest"] })));
    assert.equal(sent[0].url, "/api/rpc", "neutral reads use the relay");
  } finally {
    globalThis.fetch = real;
  }
});
