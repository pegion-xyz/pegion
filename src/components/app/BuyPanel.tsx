"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { concat, keccak256 } from "viem";
import { CHAIN, explorerAddress } from "@/config/brand";
import { USDG } from "@/config/chainfacts";
import { ESCROW_ADDRESS, RULES, escrowLive, isOtherTeamService, teamServiceId } from "@/config/contracts";
import { LIMITS } from "@/lib/copy";
import { rpcBatchLoose, explain } from "@/lib/client";
import { erc20Data, escrowData, orderIdFromLogs, readKeys, readServices } from "@/lib/escrow";
import { plural, usdg, utc } from "@/lib/format";
import { useJson } from "@/lib/useJson";
import { packItems, savePending, updatePending, type Pending } from "@/lib/vault";
import type { OneService, SellerState } from "@/lib/server/state";
import { useWallet } from "@/components/wallet/WalletProvider";
import { Crowd, NeedWallet, NotDeployed, TxNote } from "@/components/app/parts";
import { PendingOrders } from "@/components/app/PendingOrders";
import { DECLINED, useTx } from "@/components/app/useTx";
import { blindCredit, fromHex } from "@kit/protocol";

type Money = { of: string; balance: bigint; allowance: bigint; blocked: string | null };

export function BuyPanel({ id }: { id: number }) {
  const { data, error } = useJson<OneService>(`/api/service?id=${id}`, 12_000);
  const { data: seller } = useJson<SellerState>("/api/seller", 20_000);
  const { address } = useWallet();
  const [qty, setQty] = useState(1);
  const [read, setRead] = useState(false);
  const [readMoney, setMoney] = useState<Money | null>(null);
  const moneyRead = useRef(0);
  const [sealing, setSealing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [ordered, setOrdered] = useState(false);
  const approve = useTx();
  const buy = useTx();

  const own = id === teamServiceId();
  const money = readMoney && readMoney.of === address ? readMoney : null; // never the balance of the wallet connected before
  const service = data?.service;
  const key = data?.keys.find((k) => k.id === service?.activeKey);
  const next = service?.nextKey && service.nextKey !== service.activeKey ? data?.keys.find((k) => k.id === service.nextKey) : undefined;
  const total = service ? BigInt(service.price) * BigInt(qty) : 0n;

  const loadMoney = useCallback(async () => {
    if (!address || !escrowLive()) return;
    const turn = ++moneyRead.current; // a slow earlier answer must not replace a newer one
    const call = (fn: string, args: unknown[]) => ({ method: "eth_call", params: [{ to: USDG, data: erc20Data(fn, args) }, "latest"] });
    const r = await rpcBatchLoose([call("balanceOf", [address]), call("allowance", [address, ESCROW_ADDRESS]), call("paused", []), call("isFrozen", [address]), call("isFrozen", [ESCROW_ADDRESS])]).catch(() => null);
    if (turn !== moneyRead.current) return;
    if (!r || typeof r[0] !== "string" || typeof r[1] !== "string") return setMoney(null);
    const yes = (v: unknown) => typeof v === "string" && v.length > 2 && BigInt(v) === 1n;
    setMoney({ of: address, balance: BigInt(r[0]), allowance: BigInt(r[1]), blocked: yes(r[2]) ? "USDG is paused by its issuer right now." : yes(r[3]) ? "The USDG issuer has frozen this wallet." : yes(r[4]) ? "The USDG issuer has frozen the escrow. Do not buy." : null });
  }, [address]);
  useEffect(() => {
    const t = setTimeout(loadMoney, 0);
    return () => clearTimeout(t);
  }, [loadMoney, approve.state.step, buy.state.step]);

  if (!escrowLive()) return <NotDeployed what={own || id === 1 ? "this service cannot be bought yet. The demo seller is not configured either" : "this service does not exist yet"} />;
  if (!data) return error ? <p className="pg-note bad">The contract could not be read. This page tries again by itself.</p> : <p className="text-soft">Reading the contract…</p>;
  if (data.error) return <p className="pg-note bad">The contract could not be read. This page tries again by itself.</p>;
  if (!service || !key) return <p className="pg-note">There is no service {id}. <Link className="pg-link" href="/buy">See all services</Link></p>;

  const sellerOff = own && !seller?.selling;
  const why = !service.open ? "The seller has closed this service to new orders." : sellerOff ? (seller ? (seller.configured ? `The seller server is not signing right now: ${seller.reasons.join("; ") || "no reason given"}.` : "Demo seller not configured. Buying is off until the team's signing key and wallet are set up.") : "Checking whether the seller is online…") : null;

  async function purchase() {
    setProblem(null);
    setSealing(true);
    let pending: Pending;
    try {
      // Read again right before paying: the messages must be sealed for the key the contract uses now.
      const [s] = await readServices(rpcBatchLoose, [id]);
      const [k] = s ? await readKeys(rpcBatchLoose, [s.activeKey]) : [];
      if (!s || !k) throw new Error("The seller's key could not be read. Nothing was paid.");
      const scope = { chainId: CHAIN.id, escrow: ESCROW_ADDRESS as `0x${string}`, serviceId: id, keyId: k.id };
      const n = fromHex(k.modulus);
      const items = packItems(await Promise.all(Array.from({ length: qty }, () => blindCredit(scope, n))));
      pending = { hash: keccak256(concat(items.map((i) => i.blinded))), scope, modulus: k.modulus, items, createdAt: Math.floor(Date.now() / 1000) };
      await savePending(pending); // before the wallet opens
    } catch (e) {
      setProblem(explain(e));
      return;
    } finally {
      setSealing(false);
    }
    const sent = { hash: "" };
    const r = await buy.run(ESCROW_ADDRESS, escrowData("buy", [BigInt(id), BigInt(pending.scope.keyId), pending.items.map((i) => i.blinded)]), async (tx) => {
      sent.hash = tx;
      pending.tx = tx;
      await savePending(pending);
    });
    if (r) {
      const orderId = orderIdFromLogs(r.logs);
      if (orderId) await updatePending({ ...pending, tx: r.hash, orderId });
      setOrdered(true);
    }
  }

  const busy = approve.busy || buy.busy || sealing;
  const short = money !== null && money.balance < total;
  const approved = money !== null && money.allowance >= total;
  // A purchase the wallet never sent leaves an entry without a transaction; it can be removed below.
  const declined = buy.state.step === "error" && !buy.state.hash && buy.state.message === DECLINED;

  return (
    <div className="pg-two">
      <div className="grid grid-cols-1 gap-5">
        <div className="pg-card pg-corner">
          <p className="pg-meta">{own ? "Stock token data, by the PEGION team" : isOtherTeamService(id) ? "By the PEGION team, for testing" : "Outside seller, not checked by us"}</p>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="mb-1">How many credits?</h3>
              <p>{usdg(service.price)} USDG each, up to {RULES.maxCredits} per order.</p>
            </div>
            <div className="pg-qty">
              <button type="button" aria-label="One less" disabled={qty <= 1 || busy || ordered} onClick={() => setQty((q) => q - 1)}>−</button>
              <output aria-live="polite" data-testid="qty">{qty}</output>
              <button type="button" aria-label="One more" disabled={qty >= RULES.maxCredits || busy || ordered} onClick={() => setQty((q) => q + 1)} data-testid="qty-more">+</button>
            </div>
          </div>
          <p className="text-[1.35rem] text-ink">You pay <b className="pg-num">{usdg(total)} USDG</b></p>
        </div>

        <Crowd k={key} />
        {why ? <p className="pg-note warn" data-testid="buy-off">{why}</p> : null}
        {next ? <p className="pg-note">The seller has announced a new key. It counts from {utc(next.activeFrom)}. Credits you buy now stay tied to the current key; the seller decides how long it honours them.</p> : null}

        <details className="pg-card" open>
          <summary className="cursor-pointer font-bold">Before you pay</summary>
          <ul className="mt-3 grid list-disc gap-2 pl-5 text-muted">
            {LIMITS.map((l) => <li key={l.title}><b>{l.title}.</b> {l.body}</li>)}
          </ul>
          <label className="mt-4 flex items-start gap-3 font-bold">
            <input type="checkbox" className="mt-1 size-5 accent-[#5144c4]" checked={read} onChange={(e) => setRead(e.target.checked)} data-testid="read-limits" />
            I have read this.
          </label>
        </details>

        <div className="pg-card pg-corner">
          <NeedWallet why="Connect the wallet that pays. A credit does not carry its address.">
            <ol className="pg-steps">
              <li className={approved || ordered ? "done" : ""}>
                <div className="grid justify-items-start gap-3">
                  <div><b>Let the escrow take {usdg(total)} USDG</b><p>Exactly this amount, nothing more.{money ? ` You have ${usdg(money.balance)} USDG.` : ""}</p></div>
                  {approved || ordered ? null : (
                    <button type="button" className="pg-btn small" disabled={busy || !money || short || Boolean(money.blocked) || !read || Boolean(why)} onClick={() => approve.run(USDG, erc20Data("approve", [ESCROW_ADDRESS, total]))} data-testid="approve">Approve</button>
                  )}
                  {short && !ordered ? <p className="text-err">Not enough USDG in this wallet.</p> : null}
                  {money?.blocked ? <p className="text-err">{money.blocked}</p> : null}
                  <TxNote state={approve.state} done="Approved." />
                </div>
              </li>
              <li className={ordered ? "done" : ""}>
                <div className="grid justify-items-start gap-3">
                  <div><b>Seal {plural(qty, "credit")} and pay</b><p>Your browser makes the credits first and keeps their secrets. The chain gets only the sealed version.</p></div>
                  {ordered ? <button type="button" className="pg-btn-line small" onClick={() => { setOrdered(false); approve.setState({ step: "idle" }); buy.setState({ step: "idle" }); }}>Buy more</button> : <button type="button" className="pg-btn small" disabled={busy || !approved || short || Boolean(money?.blocked) || !read || Boolean(why)} onClick={purchase} data-testid="buy">{sealing ? "Sealing…" : `Pay ${usdg(total)} USDG`}</button>}
                  {problem ? <p className="text-err">{problem}</p> : null}
                  <TxNote state={buy.state} done="Paid. The USDG waits in the escrow." />
                  {declined ? <p>Nothing was paid. You can remove the unused entry below.</p> : null}
                </div>
              </li>
              <li>
                <div className="grid gap-3">
                  <div><b>The seller signs</b><p>The contract pays the seller only against valid signatures. If they do not come within 24 hours, take the full amount back on the <Link className="pg-link" href="/orders">orders page</Link>.</p></div>
                  <PendingOrders />
                </div>
              </li>
            </ol>
          </NeedWallet>
        </div>
      </div>

      <aside className="pg-card">
        <h3>What the contract says</h3>
        <dl className="pg-rows">
          <div className="pg-row"><dt>Service</dt><dd>{service.id}</dd></div>
          <div className="pg-row"><dt>Paid to</dt><dd><a className="pg-link pg-hash" href={explorerAddress(service.seller)} target="_blank" rel="noreferrer">{service.seller}</a></dd></div>
          <div className="pg-row"><dt>Price</dt><dd>{usdg(service.price)} USDG, fixed</dd></div>
          <div className="pg-row"><dt>Key</dt><dd>{key.id}, active since {utc(key.activeFrom)}</dd></div>
          <div className="pg-row"><dt>Key fingerprint</dt><dd className="pg-hash">{key.fingerprint}</dd></div>
          <div className="pg-row"><dt>Address given by the seller</dt><dd className="pg-hash">{service.url}</dd></div>
          <div className="pg-row"><dt>Escrow</dt><dd><a className="pg-link pg-hash" href={explorerAddress(ESCROW_ADDRESS)} target="_blank" rel="noreferrer">{ESCROW_ADDRESS}</a></dd></div>
        </dl>
      </aside>
    </div>
  );
}
