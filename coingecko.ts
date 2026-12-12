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

// Trading signals for one token from CoinGecko onchain data: how old its pools are, how concentrated
// its holders are and how the last hour of trades looks. Never throws: returns null when CoinGecko
// does not answer, so a data hiccup never blocks a payment.
export type TokenSignals = { ageDays: number | null; top10Pct: number | null; buys1h: number; sells1h: number; gtScore: number | null; honeypot: boolean };

const signalCache = new Map<string, { at: number; v: TokenSignals | null }>();

async function cgGet(path: string): Promise<any> {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) throw new Error("COINGECKO_API_KEY is not set");
  const res = await fetch(BASE() + path, {
    headers: { [HEADER()]: key, accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw new Error("CoinGecko " + res.status);
  return res.json();
}

export async function getTokenSignals(mint: string): Promise<TokenSignals | null> {
  const hit = signalCache.get(mint);
  if (hit && Date.now() - hit.at < 30_000) return hit.v;
  let v: TokenSignals | null = null;
  try {
    const [info, pools] = await Promise.all([
      cgGet(`/onchain/networks/solana/tokens/${mint}/info`).catch(() => null),
      cgGet(`/onchain/networks/solana/tokens/${mint}/pools?page=1`).catch(() => null),
    ]);
    if (info || pools) {
      const attrs: any[] = (pools?.data || []).map((p: any) => p?.attributes || {});
      const created = attrs.map((a) => Date.parse(a.pool_created_at)).filter((t) => isFinite(t));
      const top10 = Number(info?.data?.attributes?.holders?.distribution_percentage?.top_10);
      const gtRaw = info?.data?.attributes?.gt_score;
      const gt = gtRaw === null || gtRaw === undefined ? NaN : Number(gtRaw);
      const hp = typeof info?.data?.attributes?.is_honeypot === "string" ? info.data.attributes.is_honeypot.toLowerCase() : info?.data?.attributes?.is_honeypot;
      v = {
        ageDays: created.length ? (Date.now() - Math.min(...created)) / 86400000 : null,
        top10Pct: isFinite(top10) ? top10 : null,
        gtScore: isFinite(gt) ? gt : null,
        honeypot: hp === true || hp === "yes" || hp === "true", // CoinGecko answers "unknown" for most tokens: only an explicit yes counts
        buys1h: attrs.reduce((n, a) => n + (Number(a?.transactions?.h1?.buys) || 0), 0),
        sells1h: attrs.reduce((n, a) => n + (Number(a?.transactions?.h1?.sells) || 0), 0),
      };
    }
  } catch {
    v = null;
  }
  signalCache.set(mint, { at: Date.now(), v });
  return v;
}
