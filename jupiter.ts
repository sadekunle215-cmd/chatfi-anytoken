// Jupiter swap quotes. ExactOut: "I need exactly N USDC out, how much of token X goes in?"
// JUPITER_API_BASE can be changed if Jupiter moves its endpoint; JUPITER_API_KEY is optional.
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export type JupQuote = {
  inputMint: string;
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string;
  priceImpactPct: number;
  routeLabels: string[];
  raw: any;
};

const BASE = () => process.env.JUPITER_API_BASE || "https://lite-api.jup.ag/swap/v1";
const headers = (): Record<string, string> => {
  const h: Record<string, string> = { accept: "application/json" };
  if (process.env.JUPITER_API_KEY) h["x-api-key"] = process.env.JUPITER_API_KEY;
  return h;
};

export async function quoteExactOut(p: { inputMint: string; outAmount: string; slippageBps?: number; maxAccounts?: number }): Promise<JupQuote | null> {
  const u = new URL(BASE() + "/quote");
  u.searchParams.set("inputMint", p.inputMint);
  u.searchParams.set("outputMint", USDC_MINT);
  u.searchParams.set("amount", p.outAmount);
  u.searchParams.set("swapMode", "ExactOut");
  u.searchParams.set("slippageBps", String(p.slippageBps ?? 100));
  u.searchParams.set("maxAccounts", String(p.maxAccounts ?? 40)); // leave room in the transaction for the merchant + fee transfers
  const res = await fetch(u.toString(), { headers: headers(), cache: "no-store" });
  if (!res.ok) return null;
  const q: any = await res.json();
  if (!q || !q.inAmount || q.error) return null;
  return {
    inputMint: p.inputMint,
    inAmount: String(q.inAmount),
    outAmount: String(q.outAmount),
    otherAmountThreshold: String(q.otherAmountThreshold),
    priceImpactPct: Math.abs(Number(q.priceImpactPct) || 0) * 100,
    routeLabels: Array.isArray(q.routePlan) ? q.routePlan.map((r: any) => r?.swapInfo?.label).filter(Boolean) : [],
    raw: q,
  };
}
