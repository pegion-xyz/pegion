import { BRAND, CHAIN, TOKEN, hasGithub } from "@/config/brand";
import { USDG } from "@/config/chainfacts";
import { POWERS, escrowSentence } from "@/config/contracts";
import { ROUTES } from "@/config/nav";
import { LIMITS, NOT_AFFILIATED, SELLER_LIMITS } from "@/lib/copy";

export const dynamic = "force-static";

export function GET() {
  const text = `# ${BRAND.name}

> ${BRAND.slogan}

${BRAND.description}

- Chain: ${CHAIN.name} (id ${CHAIN.id})
- Contract: ${escrowSentence()}
- Paid in: USDG ${USDG}
- Method: RSABSSA-SHA384-PSS-Randomized (RFC 9474), RSA-2048, exponent 65537, library @cloudflare/blindrsa-ts
- Token: ${TOKEN.isLive ? `${BRAND.symbol} ${BRAND.ca}` : `${BRAND.symbol} is not launched; it has no address yet`}. Credits do not need it.
${hasGithub ? `- Source: ${BRAND.github}\n` : ""}
## What stays visible

${[...LIMITS.map((l) => `${l.title}. ${l.body}`), ...SELLER_LIMITS].map((l) => `- ${l}`).join("\n")}

## Who can do what

${POWERS.map((p) => `- ${p.who}: ${p.can}`).join("\n")}

## Pages

${ROUTES.map((r) => `- ${BRAND.url}${r === "/" ? "" : r}`).join("\n")}
- ${BRAND.url}/api/proof (JSON)

${NOT_AFFILIATED}
`;
  return new Response(text, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
