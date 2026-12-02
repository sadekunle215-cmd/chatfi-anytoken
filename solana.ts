// Minimal Solana JSON-RPC helpers (no extra dependencies): the buyer's tokens and a mint safety check.
export const WSOL_MINT = "So11111111111111111111111111111111111111112";
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

async function rpc(url: string, method: string, params: any[]): Promise<any> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    cache: "no-store",
  });
  const j: any = await res.json();
  if (j.error) throw new Error(j.error.message || "rpc error");
  return j.result;
}

export type Holding = { mint: string; amountBase: bigint; decimals: number; ui: number };

export async function getHoldings(rpcUrl: string, owner: string): Promise<Holding[]> {
  const [bal, accs] = await Promise.all([
    rpc(rpcUrl, "getBalance", [owner, { commitment: "confirmed" }]),
    rpc(rpcUrl, "getTokenAccountsByOwner", [owner, { programId: TOKEN_PROGRAM }, { encoding: "jsonParsed", commitment: "confirmed" }]),
  ]);
  const byMint = new Map<string, Holding>();
  for (const a of accs?.value || []) {
    const t = a?.account?.data?.parsed?.info?.tokenAmount;
    const mint = a?.account?.data?.parsed?.info?.mint;
    if (!t || !mint || t.amount === "0") continue;
    const prev = byMint.get(mint);
    const amountBase = BigInt(t.amount) + (prev ? prev.amountBase : BigInt(0));
    byMint.set(mint, { mint, amountBase, decimals: t.decimals, ui: Number(amountBase) / Math.pow(10, t.decimals) });
  }
  // native SOL, keeping a little back for network fees and account rent
  const reserve = BigInt(10_000_000);
  const lamports = BigInt(bal?.value || 0);
  if (lamports > reserve) {
    const spendable = lamports - reserve;
    byMint.set(WSOL_MINT, { mint: WSOL_MINT, amountBase: spendable, decimals: 9, ui: Number(spendable) / 1e9 });
  }
  return Array.from(byMint.values());
}

export type MintSafety = { mintAuthority: boolean; freezeAuthority: boolean };

export async function getMintSafety(rpcUrl: string, mint: string): Promise<MintSafety | null> {
  try {
    const r = await rpc(rpcUrl, "getAccountInfo", [mint, { encoding: "jsonParsed", commitment: "confirmed" }]);
    const info = r?.value?.data?.parsed?.info;
    if (!info) return null;
    return { mintAuthority: !!info.mintAuthority, freezeAuthority: !!info.freezeAuthority };
  } catch {
    return null;
  }
}
