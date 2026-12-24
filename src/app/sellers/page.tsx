import { BRAND } from "@/config/brand";
import { pageMeta } from "@/lib/seo";
import { PageHero, Section } from "@/components/site/PageHero";
import { SellerPanel } from "@/components/app/SellerPanel";

export const metadata = pageMeta({ path: "/sellers", title: `Sell a service | ${BRAND.name}`, description: "Register a service, run the seller kit, and get paid in USDG when your signatures check out on chain." });

const STEPS = [
  ["Make a key", "node keygen.ts keys/2026.pem writes a private RSA-2048 key on your server and prints the public modulus. One key, one service: never use it for a second one, here or in another contract."],
  ["Register", "Use the form above. The wallet you register with receives the USDG, for good."],
  ["Run the server", "node server.ts watches the contract, signs paid orders and sends the signatures. It needs a small wallet with ETH for gas only. The very first start needs --first-run; without it, the server refuses to run on an empty data folder."],
  ["Serve", "Replace src/stocks.ts with your own service. The server checks each credit, writes it down, then opens the resource."],
];
const ENV = [
  ["PEGION_ESCROW", "Address of the contract."],
  ["PEGION_SERVICE_ID", "The number you got when you registered."],
  ["PEGION_KEYS_DIR", "Folder with your .pem keys, readable only by the server."],
  ["PEGION_WALLET_KEY_FILE", "File with the key of the gas wallet. It never holds the USDG you earn."],
  ["PEGION_DATA_DIR", "Folder for the list of used credits, on a disk that survives restarts. node backup.ts <file> writes a complete copy while the server runs."],
  ["PEGION_PROXY_HOPS", "How many proxies you trust in front of the server: 0 for none, 1 for one. Needed to limit requests per visitor."],
];

export default function SellersPage() {
  return (
    <>
      <PageHero eyebrow="Sell a service" title="Get paid the moment you sign." lede={`Your server signs, the contract checks the signatures and pays you in the same transaction. ${BRAND.name} takes no fee and cannot hold your money.`} />
      <Section tone="mist"><SellerPanel /></Section>
      <Section eyebrow="The seller kit" title="A small server you run yourself." id="run">
        <div className="pg-two">
          <ol className="pg-steps">{STEPS.map(([t, d]) => <li key={t}><div><b>{t}</b><p className="text-muted">{d}</p></div></li>)}</ol>
          <div className="pg-card">
            <h3>Settings</h3>
            <p>Read from the environment. Secrets are given as file paths, never as values.</p>
            <dl className="pg-rows">{ENV.map(([k, d]) => <div className="pg-row !grid-cols-1" key={k}><dt className="pg-hash !text-ink">{k}</dt><dd className="text-soft">{d}</dd></div>)}</dl>
          </div>
        </div>
      </Section>
      <Section tone="white" eyebrow="Before you start" title="How a seller can lose here.">
        <ul className="grid max-w-[900px] list-disc gap-3 pl-5 text-muted">
          <li><b>Signing too late.</b> A transaction that arrives after 24 hours is refused, but its signatures are public by then. The buyer could use the credits and take the refund. The kit stops 4 hours before that point and tries every transaction first without sending it. A chain outage longer than that can still cause this loss.</li>
          <li><b>A leaked signing key.</b> Whoever has it can make credits without paying. Close the service, announce a new key, and stop honouring the old one.</li>
          <li><b>A lost list of used credits.</b> Old credits would work a second time. The kit compares the list with the contract at every start and refuses an empty, foreign or outdated one. It cannot notice a copy that misses only the latest used credits, so back up often and restore the newest.</li>
          <li><b>One key for two services.</b> A credit of the cheaper one would open the dearer one. The contract refuses a key that is already registered, and the kit refuses to start with a key of another service.</li>
          <li><b>A frozen payout address.</b> If the USDG issuer freezes it, orders cannot be paid and go back to the buyers.</li>
        </ul>
      </Section>
    </>
  );
}
