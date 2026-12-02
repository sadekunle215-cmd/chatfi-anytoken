import { getTokenMarkets } from "./coingecko";

// Well-known Solana tokens shown as logos in the picker header. Add more mints (comma-separated) with
// ANYTOKEN_FEATURED_EXTRA, for example the Meteora (MET) mint once you have it.
const BASE_MINTS = [
  "So11111111111111111111111111111111111111112", // SOL
  "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", // JUP
  "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", // BONK
];

export type Featured = { mint: string; symbol: string; imageUrl: string | null };
let cache: { at: number; data: Featured[] } | null = null;

export async function getFeatured(): Promise<Featured[]> {
  if (cache && Date.now() - cache.at < 10 * 60 * 1000) return cache.data;
  try {
    const extra = (process.env.ANYTOKEN_FEATURED_EXTRA || "").split(",").map((s) => s.trim()).filter(Boolean);
    const mints = [...BASE_MINTS, ...extra];
    const m = await getTokenMarkets(mints);
    const data = mints.map((mint) => m[mint]).filter(Boolean).map((t) => ({ mint: t.mint, symbol: t.symbol, imageUrl: t.imageUrl }));
    if (data.length) cache = { at: Date.now(), data };
    return data;
  } catch {
    return cache ? cache.data : [];
  }
}

const STABLES: Record<string, string> = {
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
};
const gh = (mint: string) => "https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/" + mint + "/logo.png";
let stableCache: { at: number; data: Record<string, string> } | null = null;

// Logo URLs for the stablecoins; CoinGecko's image when available, a public token-list image otherwise.
export async function getStableLogos(): Promise<Record<string, string>> {
  if (stableCache && Date.now() - stableCache.at < 10 * 60 * 1000) return stableCache.data;
  const out: Record<string, string> = { USDC: gh(STABLES.USDC), USDT: gh(STABLES.USDT) };
  try {
    const m = await getTokenMarkets(Object.values(STABLES));
    for (const [sym, mint] of Object.entries(STABLES)) if (m[mint]?.imageUrl) out[sym] = m[mint].imageUrl as string;
  } catch {}
  stableCache = { at: Date.now(), data: out };
  return out;
}
