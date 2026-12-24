import { MARK_PATH } from "@/components/site/markPath";
import { Mark } from "@/components/site/Mark";

/* Product drawings in SVG. They explain steps; they never show balances, names or counts. */

const Bird = ({ x, y, s, fill }: { x: number; y: number; s: number; fill: string }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <path fillRule="evenodd" fill={fill} d={MARK_PATH} />
  </g>
);
const T = ({ x, y, children, size = 15, fill = "#14161f", bold = false }: { x: number; y: number; children: React.ReactNode; size?: number; fill?: string; bold?: boolean }) => (
  <text x={x} y={y} textAnchor="middle" fontSize={size} fontWeight={bold ? 700 : 500} fill={fill} fontFamily="var(--font-sans)">{children}</text>
);
const Wire = ({ d }: { d: string }) => <path d={d} fill="none" stroke="#5144c4" strokeWidth="2.5" strokeDasharray="6 7" className="pg-wire" />;

function Node({ x, y, r = 58, dark = false, children, label, sub }: { x: number; y: number; r?: number; dark?: boolean; children?: React.ReactNode; label: string; sub: string }) {
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill={dark ? "#232733" : "#fff"} stroke="#232733" strokeWidth="2" />
      {children}
      <T x={x} y={y + r + 34} size={24} bold>{label}</T>
      <T x={x} y={y + r + 62} size={19} fill="#5a6071">{sub}</T>
    </g>
  );
}

export const PayVisual = () => (
  <svg viewBox="0 0 560 320" className="w-full max-w-[600px]" role="img" aria-label="Wallet pays USDG into the escrow, which holds it for up to 24 hours">
    <Wire d="M150 130 H338" />
    <Node x={92} y={130} label="Your wallet" sub="visible on chain">
      <rect x="66" y="108" width="52" height="40" rx="5" fill="none" stroke="#5144c4" strokeWidth="4" /><path d="M66 120 h52 M102 134 h8" stroke="#5144c4" strokeWidth="4" />
    </Node>
    <Node x={420} y={130} r={82} dark label="PegionEscrow" sub="holds the USDG, 24 h clock">
      <Bird x={372} y={82} s={3} fill="#b9b3ff" />
      <circle cx={420} cy={130} r={74} fill="none" stroke="#7c72e0" strokeWidth="5" strokeDasharray="350 465" transform="rotate(-90 420 130)" />
    </Node>
    <g><rect x="206" y="112" width="84" height="36" fill="#5144c4" /><T x={248} y={137} size={20} fill="#fff" bold>USDG</T></g>
  </svg>
);

export const SignVisual = () => (
  <svg viewBox="0 0 560 320" className="w-full max-w-[600px]" role="img" aria-label="The seller signs a sealed envelope without seeing the credit inside">
    <g transform="translate(150 62)">
      <rect width="260" height="164" fill="#fff" stroke="#232733" strokeWidth="2" />
      <path d="M0 0 L130 92 L260 0" fill="none" stroke="#232733" strokeWidth="2" />
      <circle cx="130" cy="92" r="36" fill="#5144c4" /><Bird x={108} y={69} s={1.4} fill="#fff" />
      <path d="M176 138 c10 -16 16 10 24 -4 s12 8 34 -6" fill="none" stroke="#5144c4" strokeWidth="3.5" strokeLinecap="round" />
    </g>
    <T x={280} y={272} size={24} bold>Signed closed, checked by the contract</T>
    <T x={280} y={302} size={19} fill="#5a6071">The seller sees the envelope, not the credit inside</T>
  </svg>
);

export const UseVisual = () => (
  <svg viewBox="0 0 560 320" className="w-full max-w-[600px]" role="img" aria-label="You hand the service a credit; no wallet is asked for">
    <Wire d="M196 130 H352" />
    <g transform="translate(24 84)">
      <path d="M0 0 H172 V32 a15 15 0 0 0 0 30 V94 H0 V62 a15 15 0 0 0 0 -30 Z" fill="#5144c4" />
      <Bird x={18} y={22} s={1.6} fill="#fff" /><T x={118} y={44} size={20} fill="#fff" bold>1 credit</T><T x={118} y={68} fill="#dcd9ff" size={16}>no wallet inside</T>
    </g>
    <T x={110} y={222} size={24} bold>From this browser</T><T x={110} y={250} size={19} fill="#5a6071">wallet not asked</T>
    <Node x={430} y={130} r={74} label="The service" sub="checks it, marks it used">
      <path d="M404 132 l18 18 l36 -40" fill="none" stroke="#5144c4" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
    </Node>
  </svg>
);

