'use client';

import React from 'react';
import { type FeeStats, type MaxFeeLevel } from '@/lib/stellar/useFeeStats';

interface FeeStatsPanelProps {
  fees: FeeStats;
}

const LEVELS: { value: MaxFeeLevel; label: string; desc: string }[] = [
  { value: 'low', label: 'Low', desc: 'Min fee — may fail during congestion' },
  { value: 'standard', label: 'Standard', desc: 'p50 — recommended for most transactions' },
  { value: 'high', label: 'High', desc: 'p90 — fast inclusion during surge' },
  { value: 'custom', label: 'Custom', desc: 'Set your own max fee in stroops' },
];

export default function FeeStatsPanel({ fees }: FeeStatsPanelProps) {
  const { status, isLoading, feeLevel, setFeeLevel, customFee, setCustomFee, maxFeeXlm, isSurging } = fees;

  return (
    <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 dark:border-zinc-700 dark:bg-zinc-800/50 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
          Network fee settings
        </span>
        {isLoading ? (
          <span className="text-[11px] text-zinc-400 animate-pulse">Fetching fee stats…</span>
        ) : status ? (
          <span className={`text-[11px] font-medium ${status.status === 'healthy' ? 'text-emerald-600' : 'text-amber-600'}`}>
            {status.status === 'healthy' ? 'Horizon connected' : `Status: ${status.status}`}
          </span>
        ) : null}
      </div>

      {/* Surge warning */}
      {isSurging && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50/80 p-2.5 dark:border-amber-700/60 dark:bg-amber-900/20">
          <span className="text-amber-600 text-sm">⚡</span>
          <p className="text-[11px] text-amber-800 dark:text-amber-300">
            <strong>Surge pricing active.</strong> The network is congested. Use Standard or High fee to ensure your transaction lands.
          </p>
        </div>
      )}

      {/* Fee tier indicator */}
      {status && (
        <div className="grid grid-cols-3 gap-1.5 text-[11px]">
          {[
            { label: 'Base', stroops: status.baseFee, hint: 'Min' },
            { label: 'Standard', stroops: status.p50Fee, hint: 'p50' },
            { label: 'High', stroops: status.p90Fee, hint: 'p90' },
          ].map((tier) => (
            <div key={tier.label} className="rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 px-2 py-1.5 text-center">
              <div className="font-semibold text-zinc-900 dark:text-white">
                {tier.stroops ?? '—'} <span className="font-normal text-zinc-500">stroops</span>
              </div>
              <div className="text-zinc-500">{tier.hint} ({tier.label})</div>
            </div>
          ))}
        </div>
      )}

      {/* Fee level selector */}
      <div>
        <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
          Max base fee
        </label>
        <div className="grid grid-cols-4 gap-1">
          {LEVELS.map((l) => (
            <button
              key={l.value}
              type="button"
              title={l.desc}
              onClick={() => setFeeLevel(l.value)}
              className={`rounded-lg border py-1.5 text-[11px] font-semibold transition-all ${
                feeLevel === l.value
                  ? 'border-sky-500 bg-sky-50 text-sky-800 ring-1 ring-sky-400 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-600'
                  : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400'
              }`}
            >
              {l.label}
            </button>
          ))}
        </div>
        {feeLevel === 'custom' && (
          <div className="mt-2">
            <input
              type="number"
              min={100}
              step={100}
              value={customFee}
              onChange={(e) => setCustomFee(Math.max(100, parseInt(e.target.value) || 100))}
              className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-mono text-zinc-900 focus:border-sky-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
              placeholder="Stroops (min 100)"
            />
            <span className="text-[10px] text-zinc-400 mt-1 block">1 stroop = 0.0000001 XLM</span>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between pt-1 border-t border-zinc-200 dark:border-zinc-700">
        <span className="text-[11px] text-zinc-500">Max fee for this transaction</span>
        <span className="font-mono text-xs font-semibold text-zinc-900 dark:text-white">
          {maxFeeXlm} XLM
        </span>
      </div>
    </div>
  );
}
