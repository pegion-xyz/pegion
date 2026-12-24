import { CHAIN } from "@/config/brand";
import { escrowLive } from "@/config/contracts";
import { allowPublic, tooMany } from "@/lib/guard";
import { rpcBatch } from "@/lib/feeds/rpc";
import { ok } from "@/lib/server/respond";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

let hit: { at: number; chainId: number | null; block: number | null } | null = null;

/* GET /api/health: the server is up (HTTP 200), plus chain id and head block when the RPC answers. */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "health", 60, 1200))) return tooMany();
  if (!hit || Date.now() - hit.at > 15_000) {
    const r = await rpcBatch<string>([{ method: "eth_chainId", params: [] }, { method: "eth_blockNumber", params: [] }]).catch(() => [null, null]);
    hit = { at: Date.now(), chainId: r[0] ? Number(BigInt(r[0])) : null, block: r[1] ? Number(BigInt(r[1])) : null };
  }
  return ok({ ok: true, chainReachable: hit.chainId === CHAIN.id, chainId: hit.chainId, latestBlock: hit.block, escrowDeployed: escrowLive(), commit: process.env.SOURCE_COMMIT || process.env.NEXT_PUBLIC_COMMIT || null }, 5);
}
