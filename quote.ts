import { getTokenMarkets, getTokenSignals, type TokenSignals } from "./coingecko";
import { quoteExactOut, USDC_MINT } from "./jupiter";
import { getHoldings, getMintSafety, WSOL_MINT } from "./solana";

// Tokens whose freeze authority is expected (stablecoins) or that are native/wrapped.
const TRUSTED = new Set<string>([WSOL_MINT, "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"]);

export type TokenOption = {
  mint: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  balance: number;
  payAmountBase: string; // token amount (base units) the buyer will pay, from Jupiter ExactOut
  payAmount: number; // same, in whole tokens
  payNgn: number; // what that token amount is worth in naira, priced by CoinGecko
  priceImpactPct: number;
  liquidityUsd: number;
  warnings: string[];
  signals: TokenSignals | null; // CoinGecko pool age, holder share and last-hour trades (null if unavailable)
};

export type QuoteResult = { tokens: TokenOption[]; skipped: { symbol: string; reason: string }[]; debug?: { holdings: number; priced: number; enough: number } };

// usdcOutBase: the exact USDC (6 decimals) that must reach the merchant + fee wallet.
export async function buildQuote(p: {
  rpcUrl: string;
  owner: string;
  usdcOutBase: string;
  ngnPerUsdc: number;
  maxTokens?: number;
}): Promise<QuoteResult> {
  const minLiquidity = Number(process.env.ANYTOKEN_MIN_LIQUIDITY_USD) || 20000;
  const ageEnv = process.env.ANYTOKEN_MIN_POOL_AGE_DAYS;
  const minPoolAgeDays = ageEnv !== undefined && ageEnv !== "" && isFinite(Number(ageEnv)) ? Number(ageEnv) : 1;
  const needUsd = Number(p.usdcOutBase) / 1e6;
  const holdings = (await getHoldings(p.rpcUrl, p.owner)).filter((h) => h.mint !== USDC_MINT).slice(0, 60);
  if (!holdings.length) return { tokens: [], skipped: [], debug: { holdings: 0, priced: 0, enough: 0 } };

  const markets = await getTokenMarkets(holdings.map((h) => h.mint));
  const skipped: QuoteResult["skipped"] = [];
  const dbg = { holdings: holdings.length, priced: Object.keys(markets).length, enough: holdings.filter((h) => markets[h.mint] && h.ui * markets[h.mint].priceUsd >= needUsd * 1.03).length };
  const candidates = holdings
    .map((h) => ({ h, m: markets[h.mint] }))
    .filter((x) => !!x.m)
    .map((x) => ({ ...x, valueUsd: x.h.ui * x.m.priceUsd }))
    .filter((x) => {
      if (x.valueUsd < needUsd * 1.03) return false; // not enough to cover the order (plus slippage room)
      if (x.m.liquidityUsd < minLiquidity && !TRUSTED.has(x.h.mint)) {
        skipped.push({ symbol: x.m.symbol, reason: "Not enough liquidity" });
        return false;
      }
      return true;
    })
    .sort((a, b) => b.valueUsd - a.valueUsd)
    .slice(0, p.maxTokens ?? 6);

  const options = await Promise.all(
    candidates.map(async ({ h, m }): Promise<TokenOption | null> => {
      const [safety, q, sig] = await Promise.all([
        TRUSTED.has(h.mint) ? Promise.resolve({ mintAuthority: false, freezeAuthority: false }) : getMintSafety(p.rpcUrl, h.mint),
        quoteExactOut({ inputMint: h.mint, outAmount: p.usdcOutBase }),
        TRUSTED.has(h.mint) ? Promise.resolve(null) : getTokenSignals(h.mint),
      ]);
      if (safety && safety.freezeAuthority && !TRUSTED.has(h.mint)) {
        skipped.push({ symbol: m.symbol, reason: "Issuer can freeze this token" });
        return null;
      }
      if (sig && sig.honeypot) {
        skipped.push({ symbol: m.symbol, reason: "CoinGecko flags this token as a honeypot" });
        return null;
      }
      if (sig && sig.ageDays !== null && sig.ageDays < minPoolAgeDays) {
        skipped.push({ symbol: m.symbol, reason: "Pool is under " + minPoolAgeDays + (minPoolAgeDays === 1 ? " day" : " days") + " old" });
        return null;
      }
      if (!q) {
        skipped.push({ symbol: m.symbol, reason: "No swap route" });
        return null;
      }
      if (BigInt(q.inAmount) > h.amountBase) return null; // balance can't cover it after the exact quote
      const payAmount = Number(q.inAmount) / Math.pow(10, h.decimals);
      const warnings: string[] = [];
      if (q.priceImpactPct > 3) warnings.push("Thin market: you lose about " + q.priceImpactPct.toFixed(1) + "% swapping this token");
      if (safety && safety.mintAuthority && !TRUSTED.has(h.mint)) warnings.push("More of this token can still be created by its issuer");
      if (sig) {
        if (sig.ageDays !== null && sig.ageDays < 7) warnings.push("New token: only trading for " + (sig.ageDays < 1 ? "under a day" : Math.floor(sig.ageDays) + " days"));
        if (sig.gtScore !== null && sig.gtScore < 50) warnings.push("Low CoinGecko GT score (" + Math.round(sig.gtScore) + " out of 100)");
        if (sig.top10Pct !== null && sig.top10Pct > 70) warnings.push("A few wallets hold " + Math.round(sig.top10Pct) + "% of this token");
        if (sig.buys1h + sig.sells1h >= 10 && sig.sells1h > sig.buys1h * 3) warnings.push("Heavy selling in the last hour (" + sig.sells1h + " sells, " + sig.buys1h + " buys)");
      }
      return {
        mint: h.mint,
        symbol: m.symbol,
        name: m.name,
        imageUrl: m.imageUrl,
        balance: h.ui,
        payAmountBase: q.inAmount,
        payAmount,
        payNgn: Math.round(payAmount * m.priceUsd * p.ngnPerUsdc),
        priceImpactPct: Math.round(q.priceImpactPct * 100) / 100,
        liquidityUsd: Math.round(m.liquidityUsd),
        warnings,
        signals: sig,
      };
    })
  );
  const tokens = options.filter((o): o is TokenOption => !!o).sort((a, b) => a.priceImpactPct - b.priceImpactPct);
  return { tokens, skipped, debug: dbg };
}
