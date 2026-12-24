"use client";

import Link from "next/link";
import { useState } from "react";
import { ESCROW_ADDRESS, RULES, escrowLive } from "@/config/contracts";
import { storageKey } from "@/config/storage";
import { escrowData, serviceIdFromLogs } from "@/lib/escrow";
import { age, parseUsdg, plural, usdg } from "@/lib/format";
import { useJson } from "@/lib/useJson";
import type { EscrowState, KeyPublic, OneService } from "@/lib/server/state";
import type { ServiceView } from "@/lib/escrow";
import { useLocalStore } from "@/components/wallet/useLocalStore";
import { useWallet } from "@/components/wallet/WalletProvider";
import { FindService } from "@/components/app/FindService";
import { NeedWallet, NotDeployed, TxNote, useNow } from "@/components/app/parts";
import { useTx } from "@/components/app/useTx";
import { fromHex, modulusProblem } from "@kit/protocol";

/** Reads a modulus typed by a person: hex with or without 0x. Returns the reason when it cannot be used. */
export function readModulus(text: string): { hex: `0x${string}` } | { problem: string } {
  if (/PRIVATE/i.test(text)) return { problem: "That is a private key. Never paste it anywhere. Use the public modulus that keygen prints." };
  const t = text.replace(/\s+/g, "").replace(/^0x/i, "").toLowerCase();
  if (!/^[0-9a-f]*$/.test(t) || t.length % 2) return { problem: "The modulus must be hex, as keygen prints it." };
  const bad = modulusProblem(fromHex(t));
  return bad ? { problem: bad } : { hex: `0x${t}` };
}

const urlProblem = (u: string) => (/^https:\/\/[\x21-\x7e]{3,}$/.test(u) && u.length <= RULES.maxUrl ? null : `An https address of at most ${RULES.maxUrl} plain characters.`);

function Register({ onDone }: { onDone: (id: number | null) => void }) {
  const [price, setPrice] = useState("1");
  const [url, setUrl] = useState("");
  const [mod, setMod] = useState("");
  const [tried, setTried] = useState(false);
  const { state, run, busy } = useTx();
  const units = parseUsdg(price);
  const priceBad = units === null || units < RULES.minPrice || units > RULES.maxPrice ? "Between 0.01 and 10,000 USDG." : null;
  const m = readModulus(mod);
  const modBad = "problem" in m ? m.problem : null;
  const urlBad = urlProblem(url);
  return (
    <form className="grid grid-cols-1 gap-4" noValidate onSubmit={async (e) => { e.preventDefault(); setTried(true); if (priceBad || urlBad || "problem" in m) return; const r = await run(ESCROW_ADDRESS, escrowData("addService", [units, m.hex, url])); if (r) onDone(serviceIdFromLogs(r.logs)); }}>
      <label className="pg-field">Price of one credit, in USDG
        <input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} data-testid="reg-price" />
        <small>Cannot be changed later. Every credit of a key must be worth the same.</small>
        {tried && priceBad ? <small className="!text-err">{priceBad}</small> : null}
      </label>
      <label className="pg-field">Address of your service
        <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" data-testid="reg-url" />
        <small>Public. You can change it later.</small>
        {tried && urlBad ? <small className="!text-err">{urlBad}</small> : null}
      </label>
      <label className="pg-field">Public RSA-2048 modulus
        <textarea value={mod} onChange={(e) => setMod(e.target.value)} spellCheck={false} data-testid="reg-modulus" />
        <small>Printed by the seller kit&apos;s keygen. The private key stays on your server. One key, one service: the contract takes each key once.</small>
        {tried && modBad ? <small className="!text-err">{modBad}</small> : null}
      </label>
      <button type="submit" className="pg-btn justify-self-start" disabled={busy} data-testid="reg-submit">Register the service</button>
      <TxNote state={state} done="Registered. It appears below in a few seconds." />
    </form>
  );
}

