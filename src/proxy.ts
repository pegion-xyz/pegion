import { NextResponse, type NextRequest } from "next/server";
import { BRAND } from "@/config/brand";

/* www always answers with a redirect to the bare domain. The path is assigned, never parsed as a URL. */
export function proxy(request: NextRequest) {
  if ((request.headers.get("host") ?? "").toLowerCase() !== `www.${BRAND.domain}`) return NextResponse.next();
  const url = new URL(BRAND.url);
  url.pathname = request.nextUrl.pathname;
  url.search = request.nextUrl.search;
  return NextResponse.redirect(url, 308);
}

export const config = { matcher: ["/((?!_next/static|_next/image).*)"] };
