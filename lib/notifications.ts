"use client";

import { useEffect } from "react";
import { createLocalStore } from "./local-store";
import type { ReportFrequency, ReportSection } from "./data-export";

export const NOTIFICATION_TYPES = {
  payment_received: { icon: "💰", label: "Payment received", href: "/payments" },
  refund_completed: { icon: "↩️", label: "Refund completed", href: "/refunds" },
  refund_failed: { icon: "↩️", label: "Refund failed", href: "/refunds" },
  webhook_failing: { icon: "⚠️", label: "Webhook endpoint failing", href: "/settings/webhooks" },
  escrow_dispute: { icon: "⚖️", label: "Escrow dispute raised", href: "/escrow" },
  escrow_releasing: { icon: "⚖️", label: "Escrow releasing soon", href: "/escrow" },
  team_joined: { icon: "👥", label: "Team member joined", href: "/settings/team" },
  api_key_expiring: { icon: "🔑", label: "API key expiring soon", href: "/settings/api-keys" },
  new_device_login: { icon: "🔐", label: "New device sign-in", href: "/settings/security" },
  low_balance_alert: { icon: "🪫", label: "Low balance alert", href: "/balances" },
  large_payment_alert: { icon: "💸", label: "Large payment alert", href: "/payments" },
} as const;
export type NotificationType = keyof typeof NOTIFICATION_TYPES;

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  href: string;
  amount?: number;
  createdAt: string;
  read: boolean;
}

export interface NotificationPrefs {
  channels: Record<NotificationType, { inApp: boolean; email: boolean }>;
  paymentThreshold: number;
}

const TYPES = Object.keys(NOTIFICATION_TYPES) as NotificationType[];

export const DEFAULT_PREFS: NotificationPrefs = {
  paymentThreshold: 0,
  channels: Object.fromEntries(TYPES.map((t) => [t, { inApp: true, email: t !== "payment_received" }])) as NotificationPrefs["channels"],
};

export const notificationStore = createLocalStore<AppNotification[]>("facilpay_notifications", []);
export const prefsStore = createLocalStore<NotificationPrefs>("facilpay_notification_prefs", DEFAULT_PREFS);

export const useNotifications = notificationStore.useStore;

// ─── Per-asset low balance / large payment thresholds (issue #132) ────────────

export interface AssetThreshold {
  /** Alert when the available balance drops below this amount. 0 disables the alert. */
  lowBalance: number;
  /** Alert when a single payment in this asset is at or above this amount. 0 disables the alert. */
  largePayment: number;
}

const DEFAULT_ASSET_THRESHOLDS: Record<string, AssetThreshold> = {
  USDC: { lowBalance: 1000, largePayment: 5000 },
  XLM: { lowBalance: 2000, largePayment: 10000 },
  EURC: { lowBalance: 1000, largePayment: 5000 },
};

export const assetThresholdsStore = createLocalStore<Record<string, AssetThreshold>>(
  "facilpay_asset_thresholds",
  DEFAULT_ASSET_THRESHOLDS,
);
export const useAssetThresholds = assetThresholdsStore.useStore;

export function thresholdFor(assetCode: string): AssetThreshold {
  return assetThresholdsStore.get()[assetCode] ?? { lowBalance: 0, largePayment: 0 };
}

/** Tracks which assets currently have an active low-balance alert, so we only re-alert after balance recovers above the threshold and drops again. */
const balanceAlertStateStore = createLocalStore<Record<string, boolean>>("facilpay_balance_alert_state", {});

function pushNotification(n: Omit<AppNotification, "id" | "createdAt" | "read">) {
  notificationStore.set((list) => [
    { ...n, id: Math.random().toString(36).slice(2, 10), createdAt: new Date().toISOString(), read: false },
    ...list,
  ]);
}

