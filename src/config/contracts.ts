import { isAddress } from "@/config/brand";

/*
 * PegionEscrow on Robinhood Chain. After the owner deploys it, fill in DEPLOYED (one place); every page, /api/proof and llms.txt
 * read it. Until then pages say "not deployed yet" and every button that would send a transaction is off.
 */
export const DEPLOYED = {
  escrow: "0xc904f781b68ec82acca8260099ea2b4686edaad2" as string,
  deployBlock: 145341620,
  deployTx: "0x98667aaa4c89ba15437c318f8eb31cf4c9cc311e3b1bf27640f83bd86caafacc" as string,
};

/** Service id of the team's own service on the escrow. 0 until it is registered. */
const TEAM_SERVICE_ID: number = 0;
/** Other services registered by the team, for example the one used to show a refund. They carry the team's name too. */
const TEAM_OTHER_SERVICE_IDS: readonly number[] = [];

/** Local end-to-end runs (anvil, RPC on 127.0.0.1) may point the site at their own deployment. Ignored on any other RPC. */
const LOCAL_RPC = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(process.env.NEXT_PUBLIC_ROBINHOOD_RPC_URL ?? "");
const localEscrow = LOCAL_RPC ? (process.env.NEXT_PUBLIC_PEGION_LOCAL_ESCROW ?? "") : "";

export const ESCROW_ADDRESS = (isAddress(localEscrow) ? localEscrow : DEPLOYED.escrow).toLowerCase() as `0x${string}` | "";
export const escrowLive = () => isAddress(ESCROW_ADDRESS);
export const teamServiceId = () => (isAddress(localEscrow) ? Number(process.env.NEXT_PUBLIC_PEGION_LOCAL_SERVICE ?? 0) : TEAM_SERVICE_ID);
export const isOtherTeamService = (id: number) => TEAM_OTHER_SERVICE_IDS.includes(id);

/** Public address of the team's seller server, no trailing slash. Empty = not configured. The browser calls it directly. */
export const SELLER_URL = (() => {
  const v = (process.env.NEXT_PUBLIC_PEGION_SELLER_URL ?? "").replace(/\/+$/, "");
  return /^https:\/\/[^/\s]+$/.test(v) || (LOCAL_RPC && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(v)) ? v : "";
})();

/** Rules written into the contract. */
export const RULES = { maxCredits: 10, refundAfter: 24 * 3600, keyDelay: 48 * 3600, minPrice: 10_000n, maxPrice: 10_000_000_000n, maxUrl: 128 } as const;
/** Below this many credits sold under a key the site warns that buyers are easy to guess. */
export const SMALL_CROWD = 20;

export function escrowSentence(): string {
  return escrowLive() ? `PegionEscrow is deployed on Robinhood Chain at ${ESCROW_ADDRESS}.` : "PegionEscrow is written and tested but not deployed yet, so nothing can be bought.";
}

/** Who can do what, exactly as the contract enforces it. */
export const POWERS: { who: string; can: string }[] = [
  { who: "Seller", can: "Registers a service, announces a next key 48 hours ahead, withdraws an announced key before it becomes active, closes the service to new orders, and changes its web address. Cannot change the price, the payout address, a key already in use, or an order that is already open." },
  { who: "Buyer", can: "Pays for up to 10 credits per order. Gets the USDG back from 24 hours after the order if the signatures have not arrived. Cannot take the money back earlier, and cannot cancel." },
  { who: "Anyone", can: "May send the seller's signatures or a due refund. The money goes only to the seller or only to the buyer, never to the sender." },
  { who: "PEGION team", can: "Nothing in the contract. There is no owner, no fee, no pause and no upgrade. The team runs this website and one service of its own." },
  { who: "USDG issuer", can: "Can pause USDG, freeze an address, wipe a frozen balance, or upgrade the token. While USDG is paused or the escrow is frozen, nothing can be paid out or refunded. A wiped balance does not come back: open orders could then be neither paid nor refunded, and the contract takes no new orders until the missing USDG has been sent to it." },
];

/** Team transactions shown on /evidence once they exist. */
export const EVIDENCE_TXS: { hash: string; what: string }[] = [];

/** One credit the team bought and already used, published so that anyone can check a real one. Empty until it exists. */
export const EVIDENCE_CREDIT: string = "";
