import { allowPublic, tooMany } from "@/lib/guard";
import { ok } from "@/lib/server/respond";
import { getState } from "@/lib/server/state";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/* GET /api/state: what the escrow holds right now (counts, services, keys). */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "state", 60, 1200))) return tooMany();
  return ok(await getState(), 5);
}
