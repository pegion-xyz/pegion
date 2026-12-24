import { createPublicClient, http, parseAbi, type Hex } from "viem";

/*
 * The resource of the PEGION team: five official stock tokens on Robinhood Chain with their Chainlink price, the price's age and the token
 * supply, read from the chain when asked (15 s cache). Data, not advice. Replace this file with your own service.
 */
const ABI = parseAbi([
  "function latestRoundData() view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function totalSupply() view returns (uint256)",
]);

export const STOCKS: { symbol: string; token: Hex; feed: Hex }[] = [
  { symbol: "NVDA", token: "0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC", feed: "0x379EC4f7C378F34a1B47E4F3cbeBCbAC3E8E9F15" },
  { symbol: "META", token: "0xc0D6457C16Cc70d6790Dd43521C899C87ce02f35", feed: "0x7C38C00C30BEe9378381E7B6135d7283356D71b1" },
  { symbol: "CRCL", token: "0xdF0992E440dD0be65BD8439b609d6D4366bf1CB5", feed: "0x6652eDf64bA3731C4F2D3ce821A0Fb1f1f6b482a" },
  { symbol: "AMZN", token: "0x12f190a9F9d7D37a250758b26824B97CE941bF54", feed: "0xD5a1508ceD74c084eBf3cBe853e2C968fB2a651C" },
  { symbol: "SPCX", token: "0x4a0E65A3EcceC6dBe60AE065F2e7bb85Fae35eEa", feed: "0xB265810950ba6c5C0Ff821c9963014a56fD8Bffb" },
];

export function stockResource(rpc: string, clock: () => number = Date.now) {
  const client = createPublicClient({ transport: http(rpc, { retryCount: 2, timeout: 10_000 }) });
  let hit: { at: number; value: Promise<unknown> } | null = null;
  const load = async () => {
    const block = await client.getBlock();
    const rows = await Promise.all(
      STOCKS.map(async (s) => {
        const [round, feedDecimals, symbol, supply, decimals] = await Promise.all([
          client.readContract({ address: s.feed, abi: ABI, functionName: "latestRoundData" }),
          client.readContract({ address: s.feed, abi: ABI, functionName: "decimals" }),
          client.readContract({ address: s.token, abi: ABI, functionName: "symbol" }),
          client.readContract({ address: s.token, abi: ABI, functionName: "totalSupply" }),
          client.readContract({ address: s.token, abi: ABI, functionName: "decimals" }),
        ]);
        return { symbol, token: s.token, priceUsd: Number(round[1]) / 10 ** feedDecimals, priceUpdatedAt: Number(round[3]), priceAgeSeconds: Math.max(0, Number(block.timestamp) - Number(round[3])), supply: Number(supply) / 10 ** decimals, feed: s.feed };
      }),
    );
    return { chainId: 4663, block: Number(block.number), blockTime: Number(block.timestamp), source: "Chainlink feeds and token contracts on Robinhood Chain", note: "Data, not advice.", tokens: rows };
  };
  return () => {
    if (!hit || clock() - hit.at > 15_000) {
      const value = load();
      hit = { at: clock(), value };
      value.catch(() => (hit = null));
    }
    return hit.value;
  };
}
