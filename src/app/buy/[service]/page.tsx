import { notFound } from "next/navigation";
import { BRAND } from "@/config/brand";
import { escrowLive, teamServiceId } from "@/config/contracts";
import { pageMeta } from "@/lib/seo";
import { PageHero, Section } from "@/components/site/PageHero";
import { BuyPanel } from "@/components/app/BuyPanel";

type Props = { params: Promise<{ service: string }> };
const read = (s: string) => (/^[1-9]\d{0,8}$/.test(s) ? Number(s) : null);

export async function generateMetadata({ params }: Props) {
  const { service } = await params;
  return pageMeta({ path: `/buy/${service}`, title: `Buy credits, service ${read(service) ?? ""} | ${BRAND.name}`, description: "Pay USDG into the escrow and receive credits signed by the seller." });
}

export default async function ServicePage({ params }: Props) {
  const id = read((await params).service);
  if (!id) notFound();
  const own = id === teamServiceId() || (!escrowLive() && id === 1); // before deployment /buy/1 describes the team's service
  return (
    <>
      <PageHero eyebrow={own ? "Service by the PEGION team" : `Service ${id}`} title={own ? "Stock token data, one credit a day." : "Buy credits for this service."} lede={own ? "Chainlink prices, their age and the supply of five stock tokens on Robinhood Chain. One credit opens 24 hours." : "This seller registered itself. We did not check who it is or what it delivers."} />
      <Section tone="mist"><BuyPanel id={id} /></Section>
    </>
  );
}
