import type { BillingInterval, RecurringPlan, Subscription, SubscriptionPayment } from "@/lib/types";
import { getFiatEstimate } from "@/lib/stellar/prices";

export interface RecurringRevenueMetrics {
  mrr: number;
  activeSubscribers: number;
  newSubscribers: number;
  churnedSubscribers: number;
  churnRate: number;
}

export const SUBSCRIPTIONS_STORAGE_KEY = "facilpay_subscriptions";

function readStoredSubscriptions(): Subscription[] | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(SUBSCRIPTIONS_STORAGE_KEY);
    return value ? JSON.parse(value) as Subscription[] : null;
  } catch {
    return null;
  }
}

export function getStoredSubscriptions(): Subscription[] {
  return readStoredSubscriptions() ?? INITIAL_SUBSCRIPTIONS;
}

export function saveStoredSubscriptions(subscriptions: Subscription[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SUBSCRIPTIONS_STORAGE_KEY, JSON.stringify(subscriptions));
  } catch {
    // The app can continue with in-memory state when storage is unavailable.
  }
}

export const INITIAL_RECURRING_PLANS: RecurringPlan[] = [
  {
    id: "plan_starter_monthly",
    name: "Starter",
    description: "Monthly access to core payment tools",
    amount: 49,
    asset: "USDC",
    interval: "monthly",
    status: "ACTIVE",
    createdAt: "2026-07-05T10:00:00.000Z",
  },
  {
    id: "plan_growth_quarterly",
    name: "Growth",
    description: "Quarterly billing for growing teams",
    amount: 399,
    asset: "USDC",
    interval: "quarterly",
    status: "ACTIVE",
    createdAt: "2026-06-18T14:20:00.000Z",
  },
  {
    id: "plan_euro_monthly",
    name: "Europe Operations",
    description: "Regional settlement and support package",
    amount: 89,
    asset: "EURC",
    interval: "monthly",
    status: "ACTIVE",
    createdAt: "2026-08-02T09:15:00.000Z",
  },
];

export const INITIAL_SUBSCRIPTIONS: Subscription[] = [
  {
    id: "sub_01J8F4X9",
    customerName: "Maya Chen",
    customerEmail: "maya@northstar.studio",
    portalToken: "maya-northstar",
    payoutWalletAddress: "GDQP2KPQGKIHYJGXNUIYOMHARUARCA7DJT5FO2FFOOKY3IF5IS2RVSQF",
    paymentHistory: [
      { id: "pay_sub01_20260921", date: "2026-09-21T12:00:00.000Z", amount: 49, asset: "USDC", status: "PAID" },
      { id: "pay_sub01_20260821", date: "2026-08-21T12:00:00.000Z", amount: 49, asset: "USDC", status: "PAID" },
    ],
    planId: "plan_starter_monthly",
    amount: 49,
    asset: "USDC",
    interval: "monthly",
    status: "ACTIVE",
    startedAt: "2026-08-21T12:00:00.000Z",
    nextBillingAt: "2026-10-21T12:00:00.000Z",
    lastPaymentStatus: "PAID",
  },
  {
    id: "sub_01J9A2M7",
    customerName: "Omar Ibrahim",
    customerEmail: "omar@orbitworks.io",
    portalToken: "omar-orbitworks",
    payoutWalletAddress: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    paymentHistory: [
      { id: "pay_sub02_20260712", date: "2026-07-12T09:30:00.000Z", amount: 399, asset: "USDC", status: "PAID" },
    ],
    planId: "plan_growth_quarterly",
    amount: 399,
    asset: "USDC",
    interval: "quarterly",
    status: "ACTIVE",
    startedAt: "2026-07-12T09:30:00.000Z",
    nextBillingAt: "2026-10-12T09:30:00.000Z",
    lastPaymentStatus: "PAID",
  },
  {
    id: "sub_01J9P8B3",
    customerName: "Sofia Laurent",
    customerEmail: "sofia@atelier-lumiere.fr",
    portalToken: "sofia-atelier",
    payoutWalletAddress: "GDMDRG2Q6D2E2YQ7I7M3YQJ4Q5JZ5JQJH6J7N3Q2J3M5P7S9K",
    paymentHistory: [
      { id: "pay_sub03_20260908", date: "2026-09-08T08:00:00.000Z", amount: 89, asset: "EURC", status: "FAILED" },
      { id: "pay_sub03_20260808", date: "2026-08-08T08:00:00.000Z", amount: 89, asset: "EURC", status: "PAID" },
    ],
    planId: "plan_euro_monthly",
    amount: 89,
    asset: "EURC",
    interval: "monthly",
    status: "PAST_DUE",
    startedAt: "2026-08-08T08:00:00.000Z",
    nextBillingAt: "2026-10-08T08:00:00.000Z",
    lastPaymentStatus: "FAILED",
  },
  {
    id: "sub_01J9W5T1",
    customerName: "Eli Brooks",
    customerEmail: "eli@fieldnote.design",
    portalToken: "eli-fieldnote",
    payoutWalletAddress: "GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5ZXNQ5Q5U5R5B7H4T7Q",
    paymentHistory: [
      { id: "pay_sub04_20260603", date: "2026-06-03T16:00:00.000Z", amount: 49, asset: "USDC", status: "PAID" },
    ],
    planId: "plan_starter_monthly",
    amount: 49,
    asset: "USDC",
    interval: "monthly",
    status: "PAUSED",
    startedAt: "2026-06-03T16:00:00.000Z",
    nextBillingAt: null,
    lastPaymentStatus: "PAID",
  },
];

