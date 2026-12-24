/*
 * Picture slots. To replace a picture, put a .webp with the same proportions in public/images and change its path here.
 * The shipped ones are drawn in code by scripts/make-assets.mjs.
 */
export const ASSETS = {
  /** Beside the hero, tall crop, 1080 x 1520. */
  hero: "/images/hero-city.webp",
  /** Three picture bands on the home page, 1200 x 1060. */
  bandLight: "/images/band-carrier.webp",
  bandDark: "/images/band-loft.webp",
  bandDove: "/images/band-wires.webp",
  /** Behind the footer, cover crop. */
  footer: "/images/band-wires.webp",
} as const;
