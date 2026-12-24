import { toFunctionSelector, type AbiFunction } from "viem";
import { MODEXP } from "@/config/chainfacts";
import { ESCROW_ABI } from "@/lib/abi";

/*
 * Which chain reads may pass through this site's own server. A read is neutral when it names no wallet, no transaction and no
 * order: services, keys, totals, the published check, block and fee. Everything else (balances, approvals, gas estimates, receipts,
 * orders and their events) goes from the browser straight to a public RPC, so this server never learns which wallet is
 * behind a visitor. The browser (client.ts) and the relay (relay.ts) both use this one rule, so a mistake in one is refused by the other.
 */

/** View functions of PegionEscrow whose arguments are service numbers, key numbers or public test data. */
const NEUTRAL_FUNCTIONS = ["serviceCount", "keyCount", "orderCount", "openAmount", "getService", "getKey", "activeKeyOf", "checkRaw"];
export const NEUTRAL_SELECTORS = new Set(ESCROW_ABI.filter((x): x is AbiFunction => x.type === "function" && NEUTRAL_FUNCTIONS.includes(x.name)).map((x) => toFunctionSelector(x)));
const NEUTRAL_METHODS = new Set(["eth_blockNumber", "eth_chainId", "eth_gasPrice", "eth_getBlockByNumber"]);
const CALL_FIELDS = new Set(["to", "data", "gas"]);

export function isNeutral(call: { method: string; params?: unknown[] }, escrow: string): boolean {
  if (NEUTRAL_METHODS.has(call.method)) return true;
  if (call.method !== "eth_call") return false;
  const tx = call.params?.[0] as Record<string, unknown> | undefined;
  if (!tx || typeof tx !== "object" || Object.keys(tx).some((k) => !CALL_FIELDS.has(k))) return false; // "from" names a wallet
  const to = String(tx.to).toLowerCase();
  if (to === MODEXP) return true;
  return escrow !== "" && to === escrow.toLowerCase() && typeof tx.data === "string" && NEUTRAL_SELECTORS.has(tx.data.slice(0, 10).toLowerCase() as `0x${string}`);
}
