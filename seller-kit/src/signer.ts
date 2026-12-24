import { REFUND_AFTER, STATUS } from "./abi.ts";
import type { Chain, Order } from "./chain.ts";
import type { SignerKey } from "./keys.ts";
import { toHex, type Hex } from "./protocol.ts";

/*
 * Watches the escrow and answers orders for one service: read the blinded messages, sign, let the contract check and pay.
 *
 * The one way a seller loses here: a fulfill transaction that is mined but reverts has already published its signatures, and the
 * buyer can use them and also take the refund. So nothing is sent within four hours of the refund time (a transaction can sit in
 * the sequencer's queue through an outage), nothing is sent that a dry run on the current state refuses (paused token, blocked
 * seller, closed order), and one order is in flight at a time. An outage longer than the margin can still cause that loss.
 *
 * Signing time: the library's private-key operation is not constant-time (RFC 9474, section 7.1). Signatures are therefore held
 * and released on a fixed clock, so how long a signature took cannot be read from when the transaction appears.
 */

const MAX_PER_PASS = 25;

export type SignerOptions = {
  /** Called before an order's signatures leave this process. When it throws, they stay here. */
  onSign?: (orderId: number) => void;
  /** Seconds before the refund time after which an order is left to be refunded. */
  marginSec?: number;
  /** Signatures leave on multiples of this many ms. */
  releaseMs?: number;
  minBalanceWei?: bigint;
  log?: (line: string) => void;
  wait?: (ms: number) => Promise<void>;
  clock?: () => number;
};

export type SignerState = { ready: boolean; reasons: string[]; activeKey: number | null; lastPass: number | null; signedOrders: number; missed: number };

export class Signer {
  readonly state: SignerState = { ready: false, reasons: ["starting"], activeKey: null, lastPass: null, signedOrders: 0, missed: 0 };
  private cursor = 1;
  private readonly noted = new Set<number>();
  private readonly byModulus: Map<Hex, SignerKey>;
  private readonly o: Required<SignerOptions>;
  private readonly chain: Chain;
  /** Key id on the contract → the key held here. Also used to check credits. */
  readonly keyIds = new Map<number, SignerKey>();
  /** False until the contract's key list was read once; until then a missing key means "not known yet", not "refused". */
  keysRead = false;

  constructor(chain: Chain, keys: SignerKey[], options: SignerOptions = {}) {
    this.chain = chain;
    this.byModulus = new Map(keys.map((k) => [k.modulus.toLowerCase() as Hex, k]));
    this.o = {
      marginSec: options.marginSec ?? 4 * 3600,
      onSign: options.onSign ?? (() => {}),
      releaseMs: options.releaseMs ?? 5_000,
      minBalanceWei: options.minBalanceWei ?? 20_000_000_000_000n,
      log: options.log ?? (() => {}),
      wait: options.wait ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
      clock: options.clock ?? Date.now,
    };
  }

  /** One pass over the open orders of this service. Errors leave the order for the next pass. */
  async pass(serviceId: number): Promise<void> {
    const [service, chainKeys, count, now, balance] = await Promise.all([this.chain.service(), this.chain.keys(), this.chain.orderCount(), this.chain.now(), this.chain.balance()]);
    this.keyIds.clear();
    for (const k of chainKeys) {
      const mine = this.byModulus.get(k.modulus.toLowerCase() as Hex);
      if (mine && !k.cancelled && k.serviceId === serviceId) this.keyIds.set(k.id, mine);
    }
    this.keysRead = true;
    const reasons: string[] = [];
    if (!this.keyIds.has(service.activeKey)) reasons.push("the active key on the contract is not one of this server's keys");
    if (balance < this.o.minBalanceWei) reasons.push("the sending wallet is low on ETH for gas");
    if (!service.open) reasons.push("the seller has closed the service to new orders");
    const next = chainKeys[0];
    if (next && next.id !== service.activeKey && !next.cancelled && next.serviceId === serviceId && next.activeFrom > now && !this.keyIds.has(next.id)) reasons.push("the announced next key is not one of this server's keys");
    this.state.activeKey = service.activeKey;

    let advance = true;
    const signed: { order: Order; sigs: Hex[] }[] = [];
    for (let first = this.cursor; first <= count; first += 100) {
      for (const order of await this.chain.orders(first, 100)) {
        const mine = order.serviceId === serviceId && order.status === STATUS.Ordered;
        const late = now + this.o.marginSec >= order.orderedAt + REFUND_AFTER;
        if (mine && !late) {
          advance = false;
          if (signed.length < MAX_PER_PASS)
            await this.sign(order).then(
              (sigs) => signed.push({ order, sigs }),
              (e) => this.o.log(`order ${order.id}: ${short(e)}`),
            );
        } else if (mine && !this.noted.has(order.id)) {
          this.noted.add(order.id);
          this.state.missed += 1;
          this.o.log(`order ${order.id}: too close to its refund time, left for the buyer to refund`);
        }
        if (advance) this.cursor = order.id + 1;
      }
    }
    if (signed.length) {
      await this.o.wait(this.o.releaseMs - (this.o.clock() % this.o.releaseMs));
      for (const x of signed) await this.deliver(x.order, x.sigs).catch((e) => this.o.log(`order ${x.order.id}: ${short(e)}`));
    }
    this.state.reasons = reasons;
    this.state.ready = reasons.length === 0;
    this.state.lastPass = this.o.clock();
  }

  private async sign(order: Order): Promise<Hex[]> {
    const key = this.keyIds.get(order.keyId);
    if (!key) throw new Error(`key ${order.keyId} is not held here`);
    const sigs: Hex[] = [];
    for (const m of await this.chain.blindedMessages(order)) sigs.push(toHex(await key.sign(m)));
    return sigs;
  }

  private async deliver(order: Order, sigs: Hex[]): Promise<void> {
    // Read again after the wait: another process may have answered, and time has passed.
    const [fresh, now] = await Promise.all([this.chain.order(order.id), this.chain.now()]);
    if (fresh.status !== STATUS.Ordered || now + this.o.marginSec >= fresh.orderedAt + REFUND_AFTER) return;
    this.o.onSign(order.id);
    await this.chain.dryRun(order.id, sigs);
    const { hash, ok } = await this.chain.send(order.id, sigs);
    if (ok) {
      this.state.signedOrders += 1;
      this.o.log(`order ${order.id}: ${order.count} credit(s) signed and paid, ${hash}`);
    } else {
      const after = await this.chain.order(order.id);
      this.o.log(after.status === STATUS.Fulfilled ? `order ${order.id}: already answered by another transaction` : `order ${order.id}: REVERTED ${hash}. Its signatures are public now while the order is still open; it is retried.`);
    }
  }
}

const short = (e: unknown) => String((e as { shortMessage?: string })?.shortMessage ?? (e as Error)?.message ?? e).split("\n")[0].slice(0, 200);
