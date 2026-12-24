import { BRAND } from "@/config/brand";
import { pageMeta } from "@/lib/seo";
import { PageHero, Section } from "@/components/site/PageHero";
import { RedeemPanel } from "@/components/app/RedeemPanel";

export const metadata = pageMeta({ path: "/redeem", title: `Use a credit | ${BRAND.name}`, description: "Use a prepaid credit without connecting a wallet, paste one, or open a backup file." });

export default function RedeemPage() {
  return (
    <>
      <PageHero eyebrow="Use a credit" title="No wallet needed here." lede="Your browser checks the credit against the key in the contract, then hands it to the service. Each credit works once." />
      <Section tone="mist"><RedeemPanel /></Section>
    </>
  );
}
