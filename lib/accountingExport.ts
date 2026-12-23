/**
 * lib/accountingExport.ts
 *
 * QuickBooks IIF and Xero CSV export formatters for reconciliation data.
 * Both formats map payments, refunds, fees and payouts to the columns
 * those platforms expect for direct import.
 */

import { triggerCsvDownload } from '@/lib/csvExport';
import type { ReconciliationActivity } from '@/lib/reconciliation';

export type AccountingFormat = 'generic' | 'quickbooks' | 'xero';

export const ACCOUNTING_FORMATS: { value: AccountingFormat; label: string }[] = [
  { value: 'generic', label: 'Generic CSV' },
  { value: 'quickbooks', label: 'QuickBooks (IIF-style CSV)' },
  { value: 'xero', label: 'Xero CSV' },
];

export const FIAT_CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'SGD', 'NGN'] as const;
export type FiatCurrency = (typeof FIAT_CURRENCIES)[number];

/** Approximate stablecoin → fiat rates (demo; production would call a price feed). */
const DEMO_RATES: Record<string, Record<FiatCurrency, number>> = {
  USDC: { USD: 1, EUR: 0.93, GBP: 0.79, CAD: 1.36, AUD: 1.53, SGD: 1.34, NGN: 1620 },
  EURC: { USD: 1.08, EUR: 1, GBP: 0.86, CAD: 1.47, AUD: 1.65, SGD: 1.45, NGN: 1750 },
  XLM: { USD: 0.12, EUR: 0.11, GBP: 0.095, CAD: 0.163, AUD: 0.183, SGD: 0.161, NGN: 194 },
};

function toFiat(amount: number, asset: string, currency: FiatCurrency): number {
  const rate = DEMO_RATES[asset.toUpperCase()]?.[currency] ?? 1;
  return Math.round(amount * rate * 100) / 100;
}

function isoDate(iso: string): string {
  return iso.slice(0, 10);
}

