import { BRAND } from "@/config/brand";
import { escrowLive, teamServiceId } from "@/config/contracts";
import { pageMeta } from "@/lib/seo";
import { PageHero, Section } from "@/components/site/PageHero";

export const metadata = pageMeta({ path: "/roadmap", title: `Roadmap | ${BRAND.name}`, description: "What runs, what is built and not running yet, and what is planned." });

export default function RoadmapPage() {
  const built = [
    ["PegionEscrow", "Orders, signature check, payment in the same transaction, refund after 24 hours, key change after 48 hours.", escrowLive() ? "On chain" : "Built"],
    ["Credits in the browser", "Sealing, finishing, checking, backup file, and using a credit without a wallet.", escrowLive() ? "Works" : "Built"],
    ["Seller kit", "Signs orders, checks credits, keeps the list of used ones.", "Built"],
    ["The team's own service", "Stock token data, read from the chain.", teamServiceId() ? "Registered" : "Not running yet"],
  ];
  const planned = [
    ["Addresses for one payment", "Pay without connecting a wallet, by sending USDG to an address made for that order."],
    ["Several sellers at once", "Buy credits of more than one service in a single transaction."],
  ];
  const card = ([t, d]: string[], tag: string) => <article className="pg-card pg-corner" key={t}><span><span className={`pg-tag ${tag === "Planned" || tag === "Not running yet" ? "" : "on"}`}>{tag}</span></span><h3>{t}</h3><p>{d}</p></article>;
  return (
    <>
      <PageHero eyebrow="Roadmap" title="Built first, promised little." lede={escrowLive() ? (teamServiceId() ? "The contract is on Robinhood Chain and the team's service is registered." : "The contract is on Robinhood Chain. Buying opens once the first service is registered.") : "The first part is written and tested. It opens once the contract is deployed and the team's service runs."} />
      <Section tone="mist" eyebrow="Part one" title={escrowLive() ? "Built, contract on chain." : "Built, waiting for deployment."}><div className="grid grid-cols-1 gap-3 md:grid-cols-2" data-stagger>{built.map((x) => card(x, x[2]))}</div></Section>
      <Section eyebrow="Part two" title="Planned."><div className="grid grid-cols-1 gap-3 md:grid-cols-2" data-stagger>{planned.map((x) => card(x, "Planned"))}</div></Section>
      <Section tone="white" eyebrow="Goal" title="Outside sellers, and real crowds."><p className="pg-lead">After release we want services that are not ours, and at least 20 credits sold under one key. Both depend on other people, so they are goals and not promises.</p></Section>
    </>
  );
}
