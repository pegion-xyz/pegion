import Link from "next/link";
import { ASSETS } from "@/config/assets";
import { BRAND, CHAIN, explorerAddress } from "@/config/brand";
import { USDG } from "@/config/chainfacts";
import { escrowLive, teamServiceId } from "@/config/contracts";
import vectors from "@/lib/credits/rfc9474.json";
import { pageMeta, HOME_DESCRIPTION, HOME_TITLE } from "@/lib/seo";
import { Gallery } from "@/components/home/Gallery";
import { HeroFacts } from "@/components/home/HeroFacts";
import { HeroPanel } from "@/components/home/HeroPanel";
import { Stack } from "@/components/home/Stack";
import { CardArt, PayVisual, PhoneVisual, SideMark, SignVisual, UseVisual } from "@/components/home/Visuals";
import { CountUp } from "@/components/site/CountUp";
import { ArrowRight, BookIcon, ChartIcon, ChipIcon, ClockIcon, DownloadIcon, EnvelopeIcon, EyeIcon, GlobeIcon, KeyIcon, LockIcon, PeopleIcon, RefundIcon, ServerIcon, TicketIcon, WalletIcon } from "@/components/site/Icons";

export const metadata = pageMeta({ path: "/", title: HOME_TITLE, description: HOME_DESCRIPTION });

const MODULES = [
  { icon: LockIcon, tag: "Contract", title: "PegionEscrow", text: "Holds the USDG of every order. No owner, no fee, no pause, no upgrade.", href: "/evidence", tone: "#7c72e0" },
  { icon: EnvelopeIcon, tag: "Browser", title: "Blinding", text: "Your browser seals each credit before the order leaves it. Only sealed messages go on chain.", href: "/how-it-works#credit", tone: "#d07b52" },
  { icon: ChipIcon, tag: "On-chain check", title: "RSA check", text: "The contract recomputes every signature with the chain's modexp precompile before it pays.", href: "/evidence", tone: "#4d9aa8" },
  { icon: RefundIcon, tag: "After 24 hours", title: "Refund", text: "No signatures in time? The full amount goes back to the buyer. Anyone may trigger it.", href: "/orders", tone: "#5f9e6e" },
  { icon: KeyIcon, tag: "48 hours ahead", title: "Key rotation", text: "A seller has one active key. The next one is visible on chain two days before it counts.", href: "/keys", tone: "#a868b8" },
  { icon: ServerIcon, tag: "For sellers", title: "Seller kit", text: "Signs paid orders, checks credits, and keeps the list of used ones on disk.", href: "/sellers", tone: "#c08a3a" },
  { icon: PeopleIcon, tag: "Before you buy", title: "Crowd count", text: "Shows how many credits and buyers share a key, and warns while there are few.", href: "/keys", tone: "#7c72e0" },
  { icon: DownloadIcon, tag: "Yours to keep", title: "Backup file", text: "Credits live in your browser. One file moves them to another device.", href: "/redeem", tone: "#4d9aa8" },
];

const USES = [
  { icon: ChartIcon, title: "Price and market data", text: "Pay per day of access without showing the service what your wallet holds." },
  { icon: GlobeIcon, title: "Paid APIs", text: "One credit per day, per report or per batch of requests. The seller decides." },
  { icon: BookIcon, title: "Research and reports", text: "Buy an article without tying the topic to your address." },
  { icon: ServerIcon, title: "Hosted tools", text: "Prepaid sessions for a tool you open in the browser, with no account." },
  { icon: TicketIcon, title: "Entry passes", text: "A credit works once, so it can open a door exactly one time." },
  { icon: EyeIcon, title: "Not for sending money", text: "Credits cannot be cashed out or sent as USDG. They only pay for their own service." },
];

