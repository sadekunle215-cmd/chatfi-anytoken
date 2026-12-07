"use client";
// "Pay with another token": a standard token picker. Self-contained (React only, no wallet library):
// the host app gives it the buyer's address and a signAndSend function.
import React, { useCallback, useEffect, useRef, useState } from "react";

export type AnyTokenOption = {
  mint: string; symbol: string; name: string; imageUrl: string | null;
  balance: number; payAmountBase: string; payAmount: number; payNgn: number; payFiat?: number | null;
  priceImpactPct: number; liquidityUsd: number; warnings: string[];
};

type Props = {
  payLinkId: string;
  account: string; // buyer's wallet address
  quoteUrl: string; // POST -> { tokens, usdcAmount, ngnAmount, quoteValidSeconds }
  swapUrl: string; // POST -> { transaction (base64) }
  signAndSend: (txBase64: string) => Promise<string>; // wallet signs + broadcasts, returns the signature
  onSent: (signature: string) => void;
  label?: string;
  featured?: { symbol: string; imageUrl: string | null }[]; // logos shown on the button before the quote loads
  coingeckoLogo?: string; // URL of the official CoinGecko logo (default /coingecko-logo.png)
};

const CSS = `
.atp-open{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;background:#fff;color:#000;border:1.5px solid #000;border-radius:12px;padding:14px;font-size:15px;font-weight:700;cursor:pointer}
.atp-open:hover{background:#f5f5f5}
.atp-ov{position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:9999;display:flex;align-items:flex-end;justify-content:center}
.atp-sheet{background:#fff;color:#000;width:100%;max-width:460px;max-height:86vh;border-radius:20px 20px 0 0;display:flex;flex-direction:column;overflow:hidden;font-family:inherit}
@media(min-width:520px){.atp-ov{align-items:center}.atp-sheet{border-radius:20px}}
.atp-head{display:flex;align-items:center;justify-content:space-between;padding:16px 18px 6px}
.atp-title{font-size:17px;font-weight:800}
.atp-x{border:0;background:#f2f2f2;border-radius:50%;width:30px;height:30px;font-size:16px;cursor:pointer}
.atp-sub{padding:0 18px 10px;font-size:13px;color:#666}
.atp-search{margin:0 18px 8px;border:1px solid #e5e5e5;border-radius:10px;padding:10px 12px;font-size:14px;outline:none}
.atp-list{overflow-y:auto;padding:4px 10px;flex:1;min-height:120px}
.atp-row{display:flex;align-items:center;gap:12px;width:100%;text-align:left;border:1.5px solid transparent;background:#fff;border-radius:12px;padding:10px 8px;cursor:pointer}
.atp-row:hover{background:#fafafa}
.atp-row.sel{border-color:#000;background:#fafafa}
.atp-av{width:38px;height:38px;border-radius:50%;background:#eee;flex:none;display:flex;align-items:center;justify-content:center;font-weight:800;overflow:hidden}
.atp-av img{width:100%;height:100%;object-fit:cover}
.atp-mid{flex:1;min-width:0}
.atp-sym{font-weight:800;font-size:15px}
.atp-bal{font-size:12px;color:#777;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.atp-right{text-align:right}
.atp-amt{font-weight:700;font-size:14px}
.atp-ngn{font-size:12px;color:#777}
.atp-warn{font-size:11px;color:#b45309;margin-top:2px}
.atp-foot{padding:12px 18px 16px;border-top:1px solid #eee}
.atp-sum{font-size:13px;color:#333;margin-bottom:10px;line-height:1.5}
.atp-go{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;background:#000;color:#fff;border:0;border-radius:12px;padding:15px;font-size:15px;font-weight:800;cursor:pointer}
.atp-go:disabled{opacity:.4;cursor:not-allowed}
.atp-err{color:#dc2626;font-size:13px;margin-bottom:8px}
.atp-empty{padding:28px 16px;text-align:center;color:#666;font-size:14px}
.atp-cg{font-size:11px;color:#999;text-align:center;margin-top:8px}
.atp-cg a{color:#999}
.atp-cg{display:flex;align-items:center;justify-content:center;gap:6px}
.atp-cg img{height:14px;width:auto}
.atp-ttl{display:flex;align-items:center;gap:10px}
.atp-logos{display:flex;align-items:center}
.atp-logos img,.atp-logos span.atp-lf{width:24px;height:24px;border-radius:50%;border:2px solid #fff;margin-left:-8px;background:#eee;object-fit:cover}
.atp-logos>:first-child{margin-left:0}
.atp-more{font-size:12px;color:#777;margin-left:6px;font-weight:600}
`;

