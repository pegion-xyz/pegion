import { BRAND } from "@/config/brand";
import { SELLER_LIMITS } from "@/lib/copy";
import { pageMeta } from "@/lib/seo";
import { PageHero, Section } from "@/components/site/PageHero";
import { KeysBoard } from "@/components/app/KeysBoard";

export const metadata = pageMeta({ path: "/keys", title: `Keys and rotations | ${BRAND.name}`, description: "The signing key of every service, the next key announced 48 hours ahead, and how many buyers share each key." });

export default function KeysPage() {
  return (
    <>
      <PageHero eyebrow="Keys and rotations" title="One key for all buyers of a service." lede="A seller that gave each buyer a different key could tell them apart. Inside a service that is not possible: it has one key at a time, and a change shows up 48 hours before it counts. A separate service for one buyer is possible, so look at the counts." />
      <Section tone="mist"><KeysBoard /></Section>
      <Section eyebrow="Read with care" title="What these numbers cannot tell you.">
        <ul className="grid max-w-[900px] list-disc gap-3 pl-5 text-muted">{SELLER_LIMITS.map((l) => <li key={l}>{l}</li>)}</ul>
      </Section>
    </>
  );
}