const SOURCES = [
  { site: "rfc-editor.org", kind: "Standard", title: "RFC 9474: RSA Blind Signatures", href: "https://www.rfc-editor.org/rfc/rfc9474" },
  { site: "github.com", kind: "Library", title: "blindrsa-ts, the open source implementation used here", href: "https://github.com/cloudflare/blindrsa-ts" },
  { site: "eips.ethereum.org", kind: "Precompile", title: "EIP-198: modular exponentiation at address 0x05", href: "https://eips.ethereum.org/EIPS/eip-198" },
  { site: "Blockscout", kind: "Token", title: "USDG on Robinhood Chain", href: explorerAddress(USDG) },
  { site: "rfc-editor.org", kind: "Standard", title: "RFC 8017: PKCS #1, the RSA-PSS signature a credit carries", href: "https://www.rfc-editor.org/rfc/rfc8017" },
  { site: "eips.ethereum.org", kind: "Wallets", title: "EIP-6963: how this site finds your wallet", href: "https://eips.ethereum.org/EIPS/eip-6963" },
];

const GUIDES = [
  { word: "Limits", tag: "Read first", title: "What the chain and the seller still see", text: "The purchase, the amount, the time and your IP address. What is cut, and what is not.", href: "/how-it-works#limits" },
  { word: "Crowds", tag: "Buyers", title: "Why twenty buyers beat two", text: "A credit does not say who bought it, only under which key. With two buyers that is a coin flip.", href: "/how-it-works#crowd" },
  { word: "Keys", tag: "Sellers", title: "Running a signing key", text: "Where it lives, how to rotate it, and what a leak would mean.", href: "/sellers#run" },
  { word: "Refunds", tag: "Buyers", title: "When a seller stays silent", text: "What happens at 24 hours, and who can press the button.", href: "/how-it-works#refund" },
];

