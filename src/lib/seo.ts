import type { Metadata } from "next";
import { BRAND, CHAIN, hasGithub } from "@/config/brand";

/** Share image version: bump when src/app/opengraph-image.jpg changes (scripts/make-assets.mjs prints it). */
const OG_V = "1d82896a";
const OG_ALT = `The ${BRAND.name} logo and name.`;

export const HOME_TITLE = `${BRAND.name} | Pay on ${CHAIN.name}, show up without your wallet`;
export const HOME_DESCRIPTION = BRAND.description;

export function pageMeta({ path, title, description, noindex = false }: { path: string; title: string; description: string; noindex?: boolean }): Metadata {
  const url = `${BRAND.url}${path === "/" ? "" : path}`;
  const image = `/opengraph-image.jpg?v=${OG_V}`;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    openGraph: { type: "website", url, siteName: BRAND.name, title, description, locale: "en_US", images: [{ url: image, width: 1200, height: 630, alt: OG_ALT }] },
    twitter: { card: "summary_large_image", ...(BRAND.hasX ? { site: BRAND.xHandle, creator: BRAND.xHandle } : {}), title, description, images: [{ url: image, alt: OG_ALT }] },
    ...(noindex ? { robots: { index: false, follow: false } } : {}),
  };
}

const links = [...(BRAND.hasX ? [BRAND.x] : []), ...(hasGithub ? [BRAND.github] : [])];
export const siteLd = { "@context": "https://schema.org", "@type": "WebSite", name: BRAND.name, url: BRAND.url, description: HOME_DESCRIPTION, ...(links.length ? { sameAs: links } : {}) };
/** JSON-LD as an inline script body; "<" escaped so text can never close the tag. */
export const ldJson = (data: unknown) => ({ __html: JSON.stringify(data).replace(/</g, "\\u003c") });
