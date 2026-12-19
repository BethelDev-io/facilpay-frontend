"use client";

import { useEffect, useRef, useState } from "react";
import { Sep7PaymentQR } from "@/components/stellar/sep7-payment-qr";
import type { AssetType, PaymentItem } from "@/lib/types";
import { usePaymentStream } from "@/lib/payment-stream-context";
import { createUniqueQrMemo } from "@/lib/qr";
import { isMatchingPosPayment, isPosPaymentCandidate, normalizeStellarAmount, type PosSale } from "@/lib/pos";
import { STELLAR_TESTNET_HORIZON } from "@/lib/stellar/account";
import { SUPPORTED_TRUSTLINE_ASSETS } from "@/lib/stellar/horizon";
import type { Sep7Asset } from "@/lib/stellar/sep7";

const ISSUERS: Partial<Record<AssetType, string>> = {
  USDC: SUPPORTED_TRUSTLINE_ASSETS.find((asset) => asset.code === "USDC")?.issuer,
  EURC: SUPPORTED_TRUSTLINE_ASSETS.find((asset) => asset.code === "EURC")?.issuer,
};

function assetUri(asset: AssetType): Sep7Asset {
  if (asset === "XLM") return "native";
  const issuer = ISSUERS[asset];
  if (!issuer) throw new Error(`No Stellar issuer is configured for ${asset}.`);
  return { code: asset, issuer };
}

function appendDigit(current: string, digit: string): string {
  if (current.includes(".") && current.split(".")[1].length >= 7) return current;
  if (current === "0") return digit === "0" ? current : digit;
  return `${current}${digit}`;
}

function applyDecimal(current: string): string {
  return current.includes(".") ? current : `${current}.`;
}

function deleteDigit(current: string): string {
  const next = current.slice(0, -1);
  return next && next !== "-" ? next : "0";
}

