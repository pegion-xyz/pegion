"use client";

import Link from "next/link";
import { useState } from "react";
import { teamServiceId } from "@/config/contracts";
import type { ServiceView } from "@/lib/escrow";
import { age, utc } from "@/lib/format";
import { useJson } from "@/lib/useJson";
import type { EscrowState, KeyPublic, OneService } from "@/lib/server/state";
import { FindService } from "@/components/app/FindService";
import { Crowd, NotDeployed, useNow } from "@/components/app/parts";

function KeyCard({ s, keys, now }: { s: ServiceView; keys: KeyPublic[]; now: number }) {
  const active = keys.find((k) => k.id === s.activeKey);
  const next = s.nextKey !== s.activeKey ? keys.find((k) => k.id === s.nextKey) : undefined;
  const before: KeyPublic[] = [];
  for (let k = keys.find((x) => x.id === active?.previousKey); k && before.length < 20; k = keys.find((x) => x.id === before.at(-1)!.previousKey)) before.push(k);
  return (
    <article className="pg-card pg-corner" data-testid={`keys-${s.id}`}>
      <p className="pg-meta">{s.id === teamServiceId() ? "Stock token data" : `Service ${s.id}`}<span>{s.open ? "Open" : "Closed to new orders"}</span></p>
      {active ? <Crowd k={active} /> : null}
      <dl className="pg-rows">
        {next ? <div className="pg-row"><dt><span className="pg-tag warn">Announced</span></dt><dd>Key {next.id}, counts {now && next.activeFrom > now ? `in ${age(next.activeFrom - now)}` : "now"} ({utc(next.activeFrom)})<br /><span className="pg-hash">{next.fingerprint}</span></dd></div> : null}
        {active ? <div className="pg-row"><dt><span className="pg-tag on">In use</span></dt><dd>Key {active.id}, since {utc(active.activeFrom)}<br /><span className="pg-hash">{active.fingerprint}</span></dd></div> : null}
        {before.map((k) => <div className="pg-row" key={k.id}><dt><span className="pg-tag">Before</span></dt><dd>Key {k.id}, {k.sold} sold to {k.buyers} {k.buyers === 1 ? "wallet" : "wallets"}<br /><span className="pg-hash">{k.fingerprint}</span></dd></div>)}
      </dl>
      <Link className="pg-more" href={`/buy/${s.id}`}>Open the service</Link>
    </article>
  );
}

export function KeysBoard() {
  const { data, error } = useJson<EscrowState>("/api/state", 15_000);
  const [wanted, setWanted] = useState<number | null>(null);
  const { data: found, error: lost } = useJson<OneService>(wanted ? `/api/service?id=${wanted}` : null, 15_000);
  const now = useNow();
  if (data && !data.deployed) return <NotDeployed what="no key is registered" />;
  if (error || data?.error) return <p className="pg-note bad">The keys could not be read from the chain right now. This page tries again by itself.</p>;
  if (!data) return <p className="text-soft">Reading the contract…</p>;
  if (!data.services.length) return <p className="pg-note">No service is registered yet, so there is no key.</p>;
  return (
    <div className="grid grid-cols-1 gap-5" data-testid="keys">
      <FindService onFind={setWanted} label="Show its keys" />
      {wanted && (lost || found?.error) ? <p className="pg-note bad">Service {wanted} could not be read right now. This page tries again by itself.</p> : null}
      {wanted && found && !found.error && !found.service && !lost ? <p className="pg-note">There is no service {wanted}.</p> : null}
      {found?.service && found.service.id === wanted ? <KeyCard s={found.service} keys={found.keys} now={now} /> : null}
      {[...data.services].sort((a, b) => b.id - a.id).filter((s) => s.id !== found?.service?.id).map((s) => <KeyCard key={s.id} s={s} keys={data.keys} now={now} />)}
      {data.counts && data.counts.services > data.services.length ? <p className="text-soft">Showing the newest {data.services.length} of {data.counts.services} services. Type a number above for any other.</p> : null}
      <p className="text-[14px] text-soft">The fingerprint is the SHA-256 of the 256-byte modulus stored in the contract.</p>
    </div>
  );
}
