import "server-only";
import { createHash } from "node:crypto";
import { SELLER_URL, escrowLive, teamServiceId } from "@/config/contracts";
import { rpc, rpcBatch } from "@/lib/feeds/rpc";
import { readCounts, readKeys, readServices, type Counts, type KeyView, type ServiceView } from "@/lib/escrow";
import { publicError } from "@/lib/server/public-error";
import { readCappedResponse } from "@/lib/server/capped";

/*
 * Cached reads of the escrow for pages and /api routes: counts, services (newest 60 plus the team's) and their keys, or one service
 * by number. Registering costs next to nothing, so a list of the newest can be flooded; every page also works by number.
 */

export type KeyPublic = Omit<KeyView, "modulus"> & { fingerprint: string };
const publicKey = ({ modulus, ...k }: KeyView): KeyPublic => ({ ...k, fingerprint: createHash("sha256").update(Buffer.from(modulus.slice(2), "hex")).digest("hex") });
/** Newest services shown in lists. */
export const LISTED = 60;
export type EscrowState = {
  deployed: boolean;
  readAt: number;
  chainTime: number | null;
  counts: Counts | null;
  services: ServiceView[];
  keys: KeyPublic[];
  error?: string;
};

const TTL = 10_000;
let hit: { at: number; value: Promise<EscrowState> } | null = null;

async function load(): Promise<EscrowState> {
  const empty: EscrowState = { deployed: false, readAt: Math.floor(Date.now() / 1000), chainTime: null, counts: null, services: [], keys: [] };
  if (!escrowLive()) return empty;
  try {
    const [counts, block] = await Promise.all([readCounts(rpcBatch), rpc<{ timestamp: string }>("eth_getBlockByNumber", ["latest", false])]);
    if (!counts) throw new Error("counts not answered");
    const ids: number[] = [];
    for (let id = counts.services; id > 0 && ids.length < LISTED; id--) ids.push(id);
    const own = teamServiceId();
    if (own > 0 && own <= counts.services && !ids.includes(own)) ids.push(own);
    const services = await readServices(rpcBatch, ids);
    // Two steps back through the key history of each service is enough for the board; the rest is read on request.
    const first = [...new Set(services.flatMap((s) => [s.currentKey, s.nextKey]).filter(Boolean))];
    const keys = await readKeys(rpcBatch, first);
    const older = [...new Set(keys.map((k) => k.previousKey).filter((k) => k && !first.includes(k)))];
    if (older.length) keys.push(...(await readKeys(rpcBatch, older)));
    return {
      ...empty,
      deployed: true,
      chainTime: Number(BigInt(block.timestamp)),
      counts,
      services,
      keys: keys.map(publicKey),
    };
  } catch (e) {
    return { ...empty, deployed: true, error: publicError("escrow", e) };
  }
}

export function getState(): Promise<EscrowState> {
  if (!hit || Date.now() - hit.at > TTL) {
    const value = load();
    const mine = { at: Date.now(), value };
    hit = mine;
    // A failed read is not kept.
    void value.then((v) => {
      if (v.error && hit === mine) hit = null;
    });
  }
  return hit.value;
}

export type OneService = { deployed: boolean; readAt: number; service: ServiceView | null; keys: KeyPublic[]; error?: string };
const KEPT = 200;
const HISTORY = 10;
const one = new Map<number, { at: number; value: Promise<OneService> }>();

async function loadService(id: number): Promise<OneService> {
  const empty: OneService = { deployed: false, readAt: Math.floor(Date.now() / 1000), service: null, keys: [] };
  if (!escrowLive()) return empty;
  try {
    const counts = await readCounts(rpcBatch);
    if (!counts) throw new Error("counts not answered");
    if (id > counts.services) return { ...empty, deployed: true };
    const [service] = await readServices(rpcBatch, [id]);
    if (!service) throw new Error("service not answered");
    const keys = await readKeys(rpcBatch, [...new Set([service.currentKey, service.nextKey])].filter(Boolean));
    for (let back = 0; back < HISTORY; back++) {
      const older = keys.map((k) => k.previousKey).find((k) => k && !keys.some((x) => x.id === k));
      if (!older) break;
      const [k] = await readKeys(rpcBatch, [older]);
      if (!k) throw new Error("key not answered");
      keys.push(k);
    }
    return { ...empty, deployed: true, service, keys: keys.map(publicKey) };
  } catch (e) {
    return { ...empty, deployed: true, error: publicError("service", e) };
  }
}

export function getService(id: number): Promise<OneService> {
  const old = one.get(id);
  if (old && Date.now() - old.at <= TTL) return old.value;
  const mine = { at: Date.now(), value: loadService(id) };
  one.delete(id);
  one.set(id, mine);
  if (one.size > KEPT) one.delete(one.keys().next().value!);
  void mine.value.then((v) => {
    if (v.error && one.get(id) === mine) one.delete(id);
  });
  return mine.value;
}

export type SellerState = { configured: boolean; reachable: boolean; selling: boolean; reasons: string[]; activeKey: number | null; passSeconds: number | null };
let seller: { at: number; value: Promise<SellerState> } | null = null;

/** The team's seller server, asked by this server so that a buyer's browser does not contact it while buying. */
export function getSeller(): Promise<SellerState> {
  const off: SellerState = { configured: false, reachable: false, selling: false, reasons: ["The team's seller server is not configured."], activeKey: null, passSeconds: null };
  if (!SELLER_URL || !escrowLive() || !teamServiceId()) return Promise.resolve(off);
  if (!seller || Date.now() - seller.at > TTL) {
    seller = {
      at: Date.now(),
      value: (async () => {
        try {
          const res = await fetch(`${SELLER_URL}/health`, { signal: AbortSignal.timeout(6_000), cache: "no-store", redirect: "error" });
          const text = res.ok ? await readCappedResponse(res, 20_000) : null;
          if (!text) throw new Error(`health ${res.status}`);
          const j = JSON.parse(text) as { serviceId?: number; selling?: boolean; reasons?: string[]; activeKey?: number; passSeconds?: number };
          const right = j.serviceId === teamServiceId();
          return {
            configured: true,
            reachable: true,
            selling: j.selling === true && right,
            reasons: right ? (Array.isArray(j.reasons) ? j.reasons.slice(0, 5).map((r) => String(r).slice(0, 160)) : []) : ["The seller server answers for another service."],
            activeKey: Number.isInteger(j.activeKey) ? (j.activeKey as number) : null,
            passSeconds: Number.isInteger(j.passSeconds) ? (j.passSeconds as number) : null,
          };
        } catch {
          return { ...off, configured: true, reasons: ["The team's seller server does not answer right now."] };
        }
      })(),
    };
  }
  return seller.value;
}