export default function Home() {
  const live = escrowLive();
  const expected = Array.from(Buffer.from(vectors.vectors[0].blinded_msg.replace(/^0x/, ""), "hex"));
  const NOW = [
    { word: "Contract", tag: "01 Contract", state: live ? "On chain" : "Not deployed yet", title: "PegionEscrow", text: live ? "Deployed on Robinhood Chain. Its address and checks are on the evidence page." : "Written and tested, including against real USDG on a copy of the chain. Buying opens after it is deployed.", href: "/evidence", more: "Open evidence" },
    { word: "Seller kit", tag: "02 Kit", state: "Ready to run", title: "A small server for sellers", text: "Signs orders, checks credits, and refuses a second use, also after a restart.", href: "/sellers", more: "See the kit" },
    { word: "First service", tag: "03 Service", state: teamServiceId() ? "See status" : "Not running yet", title: "Stock token data by the team", text: "Prices and supply of five stock tokens, read from the chain. One credit opens 24 hours.", href: "/buy", more: "See the service" },
    { word: "Next", tag: "04 Roadmap", state: "Planned", title: "Addresses for one payment", text: "Paying without connecting a wallet, and buying from several sellers in one go.", href: "/roadmap", more: "Open the roadmap" },
  ];
  return (
    <>
      <section className="pg-hero">
        <div className="pg-hero-copy">
          <p className="pg-eyebrow">Prepaid credits on {CHAIN.name}</p>
          <h1>Pay on chain. Show up without your wallet.</h1>
          <p className="pg-lead">The credit proves it is valid, not which payment it came from. With few buyers, the seller can still guess.</p>
          <div className="pg-actions">
            <Link className="pg-btn" href="/buy">Buy credits <ArrowRight size={16} /></Link>
            <Link className="pg-btn-line" href="/how-it-works">How it works</Link>
          </div>
          <div className="pg-facts">
            <span>What it runs on</span>
            <HeroFacts />
          </div>
        </div>
        <div className="pg-hero-visual">
          <div className="pg-hero-bg"><img src={ASSETS.hero} alt="" fetchPriority="high" /></div>
          <HeroPanel expected={expected} />
          <SideMark />
          <div className="pg-activity">
            <div className="mb-2 flex justify-between text-[12px]"><span>What each side sees</span><Link className="text-iris" href="/how-it-works#limits">Details</Link></div>
            {[
              { icon: <WalletIcon size={15} />, t: "You pay USDG", s: "Wallet, amount and time", v: "Public" },
              { icon: <EnvelopeIcon size={15} />, t: "The seller signs", s: "A sealed message", v: "Sealed" },
              { icon: <TicketIcon size={15} />, t: "You use the credit", s: "A valid signature, your IP", v: "No wallet" },
            ].map((r) => (
              <div className="pg-activity-row" key={r.t}>
                <i>{r.icon}</i>
                <div><b>{r.t}</b><small>{r.s}</small></div>
                <strong className="text-iris">{r.v}</strong>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="pg-proof pg-dark">
        <div data-reveal>
          <p className="pg-eyebrow">Rules in the contract</p>
          <h2>The money moves only when the signatures check out.</h2>
        </div>
        <div className="pg-proofcard" data-reveal>
          <div className="pg-proofcard-visual"><PhoneVisual backdrop={ASSETS.bandLight} /></div>
          <div className="pg-stats">
            {[
              { icon: <ClockIcon size={34} />, n: 24, u: "h", label: "Then the buyer can take the money back" },
              { icon: <KeyIcon size={34} />, n: 48, u: "h", label: "Notice before a new key counts" },
              { icon: <ChipIcon size={34} />, n: 2048, u: "bit", label: "RSA signatures checked on chain" },
              { icon: <TicketIcon size={34} />, n: 0, u: "USDG", label: `Fee to ${BRAND.name} for buying, using or refunding` },
            ].map((s) => (
              <div className="pg-stat" key={s.label}>
                <span className="ico">{s.icon}</span>
                <strong><CountUp value={s.n} /><em>{s.u}</em></strong>
                <span>{s.label}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="pg-band">
        <div className="pg-frame" data-reveal><img src={ASSETS.bandLight} alt="Engraving of a pigeon carrying a letter tube over a city" loading="lazy" /></div>
        <div data-reveal>
          <p className="pg-eyebrow">The missing step</p>
          <h2>Paying should not hand over your wallet&apos;s history.</h2>
          <p className="pg-lead">Pay a service from your wallet and it knows the wallet. It can read what you hold, what you bought before, and what you do next. {BRAND.name} puts a sealed credit between the payment and the visit.</p>
        </div>
      </section>

      <section className="pg-section">
        <div data-reveal>
          <p className="pg-eyebrow">Three steps</p>
          <h2>Pay, wait for the signature, use it later.</h2>
        </div>
        <Stack
          items={[
            { title: "Pay into the escrow", text: "Your browser makes sealed credits and your wallet pays USDG for them. The contract holds the money.", icon: <WalletIcon size={20} />, panel: <PayVisual /> },
            { title: "The seller signs", text: "The seller signs the sealed credits. The contract checks each signature and pays the seller in the same transaction.", icon: <EnvelopeIcon size={20} />, panel: <SignVisual /> },
            { title: "Use a credit", text: "Your browser opens the envelope. Later you hand the service one credit. It checks the signature and marks it used.", icon: <TicketIcon size={20} />, panel: <UseVisual /> },
          ]}
        />
      </section>

      <section className="pg-section mist">
        <Gallery eyebrow="What is inside" title="The parts behind one small credit." className="two" action={<Link className="pg-btn-line small" href="/how-it-works">All parts <ArrowRight size={15} /></Link>}>
          {MODULES.map((m) => (
            <Link href={m.href} key={m.title} className="pg-card pg-corner" style={{ "--tone": m.tone } as React.CSSProperties}>
              <span className="pg-appicon"><m.icon size={26} /></span>
              <span className="pg-meta">{m.tag}</span>
              <h3>{m.title}</h3>
              <p>{m.text}</p>
            </Link>
          ))}
        </Gallery>
      </section>

      <section className="pg-band dark pg-dark">
        <div className="pg-frame" data-reveal><img src={ASSETS.bandDark} alt="Engraving of a dovecote wall, some holes with a pigeon and some empty" loading="lazy" /></div>
        <div data-reveal>
          <p className="pg-eyebrow">What the seller keeps</p>
          <h2>A list of used credits. Not a list of wallets.</h2>
          <p className="pg-lead">A credit carries a random number and a signature. The seller kit writes the number down so it cannot be used twice, with the key it was bought under and the hour the access ends. No address, order or name goes with it.</p>
        </div>
      </section>

      <section className="pg-section pg-uses">
        <div data-reveal>
          <p className="pg-eyebrow">Where it fits</p>
          <h2>For services that sell access, not accounts.</h2>
        </div>
        <div className="pg-usegrid" data-stagger>
          {USES.map((u) => (
            <article key={u.title} className="pg-card pg-corner">
              <span className="text-iris"><u.icon size={26} /></span>
              <div><h3>{u.title}</h3><p className="mt-2">{u.text}</p></div>
            </article>
          ))}
        </div>
      </section>

      <section className="pg-band dove">
        <div className="pg-frame" data-reveal><img src={ASSETS.bandDove} alt="Engraving of many identical pigeons sitting on wires" loading="lazy" /></div>
        <div data-reveal>
          <p className="pg-eyebrow">Be honest about it</p>
          <h2>You are hidden among the other buyers, so count them.</h2>
          <p className="pg-lead">If three people bought, the seller has three guesses. Every service page shows how many credits and buyers share the key, and says so while that number is small.</p>
          <div className="pg-actions"><Link className="pg-btn-line" href="/keys">See the keys</Link></div>
        </div>
      </section>

      <section className="pg-section">
        <Gallery eyebrow="Where it stands" title="What works today, and what does not yet." className="pics">
          {NOW.map((n, i) => (
            <article className="pg-card" key={n.word}>
              <div className="pg-pic"><CardArt word={n.word} tone={i} /></div>
              <p className="pg-meta">{n.tag}<span>{n.state}</span></p>
              <div><h3 className="mb-3">{n.title}</h3><p>{n.text}</p></div>
              <Link href={n.href} className="pg-more">{n.more} <ArrowRight size={14} /></Link>
            </article>
          ))}
        </Gallery>
        <div className="pg-more-row mt-4"><Link className="pg-btn-line" href="/roadmap">See the roadmap</Link></div>
      </section>

      <section className="pg-section mist">
        <Gallery eyebrow="Read the originals" title="The standards and tools it is built on." className="two">
          {SOURCES.map((s) => (
            <a href={s.href} key={s.title} target="_blank" rel="noreferrer" className="pg-card pg-corner grid-rows-[auto_1fr_auto]">
              <span className="pg-meta">{s.site}<span>{s.kind}</span></span>
              <h3>{s.title}</h3>
              <span className="pg-more">Read it <ArrowRight size={14} /></span>
            </a>
          ))}
        </Gallery>
        <div className="pg-more-row mt-4"><Link className="pg-btn-line" href="/evidence">Check it yourself</Link></div>
        <p className="mt-4 text-[14px] text-soft">These sites and projects are not affiliated with {BRAND.name}.</p>
      </section>

      <section className="pg-section">
        <Gallery eyebrow="Guides" title="Know what you are getting before you pay." className="pics low">
          {GUIDES.map((g, i) => (
            <article className="pg-card" key={g.word}>
              <div className="pg-pic"><CardArt word={g.word} tone={i + 1} /></div>
              <p className="pg-meta">{g.tag}</p>
              <div><h3 className="mb-3">{g.title}</h3><p>{g.text}</p></div>
              <Link href={g.href} className="pg-more">Read <ArrowRight size={14} /></Link>
            </article>
          ))}
        </Gallery>
        <div className="pg-more-row mt-4"><Link className="pg-btn-line" href="/how-it-works">Read everything</Link></div>
      </section>
    </>
  );
}
