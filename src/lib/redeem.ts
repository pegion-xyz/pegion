import { SELLER_URL } from "@/config/contracts";
import { alone, claimCredit, isOpen, settleCredit } from "@/lib/vault";
import { toHex, type Hex } from "@kit/protocol";

/* Talking to the seller server from the browser. Only the credit and a random pass travel; no wallet, no order. */

export type StockRow = { symbol: string; token: string; priceUsd: number; priceUpdatedAt: number; priceAgeSeconds: number; supply: number; feed: string };
export type StockData = { block: number; blockTime: number; source: string; note: string; tokens: StockRow[] };

const WORDS: Record<string, string> = {
  already_used: "This credit was already used. The service accepts each credit once.",
  bad_signature: "The service says the signature is not valid.",
  unknown_key: "The service no longer accepts credits of this key.",
  other_service: "This credit belongs to another service.",
  not_a_credit: "The service could not read this credit.",
  slow_down: "Too many requests. Wait a minute and try again.",
  try_again: "The service could not write the credit down. Try again; the credit is not lost.",
  pass_ended: "The 24 hours are over.",
  unknown_pass: "The service does not know this pass.",
  starting: "The service is starting and has not read its keys yet. Try again in a minute; the credit is not lost.",
  resource_unavailable: "The service could not read its data right now. Your pass stays valid.",
};
export class ServiceError extends Error {
  constructor(readonly code: string) {
    super(WORDS[code] ?? "The service did not accept the request.");
  }
}

export const newPass = () => toHex(crypto.getRandomValues(new Uint8Array(32))).slice(2);
const hash = async (pass: string) => toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(pass.match(/../g)!.map((x) => parseInt(x, 16)))))).slice(2);

async function ask(path: string, init: RequestInit): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(`${SELLER_URL}${path}`, { ...init, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new Error("The service did not answer. Try again; repeating the same credit from this browser is allowed.");
  }
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new ServiceError(String(j.error ?? res.status));
  return j;
}

export const redeemCredit = async (token: string, pass: string) => Number((await ask("/redeem", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ credit: token, passHash: await hash(pass) }) })).expiresAt);
export const openStocks = async (pass: string) => (await ask("/v1/stocks", { headers: { authorization: `Bearer ${pass}` } })).data as StockData;

/**
 * Uses a credit from the vault and returns the pass that opens the service. The pass is stored before the request, so a lost answer
 * can be asked for again; tabs that use the same credit at once send the same pass, and nobody's open pass is thrown away.
 */
export const spendCredit = (id: Hex) =>
  alone(id, async () => {
    const c = await claimCredit(id, newPass());
    if (!c) throw new Error("This credit is no longer in this browser.");
    if (c.state === "used") {
      if (isOpen(c)) return c.pass!;
      throw new ServiceError("already_used");
    }
    try {
      const expiresAt = await redeemCredit(c.token, c.pass!);
      await settleCredit(id, c.pass!, expiresAt);
      return c.pass!;
    } catch (e) {
      if (e instanceof ServiceError && e.code === "already_used") await settleCredit(id, c.pass!, null);
      throw e;
    }
  });
