import { allowPublic, tooMany } from "@/lib/guard";
import { ok } from "@/lib/server/respond";
import { getSeller } from "@/lib/server/state";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";

/* GET /api/seller: whether the team's own seller server is configured, reachable and able to sign. */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "seller", 60, 1200))) return tooMany();
  return ok(await getSeller(), 5);
}
