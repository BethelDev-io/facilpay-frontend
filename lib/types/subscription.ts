/**
 * lib/types/subscription.ts
 *
 * Recurring plans and customer subscriptions.
 */

import type { AssetType } from "./asset";

export type BillingInterval = "weekly" | "monthly" | "quarterly" | "yearly";
export type SubscriptionStatus = "ACTIVE" | "PAST_DUE" | "PAUSED" | "CANCELLED";

export interface SubscriptionPayment {
  id: string;
  date: string;
  amount: number;
  asset: AssetType;
  status: "PAID" | "FAILED" | "PENDING";
}

export interface RecurringPlan {
  id: string;
  name: string;
  description: string;
  amount: number;
  asset: AssetType;
  interval: BillingInterval;
  status: "ACTIVE" | "ARCHIVED";
  createdAt: string;
}

export interface Subscription {
  id: string;
  customerName: string;
  customerEmail: string;
  portalToken?: string;
  payoutWalletAddress?: string;
  cancelAtPeriodEnd?: boolean;
  paymentHistory?: SubscriptionPayment[];
  planId: string;
  amount: number;
  asset: AssetType;
  interval: BillingInterval;
  status: SubscriptionStatus;
  startedAt: string;
  cancelledAt?: string;
  nextBillingAt: string | null;
  lastPaymentStatus: "PAID" | "FAILED" | "PENDING" | null;
}
