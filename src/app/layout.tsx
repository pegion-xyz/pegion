import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { JsonLd } from "@/components/site/JsonLd";
import { Motion } from "@/components/site/Motion";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import { WalletModalProvider } from "@/components/wallet/WalletButton";
import { WalletProvider } from "@/components/wallet/WalletProvider";
import { BRAND, DOMAIN_LIVE } from "@/config/brand";
import { MOTION_BOOT } from "@/lib/motionBoot";
import { HOME_DESCRIPTION, HOME_TITLE, siteLd } from "@/lib/seo";

// Self-hosted, SIL Open Font License (src/fonts/OFL-*.txt).
const text = localFont({ src: "../fonts/space-grotesk-latin-wght.woff2", weight: "300 700", variable: "--font-grotesk", display: "swap" });
const head = localFont({ src: "../fonts/figtree-latin-wght.woff2", weight: "300 900", variable: "--font-figtree", display: "swap" });
const mono = localFont({ src: "../fonts/jetbrains-mono-latin-wght.woff2", weight: "100 800", variable: "--font-jet", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(BRAND.url),
  title: { default: HOME_TITLE, template: `%s | ${BRAND.name}` },
  description: HOME_DESCRIPTION,
  applicationName: BRAND.name,
  icons: { icon: [{ url: "/favicon.ico", sizes: "48x48" }, { url: "/icon.png", type: "image/png", sizes: "192x192" }], apple: "/apple-icon.png" },
  ...(DOMAIN_LIVE ? {} : { robots: { index: false, follow: true } }),
};

export const viewport: Viewport = { themeColor: "#fafafb", colorScheme: "light" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${text.variable} ${head.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: MOTION_BOOT }} />
      </head>
      <body>
        <a className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:bg-white focus:px-4 focus:py-2" href="#main">
          Skip to content
        </a>
        <JsonLd data={siteLd} />
        <WalletProvider>
          <WalletModalProvider>
            <div className="pg-page">
              <SiteHeader />
              <main id="main">{children}</main>
            </div>
            <SiteFooter />
            <Motion />
          </WalletModalProvider>
        </WalletProvider>
      </body>
    </html>
  );
}