export function PosTerminal({ destination }: { destination: string }) {
  const { payments, status, reconnect } = usePaymentStream();
  const [amount, setAmount] = useState("0");
  const [asset, setAsset] = useState<AssetType>("XLM");
  const [sale, setSale] = useState<PosSale | null>(null);
  const [matchedPayment, setMatchedPayment] = useState<PaymentItem | null>(null);
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [canRetryVerification, setCanRetryVerification] = useState(false);
  const [verificationAttempt, setVerificationAttempt] = useState(0);
  const activeSaleRef = useRef<PosSale | null>(null);
  const checkedPaymentsRef = useRef(new Set<string>());
  const normalizedAmount = normalizeStellarAmount(amount);
  const canStartSale = !sale && normalizedAmount !== null && Number(normalizedAmount) > 0;

  function startSale() {
    if (sale || normalizedAmount === null || Number(normalizedAmount) <= 0) return;
    const activeAsset = assetUri(asset);
    const nextSale: PosSale = {
      amount: normalizedAmount,
      asset,
      assetIssuer: typeof activeAsset === "string" ? undefined : activeAsset.issuer,
      destination,
      memo: createUniqueQrMemo(),
    };
    activeSaleRef.current = nextSale;
    checkedPaymentsRef.current.clear();
    setMatchedPayment(null);
    setVerificationError(null);
    setCanRetryVerification(false);
    setSale(nextSale);
  }

  function resetSale() {
    activeSaleRef.current = null;
    checkedPaymentsRef.current.clear();
    setMatchedPayment(null);
    setVerificationError(null);
    setCanRetryVerification(false);
    setSale(null);
    setAmount("0");
  }

  useEffect(() => {
    if (!sale || matchedPayment) return;

    for (const payment of payments) {
      if (!isPosPaymentCandidate(payment, sale)) continue;

      if (payment.memo !== undefined && payment.memo_type !== undefined) {
        if (isMatchingPosPayment(payment, sale)) setMatchedPayment(payment);
        else {
          setVerificationError("A payment arrived, but its memo did not match this sale.");
          setCanRetryVerification(false);
        }
        continue;
      }

      const requestKey = `${sale.memo}:${payment.transaction_hash}`;
      if (checkedPaymentsRef.current.has(requestKey)) continue;
      checkedPaymentsRef.current.add(requestKey);
      setCanRetryVerification(false);

      void (async () => {
        try {
          const response = await fetch(
            `${STELLAR_TESTNET_HORIZON}/transactions/${encodeURIComponent(payment.transaction_hash)}`,
            { headers: { Accept: "application/json" } }
          );
          if (!response.ok) throw new Error(`Transaction lookup failed (${response.status}).`);
          const transaction: unknown = await response.json();
          if (!transaction || typeof transaction !== "object") {
            throw new Error("Transaction details were unavailable.");
          }
          const verifiedPayment: PaymentItem = {
            ...payment,
            memo: "memo" in transaction && typeof transaction.memo === "string" ? transaction.memo : undefined,
            memo_type: "memo_type" in transaction && typeof transaction.memo_type === "string" ? transaction.memo_type : undefined,
          };

          if (activeSaleRef.current?.memo !== sale.memo) return;
          if (isMatchingPosPayment(verifiedPayment, sale)) {
            setMatchedPayment(verifiedPayment);
            setVerificationError(null);
          } else {
            setVerificationError("A payment arrived, but its memo did not match this sale.");
            setCanRetryVerification(false);
          }
        } catch (error) {
          if (activeSaleRef.current?.memo !== sale.memo) return;
          checkedPaymentsRef.current.delete(requestKey);
          setVerificationError(error instanceof Error ? error.message : "Could not verify the payment memo.");
          setCanRetryVerification(true);
        }
      })();
    }
  }, [matchedPayment, payments, sale, verificationAttempt]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.closest("input, select, textarea, button"))
      ) return;

      if (sale) return;
      if (/^\d$/.test(event.key)) {
        event.preventDefault();
        setAmount((current) => appendDigit(current, event.key));
      } else if (event.key === "." || event.key === "Decimal") {
        event.preventDefault();
        setAmount((current) => applyDecimal(current));
      } else if (event.key === "Backspace") {
        event.preventDefault();
        setAmount((current) => deleteDigit(current));
      } else if (event.key === "Delete" || event.key === "Escape") {
        event.preventDefault();
        setAmount("0");
      } else if (event.key === "Enter") {
        event.preventDefault();
        startSale();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  if (matchedPayment && sale) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-emerald-700 p-5 text-white">
        <section className="w-full max-w-2xl text-center" aria-labelledby="pos-success-title" role="status" aria-live="assertive">
          <div className="mx-auto grid h-24 w-24 place-items-center rounded-full bg-white text-emerald-700" aria-hidden="true">
            <svg viewBox="0 0 24 24" className="h-14 w-14" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="m5 12 4 4L19 6" />
            </svg>
          </div>
          <p className="mt-8 text-sm font-bold uppercase tracking-[0.2em]">Payment received</p>
          <h1 id="pos-success-title" className="mt-3 text-4xl font-bold sm:text-6xl">Sale complete</h1>
          <p className="mt-5 text-3xl font-semibold tabular-nums sm:text-5xl">
            {sale.amount} <span className="text-xl">{sale.asset}</span>
          </p>
          <p className="mt-4 text-sm text-emerald-100">Payment matched this sale’s amount and memo.</p>
          <p className="mx-auto mt-5 max-w-full break-all font-mono text-xs text-emerald-100">
            Transaction {matchedPayment.transaction_hash}
          </p>
          <button type="button" onClick={resetSale} className="mt-10 min-h-14 rounded-lg bg-white px-8 text-lg font-bold text-emerald-800 shadow-lg hover:bg-emerald-50">
            New sale
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-[100dvh] bg-slate-950 p-4 text-white sm:p-6">
      <div className="mx-auto flex min-h-[calc(100dvh-2rem)] max-w-6xl flex-col sm:min-h-[calc(100dvh-3rem)]">
        <header className="flex items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-300">FacilPay</p>
            <h1 className="mt-1 text-xl font-bold sm:text-2xl">Point of sale</h1>
          </div>
          <div className="flex items-center gap-2 text-right text-xs" role="status" aria-live="polite">
            <span className={`h-2.5 w-2.5 rounded-full ${status === "connected" ? "bg-emerald-400" : "bg-amber-400"}`} aria-hidden="true" />
            <span>{status === "connected" ? "Listening for payments" : status === "paused" ? "Payment stream paused" : status === "offline" ? "Payment stream offline" : "Connecting to payment stream"}</span>
            {status !== "connected" && (
              <button type="button" onClick={reconnect} className="ml-1 underline underline-offset-2">Reconnect</button>
            )}
          </div>
        </header>

        <div className="grid flex-1 grid-cols-1 gap-5 py-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(21rem,0.95fr)] lg:items-center lg:gap-10">
          <section aria-label="Sale amount and keypad" className="mx-auto w-full max-w-xl">
            <label htmlFor="pos-asset" className="mb-2 block text-sm font-medium text-slate-300">Payment asset</label>
            <select
              id="pos-asset"
              value={asset}
              onChange={(event) => setAsset(event.target.value as AssetType)}
              disabled={Boolean(sale)}
              className="mb-6 min-h-12 w-full rounded-lg border border-white/15 bg-slate-900 px-4 text-base font-semibold text-white outline-none focus:border-cyan-300 focus:ring-2 focus:ring-cyan-300/30 disabled:opacity-60"
            >
              <option value="XLM">XLM</option>
              <option value="USDC">USDC</option>
              <option value="EURC">EURC</option>
            </select>

            <div className="rounded-xl border border-white/10 bg-slate-900 px-5 py-4 sm:px-7 sm:py-6">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">{sale ? "Waiting for payment" : "Amount due"}</p>
              <div role="status" aria-live="polite" aria-atomic="true" className="mt-2 flex min-h-14 items-baseline justify-end gap-3 text-right">
                <output aria-label={`Amount ${sale?.amount ?? amount} ${asset}`} className="break-all text-4xl font-bold tabular-nums sm:text-5xl">
                  {sale?.amount ?? amount}
                </output>
                <span className="text-lg font-semibold text-cyan-300">{asset}</span>
              </div>
            </div>

            {!sale ? (
              <>
                <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-3" role="group" aria-label="Amount keypad">
                  {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "⌫"].map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        if (/^\d$/.test(key)) setAmount((current) => appendDigit(current, key));
                        else if (key === ".") setAmount((current) => applyDecimal(current));
                        else setAmount((current) => deleteDigit(current));
                      }}
                      aria-label={key === "⌫" ? "Delete last digit" : key === "." ? "Decimal point" : `Enter ${key}`}
                      className="min-h-14 rounded-lg border border-white/10 bg-slate-800 text-2xl font-semibold hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 active:bg-slate-600 sm:min-h-16 sm:text-3xl"
                    >
                      {key}
                    </button>
                  ))}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => setAmount("0")} className="min-h-12 rounded-lg border border-white/15 text-sm font-semibold text-slate-200 hover:bg-white/10">
                    Clear amount
                  </button>
                  <button
                    type="button"
                    onClick={startSale}
                    disabled={!canStartSale}
                    className="min-h-12 rounded-lg bg-cyan-400 text-base font-bold text-slate-950 hover:bg-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Generate payment QR
                  </button>
                </div>
                <p className="mt-3 text-center text-xs text-slate-400">Use the keypad or keyboard. Press Enter to generate; Backspace deletes; Escape clears.</p>
              </>
            ) : (
              <>
                <p className="mt-4 break-all rounded-lg border border-white/10 bg-slate-900 p-3 font-mono text-sm text-cyan-200">
                  Sale memo: {sale.memo}
                </p>
                <p className="mt-3 min-h-5 text-sm text-amber-200" role="status" aria-live="polite">
                  {verificationError ?? (status === "connected" ? "Waiting for a payment with the exact amount and memo…" : "Waiting for the payment stream to reconnect…")}
                </p>
                {canRetryVerification && (
                  <button type="button" onClick={() => { setCanRetryVerification(false); setVerificationError(null); setVerificationAttempt((attempt) => attempt + 1); }} className="mt-2 text-sm font-semibold underline underline-offset-2">
                    Retry payment verification
                  </button>
                )}
                <button type="button" onClick={resetSale} className="mt-4 min-h-12 w-full rounded-lg border border-white/20 text-sm font-semibold hover:bg-white/10">
                  Cancel sale
                </button>
              </>
            )}
          </section>

          <section className="mx-auto flex w-full max-w-xl flex-col items-center justify-center rounded-xl border border-white/10 bg-white p-4 text-slate-900 sm:p-6" aria-label="Payment QR code">
            {sale ? (
              <>
                <p className="text-center text-sm font-semibold text-slate-600">Scan with a Stellar wallet to pay</p>
                <Sep7PaymentQR
                  key={sale.memo}
                  destination={sale.destination}
                  amount={sale.amount}
                  asset={assetUri(sale.asset)}
                  memo={sale.memo}
                  memoType="text"
                  message="In-person POS sale"
                  size={280}
                />
              </>
            ) : (
              <div className="flex min-h-64 w-full flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-200 px-5 text-center sm:min-h-80">
                <span className="text-5xl text-slate-300" aria-hidden="true">▦</span>
                <p className="mt-4 font-semibold text-slate-600">Your payment QR will appear here</p>
                <p className="mt-2 text-sm text-slate-400">Enter an amount and select Generate payment QR.</p>
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
