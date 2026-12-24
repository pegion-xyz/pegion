import { createPublicClient, createWalletClient, decodeEventLog, defineChain, encodeFunctionData, encodeEventTopics, http, keccak256, concat, toHex as numHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ESCROW } from "./abi.ts";
import { fromHex, type Hex } from "./protocol.ts";

export type Order = { id: number; buyer: Hex; orderedAt: number; serviceId: number; count: number; status: number; amount: bigint; keyId: number; orderedBlock: bigint; closedBlock: bigint; blindedHash: Hex };
export type ChainKey = { id: number; serviceId: number; modulus: Hex; activeFrom: number; cancelled: boolean };

/** Everything the signer needs from the chain, as an interface so tests can stand in for it. */
export interface Chain {
  service(): Promise<{ seller: Hex; price: bigint; activeKey: number; open: boolean; url: string }>;
  keys(): Promise<ChainKey[]>;
  /** Where a modulus is registered in this escrow, or null. The contract takes each modulus once. */
  registered(modulus: Hex): Promise<{ keyId: number; serviceId: number } | null>;
  orderCount(): Promise<number>;
  orders(first: number, max: number): Promise<Order[]>;
  order(id: number): Promise<Order>;
  blindedMessages(o: Order): Promise<Uint8Array[]>;
  now(): Promise<number>;
  balance(): Promise<bigint>;
  /** Throws when the call would revert. */
  dryRun(orderId: number, sigs: Hex[]): Promise<void>;
  /** Resolves once mined; false when the transaction reverted. */
  send(orderId: number, sigs: Hex[]): Promise<{ hash: Hex; ok: boolean }>;
}

export function rpcChain(opts: { rpc: string; chainId: number; escrow: Hex; serviceId: number; privateKey: Hex }): Chain & { address: Hex } {
  const chain = defineChain({ id: opts.chainId, name: "Robinhood Chain", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [opts.rpc] } } });
  const account = privateKeyToAccount(opts.privateKey);
  const transport = http(opts.rpc, { retryCount: 3, timeout: 20_000 });
  const pub = createPublicClient({ chain, transport });
  const wallet = createWalletClient({ chain, transport, account });
  const base = { address: opts.escrow, abi: ESCROW } as const;
  const toOrder = (o: { buyer: Hex; orderedAt: number; serviceId: number; count: number; status: number; amount: bigint; keyId: number; orderedBlock: bigint; closedBlock: bigint; blindedHash: Hex }, id: number): Order => ({ ...o, id });
  return {
    address: account.address,
    async service() {
      const [s, activeKey, url] = await pub.readContract({ ...base, functionName: "getService", args: [BigInt(opts.serviceId)] });
      return { seller: s.seller, price: s.price, activeKey: Number(activeKey), open: s.open, url };
    },
    async keys() {
      // Newest first through the previousKey links, plus the announced one.
      const [s] = await pub.readContract({ ...base, functionName: "getService", args: [BigInt(opts.serviceId)] });
      const out: ChainKey[] = [];
      const seen = new Set<number>();
      for (let id = s.nextKey || s.currentKey; id && !seen.has(id); ) {
        seen.add(id);
        const [k, modulus] = await pub.readContract({ ...base, functionName: "getKey", args: [BigInt(id)] });
        out.push({ id, serviceId: k.serviceId, modulus, activeFrom: k.activeFrom, cancelled: k.cancelled });
        id = k.previousKey;
      }
      return out;
    },
    async registered(modulus) {
      const id = await pub.readContract({ ...base, functionName: "keyIdOf", args: [keccak256(modulus)] });
      if (id === 0n) return null;
      const [k] = await pub.readContract({ ...base, functionName: "getKey", args: [id] });
      return { keyId: Number(id), serviceId: k.serviceId };
    },
    async orderCount() {
      return Number(await pub.readContract({ ...base, functionName: "orderCount" }));
    },
    async orders(first, max) {
      const list = await pub.readContract({ ...base, functionName: "getOrders", args: [BigInt(first), BigInt(max)] });
      return list.map((o, i) => toOrder(o, first + i));
    },
    async order(id) {
      return toOrder(await pub.readContract({ ...base, functionName: "getOrder", args: [BigInt(id)] }), id);
    },
    async blindedMessages(o) {
      const topics = encodeEventTopics({ abi: ESCROW, eventName: "Ordered", args: { orderId: BigInt(o.id) } }) as Hex[];
      const logs = (await pub.request({ method: "eth_getLogs", params: [{ address: opts.escrow, topics, fromBlock: numHex(o.orderedBlock), toBlock: numHex(o.orderedBlock) }] })) as { data: Hex; topics: [Hex, ...Hex[]] }[];
      for (const l of logs) {
        const e = decodeEventLog({ abi: ESCROW, eventName: "Ordered", data: l.data, topics: l.topics });
        // The order stores the hash, so a wrong or made-up log cannot get a signature.
        if (e.args.blindedMessages.length === o.count && keccak256(concat(e.args.blindedMessages)) === o.blindedHash) return e.args.blindedMessages.map(fromHex);
      }
      throw new Error(`order ${o.id}: the RPC did not return its blinded messages yet`);
    },
    async now() {
      return Number((await pub.getBlock()).timestamp);
    },
    balance: () => pub.getBalance({ address: account.address }),
    async dryRun(orderId, sigs) {
      await pub.call({ account, to: opts.escrow, data: encodeFunctionData({ abi: ESCROW, functionName: "fulfill", args: [BigInt(orderId), sigs] }) });
    },
    async send(orderId, sigs) {
      const data = encodeFunctionData({ abi: ESCROW, functionName: "fulfill", args: [BigInt(orderId), sigs] });
      const gas = await pub.estimateGas({ account, to: opts.escrow, data });
      const hash = await wallet.sendTransaction({ to: opts.escrow, data, gas: (gas * 13n) / 10n });
      const r = await pub.waitForTransactionReceipt({ hash, timeout: 120_000 });
      return { hash, ok: r.status === "success" };
    },
  };
}
