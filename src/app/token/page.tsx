import { BRAND, LAUNCHPAD, TOKEN } from "@/config/brand";
import { pageMeta } from "@/lib/seo";
import { PageHero, Section } from "@/components/site/PageHero";
import { CaPill } from "@/components/site/CaPill";

export const metadata = pageMeta({ path: "/token", title: `${BRAND.symbol} | ${BRAND.name}`, description: `The ${BRAND.symbol} token: address, status and token features (Concept).` });

export default function TokenPage() {
  return (
    <>
      <PageHero eyebrow="Token" title={`The ${BRAND.symbol} token.`} lede={TOKEN.isLive ? "The only address is the one below." : "Not launched yet. Until an address appears on this page, any token with this name is not ours."}>
        <div className="max-w-[680px]"><CaPill testid="token-ca" /></div>
      </PageHero>
      <Section tone="mist" eyebrow="Works without it" title="Credits do not need the token."><p className="pg-lead">Buying, using and refunding credits is paid in USDG, with no fee to {BRAND.name}. The contract does not know the token.</p></Section>
      <Section eyebrow="Token features (Concept)" title="An idea, not built.">
        <article className="pg-card pg-corner max-w-[640px]"><span><span className="pg-tag">Concept</span></span><h3>A larger seller kit</h3><p>Many services in one server, with statistics, for sellers who hold {BRAND.symbol}. Selling and buying stay free of any {BRAND.name} fee.</p></article>
      </Section>
      <Section tone="white" eyebrow="Plainly" title="What to expect.">
        <ul className="grid max-w-[900px] list-disc gap-3 pl-5 text-muted">
          <li>No promise about its value or price.</li>
          <li>{TOKEN.isLive ? <>Launched on <a className="pg-link" href={LAUNCHPAD.tokenUrl(BRAND.ca)} target="_blank" rel="noreferrer">{LAUNCHPAD.name}</a>.</> : "The address will appear here and in llms.txt first."}</li>
          <li>We never send an address by direct message.</li>
        </ul>
      </Section>
    </>
  );
}