/** Call whenever balances are loaded/refreshed. Fires at most once per crossing until the balance recovers above the threshold. */
export function checkLowBalance(assetCode: string, availableBalance: number) {
  const threshold = thresholdFor(assetCode);
  const state = balanceAlertStateStore.get();
  const isBelow = threshold.lowBalance > 0 && availableBalance < threshold.lowBalance;

  if (isBelow && !state[assetCode]) {
    balanceAlertStateStore.set((prev) => ({ ...prev, [assetCode]: true }));
    pushNotification({
      type: "low_balance_alert",
      title: NOTIFICATION_TYPES.low_balance_alert.label,
      body: `Your ${assetCode} balance (${availableBalance.toLocaleString()}) dropped below your alert threshold of ${threshold.lowBalance.toLocaleString()}.`,
      href: NOTIFICATION_TYPES.low_balance_alert.href,
      amount: availableBalance,
    });
  } else if (!isBelow && state[assetCode]) {
    // Crossed back above the threshold; resets so the next drop alerts again.
    balanceAlertStateStore.set((prev) => ({ ...prev, [assetCode]: false }));
  }
}

/** Call for each new incoming payment. Large-payment alerts fire every time, since each payment is a distinct event. */
export function checkLargePayment(assetCode: string, amount: number) {
  const threshold = thresholdFor(assetCode);
  if (threshold.largePayment > 0 && amount >= threshold.largePayment) {
    pushNotification({
      type: "large_payment_alert",
      title: NOTIFICATION_TYPES.large_payment_alert.label,
      body: `A payment of ${amount.toLocaleString()} ${assetCode} exceeded your large payment threshold of ${threshold.largePayment.toLocaleString()}.`,
      href: NOTIFICATION_TYPES.large_payment_alert.href,
      amount,
    });
  }
}

/** Channel settings for a type, falling back to defaults for types added after the prefs were saved. */
export function channelPrefs(prefs: NotificationPrefs, type: NotificationType) {
  return prefs.channels[type] ?? DEFAULT_PREFS.channels[type];
}
export const useNotificationPrefs = prefsStore.useStore;

export function markRead(id: string) {
  notificationStore.set((list) => list.map((n) => (n.id === id ? { ...n, read: true } : n)));
}

export function markAllRead() {
  notificationStore.set((list) => list.map((n) => ({ ...n, read: true })));
}

export function unreadLabel(count: number): string | null {
  return count <= 0 ? null : count > 9 ? "9+" : String(count);
}

/** Applies in-app preferences and the payment threshold. */
export function isVisible(n: AppNotification, prefs: NotificationPrefs): boolean {
  if (!channelPrefs(prefs, n.type).inApp) return false;
  if (n.type === "payment_received" && (n.amount ?? 0) < prefs.paymentThreshold) return false;
  return true;
}

// ─── Mock backend ─────────────────────────────────────────────────────────────

const SAMPLES: Record<NotificationType, (amt: number) => string> = {
  payment_received: (a) => `You received ${a} USDC.`,
  refund_completed: () => "A refund was settled on-chain.",
  refund_failed: () => "A refund could not be submitted. Check the destination account.",
  webhook_failing: () => "Your endpoint returned 5xx for the last 5 deliveries.",
  escrow_dispute: () => "A customer opened a dispute on an escrow payment.",
  escrow_releasing: () => "An escrow payment releases in 24 hours.",
  team_joined: () => "A new teammate accepted their invitation.",
  api_key_expiring: () => "A live API key expires in 7 days.",
  new_device_login: () => "New sign-in from Chrome on Windows near Abuja, NG. Not you? Revoke it in Security settings.",
  low_balance_alert: () => "An asset balance dropped below your configured alert threshold.",
  large_payment_alert: (a) => `A payment of ${a} exceeded your large payment threshold.`,
};