function esc(value: string | number): string {
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function row(cells: (string | number)[]): string {
  return cells.map(esc).join(',');
}

// ─── QuickBooks ───────────────────────────────────────────────────────────────

/**
 * QuickBooks-compatible CSV.
 *
 * Column order follows the standard QB "Journal Entry" import template:
 * Date | Num (Ref) | Name | Memo | Account | Debit | Credit | Currency | ExchangeRate
 *
 * Payments → Credit to "FacilPay Revenue", Debit to "FacilPay Clearing"
 * Refunds  → reverse of payments
 * Payouts  → Debit to "FacilPay Clearing", Credit to "Bank / Withdrawal"
 * Fees     → recorded as separate debit lines when facilpayFee is present (via memo)
 */
export function generateQuickBooksCsv(
  activities: ReconciliationActivity[],
  currency: FiatCurrency,
  startDate?: string,
  endDate?: string,
): string {
  const filtered = filterByDate(activities, startDate, endDate);

  const header = row([
    '!TRNS',
    'TRNSTYPE', 'DATE', 'ACCNT', 'NAME', 'AMOUNT', 'DOCNUM', 'MEMO', 'CURRENCY', 'EXCH',
  ]);

  const lines: string[] = [
    '!TRNS\tTRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tDOCNUM\tMEMO\tCURRENCY',
    '!SPL\tSPLTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tDOCNUM\tMEMO\tCURRENCY',
    '!ENDTRNS',
  ];

  // IIF is tab-delimited; we output CSV that QB Desktop can also import via "Advanced Import"
  const csvHeader = row([
    'Date', 'Transaction Type', 'Reference', 'Account', 'Name', `Amount (${currency})`,
    'Crypto Amount', 'Asset', 'Exchange Rate', 'Memo',
  ]);
  const csvRows: string[] = [csvHeader];

  for (const act of filtered) {
    const fiat = toFiat(Math.abs(act.amount), act.asset, currency);
    const rate = DEMO_RATES[act.asset.toUpperCase()]?.[currency] ?? 1;
    const isDebit = act.amount < 0; // refunds + payouts are negative
    const type = act.type;

    if (type === 'Payment') {
      csvRows.push(row([
        isoDate(act.date), 'Sales Receipt', act.reference,
        'FacilPay Clearing', 'FacilPay Merchant',
        fiat, act.amount, act.asset, rate,
        `FacilPay payment ${act.id}`,
      ]));
    } else if (type === 'Refund') {
      csvRows.push(row([
        isoDate(act.date), 'Credit Memo', act.reference,
        'FacilPay Clearing', 'FacilPay Merchant',
        -fiat, act.amount, act.asset, rate,
        `FacilPay refund ${act.id}`,
      ]));
    } else if (type === 'Payout') {
      csvRows.push(row([
        isoDate(act.date), 'Transfer', act.reference,
        'Bank / Settlement Account', 'FacilPay Merchant',
        -fiat, act.amount, act.asset, rate,
        `FacilPay payout ${act.id}`,
      ]));
    }
  }

  return [lines.join('\r\n'), '', csvRows.join('\r\n')].join('\r\n');
}

// ─── Xero ─────────────────────────────────────────────────────────────────────

/**
 * Xero Bank Statement CSV import format.
 *
 * Required columns: Date | Amount | Payee | Description | Reference | Currency
 * Optional:         ExchangeRate | CheckNo | Particulars | Code | Details | Analysis
 *
 * Positive amounts = money in (payments).
 * Negative amounts = money out (refunds, payouts).
 */
export function generateXeroCsv(
  activities: ReconciliationActivity[],
  currency: FiatCurrency,
  startDate?: string,
  endDate?: string,
): string {
  const filtered = filterByDate(activities, startDate, endDate);

  const csvRows: string[] = [
    row(['Date', `Amount (${currency})`, 'Payee', 'Description', 'Reference', 'Currency', 'Exchange Rate']),
  ];

  for (const act of filtered) {
    const fiat = toFiat(act.amount, act.asset, currency); // preserves sign
    const rate = DEMO_RATES[act.asset.toUpperCase()]?.[currency] ?? 1;
    const payee =
      act.type === 'Payment' ? 'Customer Payment' :
      act.type === 'Refund' ? 'Customer Refund' :
      'FacilPay Withdrawal';
    const description =
      act.type === 'Payment' ? `Payment received (${act.asset})` :
      act.type === 'Refund' ? `Refund issued (${act.asset})` :
      `Payout / withdrawal (${act.asset})`;

    csvRows.push(row([
      isoDate(act.date),
      fiat,
      payee,
      description,
      act.reference || act.id,
      act.asset,
      rate,
    ]));
  }

  return csvRows.join('\r\n');
}

// ─── Generic ──────────────────────────────────────────────────────────────────

export function generateGenericReconciliationCsv(
  activities: ReconciliationActivity[],
  currency: FiatCurrency,
  startDate?: string,
  endDate?: string,
): string {
  const filtered = filterByDate(activities, startDate, endDate);

  const csvRows: string[] = [
    row(['Date', 'Type', 'ID', 'Reference', 'Asset', 'Crypto Amount', `Fiat Amount (${currency})`, 'Exchange Rate']),
  ];

  for (const act of filtered) {
    const fiat = toFiat(act.amount, act.asset, currency);
    const rate = DEMO_RATES[act.asset.toUpperCase()]?.[currency] ?? 1;
    csvRows.push(row([isoDate(act.date), act.type, act.id, act.reference || '', act.asset, act.amount, fiat, rate]));
  }

  return csvRows.join('\r\n');
}

// ─── Dispatcher ──────────────────────────────────────────────────────────────

export function downloadAccountingExport(
  format: AccountingFormat,
  activities: ReconciliationActivity[],
  currency: FiatCurrency,
  startDate?: string,
  endDate?: string,
): void {
  const dateLabel = new Date().toISOString().slice(0, 10);
  let content: string;
  let filename: string;

  if (format === 'quickbooks') {
    content = generateQuickBooksCsv(activities, currency, startDate, endDate);
    filename = `facilpay-quickbooks-${dateLabel}.csv`;
  } else if (format === 'xero') {
    content = generateXeroCsv(activities, currency, startDate, endDate);
    filename = `facilpay-xero-${dateLabel}.csv`;
  } else {
    content = generateGenericReconciliationCsv(activities, currency, startDate, endDate);
    filename = `facilpay-reconciliation-${dateLabel}.csv`;
  }

  triggerCsvDownload(content, filename);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function filterByDate(
  activities: ReconciliationActivity[],
  startDate?: string,
  endDate?: string,
): ReconciliationActivity[] {
  return activities.filter((act) => {
    const date = act.date.slice(0, 10);
    if (startDate && date < startDate) return false;
    if (endDate && date > endDate) return false;
    return true;
  });
}
