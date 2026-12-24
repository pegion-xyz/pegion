import { ESCROW_ADDRESS } from "@/config/contracts";
import { isNeutral } from "@/lib/neutral";

/*
 * Rules for the JSON-RPC relay (/api/rpc), kept apart from the route so they can be tested. Every request is priced in units;
 * each network has a budget and the whole site has a ceiling. Only neutral reads pass (neutral.ts): eth_call to the public views of
 * PegionEscrow and to the modexp precompile, plus chain id, fee and blocks without transactions. Whatever names a wallet, a
 * transaction or an order is refused, so this server cannot see it. Nothing is ever sent, and there are no state overrides.
 */

export const MAX_CALLS = 20;
export const MAX_GAS = 8_000_000;
export const MAX_BODY = 60_000;
export const MAX_CALL_DATA = 9_000;
export const BUDGET = { units: 2_000, windowSec: 600, siteUnits: 40_000 };

const GAS_CAP_HEX = `0x${MAX_GAS.toString(16)}`;
const BLOCK_TAG = /^(latest|pending|safe|finalized|0x[0-9a-fA-F]{1,16})$/;
const ADDR = /^0x[0-9a-fA-F]{40}$/;

export const COST: Record<string, number> = { eth_call: 2, eth_blockNumber: 1, eth_chainId: 1, eth_gasPrice: 1, eth_getBlockByNumber: 1 };
export const PERSONAL = "This relay takes no read that names a wallet, a transaction or an order. Ask the chain's RPC directly.";

export type Call = { jsonrpc?: string; id?: unknown; method: string; params?: unknown[] };
const quantity = (g: unknown) => (typeof g === "string" && /^0x[0-9a-fA-F]{1,16}$/.test(g) ? Number(BigInt(g)) : Infinity);

function checkCall(params: unknown[]): string | null {
  if (params.length > 2) return "State overrides are not relayed.";
  const tx = params[0] as Record<string, unknown>;
  if (typeof tx.to !== "string" || !ADDR.test(tx.to)) return "eth_call needs a target address.";
  if (typeof tx.data !== "string" || !/^0x[0-9a-fA-F]*$/.test(tx.data)) return "Call data must be hex.";
  if (tx.data.length > MAX_CALL_DATA) return "Call data too large.";
  if (params[1] !== undefined && !(typeof params[1] === "string" && BLOCK_TAG.test(params[1]))) return "Unsupported block tag.";
  if (tx.gas === undefined) tx.gas = GAS_CAP_HEX;
  return quantity(tx.gas) > MAX_GAS ? "Gas above the relay cap." : null;
}

/** Checks a batch and returns its cost in units, or the reason it is refused. */
export function checkBatch(calls: Call[], escrow: string = ESCROW_ADDRESS): { units: number } | { error: string } {
  if (calls.length === 0 || calls.length > MAX_CALLS) return { error: `Between 1 and ${MAX_CALLS} calls per request.` };
  let units = 0;
  for (const c of calls) {
    if (!c || typeof c.method !== "string") return { error: "Method not allowed." };
    if (c.params !== undefined && !Array.isArray(c.params)) return { error: "params must be an array." };
    if (!Object.hasOwn(COST, c.method) || !isNeutral(c, escrow)) return { error: PERSONAL };
    const params = c.params ?? [];
    units += COST[c.method];
    if (c.method === "eth_call") {
      const bad = checkCall(params);
      if (bad) return { error: bad };
    } else if (c.method === "eth_getBlockByNumber") {
      if (params.length !== 2 || params[1] !== false || typeof params[0] !== "string" || !BLOCK_TAG.test(params[0])) return { error: "Blocks are relayed by tag or number, without transactions." };
    } else if (params.length) return { error: `${c.method} takes no parameters.` };
  }
  return { units };
}

export type RpcAnswer = { result: unknown } | { error: { code: number; message: string; data?: string } } | { down: true };
export type RelayDeps = {
  /** Charges the caller's budgets; returns the refusal message, or null when allowed. */
  charge: (units: number) => Promise<string | null>;
  one: (method: string, params: unknown[]) => Promise<RpcAnswer>;
  many: (calls: { method: string; params: unknown[] }[]) => Promise<(unknown | null)[]>;
};

/** Shape and price first, then the budget, and only then the upstream RPC. A refused request never reaches the RPC. */
export async function runRelay(body: Call | Call[], deps: RelayDeps, escrow: string = ESCROW_ADDRESS): Promise<{ status: number; body: unknown }> {
  const calls = Array.isArray(body) ? body : [body];
  const checked = checkBatch(calls, escrow);
  if ("error" in checked) return { status: 400, body: { error: checked.error } };
  const refused = await deps.charge(checked.units);
  if (refused) return { status: 429, body: { error: refused } };
  if (!Array.isArray(body)) {
    const a = await deps.one(body.method, body.params ?? []);
    if ("down" in a) return { status: 502, body: { error: "The chain could not be reached." } };
    return { status: 200, body: { jsonrpc: "2.0", id: body.id ?? null, ...a } };
  }
  try {
    const results = await deps.many(calls.map((c) => ({ method: c.method, params: c.params ?? [] })));
    return { status: 200, body: calls.map((c, i) => (results[i] === null ? { jsonrpc: "2.0", id: c.id ?? null, error: { code: -32000, message: "RPC refused the request" } } : { jsonrpc: "2.0", id: c.id ?? null, result: results[i] })) };
  } catch {
    return { status: 502, body: { error: "The chain could not be reached." } };
  }
}
