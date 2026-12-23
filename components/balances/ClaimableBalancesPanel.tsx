'use client';

import React, { useState } from 'react';
import { ClaimableBalance } from '@/lib/stellar/horizon';
import { StrKey } from '@/lib/stellar/strkey';
import { useFormat } from '@/lib/i18n/use-format';

interface ClaimableBalancesPanelProps {
  claimableBalances: ClaimableBalance[];
  existingAssetCodes: string[];
  onClaim: (balance: ClaimableBalance, needsTrustline: boolean) => Promise<void>;
}

export default function ClaimableBalancesPanel({
  claimableBalances,
  existingAssetCodes,
  onClaim,
}: ClaimableBalancesPanelProps) {
  const f = useFormat();
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [claimedIds, setClaimedIds] = useState<Set<string>>(new Set());

  const pending = claimableBalances.filter((b) => !claimedIds.has(b.id));

  if (pending.length === 0) return null;

  const handleClaim = async (balance: ClaimableBalance) => {
    const needsTrustline =
      balance.assetCode !== 'XLM' && !existingAssetCodes.includes(balance.assetCode);
    setClaimingId(balance.id);
    try {
      await onClaim(balance, needsTrustline);
      setClaimedIds((prev) => new Set([...prev, balance.id]));
    } finally {
      setClaimingId(null);
    }
  };

  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50/60 shadow-sm dark:border-amber-900/60 dark:bg-amber-950/20">
      <div className="border-b border-amber-200/60 px-6 py-4 dark:border-amber-900/40">
        <div className="flex items-center gap-2">
          <span className="text-amber-600 text-base">📬</span>
          <div>
            <h2 className="text-sm font-bold text-amber-900 dark:text-amber-200 uppercase tracking-wider">
              Claimable Balances
            </h2>
            <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">
              Payments sent without an active trustline are held as claimable balances. Claim them to receive the funds.
            </p>
          </div>
          <span className="ml-auto flex h-6 w-6 items-center justify-center rounded-full bg-amber-500 text-[11px] font-bold text-white">
            {pending.length}
          </span>
        </div>
      </div>

      <div className="divide-y divide-amber-200/50 dark:divide-amber-900/30">
        {pending.map((balance) => {
          const isClaiming = claimingId === balance.id;
          const needsTrustline =
            balance.assetCode !== 'XLM' && !existingAssetCodes.includes(balance.assetCode);
          const amount = parseFloat(balance.amount);

          return (
            <div key={balance.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 px-6 py-4">
              {/* Asset + Amount */}
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 font-bold text-xs text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">
                  {balance.assetCode.slice(0, 3)}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-zinc-900 dark:text-white">
                      {f.amount(amount, balance.assetCode)}
                    </span>
                    {needsTrustline && (
                      <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-950 dark:text-sky-300">
                        Trustline needed
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-zinc-500 font-mono mt-0.5">
                    <span className="text-zinc-400">Sponsor: </span>
                    {StrKey.truncateAddress(balance.sponsor, 6, 6)}
                  </div>
                  {balance.assetIssuer && (
                    <div className="text-[11px] text-zinc-500 font-mono">
                      <span className="text-zinc-400">Issuer: </span>
                      {StrKey.truncateAddress(balance.assetIssuer, 6, 6)}
                    </div>
                  )}
                  {balance.lastModifiedAt && (
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      {new Date(balance.lastModifiedAt).toLocaleDateString()}
                    </div>
                  )}
                </div>
              </div>

              {/* Actions */}
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={balance.stellarExpertUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-lg border border-amber-200 bg-white px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50 dark:border-amber-800 dark:bg-amber-900/30 dark:text-amber-300"
                >
                  View
                </a>
                <button
                  type="button"
                  onClick={() => void handleClaim(balance)}
                  disabled={isClaiming}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-amber-600 disabled:opacity-60"
                >
                  {isClaiming ? (
                    <>
                      <svg className="h-3.5 w-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                      </svg>
                      {needsTrustline ? 'Adding trustline…' : 'Claiming…'}
                    </>
                  ) : (
                    <>
                      <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
                      </svg>
                      {needsTrustline ? 'Add Trustline & Claim' : 'Claim'}
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
