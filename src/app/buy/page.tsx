import { pageMeta } from "@/lib/seo";
import { BRAND } from "@/config/brand";
import { PageHero, Section } from "@/components/site/PageHero";
import { Services } from "@/components/app/Services";

export const metadata = pageMeta({ path: "/buy", title: `Buy credits | ${BRAND.name}`, description: "Services on Robinhood Chain that accept prepaid credits, with their price, key and number of buyers." });

export default function BuyPage() {
  return (
    <>
      <PageHero eyebrow="Buy credits" title="Pick a service, pay in USDG." lede="Anyone can register a service, so read who the seller is. Your money waits in the contract until the seller has signed your credits." />
      <Section tone="mist"><Services /></Section>
    </>
  );
}
