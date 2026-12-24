"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { isOtherTeamService, teamServiceId } from "@/config/contracts";
import { ArrowRight, ChartIcon, ServerIcon } from "@/components/site/Icons";
import { FindService } from "@/components/app/FindService";
import { NotDeployed } from "@/components/app/parts";
import { plural, usdg } from "@/lib/format";
import { useJson } from "@/lib/useJson";
import type { EscrowState, SellerState } from "@/lib/server/state";

export function Services() {
  const { data, error } = useJson<EscrowState>("/api/state", 15_000);
  const { data: seller } = useJson<SellerState>("/api/seller", 30_000);
  const team = teamServiceId();
  const router = useRouter();
  const list = data ? [...data.services].sort((a, b) => Number(b.id === team) - Number(a.id === team) || b.id - a.id) : [];
  return (
    <div className="grid grid-cols-1 gap-5">
      {data && !data.deployed ? <NotDeployed what="there is nothing to buy yet" /> : null}
      {error || data?.error ? <p className="pg-note bad">The services could not be read from the chain right now. This page tries again by itself.</p> : null}
      {data?.deployed && !data.error && list.length === 0 ? <p className="pg-note">No service is registered yet.</p> : null}
      {!data && !error ? <p className="text-soft">Reading the contract…</p> : null}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="services">
        {!list.some((s) => s.id === team) ? (
          <article className="pg-card pg-corner">
            <span className="pg-appicon"><ChartIcon size={26} /></span>
            <p className="pg-meta">By the PEGION team<span>Not on sale</span></p>
            <h3>Stock token data</h3>
            <p>Chainlink prices, their age and the supply of five stock tokens on Robinhood Chain. One credit opens 24 hours. Demo seller not configured yet, so buying is off.</p>
          </article>
        ) : null}
        {list.map((s) => {
          const k = data!.keys.find((x) => x.id === s.activeKey);
          const own = s.id === team;
          const off = !s.open ? "Closed by the seller" : own && seller && !seller.selling ? "Seller offline" : null;
          return (
            <Link href={`/buy/${s.id}`} key={s.id} className="pg-card pg-corner" data-testid={`service-${s.id}`}>
              <span className="pg-appicon">{own ? <ChartIcon size={26} /> : <ServerIcon size={26} />}</span>
              <p className="pg-meta">{own || isOtherTeamService(s.id) ? "By the PEGION team" : "Outside seller"}{off ? <span>{off}</span> : null}</p>
              <h3>{own ? "Stock token data" : `Service ${s.id}`}</h3>
              <p className="[overflow-wrap:anywhere]">{own ? "Prices and supply of five stock tokens. One credit opens 24 hours." : isOtherTeamService(s.id) ? "Registered by the team for testing." : `Address given by the seller, not checked by us: ${s.url}`}</p>
              <p><b className="pg-num text-ink">{usdg(s.price)} USDG</b> per credit{k ? `, ${plural(k.sold, "credit")} sold under this key` : ""}</p>
              <span className="pg-more">Open <ArrowRight size={14} /></span>
            </Link>
          );
        })}
      </div>
      {data?.deployed && data.counts ? (
        <div className="grid gap-3">
          {data.counts.services > data.services.length ? <p className="text-soft" data-testid="listed">Showing {data.services.length} of {data.counts.services} services, newest first. The others work the same way.</p> : null}
          <FindService onFind={(id) => router.push(`/buy/${id}`)} />
        </div>
      ) : null}
    </div>
  );
}
