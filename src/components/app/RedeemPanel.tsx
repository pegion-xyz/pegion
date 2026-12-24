"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CHAIN } from "@/config/brand";
import { ESCROW_ADDRESS, SELLER_URL, escrowLive, teamServiceId } from "@/config/contracts";
import { explain, rpcBatchLoose } from "@/lib/client";
import { readKeys } from "@/lib/escrow";
import { age, plural, utc } from "@/lib/format";
import { openStocks, spendCredit, type StockData } from "@/lib/redeem";
import { useJson } from "@/lib/useJson";
import { addToken, dropCredit, exportVault, importVault, listCredits, onVaultChange, type SavedCredit } from "@/lib/vault";
import type { EscrowState } from "@/lib/server/state";
import { CopyButton } from "@/components/site/CopyButton";
import { DownloadIcon } from "@/components/site/Icons";
import { Crowd, NotDeployed, useNow } from "@/components/app/parts";
import { decodeCredit, fromHex, verifyCredit } from "@kit/protocol";

export function RedeemPanel() {
  const { data } = useJson<EscrowState>("/api/state", 60_000);
  const [credits, setCredits] = useState<SavedCredit[] | null>(null);
  const [text, setText] = useState("");
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [stocks, setStocks] = useState<StockData | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const now = useNow(5_000);
  const team = teamServiceId();

  const reads = useRef(0);
  const load = useCallback(() => { const turn = ++reads.current; void listCredits().then((l) => turn === reads.current && setCredits(l.sort((a, b) => b.readyAt - a.readyAt || a.id.localeCompare(b.id))), (e) => { setCredits([]); setNote({ bad: true, text: explain(e) }); }); }, []);
  useEffect(() => {
    load();
    return onVaultChange(load);
  }, [load]);

  /** The key comes from the contract, never from the service or the credit. */
  async function keyFor(token: string): Promise<Uint8Array> {
    const c = decodeCredit(token.trim());
    if (!c) throw new Error("That is not a PEGION credit.");
    if (c.chainId !== CHAIN.id || c.escrow.toLowerCase() !== ESCROW_ADDRESS) throw new Error("This credit belongs to another contract.");
    const [k] = await readKeys(rpcBatchLoose, [c.keyId]);
    if (!k || k.serviceId !== c.serviceId) throw new Error("The key of this credit was not found in the contract.");
    return fromHex(k.modulus);
  }

  async function guard(id: string, work: () => Promise<string | null>) {
    setBusy(id);
    setNote(null);
    try {
      const t = await work();
      if (t) setNote({ bad: false, text: t });
    } catch (e) {
      setNote({ bad: true, text: explain(e) });
    } finally {
      setBusy(null);
    }
  }

  const use = (c: SavedCredit) =>
    guard(c.id, async () => {
      const parsed = decodeCredit(c.token);
      if (!parsed || !(await verifyCredit(parsed, await keyFor(c.token)))) throw new Error("This credit does not check out against the key in the contract. It was not sent.");
      const pass = await spendCredit(c.id);
      setStocks(await openStocks(pass));
      return "Accepted. This credit is used now, and its 24 hours have started.";
    });

  async function save() {
    const url = URL.createObjectURL(new Blob([await exportVault()], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "pegion-credits.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5_000);
  }

  const ready = credits?.filter((c) => c.state !== "used") ?? [];
  const open = credits?.filter((c) => c.state === "used" && c.pass && c.expiresAt && c.expiresAt > now * 1000) ?? [];
  const spent = credits?.filter((c) => c.state === "used" && !open.includes(c)) ?? [];

  return (
    <div className="pg-two">
      <div className="grid grid-cols-1 gap-5">
        {!escrowLive() ? <NotDeployed what="no credit exists yet" /> : null}
        {note ? <p role="status" className={`pg-note ${note.bad ? "bad" : ""}`} data-testid="redeem-note">{note.text}</p> : null}

        <section className="grid grid-cols-1 gap-3" data-testid="credits">
          <h2 className="!text-[2rem]">Ready to use</h2>
          {credits && ready.length === 0 ? <p className="text-soft">No unused credit in this browser. <Link className="pg-link" href="/buy">Buy some</Link>, paste one, or open a backup file.</p> : null}
          {ready.map((c) => {
            const k = data?.keys.find((x) => x.id === c.keyId);
            const s = data?.services.find((x) => x.id === c.serviceId);
            const fresh = now > 0 && now - c.readyAt < 86_400;
            return (
              <article className="pg-card pg-corner" key={c.id} data-testid="credit" data-state={c.state}>
                <p className="pg-meta">{c.serviceId === team ? "Stock token data" : `Service ${c.serviceId}`}<span>Key {c.keyId}</span></p>
                {k ? <Crowd k={k} /> : null}
                {fresh ? <p className="pg-note warn">This credit was made today. Used right after the purchase, it is easy to guess which one it came from. Waiting helps.</p> : null}
                {c.state === "trying" ? <p>An earlier try got no clear answer. Trying again with this browser is fine.</p> : null}
                <div className="flex flex-wrap gap-3">
                  {c.serviceId === team && SELLER_URL ? <button type="button" className="pg-btn small" disabled={busy !== null} onClick={() => use(c)} data-testid="use-credit">{busy === c.id ? "Checking…" : "Use this credit"}</button> : null}
                  <CopyButton text={c.token} label="Copy credit" words />
                </div>
                {data && !data.error && (!s || !k) ? <p>This service or key is not in the list this page loads. <Link className="pg-link" href={`/buy/${c.serviceId}`}>Open service {c.serviceId}</Link> to see its address and buyers.</p> : null}
                {c.serviceId !== team && s ? <p className="[overflow-wrap:anywhere]">Hand the copied credit to the seller at {s.url}. We did not check that address.</p> : null}
              </article>
            );
          })}
        </section>

        {open.length ? (
          <section className="grid grid-cols-1 gap-3">
            <h2 className="!text-[2rem]">Open now</h2>
            {open.map((c) => (
              <article className="pg-card" key={c.id} data-testid="open-pass">
                <p className="pg-meta">Stock token data<span>{age(c.expiresAt! / 1000 - now)} left</span></p>
                <button type="button" className="pg-btn small justify-self-start" disabled={busy !== null} onClick={() => guard(c.id, async () => { setStocks(await openStocks(c.pass!)); return null; })} data-testid="open-data">Read the data</button>
              </article>
            ))}
          </section>
        ) : null}

        {stocks ? (
          <section className="pg-card" data-testid="stocks">
            <h3>Stock tokens at block {stocks.block.toLocaleString("en-US")}</h3>
            <p>Read from the chain at {utc(stocks.blockTime)}. {stocks.note} Outside market hours the price can be hours old.</p>
            <ul className="pg-rows">
              {stocks.tokens.map((t) => (
                <li key={t.symbol} className="grid grid-cols-2 gap-x-4 gap-y-1 border-b border-line py-3 md:grid-cols-4">
                  <b>{t.symbol}</b>
                  <span className="pg-num text-right md:text-left">${t.priceUsd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  <span className="text-soft">{age(t.priceAgeSeconds)} old</span>
                  <span className="pg-num whitespace-nowrap text-right text-[14px] text-soft">{Math.round(t.supply).toLocaleString("en-US")} supply</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {spent.length ? (
          <details className="pg-card">
            <summary className="cursor-pointer font-bold">{plural(spent.length, "used credit")}</summary>
            {spent.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
                <span>Service {c.serviceId}, key {c.keyId}</span>
                <button type="button" className="pg-btn-line mini" onClick={() => dropCredit(c.id)}>Forget</button>
              </div>
            ))}
          </details>
        ) : null}
      </div>

      <aside className="grid grid-cols-1 gap-5">
        <div className="pg-card">
          <h3>Paste a credit</h3>
          <label className="pg-field">Credit text
            <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} autoComplete="off" placeholder="pegion1_…" data-testid="paste" />
          </label>
          <button type="button" className="pg-btn small justify-self-start" disabled={busy !== null || !text.trim() || !escrowLive()} onClick={() => guard("paste", async () => { await addToken(text, await keyFor(text)); setText(""); return "Valid. The credit is in this browser now."; })} data-testid="add-credit">Check and add</button>
        </div>
        <div className="pg-card">
          <h3>Backup</h3>
          <p>One file with your unused credits, open passes and waiting orders. Anyone who gets it can use the credits.</p>
          <p>A file saved while an order is waiting ties that order to its credits. Once they are ready, save a new file and delete the old one. Opening a file only adds to what is here.</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="pg-btn-line small" onClick={() => guard("save", async () => { await save(); return null; })} data-testid="export"><DownloadIcon size={15} /> Save file</button>
            <button type="button" className="pg-btn-line small" onClick={() => file.current?.click()}>Open file</button>
            <input ref={file} type="file" accept="application/json,.json" className="hidden" aria-label="Backup file" data-testid="import" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void guard("import", async () => { if (f.size > 5_000_000) throw new Error("That file is too large."); return `${plural(await importVault(await f.text()), "new entry", "new entries")} added.`; }); }} />
          </div>
        </div>
        <div className="pg-note">
          <b>What the service learns here.</b> The credit, and the internet address you connect from. This page sends no wallet address, even when a wallet is connected.
        </div>
      </aside>
    </div>
  );
}
