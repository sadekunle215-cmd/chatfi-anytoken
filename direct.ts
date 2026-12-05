// Pay any Solana Pay transfer link with any token: swap the buyer's token into exactly the USDC
// the link asks for (Jupiter ExactOut), then send that USDC to the recipient. One transaction the
// buyer signs. Non-custodial, no ChatFi fee, nothing moves if any step fails.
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

export async function buildDirectSwap(p: {
  rpcUrl: string;
  buyer: string;
  inputMint: string;
  usdcBase: string;
  recipient: string;
  references?: string[];
  slippageBps?: number;
}): Promise<{ transaction: string; inAmount: string; outAmount: string; priceImpactPct: number }> {
  const amount = BigInt(p.usdcBase);
  if (amount <= BigInt(0)) throw new Error("Amount too small");
  const conn = new Connection(p.rpcUrl, "confirmed");
  const usdc = new PublicKey(USDC_MINT);
  const buyer = new PublicKey(p.buyer), to = new PublicKey(p.recipient);
  const buyerAta = getAssociatedTokenAddressSync(usdc, buyer);
  const toAta = getAssociatedTokenAddressSync(usdc, to, true);

  const pay = createTransferCheckedInstruction(buyerAta, usdc, toAta, buyer, amount, 6);
  for (const r of p.references || []) pay.keys.push({ pubkey: new PublicKey(r), isSigner: false, isWritable: false });

  const acc = await conn.getAccountInfo(toAta);
  const creates: TransactionInstruction[] = [];
  if (!acc) creates.push(createAssociatedTokenAccountIdempotentInstruction(buyer, toAta, to, usdc));

  let lastErr = "Could not build the swap";
  for (const maxAccounts of [40, 28, 20]) {
    const q = await quoteExactOut({ inputMint: p.inputMint, outAmount: p.usdcBase, slippageBps: p.slippageBps ?? 100, maxAccounts });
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
      pay,
    ];
    const { blockhash } = await conn.getLatestBlockhash("confirmed");
    const msg = new TransactionMessage({ payerKey: buyer, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message(lookups);
    const bytes = new VersionedTransaction(msg).serialize();
    if (bytes.length > 1232) { lastErr = "Transaction too large for this token"; continue; }
    return { transaction: Buffer.from(bytes).toString("base64"), inAmount: q.inAmount, outAmount: q.outAmount, priceImpactPct: q.priceImpactPct };
  }
  throw new Error(lastErr);
}
