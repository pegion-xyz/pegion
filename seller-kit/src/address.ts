import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";

/** The eight groups of an IPv6 address, or the IPv4 address inside ::ffff:a.b.c.d. */
function groups(ip: string): string[] | string {
  const v4 = /^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip);
  const hex = (a: string, b: string) => ((Number(a) << 8) | Number(b)).toString(16);
  const s = v4 ? `${v4[1]}${hex(v4[2], v4[3])}:${hex(v4[4], v4[5])}` : ip;
  const [head, tail] = s.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const all = (tail === undefined ? left : [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right]).map((g) => parseInt(g, 16));
  if (all.slice(0, 5).every((g) => g === 0) && all[5] === 0xffff) return [all[6] >> 8, all[6] & 255, all[7] >> 8, all[7] & 255].join(".");
  return all.map((g) => g.toString(16));
}

/** One IPv4 address or one IPv6 /64: what one household can be told apart by. */
export function networkOf(ip: string): string | null {
  const a = ip.trim().toLowerCase().split("%")[0];
  if (isIP(a) === 4) return a;
  if (isIP(a) !== 6) return null;
  const g = groups(a);
  return typeof g === "string" ? g : `${g.slice(0, 4).join(":")}/64`;
}

/**
 * Who is calling, for the rate limit only. `hops` is the number of proxies in front of this server that the operator runs or
 * trusts: each appends the address it saw to X-Forwarded-For, so the entry `hops` from the right was written by the outermost one.
 * Everything left of it came from the caller and is never read. `header` names one header to read instead, for a host where a
 * proxy overwrites it and nobody can reach the server around that proxy. With too few entries, or without that header, the
 * request did not come through all proxies; then, and with hops = 0, it is the address of the connection itself.
 */
export function callerNetwork(req: Pick<IncomingMessage, "headers" | "socket">, hops: number, header = ""): { network: string; short: boolean } {
  const own = networkOf(req.socket.remoteAddress ?? "") ?? "unknown";
  if (header) {
    const named = networkOf(String(req.headers[header.toLowerCase()] ?? ""));
    return named ? { network: named, short: false } : { network: own, short: true };
  }
  if (hops < 1) return { network: own, short: false };
  const list = String(req.headers["x-forwarded-for"] ?? "").split(",");
  const seen = list.length >= hops ? networkOf(list[list.length - hops]) : null;
  return seen ? { network: seen, short: false } : { network: own, short: true };
}
