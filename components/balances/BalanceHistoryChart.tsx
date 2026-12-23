'use client';

import { useMemo, useState } from 'react';
import { ChartDataTable } from '@/components/ui/chart-data-table';
import { getFiatEstimate } from '@/lib/stellar/prices';
import { buildBalanceHistorySeries, type BalanceHistoryRange } from '@/lib/stellar/balance-history';
import type { FormattedBalance, HorizonBalanceEffect } from '@/lib/stellar/horizon';
import { useFormat } from '@/lib/i18n/use-format';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export default function BalanceHistoryChart({
  balances,
  effects,
}: {
  balances: FormattedBalance[];
  effects: HorizonBalanceEffect[];
  error?: string | null;
}) {
  const f = useFormat();
  const assetKey = (balance: FormattedBalance) => balance.isNative
    ? 'XLM:native'
    : `${balance.assetCode}:${balance.assetIssuer ?? ''}`;
  const [range, setRange] = useState<BalanceHistoryRange>(30);
  const [display, setDisplay] = useState<'asset' | 'fiat'>('asset');
  const [selectedAssetKey, setSelectedAssetKey] = useState(() => balances[0] ? assetKey(balances[0]) : '');
  const selectedBalance = balances.find((balance) => assetKey(balance) === selectedAssetKey) ?? balances[0];
  const series = useMemo(
    () => selectedBalance ? buildBalanceHistorySeries(selectedBalance, effects, range) : [],
    error, range) : [],
    [effects, range, selectedBalance]
  );
  const unitPrice = selectedBalance ? getFiatEstimate(selectedBalance.assetCode, 1).unitPrice : null;
  const isFiatUnavailable = display === 'fiat' && unitPrice === null;
  const chartData = series.map((point) => ({
    ...point,
    value: display === 'fiat' && unitPrice !== null
      ? point.balance * unitPrice
      : point.balance,
  }));

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-sm font-bold text-zinc-900 dark:text-white">Balance history</h2>
          <p className="mt-1 text-xs text-zinc-500">Daily balances reconstructed from Stellar account effects.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="sr-only" htmlFor="balance-history-asset">Asset</label>
          <select id="balance-history-asset" value={selectedBalance ? assetKey(selectedBalance) : ''} onChange={(event) => setSelectedAssetKey(event.target.value)} className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-800 dark:text-white">
            {balances.map((balance) => {
              const duplicateCode = balances.some((candidate) =>
                candidate.assetCode === balance.assetCode && assetKey(candidate) !== assetKey(balance)
              );
              return <option key={assetKey(balance)} value={assetKey(balance)}>{balance.assetCode}{duplicateCode && balance.assetIssuer ? ` · ${balance.assetIssuer.slice(0, 5)}…${balance.assetIssuer.slice(-4)}` : ''}</option>;
            })}
          </select>
          <div className="inline-flex rounded-lg border border-zinc-200 p-0.5 dark:border-zinc-700" aria-label="Balance display">
            {(['asset', 'fiat'] as const).map((value) => (
              <button key={value} type="button" aria-pressed={display === value} onClick={() => setDisplay(value)} className={`rounded-md px-2.5 py-1 text-xs font-medium ${display === value ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'text-zinc-500'}`}>
                {value === 'asset' ? 'Asset units' : 'Fiat'}
              </button>
            ))}
          </div>
          <div className="inline-flex rounded-lg border border-zinc-200 p-0.5 dark:border-zinc-700" aria-label="History range">
            {([7, 30, 90] as const).map((value) => (
              <button key={value} type="button" aria-pressed={range === value} onClick={() => setRange(value)} className={`rounded-md px-2.5 py-1 text-xs font-medium ${range === value ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'text-zinc-500'}`}>
                {value}d
              </button>
            ))}
          </div>
        </div>
      </div>
      {isFiatUnavailable && <p className="mt-4 text-xs text-amber-700">Fiat pricing is unavailable for this asset; showing asset units.</p>}
      {error && <p role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">Could not load balance history: {error}</p>}
      {!error && selectedBalance && (
        <div className="mt-4 h-64" role="img" aria-label={`${selectedBalance.assetCode} balance history for the last ${range} days`}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} stroke="var(--muted)" minTickGap={24} />
              <YAxis tickLine={false} axisLine={false} stroke="var(--muted)" width={72} tickFormatter={(value: number) => display === 'fiat' && !isFiatUnavailable ? f.fiat(value, 'USD', { compact: true }) : f.number(value, { maximumFractionDigits: 2 })} />
              <Tooltip formatter={(value: number) => display === 'fiat' && !isFiatUnavailable ? f.fiat(value, 'USD') : `${f.number(value, { maximumFractionDigits: 7 })} ${selectedBalance.assetCode}`} contentStyle={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', borderRadius: 12 }} />
              <Line type="monotone" dataKey="value" name={selectedBalance.assetCode} stroke="#20a7ee" strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      {!error && <ChartDataTable
        caption={`${selectedBalance?.assetCode ?? 'Asset'} daily balance history`}
        rows={chartData}
        rowKey={(point) => point.date}
        columns={[
          { key: 'date', header: 'Date' },
          { key: 'value', header: display === 'fiat' ? 'Balance (USD)' : `Balance (${selectedBalance?.assetCode ?? ''})`, align: 'right', cell: (point) => point.value == null ? 'Price unavailable' : display === 'fiat' ? f.fiat(point.value, 'USD') : f.number(point.value, { maximumFractionDigits: 7 }) },
        ]}
      />}
    </section>
  );
}
