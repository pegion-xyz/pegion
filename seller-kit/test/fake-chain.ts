import { STATUS } from "../src/abi.ts";
import type { Chain, ChainKey, Order } from "../src/chain.ts";
import type { SignerKey } from "../src/keys.ts";
import { blindCredit, type Blinded, type Hex } from "../src/protocol.ts";
import { scope } from "./helpers.ts";

/** An in-memory escrow with the same rules about time and status. */
export class FakeChain implements Chain {
  time = 1_000_000;
  list: Order[] = [];
  msgs = new Map<number, Uint8Array[]>();
  chainKeys: ChainKey[] = [];
  /** Keys of other services in the same escrow. */
  elsewhere: ChainKey[] = [];
  active = 1;
  sent: { id: number; sigs: Hex[]; at: number }[] = [];
  refuse = false;
  eth = 10n ** 18n;
  service = async () => ({ seller: "0x1" as Hex, price: 1_000_000n, activeKey: this.active, open: true, url: "" });
  keys = async () => this.chainKeys;
  registered = async (modulus: Hex) => {
    const k = this.chainKeys.find((x) => x.modulus === modulus) ?? this.elsewhere.find((x) => x.modulus === modulus);
    return k ? { keyId: k.id, serviceId: k.serviceId } : null;
  };
  orderCount = async () => this.list.length;
  orders = async (first: number, max: number) => this.list.slice(first - 1, first - 1 + max).map((o) => ({ ...o }));
  order = async (id: number) => ({ ...this.list[id - 1] });
  blindedMessages = async (o: Order) => this.msgs.get(o.id)!;
  now = async () => this.time;
  balance = async () => this.eth;
  dryRun = async () => {
    if (this.refuse) throw new Error("TransferFailed");
  };
  send = async (id: number, sigs: Hex[]) => {
    this.sent.push({ id, sigs, at: this.time });
    this.list[id - 1].status = STATUS.Fulfilled;
    return { hash: "0xabc" as Hex, ok: true };
  };
  async buy(key: SignerKey, keyId: number, count = 1, serviceId = 1): Promise<Blinded[]> {
    const id = this.list.length + 1;
    const made: Blinded[] = [];
    for (let i = 0; i < count; i++) made.push(await blindCredit(scope(keyId, serviceId), key.n));
    this.msgs.set(id, made.map((m) => m.blinded));
    this.list.push({ id, buyer: "0x2", orderedAt: this.time, serviceId, count, status: STATUS.Ordered, amount: 1n, keyId, orderedBlock: 1n, closedBlock: 0n, blindedHash: "0x" });
    return made;
  }
}
