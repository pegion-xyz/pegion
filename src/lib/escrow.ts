import { concat, decodeEventLog, decodeFunctionResult, encodeEventTopics, encodeFunctionData, keccak256, toHex as numHex } from "viem";
import { USDG } from "@/config/chainfacts";
import { ESCROW_ADDRESS } from "@/config/contracts";
import { ERC20_ABI, ESCROW_ABI } from "@/lib/abi";

/* Reads of PegionEscrow, shared by the server (through the RPC) and the browser (through the relay). JSON-friendly results. */

type Hex = `0x${string}`;
export type Batch = (calls: { method: string; params: unknown[] }[]) => Promise<(unknown | null)[]>;

export type KeyView = { id: number; serviceId: number; activeFrom: number; previousKey: number; sold: number; buyers: number; cancelled: boolean; modulus: Hex };
export type ServiceView = { id: number; seller: Hex; price: string; currentKey: number; nextKey: number; activeKey: number; createdAt: number; open: boolean; url: string };
export type OrderView = { id: number; buyer: Hex; orderedAt: number; serviceId: number; count: number; status: 0 | 1 | 2 | 3; amount: string; keyId: number; orderedBlock: number; closedBlock: number; blindedHash: Hex };
export const STATUS_WORD = ["Unknown", "Waiting for the seller", "Signed and paid", "Refunded"] as const;

type Raw = Record<string, unknown>;
const enc = (fn: string, args: readonly unknown[] = []) => encodeFunctionData({ abi: ESCROW_ABI, functionName: fn, args } as never);
const dec = <T>(fn: string, data: unknown): T | null => {
  if (typeof data !== "string" || data.length < 66) return null;
  try {
    return decodeFunctionResult({ abi: ESCROW_ABI, functionName: fn, data: data as Hex } as never) as T;
  } catch {
    return null;
  }
};
export const callOf = (fn: string, args: readonly unknown[] = []) => ({ method: "eth_call", params: [{ to: ESCROW_ADDRESS, data: enc(fn, args) }, "latest"] });

async function many(batch: Batch, calls: { method: string; params: unknown[] }[]) {
  const out: (unknown | null)[] = [];
  for (let i = 0; i < calls.length; i += 20) out.push(...(await batch(calls.slice(i, i + 20))));
  return out;
}

export async function readServices(batch: Batch, ids: number[]): Promise<ServiceView[]> {
  const raw = await many(batch, ids.map((id) => callOf("getService", [BigInt(id)])));
  return ids.flatMap((id, i) => {
    const r = dec<[Raw, bigint, string]>("getService", raw[i]);
    if (!r) return [];
    const [s, active, url] = r;
    return [{ id, seller: s.seller as Hex, price: String(s.price), currentKey: Number(s.currentKey), nextKey: Number(s.nextKey), activeKey: Number(active), createdAt: Number(s.createdAt), open: Boolean(s.open), url }];
  });
}

export async function readKeys(batch: Batch, ids: number[]): Promise<KeyView[]> {
  const raw = await many(batch, ids.map((id) => callOf("getKey", [BigInt(id)])));
  return ids.flatMap((id, i) => {
    const r = dec<[Raw, Hex]>("getKey", raw[i]);
    if (!r) return [];
    const [k, modulus] = r;
    return [{ id, serviceId: Number(k.serviceId), activeFrom: Number(k.activeFrom), previousKey: Number(k.previousKey), sold: Number(k.sold), buyers: Number(k.buyers), cancelled: Boolean(k.cancelled), modulus }];
  });
}

const orderView = (o: Raw, id: number): OrderView => ({
  id,
  buyer: o.buyer as Hex,
  orderedAt: Number(o.orderedAt),
  serviceId: Number(o.serviceId),
  count: Number(o.count),
  status: Number(o.status) as OrderView["status"],
  amount: String(o.amount),
  keyId: Number(o.keyId),
  orderedBlock: Number(o.orderedBlock),
  closedBlock: Number(o.closedBlock),
  blindedHash: o.blindedHash as Hex,
});

