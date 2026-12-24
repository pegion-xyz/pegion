import { BRAND, CHAIN, explorerAddress, explorerTx } from "@/config/brand";
import { MODEXP, USDG } from "@/config/chainfacts";
import { DEPLOYED, ESCROW_ADDRESS, EVIDENCE_TXS, escrowLive, escrowSentence } from "@/config/contracts";
import bytecode from "@/lib/contracts/bytecode.json";
import { pageMeta } from "@/lib/seo";
import { PageHero, Section } from "@/components/site/PageHero";
import { CreditProof, EscrowBalance, VectorProof } from "@/components/app/EvidencePanel";

export const metadata = pageMeta({ path: "/evidence", title: `Evidence | ${BRAND.name}`, description: "Check a credit yourself, watch the chain refuse a changed one, and compare what the escrow holds with its open orders." });

const Addr = ({ a, tx = false }: { a: string; tx?: boolean }) => <a className="pg-link pg-hash" href={tx ? explorerTx(a) : explorerAddress(a)} target="_blank" rel="noreferrer">{a}</a>;

export default function EvidencePage() {
  return (
    <>
      <PageHero eyebrow="Evidence" title="Check it. Then change one byte." lede={escrowSentence()} />
      <Section tone="mist">
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2"><CreditProof /><VectorProof /></div>
      </Section>
      <Section eyebrow="Money" title="What the escrow holds."><EscrowBalance /></Section>
      <Section tone="white" eyebrow="Contract" title="Addresses and code.">
        <dl className="pg-rows">
          <div className="pg-row"><dt>PegionEscrow</dt><dd>{escrowLive() ? <Addr a={ESCROW_ADDRESS} /> : "Not deployed yet"}</dd></div>
          {DEPLOYED.deployTx ? <div className="pg-row"><dt>Deployed in</dt><dd><Addr a={DEPLOYED.deployTx} tx /></dd></div> : null}
          <div className="pg-row"><dt>SHA-256 of its creation code</dt><dd className="pg-hash">{bytecode.creationSha256}</dd></div>
          <div className="pg-row"><dt>Chain</dt><dd>{CHAIN.name}, id {CHAIN.id}</dd></div>
          <div className="pg-row"><dt>USDG</dt><dd><Addr a={USDG} /></dd></div>
          <div className="pg-row"><dt>Modular exponentiation precompile</dt><dd className="pg-hash">{MODEXP}</dd></div>
          <div className="pg-row"><dt>Machine-readable</dt><dd><a className="pg-link" href="/api/proof">/api/proof</a></dd></div>
        </dl>
      </Section>
      <Section tone="mist" eyebrow="Transactions" title="Done by the team, on mainnet.">
        {EVIDENCE_TXS.length ? (
          <ul className="pg-rows">{EVIDENCE_TXS.map((t) => <li key={t.hash} className="border-b border-line py-3"><b>{t.what}</b><br /><Addr a={t.hash} tx /></li>)}</ul>
        ) : (
          <p className="pg-note">None yet. The first purchase, use, refund and key change will be listed here with their hashes.</p>
        )}
      </Section>
    </>
  );
}
