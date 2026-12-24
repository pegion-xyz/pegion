"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { RULES } from "@/config/contracts";
import { explain, rpcBatchLoose, waitForReceipt } from "@/lib/client";
import { blindSignaturesOf, orderIdFromLogs, readOrders, type OrderView } from "@/lib/escrow";
import { age, plural } from "@/lib/format";
import { dropPending, finishOrder, listPending, onVaultChange, updatePending, type Pending } from "@/lib/vault";
import { useNow } from "@/components/app/parts";

type Row = { p: Pending; order: OrderView | null; note: string | null };

/*
 * Paid orders whose credits are not in the vault yet. While this is on screen it asks the chain every few seconds and turns the
 * seller's signatures into credits as soon as they arrive. Orders are read by number, without the wallet address.
 */
export function PendingOrders({ onFinished }: { onFinished?: (count: number) => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [done, setDone] = useState(0);
  const now = useNow();
  const busy = useRef(false);
  const cb = useRef(onFinished);
  useEffect(() => {
    cb.current = onFinished;
  }, [onFinished]);

  const work = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const out: Row[] = [];
      for (const p of await listPending()) {
        let note: string | null = null;
        let order: OrderView | null = null;
        try {
          if (!p.orderId && p.tx) {
            const r = await waitForReceipt(p.tx, 4_000);
            const id = r.ok ? orderIdFromLogs(r.logs) : null;
            if (!r.ok) {
              await dropPending(p.hash);
              continue;
            }
            if (id) {
              p.orderId = id;
              await updatePending(p);
            }
          }
          if (p.orderId) {
            order = (await readOrders(rpcBatchLoose, p.orderId, 1))?.[0] ?? null;
            if (order && order.blindedHash !== p.hash) order = null;
          }
          if (order?.status === 3) {
            await dropPending(p.hash);
            continue;
          }
          if (order?.status === 2) {
            const n = await finishOrder(p, await blindSignaturesOf(rpcBatchLoose, order));
            setDone((d) => d + n);
            cb.current?.(n);
            continue;
          }
        } catch (e) {
          note = explain(e);
        }
        out.push({ p, order, note });
      }
      setRows(out);
    } catch (e) {
      setRows([]);
      console.warn(explain(e));
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(work, 0);
    const t = setInterval(() => document.visibilityState === "visible" && work(), 5_000);
    const off = onVaultChange(work);
    return () => {
      clearTimeout(first);
      clearInterval(t);
      off();
    };
  }, [work]);

  return (
    <div className="grid grid-cols-1 gap-3" data-testid="pending">
      {done > 0 ? (
        <p className="pg-note" data-testid="credits-ready">
          <b>{plural(done, "credit")} ready.</b> Signed by the seller, checked in this browser and saved here. This browser no longer stores which order they came from. A backup file saved while you waited still does, so delete it and save a new one.{" "}
          <Link className="pg-link" href="/redeem">Go to your credits</Link>
        </p>
      ) : null}
      {rows?.length === 0 && done === 0 ? <p className="text-soft">No order is waiting in this browser.</p> : null}
      {rows?.map(({ p, order, note }) => {
        const left = order ? order.orderedAt + RULES.refundAfter - now : 0;
        return (
          <article key={p.hash} className="pg-card" data-testid="pending-order">
            <p className="pg-meta">Service {p.scope.serviceId}<span>{p.orderId ? `Order ${p.orderId}` : "Order number not known yet"}</span></p>
            <h3>{plural(p.items.length, "credit")}, {order ? "waiting for the seller to sign" : p.tx ? "looking for the order on chain" : "the wallet has not confirmed this purchase"}</h3>
            {order && now ? <p>{left > 0 ? `If nothing arrives, the refund opens in ${age(left)}.` : "The 24 hours are over. Take the refund below."}</p> : null}
            {!p.tx ? <p>If your wallet shows that this payment went through, do not remove it: open the orders page with the same wallet and it will be matched. Without this entry the credits of a paid order are lost.</p> : null}
            {note ? <p className="text-err">{note}</p> : null}
            {!p.tx ? <button type="button" className="pg-btn-line small justify-self-start" onClick={() => dropPending(p.hash)}>The payment never happened, remove</button> : null}
          </article>
        );
      })}
    </div>
  );
}
