import { NextResponse } from "next/server";
import { allowPublic, tooMany } from "@/lib/guard";
import { ok } from "@/lib/server/respond";
import { getService } from "@/lib/server/state";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/* GET /api/service?id=N: one service by number with its recent keys. Lists show only the newest; this finds every one. */
export async function GET(request: Request) {
  const text = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^[1-9]\d{0,8}$/.test(text)) return NextResponse.json({ error: "id must be a service number." }, { status: 400 });
  if (!(await allowPublic(getStore(), request, "service", 120, 1200))) return tooMany();
  return ok(await getService(Number(text)), 5);
}
