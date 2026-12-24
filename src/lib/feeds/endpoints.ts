/*
 * Read endpoints for Robinhood Chain: the configured RPC (ROBINHOOD_RPC_URL / NEXT_PUBLIC_ROBINHOOD_RPC_URL) first, then the
 * public ones. A local anvil URL is used alone, never mixed with mainnet answers.
 */
const PUBLIC = ["https://rpc.mainnet.chain.robinhood.com", "https://robinhood.drpc.org", "https://robinhood-rpc.publicnode.com"];

export const isLocal = (url: string) => /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/.test(url);

export function endpoints(): string[] {
  const own = process.env.ROBINHOOD_RPC_URL || process.env.NEXT_PUBLIC_ROBINHOOD_RPC_URL;
  if (own && isLocal(own)) return [own];
  return [...new Set([...(own ? [own] : []), ...PUBLIC])];
}
