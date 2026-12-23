/**
 * lib/data-export.ts
 *
 * Async export job management and account closure eligibility checks.
 * Surfaced through settings → Danger Zone.
 */

import { createLocalStore } from "./local-store";
import { INITIAL_PAYMENTS, INITIAL_PAYOUTS, INITIAL_REFUNDS } from "./mockData";
import { getAnalyticsInsightsFixture } from "./mocks/fixtures";
import type { AnalyticsRange } from "./types/analytics";

// ─── Export job ───────────────────────────────────────────────────────────────

export type ExportJobStatus = "idle" | "queued" | "in_progress" | "completed" | "failed";

export interface ExportJob {
  id: string;
  status: ExportJobStatus;
  /** Progress 0–100 */
  progress: number;
  /** ISO timestamp when the job started */
  startedAt: string;
  /** ISO timestamp when the job completed or failed */
  finishedAt?: string;
  /** Download URL when status === "completed" */
  downloadUrl?: string;
  errorMessage?: string;
}

export const exportJobStore = createLocalStore<ExportJob | null>(
  "facilpay_export_job",
  null,
);

export const useExportJob = exportJobStore.useStore;

/** Start a new export job. Simulates async progress updates. */
export function startExportJob(): ExportJob {
  const job: ExportJob = {
    id: `export_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    status: "queued",
    progress: 0,
    startedAt: new Date().toISOString(),
  };
  exportJobStore.set(job);
  return job;
}

/**
 * Simulate async export progress. In production this would poll a real API.
 * Calls `onProgress(job)` at each step; resolves when done.
 */
export async function runExportSimulation(
  onProgress: (job: ExportJob) => void,
): Promise<ExportJob> {
  const steps = [
    { status: "in_progress" as ExportJobStatus, progress: 10, delay: 300 },
    { status: "in_progress" as ExportJobStatus, progress: 30, delay: 500 },
    { status: "in_progress" as ExportJobStatus, progress: 60, delay: 600 },
    { status: "in_progress" as ExportJobStatus, progress: 85, delay: 400 },
    { status: "in_progress" as ExportJobStatus, progress: 100, delay: 300 },
  ];

  for (const step of steps) {
    await new Promise<void>((r) => setTimeout(r, step.delay));
    exportJobStore.set((prev) =>
      prev
        ? { ...prev, status: step.status, progress: step.progress }
        : prev,
    );
    const current = exportJobStore.get();
    if (current) onProgress(current);
  }

  exportJobStore.set((prev) =>
    prev
      ? {
          ...prev,
          status: "completed",
          progress: 100,
          finishedAt: new Date().toISOString(),
          downloadUrl: "/api/export/download?token=mock_export_token",
        }
      : prev,
  );

  const final = exportJobStore.get()!;
  onProgress(final);
  return final;
}

// ─── Account closure ──────────────────────────────────────────────────────────

export interface ClosureEligibility {
  eligible: boolean;
  reasons: string[];
}

export interface AccountBalance {
  usdc: number;
  xlm: number;
  eurc: number;
}

export interface PendingPayouts {
  count: number;
}

/**
 * Check if the account is eligible for closure.
 * Requires: zero balance across all assets, and no pending payouts.
 */
export function checkClosureEligibility(
  balance: AccountBalance,
  pendingPayouts: PendingPayouts,
): ClosureEligibility {
  const reasons: string[] = [];

  if (balance.usdc > 0) {
    reasons.push(`Account has an outstanding USDC balance of ${balance.usdc.toFixed(2)} USDC. Withdraw all funds first.`);
  }
  if (balance.xlm > 0) {
    reasons.push(`Account has an outstanding XLM balance of ${balance.xlm.toFixed(7)} XLM. Withdraw all funds first.`);
  }
  if (balance.eurc > 0) {
    reasons.push(`Account has an outstanding EURC balance of ${balance.eurc.toFixed(2)} EURC. Withdraw all funds first.`);
  }
  if (pendingPayouts.count > 0) {
    reasons.push(
      `There ${pendingPayouts.count === 1 ? "is" : "are"} ${pendingPayouts.count} pending payout${pendingPayouts.count === 1 ? "" : "s"} that must complete before closure.`,
    );
  }

  return { eligible: reasons.length === 0, reasons };
}

/**
 * Validate the two-factor code format (6 digits).
 * Returns true when the code matches the expected format.
 * The actual verification is done server-side; this is only a client-side
 * format guard.
 */
export function isValidTwoFactorCode(code: string): boolean {
  return /^\d{6}$/.test(code.trim());
}

/**
 * Validate that the user-typed business name matches the expected name exactly.
 */
export function isBusinessNameMatch(input: string, expectedName: string): boolean {
  return input.trim() === expectedName.trim();
}

// ─── Scheduled report summaries ──────────────────────────────────────────────

export type ReportFrequency = "daily" | "weekly" | "monthly";
export type ReportSection = "revenue" | "refunds" | "payouts" | "top_customers";

export const REPORT_SECTION_LIST: ReportSection[] = [
  "revenue",
  "refunds",
  "payouts",
  "top_customers",
];

export const REPORT_SECTIONS: Record<
  ReportSection,
  { label: string; description: string }
> = {
  revenue: {
    label: "Revenue",
    description: "Total settled payment volume and transaction count.",
  },
  refunds: {
    label: "Refunds",
    description: "Completed and pending refund totals and counts.",
  },
  payouts: {
    label: "Payouts",
    description: "Disbursed and in-flight payouts to settlement destinations.",
  },
  top_customers: {
    label: "Top customers",
    description: "Highest-volume customers during the reporting period.",
  },
};

export interface ReportTopCustomerRow {
  identifier: string;
  email?: string;
  paymentCount: number;
  total: number;
}

export interface ReportPreviewData {
  frequency: ReportFrequency;
  periodLabel: string;
  generatedAt: string;
  sections: ReportSection[];
  revenue?: {
    totalVolume: number;
    transactionCount: number;
    netVolume: number;
    currency: string;
  };
  refunds?: {
    totalAmount: number;
    refundCount: number;
    pendingCount: number;
    currency: string;
  };
  payouts?: {
    totalAmount: number;
    payoutCount: number;
    processingCount: number;
    currency: string;
  };
  topCustomers?: ReportTopCustomerRow[];
}

const FREQUENCY_TO_RANGE: Record<ReportFrequency, AnalyticsRange> = {
  daily: "7d",
  weekly: "7d",
  monthly: "30d",
};

const FREQUENCY_SCALE: Record<ReportFrequency, number> = {
  daily: 0.25,
  weekly: 1,
  monthly: 4,
};

const FREQUENCY_PERIOD_LABELS: Record<ReportFrequency, string> = {
  daily: "Last 24 hours",
  weekly: "Last 7 days",
  monthly: "Last 30 days",
};

/**
 * Generates a summary report preview from mock fixture data for the chosen
 * frequency and sections. Replace with a backend report endpoint when available.
 */
export function generateReportPreview(
  frequency: ReportFrequency,
  sections: ReportSection[],
  now: Date = new Date(),
): ReportPreviewData {
  const scale = FREQUENCY_SCALE[frequency];
  const round2 = (n: number) => Math.round(n * 100) / 100;

  const completedPayments = INITIAL_PAYMENTS.filter((p) => p.status === "completed");
  const baseRevenue = completedPayments.reduce((sum, p) => sum + p.amount, 0);
  const baseRefunds = INITIAL_REFUNDS.reduce((sum, r) => sum + r.amount, 0);
  const basePayouts = INITIAL_PAYOUTS.reduce((sum, p) => sum + p.amount, 0);

  const preview: ReportPreviewData = {
    frequency,
    periodLabel: FREQUENCY_PERIOD_LABELS[frequency],
    generatedAt: now.toISOString(),
    sections: [...sections],
  };

  if (sections.includes("revenue")) {
    const totalVolume = round2(baseRevenue * scale);
    const totalRefundsForNet = round2(baseRefunds * scale);
    preview.revenue = {
      totalVolume,
      transactionCount: Math.max(1, Math.round(completedPayments.length * scale)),
      netVolume: round2(Math.max(0, totalVolume - totalRefundsForNet)),
      currency: "USDC",
    };
  }

  if (sections.includes("refunds")) {
    preview.refunds = {
      totalAmount: round2(baseRefunds * scale),
      refundCount: Math.max(0, Math.round(INITIAL_REFUNDS.length * scale)),
      pendingCount: INITIAL_REFUNDS.filter((r) => r.status === "pending").length,
      currency: "USDC",
    };
  }

  if (sections.includes("payouts")) {
    preview.payouts = {
      totalAmount: round2(basePayouts * scale),
      payoutCount: Math.max(1, Math.round(INITIAL_PAYOUTS.length * scale)),
      processingCount: INITIAL_PAYOUTS.filter((p) => p.status === "processing").length,
      currency: "USDC",
    };
  }

  if (sections.includes("top_customers")) {
    const insights = getAnalyticsInsightsFixture(FREQUENCY_TO_RANGE[frequency]);
    preview.topCustomers = insights.topCustomers.slice(0, 5).map((c) => ({
      identifier: c.identifier,
      email: c.email,
      paymentCount: c.paymentCount,
      total: c.total,
    }));
  }

  return preview;
}