function mockNotification(createdAt = new Date()): AppNotification {
  const type = TYPES[Math.floor(Math.random() * TYPES.length)];
  const amount = Math.round(Math.random() * 2000);
  const id = Math.random().toString(36).slice(2, 10);
  return {
    id,
    type,
    title: NOTIFICATION_TYPES[type].label,
    body: SAMPLES[type](amount),
    href: NOTIFICATION_TYPES[type].href,
    amount: type === "payment_received" ? amount : undefined,
    createdAt: createdAt.toISOString(),
    read: false,
  };
}

/** Mocked `GET /notifications?since=` — replace with a real fetch / SSE when available. */
async function fetchNew(): Promise<AppNotification[]> {
  if (Math.random() >= 0.4) return [];
  const notification = mockNotification();
  if (notification.type === "payment_received" && notification.amount != null) {
    // A simulated incoming payment also runs the large-payment threshold check (#132).
    checkLargePayment("USDC", notification.amount);
  }
  return [notification];
}

const POLL_MS = 30_000;
let pollers = 0;
let timer: ReturnType<typeof setInterval> | undefined;

/** Starts polling (shared across subscribers) so new notifications appear without reload. */
export function useNotificationPolling() {
  useEffect(() => {
    if (notificationStore.get().length === 0) {
      const now = Date.now();
      notificationStore.set(Array.from({ length: 12 }, (_, i) => ({ ...mockNotification(new Date(now - i * 3_600_000)), read: i > 3 })));
    }
    if (pollers++ === 0) {
      timer = setInterval(async () => {
        const fresh = await fetchNew();
        if (fresh.length) notificationStore.set((list) => [...fresh, ...list].slice(0, 200));
      }, POLL_MS);
    }
    return () => {
      if (--pollers === 0) clearInterval(timer);
    };
  }, []);
}

// ─── Scheduled summary reports ────────────────────────────────────────────────

export interface ReportSchedule {
  id: string;
  name: string;
  frequency: ReportFrequency;
  /** 0 (Sunday) – 6 (Saturday); only used when frequency === "weekly". */
  dayOfWeek?: number;
  /** 1–28; only used when frequency === "monthly". */
  dayOfMonth?: number;
  /** HH:MM in UTC (24-hour format). */
  timeUtc: string;
  sections: ReportSection[];
  /** Team member emails and/or external email addresses. */
  recipients: string[];
  enabled: boolean;
  lastSentAt: string | null;
  nextSendAt: string;
  createdAt: string;
}

export const REPORT_WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidReportEmail(email: string): boolean {
  return EMAIL_PATTERN.test(email.trim());
}

/** Validates and normalises a list of recipient email addresses. */
export function validateReportRecipients(recipients: string[]): {
  valid: string[];
  invalid: string[];
} {
  const seen = new Set<string>();
  const valid: string[] = [];
  const invalid: string[] = [];

  for (const raw of recipients) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (isValidReportEmail(trimmed)) {
      valid.push(trimmed);
    } else {
      invalid.push(trimmed);
    }
  }

  return { valid, invalid };
}

/** Computes the next scheduled UTC ISO timestamp strictly after `from`. */
export function computeNextReportSend(
  frequency: ReportFrequency,
  dayOfWeek: number | undefined,
  dayOfMonth: number | undefined,
  timeUtc = "08:00",
  from: Date = new Date(),
): string {
  const [hStr, mStr] = timeUtc.split(":");
  const hours = Math.min(Math.max(Number(hStr) || 0, 0), 23);
  const minutes = Math.min(Math.max(Number(mStr) || 0, 0), 59);

  const next = new Date(from);
  next.setUTCHours(hours, minutes, 0, 0);

  if (frequency === "daily") {
    if (next <= from) next.setUTCDate(next.getUTCDate() + 1);
    return next.toISOString();
  }

  if (frequency === "weekly") {
    const target = dayOfWeek ?? 1;
    let diff = (target - next.getUTCDay() + 7) % 7;
    if (diff === 0 && next <= from) diff = 7;
    next.setUTCDate(next.getUTCDate() + diff);
    return next.toISOString();
  }

  // monthly
  const target = Math.min(Math.max(dayOfMonth ?? 1, 1), 28);
  next.setUTCDate(target);
  if (next <= from) {
    next.setUTCMonth(next.getUTCMonth() + 1);
    next.setUTCDate(target);
  }
  return next.toISOString();
}