/** The phone and card in the dark band: the credits screen as it looks in the site. */
export function PhoneVisual({ backdrop }: { backdrop: string }) {
  return (
    <div className="relative w-full max-w-[800px] overflow-hidden bg-white" style={{ aspectRatio: "800 / 680", boxShadow: "0 34px 70px rgb(0 0 0 / 0.42)" }}>
      <img src={backdrop} alt="" loading="lazy" className="absolute inset-x-0 bottom-0 h-[58%] w-full object-cover object-bottom" />
      <svg viewBox="0 0 800 680" className="absolute inset-0 h-full w-full" role="img" aria-label="The credits screen: a credit for stock token data, checked against the key in the contract, with buttons to use it or back it up">
        <g transform="translate(370 132) rotate(4)">
          <rect width="250" height="344" rx="4" fill="#5144c4" /><Bird x={32} y={48} s={5.8} fill="#b9b3ff" />
          <text x="226" y="312" textAnchor="end" fontSize="34" fontWeight="700" fill="#fff" fontFamily="var(--font-sans)">24 h</text>
        </g>
        <g transform="translate(168 62)">
          <rect width="262" height="546" rx="38" fill="#14161f" /><rect x="8" y="8" width="246" height="530" rx="31" fill="#eff1f4" />
          <Bird x={24} y={30} s={1} fill="#463aae" /><text x="64" y="53" fontSize="19" fontWeight="700" fill="#463aae" fontFamily="var(--font-sans)">PEGION</text>
          <text x="26" y="104" fontSize="26" fill="#14161f" fontFamily="var(--font-head)">Your credits</text>
          <text x="26" y="126" fontSize="12.5" fill="#5a6071" fontFamily="var(--font-sans)">Kept in this browser</text>
          <g transform="translate(22 148)">
            <rect width="218" height="160" fill="#fff" stroke="#d4d8df" /><rect width="218" height="6" fill="#5144c4" />
            <text x="16" y="36" fontSize="15.5" fontWeight="700" fill="#14161f" fontFamily="var(--font-sans)">Stock token data</text>
            <text x="16" y="58" fontSize="12.5" fill="#5a6071" fontFamily="var(--font-sans)">One credit opens 24 hours</text>
            <path d="M16 82 h186" stroke="#d4d8df" /><circle cx="24" cy="106" r="8" fill="#5144c4" /><path d="M20 106 l3 3 l5 -6" stroke="#fff" strokeWidth="2" fill="none" />
            <text x="40" y="110" fontSize="12.5" fill="#3f4452" fontFamily="var(--font-sans)">Signed by the key on chain</text>
            <circle cx="24" cy="134" r="8" fill="#5144c4" /><path d="M20 134 l3 3 l5 -6" stroke="#fff" strokeWidth="2" fill="none" />
            <text x="40" y="138" fontSize="12.5" fill="#3f4452" fontFamily="var(--font-sans)">Not used yet</text>
          </g>
          <rect x="22" y="326" width="218" height="58" fill="#5144c4" /><text x="131" y="361" textAnchor="middle" fontSize="15" fontWeight="700" fill="#fff" fontFamily="var(--font-sans)">USE A CREDIT</text>
          <rect x="22" y="396" width="218" height="58" fill="none" stroke="#14161f" /><text x="131" y="431" textAnchor="middle" fontSize="15" fontWeight="700" fill="#14161f" fontFamily="var(--font-sans)">SAVE A BACKUP</text>
          <rect x="86" y="516" width="90" height="5" rx="2.5" fill="#14161f" />
        </g>
      </svg>
    </div>
  );
}

/** Picture for an update or guide card: dark grid, the bird, one word. */
export function CardArt({ word, tone = 0 }: { word: string; tone?: number }) {
  const bg = ["#2c2486", "#232733", "#4a3fb5", "#6b7183"][tone % 4];
  return (
    <svg viewBox="0 0 480 270" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="480" height="270" fill={bg} />
      <g stroke="#fff" strokeOpacity=".09">{Array.from({ length: 13 }, (_, i) => <path key={i} d={`M${i * 40} 0 V270 M0 ${i * 40} H480`} />)}</g>
      <g opacity=".17">{Array.from({ length: 9 }, (_, i) => <Bird key={i} x={300 + (i % 3) * 74} y={-6 + Math.floor(i / 3) * 92} s={2.1} fill="#fff" />)}</g>
      <Bird x={34} y={52} s={2.3} fill="#fff" />
      <text x="36" y="196" fontSize="44" fill="#fff" fontFamily="var(--font-head)">{word}</text>
    </svg>
  );
}

export const SideMark = () => <div className="pg-side" aria-hidden="true"><span className="flex flex-col items-center gap-3"><Mark size={34} /><span className="font-head text-[17px] font-bold [writing-mode:vertical-rl]">PEGION</span></span></div>;
