"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ESCROW_ADDRESS, RULES } from "@/config/contracts";
import { rpcBatchLoose } from "@/lib/client";
import { STATUS_WORD, escrowData, readCounts, readOrders, type OrderView } from "@/lib/escrow";
import { age, plural, usdg, utc } from "@/lib/format";
import { listPending, updatePending } from "@/lib/vault";
import { useWallet } from "@/components/wallet/WalletProvider";
import { NeedWallet, TxNote, useNow } from "@/components/app/parts";
import { useTx } from "@/components/app/useTx";

const PAGE = 100;

/** Orders of the connected wallet. The whole list is read in pages and filtered here, so the RPC is not asked about one buyer. */
function Mine({ address }: { address: string }) {
  const [list, setList] = useState<OrderView[]>([]);
  const [from, setFrom] = useState<number | null>(null);
  const [state, setState] = useState<"reading" | "ready" | "failed">("reading");
  const now = useNow();
  const { state: tx, run, busy } = useTx();
  const [active, setActive] = useState<number | null>(null);

  const reads = useRef(0);
  const load = useCallback(
    async (before: number | null) => {
      const turn = ++reads.current; // a slow earlier answer must not replace a newer one
      setState("reading");
      try {
        const top = before ?? (await readCounts(rpcBatchLoose))?.orders ?? null;
        if (top === null) throw new Error("not read");
        const found: OrderView[] = [];
        let last = top;
        for (let pages = 0; last > 0 && pages < 5; pages++) {
          const first = Math.max(1, last - PAGE + 1);
          const part = await readOrders(rpcBatchLoose, first, last - first + 1);
          if (!part) throw new Error("not read");
          found.push(...part.filter((o) => o.buyer.toLowerCase() === address.toLowerCase()).reverse());
          last = first - 1;
        }
        if (turn !== reads.current) return;
        setList((old) => (before === null ? found : [...old, ...found]));
        setFrom(last);
        setState("ready");
        // An order paid just before the tab closed has no number in the vault yet; its hash finds it.
        for (const p of await listPending().catch(() => [])) {
          const o = p.orderId ? undefined : found.find((x) => x.blindedHash === p.hash);
          if (o) await updatePending({ ...p, orderId: o.id, tx: p.tx ?? "matched" });
        }
      } catch {
        if (turn === reads.current) setState("failed");
      }
    },
    [address],
  );
  useEffect(() => {
    const t = setTimeout(() => load(null), 0);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <div className="grid grid-cols-1 gap-3" data-testid="wallet-orders">
      {list.map((o) => {
        const left = o.orderedAt + RULES.refundAfter - now;
        return (
          <article className="pg-card" key={o.id} data-testid={`order-${o.id}`} data-status={o.status}>
            <p className="pg-meta">Order {o.id}<span>{utc(o.orderedAt)}</span></p>
            <h3>{plural(o.count, "credit")} of service {o.serviceId}, {usdg(o.amount)} USDG</h3>
            <p><span className={`pg-tag ${o.status === 2 ? "on" : o.status === 1 ? "warn" : ""}`}>{STATUS_WORD[o.status]}</span></p>
            {o.status === 1 && now ? (
              left > 0 ? <p>The refund opens in {age(left)}, at {utc(o.orderedAt + RULES.refundAfter)}. Until then the seller can still sign.</p> : (
                <div className="grid justify-items-start gap-3">
                  <p>The seller did not sign in time. The full amount can go back to your wallet.</p>
                  <button type="button" className="pg-btn small" disabled={busy} data-testid={`refund-${o.id}`} onClick={async () => { setActive(o.id); if (await run(ESCROW_ADDRESS, escrowData("refund", [BigInt(o.id)]))) await load(null); }}>Take the refund</button>
                </div>
              )
            ) : null}
            {active === o.id ? <TxNote state={tx} done="Refunded to your wallet." /> : null}
          </article>
        );
      })}
      {state === "failed" ? <p className="pg-note bad">The orders could not be read. <button type="button" className="pg-link" onClick={() => load(null)}>Try again</button></p> : null}
      {state === "reading" ? <p className="text-soft">Reading orders…</p> : null}
      {state === "ready" && list.length === 0 ? <p className="text-soft">{from ? "No order of this wallet among the newest ones." : "This wallet has no orders."}</p> : null}
      {state === "ready" && from ? <button type="button" className="pg-btn-line small justify-self-start" onClick={() => load(from)}>Look at older orders</button> : null}
    </div>
  );
}

export function WalletOrders() {
  const { address } = useWallet();
  return <NeedWallet why="Connect the wallet you paid with to see its orders and take refunds.">{address ? <Mine address={address} key={address} /> : null}</NeedWallet>;
}
