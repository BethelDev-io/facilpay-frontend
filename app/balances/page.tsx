'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import DashboardLayout from '@/components/DashboardLayout';
import AccountOverviewWidget from '@/components/balances/AccountOverviewWidget';
import BalancesTable from '@/components/balances/BalancesTable';
import TrustlinesCard from '@/components/balances/TrustlinesCard';
import AccountActivityTable from '@/components/balances/AccountActivityTable';
import BalanceHistoryChart from '@/components/balances/BalanceHistoryChart';
import AddTrustlineModal from '@/components/balances/AddTrustlineModal';
import ClaimableBalancesPanel from '@/components/balances/ClaimableBalancesPanel';
import {
  FormattedBalance,
  HorizonBalanceEffect,
  HorizonOperation,
  calculateXlmReserve,
  fetchAccountEffects,
  fetchAccountOperations,
  fetchHorizonAccount,
  fundWithFriendbot,
  parseHorizonBalances,
  fetchClaimableBalances,
  type ClaimableBalance,
} from '@/lib/stellar/horizon';
import { calculateTotalPortfolioUsd } from '@/lib/stellar/prices';
import { useFormat } from '@/lib/i18n/use-format';
import { checkLowBalance, useAssetThresholds, assetThresholdsStore, type AssetThreshold } from '@/lib/notifications';
import { useToast } from '@/components/ui/toast';
import {
  type NetworkMode,
  getStoredNetworkMode,
  isFriendbotAvailable,
} from '@/lib/network-mode';
import { CLAIMABLE_COUNT_KEY } from '@/components/Navbar';

const DEMO_MERCHANT_ACCOUNT = 'GDYTYQZ72P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5E7A';
const DEMO_UNFUNDED_ACCOUNT = 'GCRQYQZ72P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5E7A';

