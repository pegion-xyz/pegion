import { BRAND } from "@/config/brand";
import { escrowLive } from "@/config/contracts";
import { pageMeta } from "@/lib/seo";
import { PageHero, Section } from "@/components/site/PageHero";
import { NotDeployed } from "@/components/app/parts";
import { PendingOrders } from "@/components/app/PendingOrders";
import { WalletOrders } from "@/components/app/WalletOrders";

export const metadata = pageMeta({ path: "/orders", title: `Orders and refunds | ${BRAND.name}`, description: "Orders waiting for the seller's signatures, and refunds from 24 hours after the order." });

export default function OrdersPage() {
  return (
    <>
      <PageHero eyebrow="Orders and refunds" title="Signed within a day, or your money back." lede="The seller has 24 hours. After that only you can receive the money, and the contract accepts no more signatures." />
      <Section tone="mist">
        {escrowLive() ? (
          <div className="pg-two">
            <div className="grid grid-cols-1 gap-4"><h2 className="!mb-0 !text-[2rem]">Orders of your wallet</h2><WalletOrders /></div>
            <div className="grid grid-cols-1 gap-4"><h2 className="!mb-0 !text-[2rem]">Waiting in this browser</h2><PendingOrders /></div>
          </div>
        ) : (
          <NotDeployed what="there are no orders" />
        )}
      </Section>
    </>
  );
}
