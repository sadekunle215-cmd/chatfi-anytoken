// CoinGecko onchain data for Solana tokens: price in USD and pool liquidity.
// Needs COINGECKO_API_KEY. Defaults to the paid/hackathon (pro) host. For a free Demo key set
// COINGECKO_API_BASE=https://api.coingecko.com/api/v3 and COINGECKO_KEY_HEADER=x-cg-demo-api-key
export type TokenMarket = {
  mint: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  priceUsd: number;
  liquidityUsd: number;
};

const BASE = () => process.env.COINGECKO_API_BASE || "https://pro-api.coingecko.com/api/v3";
const HEADER = () => process.env.COINGECKO_KEY_HEADER || "x-cg-pro-api-key";

// Fiat value of 1 USDC (for example NGN), from CoinGecko's simple price endpoint.
export async function getFiatPerUsdc(currency = "ngn"): Promise<number> {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) throw new Error("COINGECKO_API_KEY is not set");
  const c = currency.toLowerCase();
  const res = await fetch(`${BASE()}/simple/price?ids=usd-coin&vs_currencies=${encodeURIComponent(c)}`, {
    headers: { [HEADER()]: key, accept: "application/json" },
    cache: "no-store",
  });
  if (!res.ok) throw new Error("CoinGecko " + res.status);
  const json: any = await res.json();
  const rate = Number(json?.["usd-coin"]?.[c]);
  if (!isFinite(rate) || rate <= 0) throw new Error(`CoinGecko has no ${c.toUpperCase()} rate for USDC`);
  return rate;
}

export async function getTokenMarkets(mints: string[]): Promise<Record<string, TokenMarket>> {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) throw new Error("COINGECKO_API_KEY is not set");
  const out: Record<string, TokenMarket> = {};
  for (let i = 0; i < mints.length; i += 30) {
    const chunk = mints.slice(i, i + 30);
    const res = await fetch(`${BASE()}/onchain/networks/solana/tokens/multi/${chunk.join(",")}`, {
      headers: { [HEADER()]: key, accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) throw new Error("CoinGecko " + res.status);
    const json: any = await res.json();
    for (const d of json?.data || []) {
      const a = d?.attributes || {};
      const price = Number(a.price_usd);
      if (!a.address || !isFinite(price) || price <= 0) continue;
      out[a.address] = {
        mint: a.address,
        symbol: String(a.symbol || "?"),
        name: String(a.name || a.symbol || "Token"),
        imageUrl: a.image_url && /^https:/.test(a.image_url) ? a.image_url : null,
        priceUsd: price,
        liquidityUsd: Number(a.total_reserve_in_usd) || 0,
      };
    }
  }
  return out;
}
