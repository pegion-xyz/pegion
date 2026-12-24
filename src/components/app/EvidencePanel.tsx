"use client";

import { useState } from "react";
import { CHAIN, explorerAddress } from "@/config/brand";
import { USDG } from "@/config/chainfacts";
import { ESCROW_ADDRESS } from "@/config/contracts";
import { explain } from "@/lib/client";
import { runLiveProof, runProof, type ProofRow } from "@/lib/proof";
import { usdg, utc } from "@/lib/format";
import { useJson } from "@/lib/useJson";
import type { EscrowState } from "@/lib/server/state";
import type { VectorResult } from "@/lib/credits/vectors";

function Rows({ rows }: { rows: ProofRow[] }) {
  return (
    <ul className="pg-rows">
      {rows.map((r) => (
        <li key={r.what + r.where} className="grid gap-1 border-b border-line py-3 sm:grid-cols-[1fr_auto]" data-testid="proof-row" data-ok={r.got === r.expected}>
          <span><b>{r.what}</b><br /><span className="text-[14px] text-soft [overflow-wrap:anywhere]">{r.where}. {r.detail}.</span></span>
          <span><span className={`pg-tag ${r.got === "accepted" ? "on" : "warn"}`}>{r.got}</span>{r.got !== r.expected ? <b className="text-err"> unexpected</b> : null}</span>
        </li>
      ))}
    </ul>
  );
}

export function CreditProof() {
  const [rows, setRows] = useState<ProofRow[] | null>(null);
  const [live, setLive] = useState<ProofRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    setBusy(true);
    setError(null);
    try {
      setRows((await runProof()).rows);
      setLive(await runLiveProof());
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="pg-card pg-corner">
      <h3>Verify a credit</h3>
      <p>No wallet, no gas. Your browser checks the published example credit from RFC 9474. Then {CHAIN.name} computes the seller&apos;s signature check through eth_call, first as it is and then with one byte changed.</p>
      <button type="button" className="pg-btn justify-self-start" onClick={go} disabled={busy} data-testid="proof-run">{busy ? "Checking…" : rows ? "Check again" : "Verify a credit"}</button>
      {error ? <p className="pg-note bad">{error}</p> : null}
      {rows ? <div data-testid="proof-done"><p className="mb-2 font-bold">Published test credit, RFC 9474 appendix A.1</p><Rows rows={rows} /></div> : null}
      {live ? <div data-testid="proof-live"><p className="mb-2 font-bold">Real entries in the contract</p><Rows rows={live} /></div> : rows ? <p>No paid order exists in the contract yet. When there is one, its signatures are checked here too.</p> : null}
    </div>
  );
}

export function VectorProof() {
  const [out, setOut] = useState<VectorResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="pg-card pg-corner">
      <h3>Run the RFC&apos;s test vectors here</h3>
      <p>RFC 9474 publishes four worked examples. This runs all four in your browser with the library this site uses.</p>
      <button type="button" className="pg-btn-line justify-self-start" disabled={busy} data-testid="vectors-run" onClick={async () => { setBusy(true); setError(null); try { const { VECTORS, runVector } = await import("@/lib/credits/vectors"); const r: VectorResult[] = []; for (const v of VECTORS) r.push(await runVector(v)); setOut(r); } catch (e) { setError(explain(e)); } finally { setBusy(false); } }}>{busy ? "Running…" : "Run four vectors"}</button>
      {error ? <p className="pg-note bad">{error}</p> : null}
      {out ? (
        <ul className="pg-rows" data-testid="vectors-done">
          {out.map((v) => {
            const ok = v.unblinds && v.verifies && v.refusesChange;
            return <li key={v.name} className="grid gap-1 border-b border-line py-3 sm:grid-cols-[1fr_auto]" data-testid="vector" data-ok={ok}><span className="[overflow-wrap:anywhere]"><b>{v.name}</b><br /><span className="text-[14px] text-soft">Unblinds to the published signature, verifies, and is refused with one byte changed.</span></span><span><span className={`pg-tag ${ok ? "on" : "warn"}`}>{ok ? "matches" : "does not match"}</span></span></li>;
          })}
        </ul>
      ) : null}
    </div>
  );
}

export function EscrowBalance() {
  const { data, error } = useJson<EscrowState>("/api/state", 15_000);
  const c = data?.counts;
  const none = error || data?.error ? "could not be read" : data ? "nothing yet, not deployed" : "reading…";
  return (
    <dl className="pg-rows" data-testid="escrow-balance">
      <div className="pg-row"><dt>USDG held by the escrow</dt><dd>{c ? `${usdg(c.heldUsdg)} USDG` : none}</dd></div>
      <div className="pg-row"><dt>Open orders add up to</dt><dd>{c ? `${usdg(c.openAmount)} USDG` : none}{c ? (BigInt(c.heldUsdg) >= BigInt(c.openAmount) ? ". Covered in full." : ". NOT covered.") : ""}</dd></div>
      <div className="pg-row"><dt>Orders, services, keys</dt><dd>{c ? `${c.orders}, ${c.services}, ${c.keys}` : none}</dd></div>
      <div className="pg-row"><dt>Read at</dt><dd>{data?.chainTime ? `chain time ${utc(data.chainTime)}` : none}</dd></div>
      <div className="pg-row"><dt>Look yourself</dt><dd><a className="pg-link pg-hash" href={explorerAddress(ESCROW_ADDRESS || USDG)} target="_blank" rel="noreferrer">{ESCROW_ADDRESS || USDG}</a>{ESCROW_ADDRESS ? "" : " (USDG)"}</dd></div>
    </dl>
  );
}
