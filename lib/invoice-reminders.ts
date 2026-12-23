"use client";

import { createLocalStore } from "@/lib/local-store";

export interface InvoiceReminderSettings {
  threeDaysBefore: boolean;
  onDueDate: boolean;
  sevenDaysAfter: boolean;
}

export const DEFAULT_INVOICE_REMINDER_SETTINGS: InvoiceReminderSettings = {
  threeDaysBefore: true,
  onDueDate: true,
  sevenDaysAfter: true,
};

export const invoiceReminderSettingsStore = createLocalStore(
  "facilpay_invoice_reminder_settings",
  DEFAULT_INVOICE_REMINDER_SETTINGS
);
export const useInvoiceReminderSettings = invoiceReminderSettingsStore.useStore;

export function getDaysOverdue(dueDate?: string | null, now = new Date()): number | null {
  if (!dueDate) return null;
  const due = Date.parse(`${dueDate.slice(0, 10)}T00:00:00.000Z`);
  if (!Number.isFinite(due)) return null;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return today > due ? Math.floor((today - due) / 86_400_000) : 0;
}
