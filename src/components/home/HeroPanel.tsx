"use client";

import { useMemo, useState } from "react";
import { escrowLive } from "@/config/contracts";
import { explain } from "@/lib/client";
import { runProof, type Proof } from "@/lib/proof";
import { ArrowRight, LockIcon } from "@/components/site/Icons";

/** 28 points, each the average of a slice of the number. Two different results give two different lines. */
function points(bytes: number[] | Uint8Array): number[] {
  const step = Math.floor(bytes.length / 28);
  return Array.from({ length: 28 }, (_, i) => {
    let t = 0;
    for (let k = 0; k < step; k++) t += bytes[i * step + k];
    return t / step / 255;
  });
}
const line = (p: number[]) => p.map((v, i) => `${i ? "L" : "M"}${((i / 27) * 440).toFixed(1)} ${(140 - v * 130).toFixed(1)}`).join(" ");

/*
 * The hero's product panel: verify a credit without a wallet. The curve is the number the seller's signature has to produce;
 * after the check it is drawn from what Robinhood Chain computed.
 */
export function HeroPanel({ expected }: { expected: number[] }) {
  const [proof, setProof] = useState<Proof | null>(null);
  const [view, setView] = useState<"signed" | "changed">("signed");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const goal = useMemo(() => points(expected), [expected]);
  const changed = view === "changed";
  const shown = proof ? points(changed ? proof.bad : proof.good) : goal;
  const row = proof ? proof.rows[changed ? 3 : 2] : null;

  async function go() {
    setBusy(true);
    setError(null);
    try {
      setProof(await runProof());
      setView("signed");
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  }

  const title = busy ? "Checking…" : row ? (row.got === "accepted" ? "Accepted" : "Refused") : "Not checked";
  return (
    <div className="pg-panel pg-dark" data-testid="hero-proof" data-state={proof ? "done" : busy ? "busy" : "idle"}>
      <div className="pg-panel-top">
        <span>
          Credit check <LockIcon size={14} />
        </span>
        <button type="button" className="pg-btn mini" onClick={go} disabled={busy} data-testid="hero-verify">
          {proof ? "Check again" : "Verify a credit"} <ArrowRight size={14} />
        </button>
      </div>
      <div aria-live="polite">
        <strong className="pg-panel-main" data-testid="hero-result">{title}</strong>
        <small>
          {error ? error : row ? `${row.what}. Answered by ${escrowLive() ? "the escrow contract" : "Robinhood Chain"} through eth_call.` : "The published RFC 9474 test credit. No wallet, no gas."}
        </small>
      </div>
      <svg viewBox="0 0 440 150" preserveAspectRatio="none" role="img" aria-label={changed ? "The number the changed signature produces, next to the expected one" : "The number the signature has to produce"}>
        <path className="pg-chart-fill" d={`${line(shown)} L440 150 L0 150 Z`} />
        {changed ? <path className="pg-chart-line" style={{ opacity: 0.35 }} d={line(goal)} /> : null}
        <path className={`pg-chart-line ${changed ? "bad" : ""}`} d={line(shown)} />
      </svg>
      <div className="pg-tabs">
        <button type="button" aria-pressed={!changed} onClick={() => setView("signed")}>As signed</button>
        <button type="button" aria-pressed={changed} disabled={!proof} onClick={() => setView("changed")} data-testid="hero-changed">
          One byte changed
        </button>
      </div>
    </div>
  );
}
