import Link from "next/link";
import { BRAND } from "@/config/brand";
import { POWERS } from "@/config/contracts";
import { LIMITS, RECORDS } from "@/lib/copy";
import { pageMeta } from "@/lib/seo";
import { PageHero, Section } from "@/components/site/PageHero";

export const metadata = pageMeta({ path: "/how-it-works", title: `How it works | ${BRAND.name}`, description: "How a credit is sealed, signed, checked on chain and used, and what stays visible to the chain and the seller." });

const SEE = [
  ["Your wallet address", "Yes", "Yes, from the purchase", "No"],
  ["How much you paid, and when", "Yes", "Yes, from the purchase", "No"],
  ["The credit itself", "Only its sealed form", "Only its sealed form", "Yes"],
  ["Which purchase a credit came from", "No", "No, unless it can guess", "No, unless it can guess"],
  ["Your IP address", "No", "Only the team, which runs this site", "Yes"],
];

export default function HowPage() {
  return (
    <>
      <PageHero eyebrow="How it works" title="A sealed envelope with a signature on the inside." lede="Imagine an envelope lined with carbon paper. The seller signs the outside without opening it, and the signature lands on the note inside. Later you show only the note." />
      <Section tone="mist" eyebrow="Step by step" title="From USDG to a credit." id="credit">
        <ol className="pg-steps max-w-[960px]">
          <li><div><b>Your browser writes the note.</b><p className="text-muted">Each credit is 32 random bytes plus a fixed text that names the chain, contract, service and key. The fixed text is the same for every buyer.</p></div></li>
          <li><div><b>It seals the note.</b><p className="text-muted">The note is multiplied with a random secret under the seller&apos;s RSA key. The secret stays in this browser, stored before your wallet opens.</p></div></li>
          <li><div><b>You pay.</b><p className="text-muted">The sealed notes and the USDG go to the PegionEscrow contract in one transaction. The money waits there.</p></div></li>
          <li><div><b>The seller signs.</b><p className="text-muted">It sends one signature for each sealed note. The contract raises every signature to the power 65537 modulo the seller&apos;s key and compares the result with your sealed note. If one does not match, nothing is paid.</p></div></li>
          <li><div><b>Your browser opens the envelope.</b><p className="text-muted">It removes the secret from the signature, checks the result, saves the finished credit, and deletes its record of which order it came from. A backup file you saved earlier keeps that record.</p></div></li>
          <li><div><b>You use the credit.</b><p className="text-muted">The service checks the signature, writes the note&apos;s number, its key and the hour the access ends on its list of used credits, and opens for 24 hours. Shown a second time, the credit is refused.</p></div></li>
        </ol>
        <p className="mt-6 max-w-[960px] text-muted">The method is RSABSSA-SHA384-PSS-Randomized from RFC 9474, with the open source library blindrsa-ts. {BRAND.name} adds no cryptography of its own. <Link className="pg-link" href="/evidence">Run the checks</Link></p>
      </Section>

      <Section eyebrow="Who sees what" title="What is cut, and what is not." id="limits">
        <div className="grid grid-cols-1 gap-3">
          {SEE.map(([what, chain, seller, service]) => (
            <div key={what} className="pg-card pg-corner !gap-2 md:grid-cols-[1.3fr_1fr_1fr_1fr]">
              <b>{what}</b>
              <span><small className="block text-soft">Everyone, on chain</small>{chain}</span>
              <span><small className="block text-soft">Seller, when you buy</small>{seller}</span>
              <span><small className="block text-soft">Service, when you use it</small>{service}</span>
            </div>
          ))}
        </div>
        <ul className="mt-8 grid max-w-[960px] list-disc gap-3 pl-5 text-muted">{LIMITS.map((l) => <li key={l.title}><b>{l.title}.</b> {l.body}</li>)}</ul>
      </Section>

      <Section tone="mist" eyebrow="Records" title="Who can write down what." id="logs">
        <dl className="pg-rows max-w-[1000px]">{RECORDS.map((r) => <div className="pg-row" key={r.who}><dt>{r.who}</dt><dd>{r.what}</dd></div>)}</dl>
      </Section>

      <Section tone="white" eyebrow="The crowd" title="Hidden among how many?" id="crowd">
        <div className="pg-lead grid gap-4">
          <p>A service sees a valid credit and knows it was bought under a certain key. It can list every wallet that bought under that key. With 200 wallets that says little. With two it says a lot.</p>
          <p>Time matters too. If one wallet bought at 10:00 and a credit is used at 10:01, the guess is easy. Wait, and do not use a whole order in one go.</p>
        </div>
      </Section>

      <Section tone="mist" eyebrow="No signature" title="Taking a refund." id="refund">
        <div className="pg-lead grid gap-4">
          <p>From exactly 24 hours after the order, the contract refuses signatures and allows the refund. Before that moment it is the other way round, so an order can never be both paid out and refunded.</p>
          <p>Anyone may send the refund transaction. The money always goes to the wallet that paid. You need a little ETH for gas. <Link className="pg-link" href="/orders">Go to your orders</Link></p>
        </div>
      </Section>

      <Section eyebrow="Powers" title="Who can do what.">
        <dl className="pg-rows max-w-[1000px]">{POWERS.map((p) => <div className="pg-row" key={p.who}><dt>{p.who}</dt><dd>{p.can}</dd></div>)}</dl>
      </Section>
    </>
  );
}