export default function BalancesPage() {
  const f = useFormat();
  const toast = useToast();
  // Resolved on the client only; null until known so the Friendbot action is
  // never flashed on mainnet during hydration.
  const [networkMode, setNetworkMode] = useState<NetworkMode | null>(null);
  const showFriendbot = isFriendbotAvailable(networkMode);
  const [selectedAccount, setSelectedAccount] = useState<string>(DEMO_MERCHANT_ACCOUNT);
  const [isUnfunded, setIsUnfunded] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [balanceEffects, setBalanceEffects] = useState<HorizonBalanceEffect[]>([]);
  const [balanceHistoryError, setBalanceHistoryError] = useState<string | null>(null);
  const [isFunding, setIsFunding] = useState<boolean>(false);
  const [fundingMessage, setFundingMessage] = useState<{ text: string; isSuccess: boolean } | null>(null);
  const [isAddTrustlineOpen, setIsAddTrustlineOpen] = useState<boolean>(false);

  // Claimable balances (payments sent without an active trustline)
  const [claimableBalances, setClaimableBalances] = useState<ClaimableBalance[]>([]);

  // Demo claimable balances so the feature is visible in development
  useEffect(() => {
    const demos: ClaimableBalance[] = [
      {
        id: '00000000a93c021222f6749cfff50a2f78f1cf4c5b474b966ce86c18fa0a95a9',
        asset: 'USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
        assetCode: 'USDC',
        assetIssuer: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
        amount: '250.0000000',
        sponsor: 'GDYTYQZ72P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5E7A',
        lastModifiedAt: '2026-12-18T10:24:00Z',
        stellarExpertUrl: 'https://stellar.expert/explorer/testnet/claimable-balance/00000000a93c021222f6749cfff50a2f78f1cf4c5b474b966ce86c18fa0a95a9',
        claimants: [{ destination: DEMO_MERCHANT_ACCOUNT, predicate: { unconditional: true } }],
      },
    ];
    setClaimableBalances(demos);
    sessionStorage.setItem(CLAIMABLE_COUNT_KEY, String(demos.length));
  }, []);

  // Fetch real claimable balances from Horizon when available (overlay on demo data)
  useEffect(() => {
    fetchClaimableBalances(DEMO_MERCHANT_ACCOUNT).then((items) => {
      if (items.length > 0) {
        setClaimableBalances(items);
        sessionStorage.setItem(CLAIMABLE_COUNT_KEY, String(items.length));
      }
    });
  }, []);

  // Initial balances for the demo merchant
  const [balances, setBalances] = useState<FormattedBalance[]>(() => {
    const xlmTotal = 18400.0;
    const subentryCount = 3; // 2 trustlines (USDC, EURC) + 1 signer
    const reserve = calculateXlmReserve(xlmTotal, subentryCount);

    return [
      {
        assetCode: 'XLM',
        isNative: true,
        totalBalance: xlmTotal,
        availableBalance: reserve.available,
        subentryCount,
        reserveDetails: reserve,
        stellarExpertUrl: 'https://stellar.expert/explorer/testnet/asset/XLM',
      },
      {
        assetCode: 'USDC',
        assetIssuer: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
        isNative: false,
        totalBalance: 42850.0,
        availableBalance: 42850.0,
        limit: '922337203685.4775807',
        stellarExpertUrl: 'https://stellar.expert/explorer/testnet/asset/USDC-GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
      },
      {
        assetCode: 'EURC',
        assetIssuer: 'GAYTYQZ72P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5E7A',
        isNative: false,
        totalBalance: 12200.0,
        availableBalance: 12200.0,
        limit: '922337203685.4775807',
        stellarExpertUrl: 'https://stellar.expert/explorer/testnet/asset/EURC-GAYTYQZ72P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5E7A',
      },
    ];
  });

  // Recent Horizon Operations
  const [operations, setOperations] = useState<HorizonOperation[]>([
    {
      id: 'op_10293847',
      type: 'payment',
      typeLabel: 'Payment Received',
      createdAt: '2026-02-28T16:20:10.000Z',
      transactionHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      stellarExpertUrl: 'https://stellar.expert/explorer/testnet/tx/e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      details: {
        amount: '1250.0000000',
        assetCode: 'USDC',
        from: 'GDYTYQZ72P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5E7A',
        to: DEMO_MERCHANT_ACCOUNT,
      },
    },
    {
      id: 'op_10293846',
      type: 'change_trust',
      typeLabel: 'Trustline Established',
      createdAt: '2026-02-15T09:12:00.000Z',
      transactionHash: '5678901234abcdef5678901234abcdef5678901234abcdef5678901234abcdef',
      stellarExpertUrl: 'https://stellar.expert/explorer/testnet/tx/5678901234abcdef5678901234abcdef5678901234abcdef5678901234abcdef',
      details: {
        assetCode: 'EURC',
        assetIssuer: 'GAYTYQZ72P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5E7A',
        limit: '922337203685.4775807',
      },
    },
    {
      id: 'op_10293845',
      type: 'payment',
      typeLabel: 'Payment Received',
      createdAt: '2026-02-10T14:45:22.000Z',
      transactionHash: '7890123456abcdef7890123456abcdef7890123456abcdef7890123456abcdef',
      stellarExpertUrl: 'https://stellar.expert/explorer/testnet/tx/7890123456abcdef7890123456abcdef7890123456abcdef7890123456abcdef',
      details: {
        amount: '1850.0000000',
        assetCode: 'EURC',
        from: 'GCTYQZ72P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5E7A',
        to: DEMO_MERCHANT_ACCOUNT,
      },
    },
    {
      id: 'op_10293840',
      type: 'create_account',
      typeLabel: 'Account Funded',
      createdAt: '2026-01-01T08:00:00.000Z',
      transactionHash: '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff',
      stellarExpertUrl: 'https://stellar.expert/explorer/testnet/tx/00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff',
      details: {
        startingBalance: '10000.0000000',
        funder: 'GAIH3ULLFQ4DGSECF2AR5SX6VGE3EGRHSQMAVYPPYFCIFHUACJYRLORW',
      },
    },
  ]);

  useEffect(() => {
    setNetworkMode(getStoredNetworkMode());
  }, []);

  useEffect(() => {
    let active = true;
    if (isUnfunded) {
      return () => { active = false; };
    }

    void Promise.all([
      fetchHorizonAccount(selectedAccount),
      fetchAccountOperations(selectedAccount),
    ]).then(([accountResult, accountOperations]) => {
      if (!active) return;
      if (accountResult.account) setBalances(parseHorizonBalances(accountResult.account));
      if (accountOperations.length > 0) setOperations(accountOperations);
    });
    void fetchAccountEffects(selectedAccount).then((effects) => {
      if (!active) return;
      setBalanceEffects(effects);
      setBalanceHistoryError(null);
    }).catch((error: unknown) => {
      if (!active) return;
      setBalanceHistoryError(error instanceof Error ? error.message : 'Could not load account effects from Horizon.');
    });
    return () => { active = false; };
  }, [selectedAccount, isUnfunded]);

  // Load / Toggle account
  const handleToggleAccount = (accountId: string) => {
    setSelectedAccount(accountId);
    setBalanceEffects([]);
    setBalanceHistoryError(null);
    setFundingMessage(null);

    if (accountId === DEMO_UNFUNDED_ACCOUNT) {
      setIsUnfunded(true);
      setBalances([]);
      setOperations([]);
    } else {
      setIsUnfunded(false);
      // Restore merchant balances
      const xlmTotal = 18400.0;
      const subentryCount = 3;
      const reserve = calculateXlmReserve(xlmTotal, subentryCount);

      setBalances([
        {
          assetCode: 'XLM',
          isNative: true,
          totalBalance: xlmTotal,
          availableBalance: reserve.available,
          subentryCount,
          reserveDetails: reserve,
          stellarExpertUrl: 'https://stellar.expert/explorer/testnet/asset/XLM',
        },
        {
          assetCode: 'USDC',
          assetIssuer: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
          isNative: false,
          totalBalance: 42850.0,
          availableBalance: 42850.0,
          limit: '922337203685.4775807',
          stellarExpertUrl: 'https://stellar.expert/explorer/testnet/asset/USDC-GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
        },
        {
          assetCode: 'EURC',
          assetIssuer: 'GAYTYQZ72P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5E7A',
          isNative: false,
          totalBalance: 12200.0,
          availableBalance: 12200.0,
          limit: '922337203685.4775807',
          stellarExpertUrl: 'https://stellar.expert/explorer/testnet/asset/EURC-GAYTYQZ72P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5E7A',
        },
      ]);
    }
  };

  // Reload balances from Horizon after funding; fall back to the freshly
  // funded Friendbot starting balance when Horizon can't be reached.
  const refreshBalances = useCallback(async (accountId: string) => {
    setIsLoading(true);
    const { account } = await fetchHorizonAccount(accountId);
    setIsLoading(false);

    if (account) {
      setBalances(parseHorizonBalances(account));
      return;
    }

    const totalXlm = 10000.0;
    const reserve = calculateXlmReserve(totalXlm, 0);
    setBalances([
      {
        assetCode: 'XLM',
        isNative: true,
        totalBalance: totalXlm,
        availableBalance: reserve.available,
        subentryCount: 0,
        reserveDetails: reserve,
        stellarExpertUrl: 'https://stellar.expert/explorer/testnet/asset/XLM',
      },
    ]);
  }, []);

  // Friendbot Funding Action (testnet only)
  const handleFundWithFriendbot = async () => {
    if (!isFriendbotAvailable(networkMode) || isFunding) return;

    setIsFunding(true);
    setFundingMessage(null);

    const res = await fundWithFriendbot(selectedAccount);

    if (res.success) {
      setFundingMessage({ text: res.message, isSuccess: true });
      toast(res.message, 'success');
      setIsUnfunded(false);

      await refreshBalances(selectedAccount);

      setOperations((prev) => [
        {
          id: `op_${Date.now()}`,
          type: 'create_account',
          typeLabel: 'Account Funded (Friendbot)',
          createdAt: new Date().toISOString(),
          transactionHash: `${Date.now().toString(16)}00112233445566778899aabbccddeeff`.slice(0, 64),
          stellarExpertUrl: `https://stellar.expert/explorer/testnet/account/${selectedAccount}`,
          details: {
            startingBalance: '10000.0000000',
            funder: 'GAIH3ULLFQ4DGSECF2AR5SX6VGE3EGRHSQMAVYPPYFCIFHUACJYRLORW',
          },
        },
        ...prev,
      ]);
    } else {
      setFundingMessage({ text: res.message, isSuccess: false });
      toast(`Friendbot funding failed: ${res.message}`, 'error');
    }

    // Keep the button disabled until balances have been refreshed
    setIsFunding(false);
  };

  // Add Trustline Handler
  const handleConfirmAddTrustline = async (asset: { code: string; issuer: string; name?: string }) => {
    // Add new trustline balance with 0 balance
    const newTl: FormattedBalance = {
      assetCode: asset.code,
      assetIssuer: asset.issuer,
      isNative: false,
      totalBalance: 0,
      availableBalance: 0,
      limit: '922337203685.4775807',
      stellarExpertUrl: `https://stellar.expert/explorer/testnet/asset/${asset.code}-${asset.issuer}`,
    };

    setBalances((prev) => {
      // Recalculate XLM reserve with +1 subentry
      const updated = prev.map((b) => {
        if (b.isNative) {
          const newSubentries = (b.subentryCount || 0) + 1;
          const newReserve = calculateXlmReserve(b.totalBalance, newSubentries);
          return {
            ...b,
            subentryCount: newSubentries,
            availableBalance: newReserve.available,
            reserveDetails: newReserve,
          };
        }
        return b;
      });
      return [...updated, newTl];
    });

    // Prepend to operations
    setOperations((prev) => [
      {
        id: `op_${Date.now()}`,
        type: 'change_trust',
        typeLabel: 'Trustline Established',
        createdAt: new Date().toISOString(),
        transactionHash: `${Date.now().toString(16)}abcdef0123456789abcdef0123456789`.slice(0, 64),
        stellarExpertUrl: `https://stellar.expert/explorer/testnet/account/${selectedAccount}`,
        details: {
          assetCode: asset.code,
          assetIssuer: asset.issuer,
          limit: '922337203685.4775807',
        },
      },
      ...prev,
    ]);

    setIsAddTrustlineOpen(false);
  };

  // Remove Trustline Handler
  const handleRemoveTrustline = async (assetCode: string, assetIssuer: string) => {
    setBalances((prev) => {
      // Recalculate XLM reserve with -1 subentry
      return prev
        .filter((b) => !(b.assetCode === assetCode && b.assetIssuer === assetIssuer))
        .map((b) => {
          if (b.isNative) {
            const newSubentries = Math.max(0, (b.subentryCount || 1) - 1);
            const newReserve = calculateXlmReserve(b.totalBalance, newSubentries);
            return {
              ...b,
              subentryCount: newSubentries,
              availableBalance: newReserve.available,
              reserveDetails: newReserve,
            };
          }
          return b;
        });
    });

    setOperations((prev) => [
      {
        id: `op_${Date.now()}`,
        type: 'change_trust',
        typeLabel: 'Trustline Removed',
        createdAt: new Date().toISOString(),
        transactionHash: `${Date.now().toString(16)}112233445566778899aabbccddeeff`.slice(0, 64),
        stellarExpertUrl: `https://stellar.expert/explorer/testnet/account/${selectedAccount}`,
        details: {
          assetCode,
          assetIssuer,
          limit: '0',
        },
      },
      ...prev,
    ]);
  };

  // Low balance threshold alerts (issue #132) — re-checked whenever balances change.
  const assetThresholds = useAssetThresholds();
  const [thresholdDrafts, setThresholdDrafts] = useState<Record<string, AssetThreshold>>(assetThresholds);
  useEffect(() => setThresholdDrafts(assetThresholds), [assetThresholds]);

  useEffect(() => {
    if (isUnfunded) return;
    for (const b of balances) checkLowBalance(b.assetCode, b.availableBalance);
  }, [balances, isUnfunded]);

  const handleThresholdChange = (assetCode: string, field: keyof AssetThreshold, value: number) => {
    setThresholdDrafts((prev) => ({
      ...prev,
      [assetCode]: { ...(prev[assetCode] ?? { lowBalance: 0, largePayment: 0 }), [field]: Math.max(0, value) },
    }));
  };

  const handleSaveThresholds = () => {
    assetThresholdsStore.set(thresholdDrafts);
  };

  // Claim a claimable balance — if trustline is missing, add it first
  const handleClaimBalance = async (balance: ClaimableBalance, needsTrustline: boolean) => {
    if (needsTrustline && balance.assetIssuer) {
      // Add trustline first (simulated)
      await handleConfirmAddTrustline({
        code: balance.assetCode,
        issuer: balance.assetIssuer,
      });
    }

    // Simulate claiming the balance (in production: build + sign claimClaimableBalance tx)
    await new Promise<void>((resolve) => setTimeout(resolve, 1200));

    // Add the claimed amount to balances
    setBalances((prev) => prev.map((b) => {
      if (b.assetCode === balance.assetCode) {
        const claimed = parseFloat(balance.amount);
        return { ...b, totalBalance: b.totalBalance + claimed, availableBalance: b.availableBalance + claimed };
      }
      return b;
    }));

    // Update the pending count
    setClaimableBalances((prev) => {
      const updated = prev.filter((b) => b.id !== balance.id);
      sessionStorage.setItem(CLAIMABLE_COUNT_KEY, String(updated.length));
      return updated;
    });

    toast(`Claimed ${parseFloat(balance.amount).toLocaleString()} ${balance.assetCode}`, 'success');

    setOperations((prev) => [
      {
        id: `op_${Date.now()}`,
        type: 'claim_claimable_balance',
        typeLabel: 'Claimable Balance Claimed',
        createdAt: new Date().toISOString(),
        transactionHash: `${Date.now().toString(16)}claim00000000000000000000000000000000000000000000`.slice(0, 64),
        stellarExpertUrl: balance.stellarExpertUrl,
        details: {
          amount: balance.amount,
          assetCode: balance.assetCode,
          assetIssuer: balance.assetIssuer,
        },
      },
      ...prev,
    ]);
  };

  const totalUsd = useMemo(() => {
    return calculateTotalPortfolioUsd(balances);
  }, [balances]);

  const xlmBalance = balances.find((b) => b.isNative);
  const subentryCount = xlmBalance?.subentryCount || 0;
  const existingCodes = balances.map((b) => b.assetCode);

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* Page Header with Account Tester Toggle */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-white">
              Multi-Asset Balances & Account Overview
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
              Live Stellar account balances, native XLM minimum reserve accounting, and trustline management.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {showFriendbot && (
              <button
                type="button"
                onClick={handleFundWithFriendbot}
                disabled={isFunding}
                aria-busy={isFunding}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <svg className={`h-3.5 w-3.5 ${isFunding ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                </svg>
                {isFunding ? 'Funding…' : 'Fund with Friendbot'}
              </button>
            )}
            <span className="text-xs text-zinc-500 hidden sm:inline">Simulate State:</span>
            <div className="inline-flex rounded-xl border border-zinc-200 bg-white p-1 text-xs dark:border-zinc-800 dark:bg-zinc-900">
              <button
                type="button"
                onClick={() => handleToggleAccount(DEMO_MERCHANT_ACCOUNT)}
                className={`rounded-lg px-3 py-1 font-semibold transition-colors ${
                  !isUnfunded
                    ? 'bg-[#000F24] text-white dark:bg-[#55C2FF] dark:text-black'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400'
                }`}
              >
                Active Account
              </button>
              <button
                type="button"
                onClick={() => handleToggleAccount(DEMO_UNFUNDED_ACCOUNT)}
                className={`rounded-lg px-3 py-1 font-semibold transition-colors ${
                  isUnfunded
                    ? 'bg-rose-600 text-white'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400'
                }`}
              >
                Unfunded Account (Test)
              </button>
            </div>
          </div>
        </div>

        {/* Unfunded Account Alert Banner with Friendbot Link */}
        {isUnfunded && (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 p-6 dark:border-amber-900/60 dark:bg-amber-950/30 space-y-3">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300 text-base font-bold">
                ⚠️
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                  Account Not Yet Funded on Stellar Testnet
                </h3>
                <p className="text-xs text-amber-800 dark:text-amber-300">
                  This Stellar address has not received its initial starting balance. On the Stellar network, all accounts must be initialized with a base reserve (minimum 1 XLM) to exist on the distributed ledger.
                </p>
              </div>
            </div>

            {showFriendbot && (
              <div className="flex flex-wrap items-center gap-3 pt-1 pl-12">
                <button
                  type="button"
                  onClick={handleFundWithFriendbot}
                  disabled={isFunding}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                >
                  <svg className={`h-4 w-4 ${isFunding ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                  </svg>
                  {isFunding ? 'Funding from Friendbot...' : 'Fund Account with Friendbot (10,000 XLM)'}
                </button>

                <a
                  href={`https://friendbot.stellar.org/?addr=${encodeURIComponent(selectedAccount)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-900 hover:underline dark:text-amber-300"
                >
                  <span>Direct Friendbot API Link</span>
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                  </svg>
                </a>
              </div>
            )}

            {fundingMessage && (
              <div
                className={`mt-2 rounded-xl p-3 text-xs ${
                  fundingMessage.isSuccess
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                }`}
              >
                {fundingMessage.text}
              </div>
            )}
          </div>
        )}

        {/* 1. Account Overview Widget */}
        <AccountOverviewWidget
          accountId={selectedAccount}
          totalUsdFormatted={f.fiat(totalUsd.totalUsd, "USD")}
          subentryCount={subentryCount}
          isUnfunded={isUnfunded}
          onOpenAddTrustline={() => setIsAddTrustlineOpen(true)}
          onFundWithFriendbot={handleFundWithFriendbot}
          isFunding={isFunding}
          canFundWithFriendbot={showFriendbot}
        />

        {/* 1b. Claimable Balances — payments held on-chain without a trustline */}
        {!isUnfunded && claimableBalances.length > 0 && (
          <ClaimableBalancesPanel
            claimableBalances={claimableBalances}
            existingAssetCodes={existingCodes}
            onClaim={handleClaimBalance}
          />
        )}

        {/* 2. Balances Table & Native XLM Reserve Breakdown */}
        {!isUnfunded && <BalancesTable balances={balances} />}

        {!isUnfunded && <BalanceHistoryChart balances={balances} effects={balanceEffects} error={balanceHistoryError} />}

        {/* 2b. Low Balance & Large Payment Threshold Alerts (issue #132) */}
        {!isUnfunded && (
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-zinc-900 dark:text-white">Balance &amp; Payment Alerts</h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Get notified when an asset balance drops too low, or a single payment is unusually large.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSaveThresholds}
                className="rounded-xl bg-[#000F24] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-zinc-800 dark:bg-[#55C2FF] dark:text-black"
              >
                Save Thresholds
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {balances.map((b) => {
                const draft = thresholdDrafts[b.assetCode] ?? { lowBalance: 0, largePayment: 0 };
                return (
                  <div key={b.assetCode} className="rounded-xl border border-zinc-200 p-3.5 dark:border-zinc-800">
                    <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">{b.assetCode}</span>
                    <label className="mt-2 block text-[11px] text-zinc-500">
                      Low balance alert below
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={draft.lowBalance}
                        onChange={(e) => handleThresholdChange(b.assetCode, 'lowBalance', Number(e.target.value))}
                        className="mt-1 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs text-zinc-900 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
                      />
                    </label>
                    <label className="mt-2 block text-[11px] text-zinc-500">
                      Large payment alert at or above
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={draft.largePayment}
                        onChange={(e) => handleThresholdChange(b.assetCode, 'largePayment', Number(e.target.value))}
                        className="mt-1 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs text-zinc-900 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
                      />
                    </label>
                  </div>
                );
              })}
            </div>
            <p className="mt-3 text-[11px] text-zinc-400">
              In-app and email delivery for these alerts can be toggled per notification type in Settings → Notifications.
            </p>
          </div>
        )}

        {/* 3. Trustlines Card (List, Add, Zero-balance Remove) */}
        {!isUnfunded && (
          <TrustlinesCard
            balances={balances}
            onOpenAddModal={() => setIsAddTrustlineOpen(true)}
            onRemoveTrustline={handleRemoveTrustline}
          />
        )}

        {/* 4. Recent Account Operations (Horizon) */}
        {!isUnfunded && (
          <AccountActivityTable operations={operations} isLoading={isLoading} />
        )}
      </div>

      {/* Add Trustline Modal with Wallet Signing */}
      <AddTrustlineModal
        isOpen={isAddTrustlineOpen}
        onClose={() => setIsAddTrustlineOpen(false)}
        existingAssetCodes={existingCodes}
        onConfirmAddTrustline={handleConfirmAddTrustline}
      />
    </DashboardLayout>
  );
}