function fmt(n: number): string {
  if (!isFinite(n)) return "0";
  if (n >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  return n.toLocaleString("en-US", { maximumSignificantDigits: 4 });
}

function PayIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="5" width="20" height="14" rx="3" />
      <path d="M2 10h20" />
      <path d="M6 15h4" />
    </svg>
  );
}

function money(cur: string, n: number): string {
  try {
    const zero = ["NGN", "JPY", "KRW", "VND", "IDR"].includes(cur);
    return new Intl.NumberFormat(cur === "NGN" ? "en-NG" : "en-US", { style: "currency", currency: cur, maximumFractionDigits: zero ? 0 : 2 }).format(n);
  } catch {
    return cur + " " + n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
}

function friendly(e: any): string {
  const m = String(e?.message || e || "");
  if (/reject|denied|cancel/i.test(m)) return "You cancelled in your wallet. Pick a token and try again.";
  return m || "Something went wrong. Please try again.";
}

export default function AnyTokenPay(p: Props) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [tokens, setTokens] = useState<AnyTokenOption[]>([]);
  const [usdc, setUsdc] = useState<number | null>(null);
  const [ngn, setNgn] = useState<number | null>(null);
  const [cur, setCur] = useState<string>("USDC");
  const [err, setErr] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [left, setLeft] = useState(0);
  const [busy, setBusy] = useState<"" | "build" | "sign">("");
  const [loaded, setLoaded] = useState(false);
  const [featured, setFeatured] = useState<{ symbol: string; imageUrl: string | null }[]>(p.featured || []);
  const validFor = useRef(30);

  const load = useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      const r = await fetch(p.quoteUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ payLinkId: p.payLinkId, account: p.account }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || "Could not load your tokens");
      const list: AnyTokenOption[] = j.tokens || [];
      setTokens(list);
      setUsdc(j.usdcAmount ?? null);
      setFeatured(Array.isArray(j.featured) ? j.featured : []);
      setNgn(j.fiatAmount ?? null);
      setCur(j.currency || "USDC");
      validFor.current = j.quoteValidSeconds || 30;
      setLeft(validFor.current);
      setSel((s) => (s && list.some((t) => t.mint === s) ? s : list.length ? list[0].mint : null));
      setLoaded(true);
    } catch (e: any) {
      setErr(friendly(e));
    } finally {
      setLoading(false);
    }
  }, [p.quoteUrl, p.payLinkId, p.account]);

  useEffect(() => { if (open) load(); /* eslint-disable-next-line */ }, [open]);
  useEffect(() => {
    if (!open || busy) return;
    const t = setInterval(() => setLeft((l) => (l > 0 ? l - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [open, busy]);
  useEffect(() => { if (open && loaded && left === 0 && !loading && !busy) load(); /* eslint-disable-next-line */ }, [left]);

  const chosen = tokens.find((t) => t.mint === sel) || null;
  const shown = tokens.filter((t) => !q.trim() || (t.symbol + " " + t.name).toLowerCase().includes(q.trim().toLowerCase()));

  const pay = async () => {
    if (!chosen) return;
    setErr("");
    setBusy("build");
    try {
      const r = await fetch(p.swapUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ payLinkId: p.payLinkId, account: p.account, mint: chosen.mint }) });
      const j = await r.json();
      if (!r.ok || !j.transaction) throw new Error(j?.error || "Could not prepare the swap");
      setBusy("sign");
      const sig = await p.signAndSend(j.transaction);
      setOpen(false);
      p.onSent(sig);
    } catch (e: any) {
      setErr(friendly(e));
    } finally {
      setBusy("");
    }
  };

  return (
    <>
      <style>{CSS}</style>
      <button className="atp-open" onClick={() => setOpen(true)}>
        {featured.some((f) => f.imageUrl) ? (
          <span className="atp-logos">
            {featured.filter((f) => f.imageUrl).map((f) => (
              <img key={f.symbol} src={f.imageUrl as string} alt="" onError={(e) => ((e.currentTarget as HTMLImageElement).style.display = "none")} />
            ))}
          </span>
        ) : (
          <PayIcon />
        )}
        {p.label || "Pay with another token"}
      </button>
      {open && (
        <div className="atp-ov" onClick={() => !busy && setOpen(false)}>
          <div className="atp-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="atp-head">
              <span className="atp-ttl">
                <span className="atp-title">Pay with</span>
                {featured.length > 0 && (
                  <span className="atp-logos">
                    {featured.filter((f) => f.imageUrl).map((f) => (
                      <img key={f.symbol} src={f.imageUrl as string} alt={f.symbol} title={f.symbol} onError={(e) => ((e.currentTarget as HTMLImageElement).style.display = "none")} />
                    ))}
                    <span className="atp-more">+ more</span>
                  </span>
                )}
              </span>
              <button className="atp-x" onClick={() => !busy && setOpen(false)} aria-label="Close">×</button>
            </div>
            <div className="atp-sub">
              {usdc != null ? "Order total " + fmt(usdc) + " USDC" : "Choose a token from your wallet"}
              {ngn && cur !== "USDC" ? " (" + money(cur, ngn) + ")" : ""}
            </div>
            {tokens.length > 5 && <input className="atp-search" placeholder="Search token" value={q} onChange={(e) => setQ(e.target.value)} />}
            <div className="atp-list">
              {loading && !tokens.length && <div className="atp-empty">Checking your wallet…</div>}
              {!loading && loaded && !tokens.length && !err && (
                <div className="atp-empty">None of the tokens in this wallet can cover this order. Try another wallet, or pay with USDC.</div>
              )}
              {shown.map((t) => (
                <button key={t.mint} className={"atp-row" + (t.mint === sel ? " sel" : "")} onClick={() => setSel(t.mint)}>
                  <span className="atp-av">
                    {t.imageUrl ? <img src={t.imageUrl} alt="" onError={(e) => ((e.currentTarget as HTMLImageElement).style.display = "none")} /> : (t.symbol || "?").slice(0, 1)}
                  </span>
                  <span className="atp-mid">
                    <div className="atp-sym">{t.symbol}</div>
                    <div className="atp-bal">Balance {fmt(t.balance)}</div>
                    {t.warnings[0] && <div className="atp-warn">⚠ {t.warnings[0]}</div>}
                  </span>
                  <span className="atp-right">
                    <div className="atp-amt">{fmt(t.payAmount)} {t.symbol}</div>
                    {cur !== "USDC" && t.payFiat != null && <div className="atp-ngn">≈ {money(cur, t.payFiat)}</div>}
                  </span>
                </button>
              ))}
            </div>
            <div className="atp-foot">
              {err && <div className="atp-err">{err}</div>}
              {chosen && (
                <div className="atp-sum">
                  You pay about <b>{fmt(chosen.payAmount)} {chosen.symbol}</b>. The merchant receives exactly <b>{usdc != null ? fmt(usdc) : ""} USDC</b>.
                  {" "}Swap and payment happen in one step. Quote refreshes in {left}s.
                </div>
              )}
              <button className="atp-go" disabled={!chosen || !!busy || loading} onClick={pay}>
                <PayIcon />{busy === "build" ? "Preparing…" : busy === "sign" ? "Approve in your wallet…" : chosen ? "Pay with " + chosen.symbol : "Pay"}
              </button>
              <div className="atp-cg">
                <span>Data provided by</span>
                <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <img src={p.coingeckoLogo || "/coingecko-logo.png"} alt="" onError={(e) => ((e.currentTarget as HTMLImageElement).style.display = "none")} />
                  CoinGecko
                </a>
              </div>
              <div style={{ textAlign: "center", fontSize: 11, opacity: 0.7, marginTop: 2 }}>Prices, liquidity, logos and safety checks</div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
