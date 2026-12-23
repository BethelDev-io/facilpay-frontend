"use client";

import type { InvoiceRecord } from "@/lib/types";
import { getDaysOverdue, invoiceReminderSettingsStore, useInvoiceReminderSettings } from "@/lib/invoice-reminders";
import { useFormat } from "@/lib/i18n/use-format";

export default function InvoiceRemindersPanel({ invoices }: { invoices: InvoiceRecord[] }) {
  const f = useFormat();
  const settings = useInvoiceReminderSettings();

  const toggleSetting = (key: keyof typeof settings) => {
    invoiceReminderSettingsStore.set((current) => ({ ...current, [key]: !current[key] }));
  };

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h2 className="text-sm font-bold text-zinc-900 dark:text-white">Invoices &amp; reminders</h2>
          <p className="mt-1 text-xs text-zinc-500">Review unpaid invoices and open an email reminder draft for a customer.</p>
        </div>
        <fieldset className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-zinc-600 dark:text-zinc-300">
          <legend className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Automatic reminder schedule</legend>
          {([
            ["threeDaysBefore", "3 days before"],
            ["onDueDate", "On due date"],
            ["sevenDaysAfter", "7 days after"],
          ] as const).map(([key, label]) => (
            <label key={key} className="inline-flex items-center gap-1.5">
              <input type="checkbox" checked={settings[key]} onChange={() => toggleSetting(key)} />
              {label}
            </label>
          ))}
        </fieldset>
      </div>
      {invoices.length ? (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-y border-zinc-200 text-[10px] uppercase tracking-wide text-zinc-500 dark:border-zinc-800">
              <tr>
                <th className="py-2 pr-4">Invoice</th>
                <th className="py-2 pr-4">Customer</th>
                <th className="py-2 pr-4">Amount</th>
                <th className="py-2 pr-4">Due date</th>
                <th className="py-2 text-right">Reminder</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {invoices.map((invoice) => {
                const overdue = getDaysOverdue(invoice.dueDate);
                const invoiceId = invoice.invoiceNumber;
                const subject = encodeURIComponent(`Payment reminder: ${invoiceId}`);
                const body = encodeURIComponent(
                  `Hello,

This is a reminder that invoice ${invoiceId} for ${f.amount(invoice.amount, invoice.asset)} is due ${invoice.dueDate}.

Thank you.`
                );
                return (
                  <tr key={invoice.id}>
                    <td className="py-3 pr-4 font-mono font-semibold text-zinc-900 dark:text-white">{invoiceId}</td>
                    <td className="py-3 pr-4 text-zinc-600 dark:text-zinc-300">{invoice.customerEmail}</td>
                    <td className="py-3 pr-4 font-semibold text-zinc-800 dark:text-zinc-200">{f.amount(invoice.amount, invoice.asset)}</td>
                    <td className="py-3 pr-4">
                      <span>{invoice.dueDate}</span>
                      {overdue !== null && overdue > 0 && (
                        <span className="ml-2 inline-flex rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                          Overdue · {overdue} day{overdue === 1 ? "" : "s"}
                        </span>
                      )}
                    </td>
                    <td className="py-3 text-right">
                      <a href={`mailto:${encodeURIComponent(invoice.customerEmail)}?subject=${subject}&body=${body}`} className="inline-flex rounded-lg bg-[#000F24] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-zinc-800 dark:bg-[#55C2FF] dark:text-black">
                        Send reminder
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-4 rounded-xl bg-zinc-50 px-4 py-6 text-center text-xs text-zinc-500 dark:bg-zinc-800/50">
          No unpaid invoices with due dates.
        </p>
      )}
      <p className="mt-3 text-[11px] text-zinc-400">
        The reminder schedule is saved as a preference. Automated delivery requires an email service; manual reminders open your email app.
      </p>
    </section>
  );
}
