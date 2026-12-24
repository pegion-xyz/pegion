import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { callerNetwork } from "./address.ts";
import { creditId, decodeCredit, verifyCredit, type Hex } from "./protocol.ts";
import type { SignerKey } from "./keys.ts";
import type { SpentStore } from "./spent.ts";

/*
 * GET  /health           what the server can do right now
 * POST /redeem           {"credit": "pegion1_…", "passHash": "<64 hex>"} → a pass for `passSeconds`
 * GET  <resource path>   the paid resource, with "Authorization: Bearer <pass>"
 *
 * The server never asks for a wallet and writes no request log. It does see the caller's IP address, like any server; it keeps the
 * address in memory for about a minute to count requests, and never writes it anywhere.
 */

export type KitConfig = {
  chainId: number;
  escrow: Hex;
  serviceId: number;
  /** How long one credit opens the resource. */
  passSeconds: number;
  resourcePath: string;
  resource: () => Promise<unknown>;
  /** Contract key id → key; only these are honoured. Null while the contract has not been read yet. */
  keys: () => Map<number, SignerKey> | null;
  health: () => Record<string, unknown>;
  /** Trusted proxies in front of this server (see address.ts). */
  proxyHops?: number;
  /** Header that holds the caller's address, instead of counting X-Forwarded-For entries. */
  clientIpHeader?: string;
  log?: (line: string) => void;
  perMinute?: number;
};

const MAX_BODY = 2_000;
const WINDOW_MS = 60_000;

/**
 * When a pass that starts now ends: at least `passSeconds` from now, rounded up to a full hour (or to the pass length if that is
 * shorter). The end is stored, and an exact one would give away the millisecond the credit was used.
 */
export const passEnd = (now: number, passSeconds: number) => {
  const step = Math.min(3600, passSeconds) * 1000;
  return Math.ceil((now + passSeconds * 1000) / step) * step;
};

const sha256 = async (b: Uint8Array) => new Uint8Array(await crypto.subtle.digest("SHA-256", b.slice().buffer));

async function readBody(req: IncomingMessage): Promise<string | null> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) return null;
    parts.push(c as Buffer);
  }
  return Buffer.concat(parts).toString("utf8");
}

export function createKitServer(cfg: KitConfig, spent: SpentStore, clock: () => number = Date.now): Server {
  const hits = new Map<string, number>();
  const hops = cfg.proxyHops ?? 0;
  let windowStart = 0;
  let warned = false;
  const limited = (req: IncomingMessage) => {
    const now = clock();
    if (now - windowStart >= WINDOW_MS) {
      hits.clear();
      windowStart = now;
    }
    const { network: key, short } = callerNetwork(req, hops, cfg.clientIpHeader);
    if (!warned && (short ? req.url !== "/health" : hops === 0 && req.headers["x-forwarded-for"] !== undefined)) {
      warned = true;
      cfg.log?.(short && cfg.clientIpHeader ? `warning: a request came without a usable ${cfg.clientIpHeader} header, so callers share one limit. Check PEGION_CLIENT_IP_HEADER.` : short ? `warning: a request came with fewer than ${hops} X-Forwarded-For entries, so callers share one limit. Check PEGION_PROXY_HOPS.` : "warning: requests come through a proxy but PEGION_PROXY_HOPS is 0, so all callers share one limit.");
    }
    const n = (hits.get(key) ?? 0) + 1;
    if (hits.size < 50_000 || hits.has(key)) hits.set(key, n);
    return n > (cfg.perMinute ?? 60);
  };

  const send = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "authorization, content-type",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-max-age": "600",
    });
    res.end(status === 204 ? undefined : JSON.stringify(body));
  };

  async function redeem(req: IncomingMessage, res: ServerResponse) {
    const text = await readBody(req);
    if (text === null) return send(res, 413, { error: "too_large" });
    let body: { credit?: unknown; passHash?: unknown };
    try {
      body = JSON.parse(text) as typeof body;
    } catch {
      return send(res, 400, { error: "bad_json" });
    }
    if (!body || typeof body.credit !== "string" || typeof body.passHash !== "string" || !/^[0-9a-f]{64}$/.test(body.passHash)) return send(res, 400, { error: "bad_request" });
    const credit = decodeCredit(body.credit);
    if (!credit) return send(res, 400, { error: "not_a_credit" });
    if (credit.chainId !== cfg.chainId || credit.escrow.toLowerCase() !== cfg.escrow.toLowerCase() || credit.serviceId !== cfg.serviceId) return send(res, 403, { error: "other_service" });
    const keys = cfg.keys();
    if (!keys) return send(res, 503, { error: "starting" });
    const key = keys.get(credit.keyId);
    if (!key) return send(res, 403, { error: "unknown_key" });
    if (!(await verifyCredit(credit, key.n))) return send(res, 403, { error: "bad_signature" });
    let out;
    try {
      out = spent.redeem(await creditId(credit), credit.keyId, Uint8Array.from(Buffer.from(body.passHash, "hex")), passEnd(clock(), cfg.passSeconds));
    } catch {
      return send(res, 503, { error: "try_again" }); // nothing was accepted, or the same request can be repeated
    }
    if (out.status === "spent") return send(res, 409, { error: "already_used" });
    return send(res, 200, { ok: true, repeated: out.status === "repeated", expiresAt: out.expiresAt, resource: cfg.resourcePath });
  }

  async function resource(req: IncomingMessage, res: ServerResponse) {
    const m = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization ?? "");
    if (!m) return send(res, 401, { error: "pass_needed" });
    const ends = spent.passEnds(await sha256(Uint8Array.from(Buffer.from(m[1], "hex"))));
    if (ends === null) return send(res, 401, { error: "unknown_pass" });
    if (clock() >= ends) return send(res, 401, { error: "pass_ended" });
    try {
      return send(res, 200, { expiresAt: ends, data: await cfg.resource() });
    } catch {
      return send(res, 502, { error: "resource_unavailable" });
    }
  }

  const server = createServer((req, res) => {
    void (async () => {
      if (req.method === "OPTIONS") return send(res, 204, null);
      if (limited(req)) return send(res, 429, { error: "slow_down" });
      const path = (req.url ?? "/").split("?")[0];
      if (req.method === "GET" && path === "/health") return send(res, 200, cfg.health());
      if (req.method === "POST" && path === "/redeem") return redeem(req, res);
      if (req.method === "GET" && path === cfg.resourcePath) return resource(req, res);
      return send(res, 404, { error: "not_found" });
    })().catch(() => {
      if (!res.headersSent) send(res, 500, { error: "failed" });
    });
  });
  const forget = setInterval(() => clock() - windowStart >= WINDOW_MS && hits.clear(), WINDOW_MS); // addresses do not wait for the next caller
  forget.unref();
  server.on("close", () => clearInterval(forget));
  server.requestTimeout = 10_000;
  server.headersTimeout = 5_000;
  server.maxHeadersCount = 50;
  return server;
}
