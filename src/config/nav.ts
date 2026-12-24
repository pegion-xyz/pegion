import { BRAND } from "@/config/brand";

export type Item = { href: string; label: string };
export type Group = { label: string; items: Item[] };

/** Header menus, in the order they appear. */
export const NAV: Group[] = [
  { label: "Credits", items: [{ href: "/buy", label: "Buy credits" }, { href: "/redeem", label: "Use a credit" }, { href: "/orders", label: "Orders and refunds" }] },
  { label: "Sellers", items: [{ href: "/sellers", label: "Sell a service" }, { href: "/keys", label: "Keys and rotations" }] },
  { label: "Proof", items: [{ href: "/evidence", label: "Evidence" }, { href: "/how-it-works", label: "How it works" }, { href: "/how-it-works#limits", label: "What stays visible" }] },
  { label: "Project", items: [{ href: "/roadmap", label: "Roadmap" }, { href: "/token", label: `${BRAND.symbol} token` }, { href: "/llms.txt", label: "llms.txt" }] },
];
export const NAV_LINK: Item = { href: "/how-it-works", label: "Docs" };

export const FOOTER: Group[] = [
  NAV[0],
  NAV[1],
  { label: "Proof", items: [{ href: "/evidence", label: "Evidence" }, { href: "/how-it-works", label: "How it works" }, { href: "/api/proof", label: "/api/proof" }] },
  NAV[3],
];

/** Every public route, for the sitemap. */
export const ROUTES = ["/", "/buy", "/redeem", "/orders", "/sellers", "/keys", "/how-it-works", "/evidence", "/token", "/roadmap"];