function Manage({ s, keys, onDone }: { s: ServiceView; keys: KeyPublic[]; onDone: () => void }) {
  const [mod, setMod] = useState("");
  const [url, setUrl] = useState(s.url);
  const [problem, setProblem] = useState<string | null>(null);
  const now = useNow();
  const { state: tx, run, busy } = useTx();
  const key = keys.find((k) => k.id === s.activeKey);
  const next = s.nextKey && s.nextKey !== s.activeKey ? keys.find((k) => k.id === s.nextKey) : undefined;
  const send = async (fn: string, args: unknown[]) => { setProblem(null); if (await run(ESCROW_ADDRESS, escrowData(fn, args))) onDone(); };
  return (
    <article className="pg-card pg-corner" data-testid={`manage-${s.id}`}>
      <p className="pg-meta">Service {s.id}<span>{s.open ? "Open" : "Closed to new orders"}</span></p>
      <h3>{usdg(s.price)} USDG per credit{key ? `, ${plural(key.sold, "credit")} sold under key ${key.id}` : ""}</h3>
      <div className="flex flex-wrap gap-3">
        <button type="button" className="pg-btn-line small" disabled={busy} onClick={() => send("setOpen", [BigInt(s.id), !s.open])}>{s.open ? "Close to new orders" : "Open again"}</button>
        <Link className="pg-btn-line small" href={`/buy/${s.id}`}>See its page</Link>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="pg-field min-w-0 flex-1 basis-60">Address<input value={url} onChange={(e) => setUrl(e.target.value)} /></label>
        <button type="button" className="pg-btn-line small" disabled={busy || url === s.url} onClick={() => { const p = urlProblem(url); if (p) setProblem(p); else void send("setUrl", [BigInt(s.id), url]); }}>Save</button>
      </div>
      {next ? (
        <div className="grid gap-3">
          <p className="pg-note">Key {next.id} is announced. It counts in {age(next.activeFrom - now)}. Your server needs it before then, and needs the old key for as long as you honour its credits.</p>
          <button type="button" className="pg-btn-line small justify-self-start" disabled={busy} onClick={() => send("cancelKey", [BigInt(s.id)])} data-testid="cancel-key">Withdraw key {next.id}</button>
        </div>
      ) : (
        <div className="grid gap-3">
          <label className="pg-field">Next key (public modulus)<textarea value={mod} onChange={(e) => setMod(e.target.value)} spellCheck={false} data-testid="next-modulus" /><small>It counts 48 hours after you announce it.</small></label>
          <button type="button" className="pg-btn small justify-self-start" disabled={busy || !mod.trim()} onClick={() => { const m = readModulus(mod); if ("problem" in m) setProblem(m.problem); else void send("announceKey", [BigInt(s.id), m.hex]); }} data-testid="announce-key">Announce the key</button>
        </div>
      )}
      {problem ? <p className="text-err">{problem}</p> : null}
      <TxNote state={tx} />
    </article>
  );
}

/** A service that is not among the newest in the list, read by its number. */
function ByNumber({ id, address, tick, onDone }: { id: number; address?: string; tick: number; onDone: () => void }) {
  const { data, error } = useJson<OneService>(`/api/service?id=${id}${tick ? `&t=${tick}` : ""}`, 10_000);
  if (error || data?.error) return <p className="pg-note bad">Service {id} could not be read right now. This page tries again by itself.</p>;
  if (!data) return <p className="text-soft">Reading service {id}…</p>;
  if (!data.service) return <p className="pg-note">There is no service {id} yet.</p>;
  if (data.service.seller.toLowerCase() !== address?.toLowerCase()) return <p className="pg-note">Service {id} belongs to another wallet.</p>;
  return <Manage s={data.service} keys={data.keys} onDone={onDone} />;
}

export function SellerPanel() {
  const [tick, setTick] = useState(0);
  const { data } = useJson<EscrowState>(`/api/state${tick ? `?t=${tick}` : ""}`, 10_000);
  const { address } = useWallet();
  const [saved, setSaved] = useLocalStore<{ of: string; id: number }[]>(storageKey("services", ESCROW_ADDRESS), []);
  const add = (id: number | null) => id && address && setSaved((l) => [...l.filter((x) => x.id !== id), { of: address.toLowerCase(), id }].slice(-50));
  const again = () => setTimeout(() => setTick((n) => n + 1), 6_000);
  if (!escrowLive()) return <NotDeployed what="services cannot be registered yet. The seller kit below can already be read" />;
  const mine = data?.services.filter((s) => s.seller.toLowerCase() === address?.toLowerCase()) ?? [];
  const others = data ? saved.filter((x) => x.of === address?.toLowerCase() && !mine.some((s) => s.id === x.id)).map((x) => x.id) : [];
  return (
    <NeedWallet why="Connect the wallet that should receive the USDG. It becomes the seller for good, so use one you keep.">
      <div className="pg-two">
        <div className="pg-card"><h3>Register a service</h3><Register onDone={(id) => { add(id); again(); }} /></div>
        <div className="grid grid-cols-1 gap-3">
          <h3>Your services</h3>
          {mine.length + others.length === 0 ? <p className="text-soft">None of this wallet among the newest services.</p> : null}
          {mine.map((s) => <Manage key={s.id} s={s} keys={data!.keys} onDone={again} />)}
          {others.map((id) => <ByNumber key={id} id={id} address={address ?? undefined} tick={tick} onDone={again} />)}
          <p className="text-soft">An older service of yours is found by its number.</p>
          <FindService onFind={add} label="Find it" />
        </div>
      </div>
    </NeedWallet>
  );
}