const DEFAULT_REPORT_SCHEDULES: ReportSchedule[] = [
  {
    id: "rpt_weekly_owner",
    name: "Weekly owner summary",
    frequency: "weekly",
    dayOfWeek: 1,
    timeUtc: "08:00",
    sections: ["revenue", "refunds", "payouts", "top_customers"],
    recipients: ["owner@facilpay.io"],
    enabled: true,
    lastSentAt: null,
    nextSendAt: computeNextReportSend("weekly", 1, undefined, "08:00"),
    createdAt: "2026-09-01T08:00:00.000Z",
  },
];

export const reportSchedulesStore = createLocalStore<ReportSchedule[]>(
  "facilpay_report_schedules",
  DEFAULT_REPORT_SCHEDULES,
);
export const useReportSchedules = reportSchedulesStore.useStore;

export interface ReportScheduleInput {
  name: string;
  frequency: ReportFrequency;
  dayOfWeek?: number;
  dayOfMonth?: number;
  timeUtc: string;
  sections: ReportSection[];
  recipients: string[];
  enabled: boolean;
}

export function addReportSchedule(input: ReportScheduleInput): ReportSchedule {
  const schedule: ReportSchedule = {
    id: `rpt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: input.name.trim(),
    frequency: input.frequency,
    dayOfWeek: input.frequency === "weekly" ? (input.dayOfWeek ?? 1) : undefined,
    dayOfMonth: input.frequency === "monthly" ? (input.dayOfMonth ?? 1) : undefined,
    timeUtc: input.timeUtc || "08:00",
    sections: [...input.sections],
    recipients: validateReportRecipients(input.recipients).valid,
    enabled: input.enabled,
    lastSentAt: null,
    nextSendAt: computeNextReportSend(
      input.frequency,
      input.dayOfWeek,
      input.dayOfMonth,
      input.timeUtc,
    ),
    createdAt: new Date().toISOString(),
  };
  reportSchedulesStore.set((prev) => [schedule, ...prev]);
  return schedule;
}

export function updateReportSchedule(
  id: string,
  input: ReportScheduleInput,
): ReportSchedule | null {
  let updated: ReportSchedule | null = null;
  reportSchedulesStore.set((prev) =>
    prev.map((s) => {
      if (s.id !== id) return s;
      updated = {
        ...s,
        name: input.name.trim(),
        frequency: input.frequency,
        dayOfWeek: input.frequency === "weekly" ? (input.dayOfWeek ?? 1) : undefined,
        dayOfMonth: input.frequency === "monthly" ? (input.dayOfMonth ?? 1) : undefined,
        timeUtc: input.timeUtc || "08:00",
        sections: [...input.sections],
        recipients: validateReportRecipients(input.recipients).valid,
        enabled: input.enabled,
        nextSendAt: computeNextReportSend(
          input.frequency,
          input.dayOfWeek,
          input.dayOfMonth,
          input.timeUtc,
        ),
      };
      return updated;
    }),
  );
  return updated;
}

export function toggleReportSchedule(id: string) {
  reportSchedulesStore.set((prev) =>
    prev.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s)),
  );
}

export function deleteReportSchedule(id: string) {
  reportSchedulesStore.set((prev) => prev.filter((s) => s.id !== id));
}

export function recordReportPreviewSent(id: string, sentAt: string = new Date().toISOString()) {
  reportSchedulesStore.set((prev) =>
    prev.map((s) => (s.id === id ? { ...s, lastSentAt: sentAt } : s)),
  );
}
