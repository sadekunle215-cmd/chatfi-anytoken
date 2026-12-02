// Builds ONE transaction the buyer signs: swap their token into exactly the USDC the order needs
// (Jupiter ExactOut), then send USDC to the merchant and the ChatFi fee. Non-custodial: the funds
// go from the buyer's wallet straight to the merchant. If any step fails, nothing moves.
import {
  AddressLookupTableAccount,
  Connection,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { USDC_MINT, quoteExactOut } from "./jupiter";

const BASE = () => process.env.JUPITER_API_BASE || "https://lite-api.jup.ag/swap/v1";
const hdr = (): Record<string, string> => {
  const h: Record<string, string> = { "content-type": "application/json", accept: "application/json" };
  if (process.env.JUPITER_API_KEY) h["x-api-key"] = process.env.JUPITER_API_KEY;
  return h;
};

function toIx(i: any): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(i.programId),
    keys: (i.accounts || []).map((a: any) => ({ pubkey: new PublicKey(a.pubkey), isSigner: !!a.isSigner, isWritable: !!a.isWritable })),
    data: Buffer.from(i.data, "base64"),
  });
}

export type SwapTx = { transaction: string; inAmount: string; outAmount: string; priceImpactPct: number };

export async function buildSwapTransaction(p: {
  rpcUrl: string;
  buyer: string;
  inputMint: string;
  usdcTotalBase: string; // everything the order costs, in USDC base units (merchant + fee)
  feeBps: number;
  merchantWallet: string;
  adminWallet: string;
  reference: string; // Solana Pay reference key, attached to the merchant transfer
  slippageBps?: number;
}): Promise<SwapTx> {
  const total = BigInt(p.usdcTotalBase);
  const fee = (total * BigInt(p.feeBps)) / BigInt(10000);
  const net = total - fee;
  if (fee <= BigInt(0) || net <= BigInt(0)) throw new Error("Amount too small to split");

  const conn = new Connection(p.rpcUrl, "confirmed");
  const usdc = new PublicKey(USDC_MINT);
  const buyer = new PublicKey(p.buyer), merchant = new PublicKey(p.merchantWallet);
  const admin = new PublicKey(p.adminWallet), ref = new PublicKey(p.reference);
  const buyerAta = getAssociatedTokenAddressSync(usdc, buyer);
  const mAta = getAssociatedTokenAddressSync(usdc, merchant, true);
  const aAta = getAssociatedTokenAddressSync(usdc, admin, true);

  // our own part of the transaction (same split as the normal USDC checkout)
  const toM = createTransferCheckedInstruction(buyerAta, usdc, mAta, buyer, net, 6);
  toM.keys.push({ pubkey: ref, isSigner: false, isWritable: false });
  const toA = createTransferCheckedInstruction(buyerAta, usdc, aAta, buyer, fee, 6);
  const accs = await conn.getMultipleAccountsInfo([mAta, aAta]);
  const creates: TransactionInstruction[] = [];
  if (!accs[0]) creates.push(createAssociatedTokenAccountIdempotentInstruction(buyer, mAta, merchant, usdc));
  if (!accs[1]) creates.push(createAssociatedTokenAccountIdempotentInstruction(buyer, aAta, admin, usdc));

  let lastErr = "Could not build the swap";
  // fewer accounts per swap route if the transaction turns out too big
  for (const maxAccounts of [40, 28, 20]) {
    const q = await quoteExactOut({ inputMint: p.inputMint, outAmount: p.usdcTotalBase, slippageBps: p.slippageBps ?? 100, maxAccounts });
    if (!q) throw new Error("No swap route for this token right now");
    if (q.priceImpactPct > 10) throw new Error("This token's market is too thin to pay with");

    const res = await fetch(BASE() + "/swap-instructions", {
      method: "POST",
      headers: hdr(),
      body: JSON.stringify({ quoteResponse: q.raw, userPublicKey: p.buyer, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true }),
      cache: "no-store",
    });
    const si: any = await res.json().catch(() => null);
    if (!res.ok || !si || si.error || !si.swapInstruction) { lastErr = "Swap service said no (" + res.status + ")"; continue; }

    const lookups: AddressLookupTableAccount[] = [];
    for (const addr of si.addressLookupTableAddresses || []) {
      const r = await conn.getAddressLookupTable(new PublicKey(addr));
      if (r.value) lookups.push(r.value);
    }
    const ixs: TransactionInstruction[] = [
      ...(si.computeBudgetInstructions || []).map(toIx),
      ...(si.otherInstructions || []).map(toIx),
      ...(si.setupInstructions || []).map(toIx),
      toIx(si.swapInstruction),
      ...(si.cleanupInstruction ? [toIx(si.cleanupInstruction)] : []),
      ...creates,
      toM,
      toA,
    ];
    const { blockhash } = await conn.getLatestBlockhash("confirmed");
    const msg = new TransactionMessage({ payerKey: buyer, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message(lookups);
    const tx = new VersionedTransaction(msg);
    const bytes = tx.serialize();
    if (bytes.length > 1232) { lastErr = "Transaction too large for this token"; continue; }
    return {
      transaction: Buffer.from(bytes).toString("base64"),
      inAmount: q.inAmount,
      outAmount: q.outAmount,
      priceImpactPct: q.priceImpactPct,
    };
  }
  throw new Error(lastErr);
}
