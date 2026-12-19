"use client";

import { useCallback, useEffect, useState } from "react";
import { Sep7PaymentQR } from "@/components/stellar/sep7-payment-qr";
import { findStrictReceiveQuote, type StrictReceiveQuote } from "@/lib/stellar/horizon";
import { isQuoteExpired, quoteSecondsRemaining } from "@/lib/stellar/prices";
import { buildSep7PayUri } from "@/lib/stellar/sep7";

const merchantAddress = "GBT5PBINLNRI5RJPJBOPSMODBGIHALJQJ2ISTANRF54BGM2WVIBECCNB";
const fiatAmount = "25.00";

export function QuoteCheckout() {
  const [quote, setQuote] = useState<StrictReceiveQuote | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const refreshQuote = useCallback(async () => {
    setQuote(null);
    setError(null);
    setAnnouncement("");
    setLoading(true);
    try {
      const freshQuote = await findStrictReceiveQuote({
        sourceAsset: "XLM",
        destinationAsset: "USDC",
        destinationAmount: fiatAmount,
      });
      setQuote(freshQuote);
      setNow(Date.now());
    } catch (quoteError) {
      setError(quoteError instanceof Error ? quoteError.message : "Could not retrieve a fresh quote.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshQuote();
  }, [refreshQuote]);

  useEffect(() => {
    if (!quote) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [quote]);

  const secondsRemaining = quote ? quoteSecondsRemaining(quote.expiresAt, now) : 0;
  const expired = quote !== null && isQuoteExpired(quote.expiresAt, now);
  const isPayable = quote !== null && !expired && !loading;

  useEffect(() => {
    if (!quote) return;
    if (secondsRemaining === 0) {
      setAnnouncement("The quote has expired. Refresh the quote before paying.");
    } else if (secondsRemaining <= 5 || secondsRemaining % 10 === 0) {
      setAnnouncement(`Quote expires in ${secondsRemaining} seconds.`);
    }
  }, [quote, secondsRemaining]);

  function openWallet() {
    if (!quote || loading || isQuoteExpired(quote.expiresAt)) {
      setNow(Date.now());
      return;
    }
    const uri = buildSep7PayUri({
      destination: merchantAddress,
      amount: quote.sourceAmount,
      asset: "native",
      memo: "INV-1042",
      memoType: "text",
      message: "Order 1042",
    });
    window.location.assign(uri);
  }

  const minutes = Math.floor(secondsRemaining / 60);
  const seconds = String(secondsRemaining % 60).padStart(2, "0");

  return (
    <div className="checkout-layout">
      <section className="checkout-order">
        <span className="stellar-kicker">NORTHSTAR GOODS</span>
        <h1>Complete your payment</h1>
        <p className="stellar-subtitle">Scan with a Stellar wallet to pay securely.</p>
        <div className="checkout-total">
          <span>Order total</span>
          <strong>{fiatAmount} <small>USD</small></strong>
        </div>
        <div className="checkout-reference">
          <span>Quoted amount</span>
          <b>{quote ? `${quote.sourceAmount} XLM` : loading ? "Getting quote…" : "Unavailable"}</b>
        </div>
        {quote && !expired && (
          <p className="mt-2 text-right text-xs text-zinc-500">
            Quote valid for <span className="font-semibold tabular-nums">{minutes}:{seconds}</span>
          </p>
        )}
        <p className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</p>
        {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}
        <div className="checkout-reference"><span>Order</span><b>INV-1042</b></div>
        <div className="checkout-reference"><span>Pay to</span><b>Northstar Goods</b></div>
        <div className="checkout-divider" />
        <p className="checkout-footnote">The quoted crypto amount is valid only for the time shown. Refresh the quote if it expires before you pay.</p>
      </section>

      <section className="checkout-scan">
        <div className="scan-heading">
          <span>PAY WITH WALLET</span>
          <h2>Scan to pay</h2>
          <p>Open a Stellar wallet on your phone and scan this code.</p>
        </div>
        {isPayable && quote ? (
          <>
            <Sep7PaymentQR
              key={`${quote.expiresAt}-${quote.sourceAmount}`}
              destination={merchantAddress}
              amount={quote.sourceAmount}
              asset="native"
              memo="INV-1042"
              memoType="text"
              message="Order 1042"
              size={252}
            />
            <button type="button" onClick={openWallet} className="mt-3 w-full rounded-md bg-[#000F24] px-4 py-3 text-sm font-semibold text-white hover:bg-[#15304d]">
              Pay with wallet
            </button>
          </>
        ) : (
          <>
            <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-6 text-sm text-amber-900" role="status">
              {loading ? "Getting a current exchange quote…" : expired ? "This quote has expired. Refresh it before paying." : "A current quote is required before payment."}
            </div>
            <button type="button" disabled className="mt-3 w-full cursor-not-allowed rounded-md bg-[#000F24] px-4 py-3 text-sm font-semibold text-white opacity-50">
              Pay with wallet
            </button>
            {(expired || error) && (
              <button
                type="button"
                onClick={() => void refreshQuote()}
                disabled={loading}
                className="mt-3 w-full rounded-md border border-zinc-300 px-4 py-2 font-semibold text-zinc-800 hover:bg-zinc-50 disabled:opacity-50"
              >
                {loading ? "Refreshing…" : "Refresh quote"}
              </button>
            )}
          </>
        )}
        <div className="network-label"><i /> Stellar network</div>
      </section>
    </div>
  );
}
