import type { NextConfig } from "next";

/*
 * Content-Security-Policy. connect-src lists every host the browser talks to: this site (the /api routes), the chain's public
 * RPCs (every read that names a wallet goes there directly), the team's seller server when configured, and WalletConnect. Next.js inline bootstrap scripts need
 * 'unsafe-inline' without a nonce setup (a nonce would make every page dynamic).
 */
const origin = (u?: string) => {
  try {
    return u ? new URL(u).origin : "";
  } catch {
    return "";
  }
};

const connect = [
  "'self'",
  "https://rpc.mainnet.chain.robinhood.com",
  "https://robinhood-rpc.publicnode.com",
  "https://robinhood.drpc.org",
  origin(process.env.NEXT_PUBLIC_ROBINHOOD_RPC_URL),
  origin(process.env.NEXT_PUBLIC_PEGION_SELLER_URL),
  "https://*.walletconnect.com",
  "wss://*.walletconnect.com",
  "https://*.walletconnect.org",
  "wss://*.walletconnect.org",
  "https://*.reown.com",
  "wss://*.reown.com",
  "https://*.web3modal.org",
  "https://*.web3modal.com",
]
  .filter((v, i, all) => v && all.indexOf(v) === i)
  .join(" ");

const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src ${connect}`,
  "frame-src https://verify.walletconnect.com https://verify.walletconnect.org",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  // Next writes agent instruction files at the repo root unless this is off.
  // The public repository carries no Markdown but its README.
  agentRules: false,
  // Put metadata in <head> for every client, so titles, canonicals and share
  // cards are in the first HTML any crawler or link previewer reads.
  htmlLimitedBots: /.*/,
  // Every picture is a finished .webp shown with <img>, so the image optimizer route is not needed.
  images: { unoptimized: true },
  // Self-contained server for the Docker image (Coolify); Vercel ignores it.
  output: "standalone",
  // Lets a second build (local end-to-end tests) live next to the production one.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // The forge tests are not part of the site bundle.
  outputFileTracingExcludes: { "*": ["contracts/**", "seller-kit/**"] },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
