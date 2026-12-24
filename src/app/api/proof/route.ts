import { BRAND, CHAIN } from "@/config/brand";
import { MODEXP, USDG } from "@/config/chainfacts";
import { DEPLOYED, ESCROW_ADDRESS, EVIDENCE_TXS, POWERS, RULES, escrowLive, teamServiceId } from "@/config/contracts";
import bytecode from "@/lib/contracts/bytecode.json";
import { LIMITS, SELLER_LIMITS } from "@/lib/copy";
import { allowPublic, tooMany } from "@/lib/guard";
import { ok } from "@/lib/server/respond";
import { getSeller, getState } from "@/lib/server/state";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/* GET /api/proof: what the site claims, with the address or number behind it. */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "proof", 30, 600))) return tooMany();
  const [state, seller] = await Promise.all([getState(), getSeller()]);
  return ok(
    {
      project: BRAND.name,
      what: BRAND.description,
      chain: { name: CHAIN.name, id: CHAIN.id },
      contract: { name: "PegionEscrow", deployed: escrowLive(), address: ESCROW_ADDRESS || null, deployTx: DEPLOYED.deployTx || null, creationCodeSha256: bytecode.creationSha256, usdg: USDG, modexpPrecompile: MODEXP, rules: RULES, powers: POWERS },
      cryptography: { scheme: "RSABSSA-SHA384-PSS-Randomized (RFC 9474), RSA-2048, e = 65537", library: "@cloudflare/blindrsa-ts 0.4.6 (Apache-2.0)" },
      state,
      teamService: { serviceId: teamServiceId() || null, ...seller },
      evidenceTxs: EVIDENCE_TXS,
      limits: [...LIMITS.map((l) => `${l.title}. ${l.body}`), ...SELLER_LIMITS],
    },
    10,
  );
}
