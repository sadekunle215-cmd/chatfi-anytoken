// Read-only demo. Lists which tokens a wallet can pay an order with (priced by CoinGecko,
// quoted by Jupiter ExactOut). Nothing is signed or sent.
//
//   npm install
//   cp .env.example .env      (fill in COINGECKO_API_KEY and SOLANA_RPC_URL)
//   npm run quote -- <wallet address> [usdc amount, default 5]
//
// Optional: also build the unsigned pay transaction for one of the tokens:
//   MINT=<token mint> MERCHANT=<wallet> ADMIN=<fee wallet> npm run quote -- <wallet> 5
import { Keypair } from "@solana/web3.js";
// use a .env file if there is one, otherwise the variables already set in the shell
try { (process as any).loadEnvFile(); } catch {}
import { buildQuote } from "./quote";
import { getFiatPerUsdc } from "./coingecko";
import { buildSwapTransaction } from "./swap";

async function main() {
  const owner = process.argv[2];
  const usdc = Number(process.argv[3] || 5);
  if (!owner) throw new Error("Usage: npm run quote -- <wallet address> [usdc amount]");
  if (!process.env.COINGECKO_API_KEY) throw new Error("COINGECKO_API_KEY is not set (see .env.example)");
  const rpcUrl = process.env.SOLANA_RPC_URL;
  if (!rpcUrl) throw new Error("SOLANA_RPC_URL is not set (see .env.example)");

  const usdcOutBase = String(Math.round(usdc * 1e6));
  const ngnPerUsdc = await getFiatPerUsdc("ngn"); // live naira rate from CoinGecko, no fixed number
  const { tokens, skipped } = await buildQuote({ rpcUrl, owner, usdcOutBase, ngnPerUsdc });

  console.log(`\nOrder: ${usdc} USDC   Wallet: ${owner}`);
  console.log(`1 USDC = NGN ${ngnPerUsdc} (CoinGecko)\n`);
  if (!tokens.length) console.log("No token in this wallet can cover the order.");
  for (const t of tokens) {
    console.log(
      `${t.symbol.padEnd(8)} pay ${t.payAmount.toPrecision(6).padStart(12)}  ` +
      `(= NGN ${t.payNgn.toFixed(0)})  liquidity $${Math.round(t.liquidityUsd).toLocaleString()}  ` +
      `impact ${t.priceImpactPct.toFixed(2)}%` +
      (t.signals ? `  pool age ${t.signals.ageDays === null ? "?" : t.signals.ageDays.toFixed(0) + "d"}  top10 ${t.signals.top10Pct === null ? "?" : t.signals.top10Pct.toFixed(0) + "%"}` : "") +
      `${t.warnings.length ? "  WARN: " + t.warnings.join("; ") : ""}`
    );
  }
  for (const s of skipped) console.log(`hidden: ${s.symbol} (${s.reason})`);

  const { MINT, MERCHANT, ADMIN } = process.env;
  if (MINT && MERCHANT && ADMIN) {
    const tx = await buildSwapTransaction({
      rpcUrl, buyer: owner, inputMint: MINT, usdcTotalBase: usdcOutBase, feeBps: 100,
      merchantWallet: MERCHANT, adminWallet: ADMIN, reference: Keypair.generate().publicKey.toBase58(),
    });
    console.log(`\nUnsigned transaction built: pay ${tx.inAmount} (base units) -> ${tx.outAmount} USDC out, ` +
      `impact ${tx.priceImpactPct}%, ${tx.transaction.length} base64 chars. Not sent.`);
  }
}

main().catch((e) => { console.error("\nFAILED:", e?.message || e); process.exit(1); });
