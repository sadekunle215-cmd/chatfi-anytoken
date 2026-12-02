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
