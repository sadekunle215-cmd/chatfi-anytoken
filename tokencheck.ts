// Token safety check: CoinGecko onchain data + the mint account from Solana RPC.
const BASE = () => process.env.COINGECKO_API_BASE || "https://pro-api.coingecko.com/api/v3";
const HEADER = () => process.env.COINGECKO_KEY_HEADER || "x-cg-pro-api-key";

async function cg(path: string): Promise<any> {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) throw new Error("COINGECKO_API_KEY is not set");
  const res = await fetch(BASE() + path, { headers: { [HEADER()]: key, accept: "application/json" }, next: { revalidate: 30 } });
  if (!res.ok) throw new Error("CoinGecko " + res.status);
  return res.json();
}

async function mintAuthorities(mint: string): Promise<{ mintRevoked: boolean; freezeRevoked: boolean } | null> {
  const rpc = process.env.HELIUS_RPC_URL;
  if (!rpc) return null;
  const res = await fetch(rpc, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [mint, { encoding: "jsonParsed" }] }),
    cache: "no-store",
  });
  const j: any = await res.json();
  const info = j?.result?.value?.data?.parsed?.info;
  if (!info) return null;
  return { mintRevoked: !info.mintAuthority, freezeRevoked: !info.freezeAuthority };
}

export type Level = "good" | "caution" | "risk" | "unknown";
export type Check = { id: string; label: string; value: string; meaning: string; level: Level };

const money = (n: number) => (n >= 1e9 ? "$" + (n / 1e9).toFixed(1) + "B" : n >= 1e6 ? "$" + (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? "$" + (n / 1e3).toFixed(1) + "K" : "$" + Math.round(n));

export async function tokenCheck(mint: string) {
  const [info, pools, auth] = await Promise.all([
    cg(`/onchain/networks/solana/tokens/${mint}/info`).catch(() => null),
    cg(`/onchain/networks/solana/tokens/${mint}/pools?page=1`).catch(() => null),
    mintAuthorities(mint).catch(() => null),
  ]);
  const ia = info?.data?.attributes || {};
  const list: any[] = pools?.data || [];
  const attrs = list.map((p) => p?.attributes || {});
  const top = [...attrs].sort((a, b) => Number(b.reserve_in_usd || 0) - Number(a.reserve_in_usd || 0))[0];
  const liquidity = attrs.reduce((s, a) => s + (Number(a.reserve_in_usd) || 0), 0);
  const created = attrs.map((a) => Date.parse(a.pool_created_at)).filter((t) => isFinite(t));
  const ageDays = created.length ? (Date.now() - Math.min(...created)) / 86400000 : null;
  const top10 = Number(ia?.holders?.distribution_percentage?.top_10);
  const buys = attrs.reduce((s, a) => s + (Number(a?.transactions?.h1?.buys) || 0), 0);
  const sells = attrs.reduce((s, a) => s + (Number(a?.transactions?.h1?.sells) || 0), 0);

  const checks: Check[] = [];
  checks.push(list.length === 0
    ? { id: "liquidity", label: "Liquidity", value: "None found", meaning: "No trading pool found. You may not be able to sell.", level: "risk" }
    : { id: "liquidity", label: "Liquidity", value: money(liquidity),
        meaning: liquidity < 10000 ? "Low. A big sale could move the price a lot." : liquidity < 100000 ? "Moderate. Large trades will still move the price." : "Healthy. Easy to sell.",
        level: liquidity < 10000 ? "risk" : liquidity < 100000 ? "caution" : "good" });
  checks.push(ageDays === null
    ? { id: "age", label: "Pool age", value: "Unknown", meaning: "Could not find when trading started.", level: "unknown" }
    : { id: "age", label: "Pool age", value: ageDays < 1 ? "Under a day" : Math.floor(ageDays) + " days",
        meaning: ageDays < 1 ? "Brand new. Almost no history." : ageDays < 7 ? "Very new. Little history to judge it by." : "Has been trading for a while.",
        level: ageDays < 1 ? "risk" : ageDays < 7 ? "caution" : "good" });
  checks.push(!auth
    ? { id: "mint", label: "Mint authority", value: "Unknown", meaning: "Could not read the token on-chain.", level: "unknown" }
    : { id: "mint", label: "Mint authority", value: auth.mintRevoked ? "Revoked" : "Not revoked",
        meaning: auth.mintRevoked ? "Nobody can make more tokens." : "The creator can still make more tokens.", level: auth.mintRevoked ? "good" : "risk" });
  checks.push(!auth
    ? { id: "freeze", label: "Freeze authority", value: "Unknown", meaning: "Could not read the token on-chain.", level: "unknown" }
    : { id: "freeze", label: "Freeze authority", value: auth.freezeRevoked ? "Revoked" : "Not revoked",
        meaning: auth.freezeRevoked ? "Nobody can freeze your tokens." : "The creator can freeze tokens in any wallet.", level: auth.freezeRevoked ? "good" : "risk" });
  checks.push(!isFinite(top10)
    ? { id: "holders", label: "Top 10 holders", value: "Unknown", meaning: "Holder data is not available.", level: "unknown" }
    : { id: "holders", label: "Top 10 holders", value: top10.toFixed(0) + "%",
        meaning: top10 > 60 ? "Very concentrated. A few wallets control most of it." : top10 > 30 ? "Concentrated. A few wallets hold a lot." : "Spread across many wallets.",
        level: top10 > 60 ? "risk" : top10 > 30 ? "caution" : "good" });
  checks.push(buys + sells === 0
    ? { id: "selling", label: "Recent selling", value: "No trades", meaning: "No trades in the last hour.", level: "unknown" }
    : { id: "selling", label: "Recent selling", value: sells + " sells, " + buys + " buys",
        meaning: sells > buys * 3 ? "Heavy selling in the last hour." : sells > buys * 1.5 ? "More sells than buys in the last hour." : "Buying and selling look balanced.",
        level: sells > buys * 3 ? "risk" : sells > buys * 1.5 ? "caution" : "good" });

  const risks = checks.filter((c) => c.level === "risk");
  const cautions = checks.filter((c) => c.level === "caution");
  const level = risks.length >= 2 ? "risk" : risks.length === 1 || cautions.length >= 2 ? "caution" : "good";
  const worst = [...risks, ...cautions].slice(0, 2).map((c) => c.meaning.replace(/\.$/, "")).join(". ");
  const verdict = {
    level,
    title: level === "risk" ? "Risky: be careful" : level === "caution" ? "Be careful" : "No major warnings",
    summary: level === "good" ? "Nothing alarming in these checks" + (worst ? ". Note: " + worst : "") + ". This is not a guarantee." : worst + ". Only buy what you can afford to lose.",
  };
  return {
    mint,
    name: String(ia.name || (top?.name ? String(top.name).split(" / ")[0] : "Token")),
    symbol: String(ia.symbol || "?"),
    imageUrl: ia.image_url && /^https:/.test(ia.image_url) ? ia.image_url : null,
    priceUsd: Number(top?.base_token_price_usd) || null,
    checks, verdict, source: "CoinGecko",
  };
}
