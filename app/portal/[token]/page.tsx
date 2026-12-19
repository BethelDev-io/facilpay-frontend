"use client";

import { use, useEffect, useState, type FormEvent } from "react";
import { Check, CircleAlert, Clock3 } from "lucide-react";
import {
  billingIntervalLabel,
  cancelSubscriptionAtPeriodEnd,
  getSubscriptionByPortalToken,
  getSubscriptionPaymentHistory,
  INITIAL_RECURRING_PLANS,
  updateSubscriptionPayoutWallet,
} from "@/lib/subscriptions";
import { getOnboardingState } from "@/lib/storage";
import type { Subscription } from "@/lib/types";

export default function SubscriptionPortalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [walletAddress, setWalletAddress] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const found = getSubscriptionByPortalToken(token);
    setSubscription(found);
    setWalletAddress(found?.payoutWalletAddress ?? "");
    setLoaded(true);
  }, [token]);

  if (!loaded) return null;
  if (!subscription) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-50 p-6">
        <section className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-8 text-center shadow-sm">
          <CircleAlert className="mx-auto h-8 w-8 text-zinc-400" />
          <h1 className="mt-3 text-xl font-semibold text-zinc-950">Portal link not found</h1>
          <p className="mt-2 text-sm text-zinc-500">This subscription link is invalid or no longer available.</p>
        </section>
      </main>
    );
  }

  const onboarding = getOnboardingState();
  const branding = onboarding.branding;
  const brandName = branding.brandName || onboarding.business.name || "FacilPay";
  const brandColor = /^#[0-9a-fA-F]{6}$/.test(branding.brandColor) ? branding.brandColor : "#55C2FF";
  const plan = INITIAL_RECURRING_PLANS.find((item) => item.id === subscription.planId);
  const payments = getSubscriptionPaymentHistory(subscription);

  const handleCancel = () => {
    const updated = cancelSubscriptionAtPeriodEnd(subscription.id);
    if (updated) {
      setSubscription(updated);
      setNotice("Your subscription will end at the end of the current billing period.");
    }
  };

  const submitWallet = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const updated = updateSubscriptionPayoutWallet(subscription.id, walletAddress);
    if (updated) {
      setSubscription(updated);
      setNotice("Payout wallet address updated.");
    }
  };

  return (
    <main className="min-h-screen bg-zinc-50 px-4 py-10">
      <div className="mx-auto max-w-3xl">
        <header className="mb-6 flex items-center gap-3">
          {branding.logoUrl ? (
            // eslint-disable-next-disable-line @next/next/no-img-element
            <img src={branding.logoUrl} alt="" className="h-11 w-11 rounded-lg object-contain" />
          ) : (
            <div className="flex h-11 w-11 items-center justify-center rounded-lg text-lg font-bold text-white" style={{ backgroundColor: brandColor }}>
              {brandName.charAt(0).toUpperCase()}
            </div>
          )}
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em]" style={{ color: brandColor }}>{brandName}</p>
            <h1 className="text-xl font-semibold text-zinc-950">Subscription portal</h1>
          </div>
        </header>

        {notice && (
          <p role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {notice}
          </p>
        )}

        <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
          <div className="border-b border-zinc-100 p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Current plan</p>
            <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-2xl font-semibold text-zinc-950">{plan?.name ?? "Subscription plan"}</h2>
                <p className="mt-1 text-sm text-zinc-600">
                  {subscription.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 7 })} {subscription.asset} / {billingIntervalLabel(subscription.interval).toLowerCase()}
                </p>
              </div>
              <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold ${subscription.status === "CANCELLED" ? "bg-zinc-100 text-zinc-600" : "bg-emerald-50 text-emerald-800"}`}>
                {subscription.status === "CANCELLED" ? <Clock3 className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}
                {subscription.status === "CANCELLED" ? "Cancellation scheduled" : subscription.status === "PAST_DUE" ? "Past due" : "Active"}
              </span>
            </div>
          </div>

          <dl className="grid grid-cols-1 gap-px bg-zinc-100 sm:grid-cols-2">
            <div className="bg-white p-5">
              <dt className="text-xs font-medium text-zinc-500">Next billing date</dt>
              <dd className="mt-1 font-semibold text-zinc-900">
                {subscription.cancelAtPeriodEnd || !subscription.nextBillingAt
                  ? "No future billing"
                  : new Date(subscription.nextBillingAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}
              </dd>
            </div>
            <div className="bg-white p-5">
              <dt className="text-xs font-medium text-zinc-500">Billing interval</dt>
              <dd className="mt-1 font-semibold text-zinc-900">{billingIntervalLabel(subscription.interval)}</dd>
            </div>
          </dl>

          <div className="border-t border-zinc-100 p-5">
            <h3 className="font-semibold text-zinc-950">Payout wallet</h3>
            <form onSubmit={submitWallet} className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                required
                value={walletAddress}
                onChange={(event) => setWalletAddress(event.target.value)}
                placeholder="Stellar wallet address"
                className="min-w-0 flex-1 rounded-md border border-zinc-300 px-3 py-2 font-mono text-sm outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
              />
              <button type="submit" className="rounded-md px-4 py-2 text-sm font-semibold text-white" style={{ backgroundColor: brandColor }}>
                Update wallet
              </button>
            </form>
          </div>

          {subscription.status !== "CANCELLED" && (
            <div className="border-t border-zinc-100 p-5">
              <button type="button" onClick={handleCancel} className="rounded-md border border-rose-200 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50">
                Cancel at period end
              </button>
            </div>
          )}
        </section>

        <section className="mt-6 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
          <header className="border-b border-zinc-100 px-5 py-4">
            <h2 className="font-semibold text-zinc-950">Payment history</h2>
          </header>
          {payments.length ? (
            <div className="divide-y divide-zinc-100">
              {payments.map((payment) => (
                <div key={payment.id} className="flex items-center justify-between gap-4 px-5 py-4">
                  <div>
                    <p className="text-sm font-medium text-zinc-900">{payment.amount.toLocaleString(undefined, { maximumFractionDigits: 7 })} {payment.asset}</p>
                    <p className="mt-0.5 text-xs text-zinc-500">{new Date(payment.date).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}</p>
                  </div>
                  <span className={`text-xs font-semibold ${payment.status === "PAID" ? "text-emerald-700" : payment.status === "FAILED" ? "text-rose-700" : "text-amber-700"}`}>{payment.status === "PAID" ? "Paid" : payment.status === "FAILED" ? "Failed" : "Pending"}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="px-5 py-8 text-center text-sm text-zinc-500">No payments yet.</p>
          )}
        </section>
      </div>
    </main>
  );
}