export function nextBillingDate(anchorDate: string | Date, interval: BillingInterval): string {
  const anchor = new Date(anchorDate);
  if (Number.isNaN(anchor.getTime())) throw new Error("A valid billing start date is required.");

  if (interval === "weekly") {
    anchor.setUTCDate(anchor.getUTCDate() + 7);
    return anchor.toISOString();
  }

  const monthOffset = interval === "monthly" ? 1 : interval === "quarterly" ? 3 : 12;
  const targetMonth = anchor.getUTCMonth() + monthOffset;
  const targetYear = anchor.getUTCFullYear() + Math.floor(targetMonth / 12);
  const normalizedMonth = targetMonth % 12;
  const finalDay = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();
  anchor.setUTCDate(1);
  anchor.setUTCFullYear(targetYear, normalizedMonth, Math.min(new Date(anchorDate).getUTCDate(), finalDay));
  return anchor.toISOString();
}

export function billingIntervalLabel(interval: BillingInterval): string {
  const labels: Record<BillingInterval, string> = {
    weekly: "Weekly",
    monthly: "Monthly",
    quarterly: "Every 3 months",
    yearly: "Yearly",
  };
  return labels[interval];
}

export function monthlyRecurringAmount(subscription: Pick<Subscription, "amount" | "asset" | "interval">): number {
  const monthlyAmount = subscription.interval === "weekly"
    ? subscription.amount * 52 / 12
    : subscription.interval === "monthly"
    ? subscription.amount
    : subscription.interval === "quarterly"
    ? subscription.amount / 3
    : subscription.amount / 12;
  return getFiatEstimate(subscription.asset, monthlyAmount).totalFiat ?? 0;
}

function isActiveAt(subscription: Subscription, timestamp: number): boolean {
  const startedAt = Date.parse(subscription.startedAt);
  if (!Number.isFinite(startedAt) || startedAt > timestamp) return false;
  const cancelledAt = subscription.cancelledAt ? Date.parse(subscription.cancelledAt) : NaN;
  if (subscription.status === "CANCELLED") {
    return Number.isFinite(cancelledAt) && timestamp < cancelledAt;
  }
  return subscription.status === "ACTIVE" && (!Number.isFinite(cancelledAt) || timestamp < cancelledAt);
}

export function getRecurringRevenueMetrics(
  subscriptions: Subscription[],
  periodStart: Date,
  periodEnd: Date
): RecurringRevenueMetrics {
  const start = periodStart.getTime();
  const end = periodEnd.getTime();
  const active = subscriptions.filter((subscription) => isActiveAt(subscription, end));
  const newSubscribers = subscriptions.filter((subscription) => {
    const startedAt = Date.parse(subscription.startedAt);
    return Number.isFinite(startedAt) && startedAt >= start && startedAt <= end;
  }).length;
  const churnedSubscribers = subscriptions.filter((subscription) => {
    const cancelledAt = Date.parse(subscription.cancelledAt ?? "");
    return Number.isFinite(cancelledAt) && cancelledAt >= start && cancelledAt <= end;
  }).length;
  const activeAtStart = subscriptions.filter((subscription) => isActiveAt(subscription, start)).length;

  return {
    mrr: active.reduce((total, subscription) => total + monthlyRecurringAmount(subscription), 0),
    activeSubscribers: active.length,
    newSubscribers,
    churnedSubscribers,
    churnRate: activeAtStart > 0 ? churnedSubscribers / activeAtStart : 0,
  };
}

export function buildMrrHistory(
  subscriptions: Subscription[],
  start: Date,
  end: Date,
  pointCount: number
): Array<{ date: string; label: string; mrr: number }> {
  const duration = end.getTime() - start.getTime();
  return Array.from({ length: pointCount }, (_, index) => {
    const timestamp = start.getTime() + duration * index / Math.max(1, pointCount - 1);
    const date = new Date(timestamp);
    const mrr = subscriptions
      .filter((subscription) => isActiveAt(subscription, timestamp))
      .reduce((total, subscription) => total + monthlyRecurringAmount(subscription), 0);
    return {
      date: date.toISOString().slice(0, 10),
      label: date.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" }),
      mrr,
    };
  });
}

export function createSubscriptionPortalToken(subscriptionId: string): string {
  return `${subscriptionId.replace(/[^a-zA-Z0-9]/g, "").toLowerCase()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getSubscriptionByPortalToken(token: string): Subscription | null {
  if (!token) return null;
  return getStoredSubscriptions().find((subscription) => subscription.portalToken === token) ?? null;
}

export function getSubscriptionPaymentHistory(subscription: Subscription): SubscriptionPayment[] {
  return [...(subscription.paymentHistory ?? [])].sort((left, right) => right.date.localeCompare(left.date));
}

export function cancelSubscriptionAtPeriodEnd(subscriptionId: string): Subscription | null {
  const subscriptions = getStoredSubscriptions();
  const subscription = subscriptions.find((item) => item.id === subscriptionId);
  if (!subscription) return null;

  const updated: Subscription = {
    ...subscription,
    cancelAtPeriodEnd: true,
    status: "CANCELLED",
    cancelledAt: subscription.cancelledAt ?? new Date().toISOString(),
  };
  saveStoredSubscriptions(subscriptions.map((item) => item.id === subscriptionId ? updated : item));
  return updated;
}

export function updateSubscriptionPayoutWallet(subscriptionId: string, walletAddress: string): Subscription | null {
  if (!walletAddress.trim()) return null;
  const subscriptions = getStoredSubscriptions();
  const subscription = subscriptions.find((item) => item.id === subscriptionId);
  if (!subscription) return null;

  const updated: Subscription = {
    ...subscription,
    payoutWalletAddress: walletAddress.trim(),
  };
  saveStoredSubscriptions(subscriptions.map((item) => item.id === subscriptionId ? updated : item));
  return updated;
}