/** Orders first..first+max-1 (ids start at 1). Null when the read failed, so "no orders" is never shown for an error. */
export async function readOrders(batch: Batch, first: number, max: number): Promise<OrderView[] | null> {
  const [raw] = await batch([callOf("getOrders", [BigInt(first), BigInt(max)])]);
  const list = dec<Raw[]>("getOrders", raw);
  return list ? list.map((o, i) => orderView(o, first + i)) : null;
}

export type Counts = { services: number; keys: number; orders: number; openAmount: string; heldUsdg: string };
export async function readCounts(batch: Batch): Promise<Counts | null> {
  const raw = await batch([
    callOf("serviceCount"),
    callOf("keyCount"),
    callOf("orderCount"),
    callOf("openAmount"),
    { method: "eth_call", params: [{ to: USDG, data: encodeFunctionData({ abi: ERC20_ABI, functionName: "balanceOf", args: [ESCROW_ADDRESS] } as never) }, "latest"] },
  ]);
  if (raw.some((r) => typeof r !== "string" || r.length < 66)) return null;
  const n = raw.map((r) => BigInt(r as string));
  return { services: Number(n[0]), keys: Number(n[1]), orders: Number(n[2]), openAmount: n[3].toString(), heldUsdg: n[4].toString() };
}

type Log = { data: Hex; topics: [Hex, ...Hex[]] };

/** The byte strings an event carried, found through the block number stored in the order (one block, no range scan). */
async function orderLog(batch: Batch, order: OrderView, eventName: "Ordered" | "Fulfilled", block: number): Promise<Hex[]> {
  const topics = encodeEventTopics({ abi: ESCROW_ABI, eventName, args: { orderId: BigInt(order.id) } } as never);
  const [logs] = await batch([{ method: "eth_getLogs", params: [{ address: ESCROW_ADDRESS, topics: topics.slice(0, 2), fromBlock: numHex(block), toBlock: numHex(block) }] }]);
  for (const l of (Array.isArray(logs) ? logs : []) as Log[]) {
    try {
      const e = decodeEventLog({ abi: ESCROW_ABI, eventName, data: l.data, topics: l.topics } as never) as unknown as { args: { blindedMessages?: Hex[]; blindSignatures?: Hex[] } };
      const list = e.args.blindedMessages ?? e.args.blindSignatures ?? [];
      if (list.length === order.count) return list;
    } catch {
      // not the event
    }
  }
  throw new Error("The chain did not return this order's event yet. Try again in a moment.");
}

export async function blindedMessagesOf(batch: Batch, order: OrderView): Promise<Hex[]> {
  const list = await orderLog(batch, order, "Ordered", order.orderedBlock);
  if (keccak256(concat(list)) !== order.blindedHash) throw new Error("The event does not match the order.");
  return list;
}
export const blindSignaturesOf = (batch: Batch, order: OrderView) => orderLog(batch, order, "Fulfilled", order.closedBlock);

/** Order id from a buy receipt. */
export function orderIdFromLogs(logs: { address: string; topics: string[]; data: string }[]): number | null {
  const [topic] = encodeEventTopics({ abi: ESCROW_ABI, eventName: "Ordered" } as never);
  const l = logs.find((x) => x.address.toLowerCase() === ESCROW_ADDRESS && x.topics[0] === topic);
  return l ? Number(BigInt(l.topics[1])) : null;
}

/** Service id from the receipt of a registration. */
export function serviceIdFromLogs(logs: { address: string; topics: string[]; data: string }[]): number | null {
  const [topic] = encodeEventTopics({ abi: ESCROW_ABI, eventName: "ServiceAdded" } as never);
  const l = logs.find((x) => x.address.toLowerCase() === ESCROW_ADDRESS && x.topics[0] === topic);
  return l ? Number(BigInt(l.topics[1])) : null;
}

export const escrowData = enc;
export const decodeEscrow = dec;
export const erc20Data = (fn: string, args: readonly unknown[]) => encodeFunctionData({ abi: ERC20_ABI, functionName: fn, args } as never);
