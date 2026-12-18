'use client';

import React, { useState, useEffect, useCallback, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';

const GettingStartedCard = dynamic(() => import('@/components/overview/GettingStartedCard'), {
  loading: () => <div className="h-48 w-full animate-pulse rounded-2xl bg-zinc-100 dark:bg-zinc-800" />,
});

const RecentPaymentsTable = dynamic(() => import('@/components/payments/RecentPaymentsTable'), {
  loading: () => <div className="h-64 w-full animate-pulse rounded-2xl bg-zinc-100 dark:bg-zinc-800" />,
});

import { AuthProvider, useAuth } from '@/lib/auth-context';
import {
  getOnboardingState,
  getGettingStartedTasks,
  saveGettingStartedTasks,
  DEFAULT_DASHBOARD_LAYOUT,
  getDashboardLayoutSnapshot,
  saveDashboardLayout,
  subscribeToDashboardLayout,
  type DashboardLayout,
  type DashboardWidgetId,
} from '@/lib/storage';
import { OnboardingState } from '@/types/onboarding';
import { truncateAddress } from '@/lib/stellar';
import { generateQRSvg } from '@/lib/qr';
import { PaymentStreamProvider, usePaymentStream } from '@/lib/payment-stream-context';
import PaymentToast from '@/components/payments/PaymentToast';
import { useFormat } from '@/lib/i18n/use-format';
import DashboardCustomizer from '@/components/overview/DashboardCustomizer';

function OverviewContent({
  layout,
  onLayoutChange,
}: {
  layout: DashboardLayout;
  onLayoutChange: (layout: DashboardLayout) => void;
}) {
  const f = useFormat();
  const router = useRouter();
  const t = useTranslations('overview');
  const tPage = useTranslations('overviewPage');
  const { user, isLoading } = useAuth();
  const { payments } = usePaymentStream();
  const [onboarding, setOnboarding] = useState<OnboardingState | null>(null);
  const [isChecklistDismissed, setIsChecklistDismissed] = useState(false);
  const [isEditingDashboard, setIsEditingDashboard] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [qrCodeSvg, setQrCodeSvg] = useState<string>('');

  const liveUsdcVolume = payments
    .filter((p) => p.asset_code === 'USDC')
    .reduce((sum, p) => sum + parseFloat(p.amount || '0'), 0);
  const totalSettledUsdc = f.amount(1250 + liveUsdcVolume, 'USDC');

  useEffect(() => {
    const savedOnboarding = getOnboardingState();
    setOnboarding(savedOnboarding);

    const tasks = getGettingStartedTasks();
    setIsChecklistDismissed(tasks.dismissed);

    // Generate QR for payment link if available
    if (savedOnboarding.paymentLink?.paymentUrl) {
      const svg = generateQRSvg(savedOnboarding.paymentLink.paymentUrl, {
        size: 96,
        margin: 1,
        fgColor: '#000000',
        bgColor: '#ffffff',
      });
      setQrCodeSvg(svg);
    }

    // Trigger requirement check:
    // "After first login, merchants without a completed profile are sent to /onboarding"
    // "New merchants are sent to onboarding automatically"
    if (!savedOnboarding.isCompleted && !user?.isProfileCompleted && !isLoading) {
      const timer = setTimeout(() => {
        router.push('/onboarding');
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, [user, isLoading, router]);

  const handleRestoreChecklist = () => {
    const tasks = getGettingStartedTasks();
    const updated = { ...tasks, dismissed: false };
    saveGettingStartedTasks(updated);
    setIsChecklistDismissed(false);
  };

  const handleCopyLink = () => {
    if (onboarding?.paymentLink?.paymentUrl && typeof navigator !== 'undefined') {
      navigator.clipboard.writeText(onboarding.paymentLink.paymentUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  if (isLoading || !onboarding) {
    return (
      <div className="flex min-h-[500px] items-center justify-center">
        <div className="flex items-center gap-3 text-sm text-zinc-500">
          <svg className="h-5 w-5 animate-spin text-[#0088FF]" viewBox="0 0 24 24" fill="none">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
          </svg>
          <span>{t('loading')}</span>
        </div>
      </div>
    );
  }

  // If merchant has not completed profile, show auto-redirect notice
  const isProfileComplete = onboarding.isCompleted || user?.isProfileCompleted;

  if (!isProfileComplete) {
    return (
      <div className="max-w-2xl mx-auto py-16 px-4 text-center space-y-6">
        <div className="inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400 border border-amber-200 dark:border-amber-800 text-3xl animate-bounce">
          ⏳
        </div>
        <div className="space-y-2">
          <h2 className="text-2xl font-bold text-zinc-900 dark:text-white">
            {t('profileIncomplete')}
          </h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {t('profileIncompleteDescription')}
          </p>
        </div>
        <div className="pt-2">
          <Link
            href="/onboarding"
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#55C2FF] to-[#0066FF] px-6 py-3 text-sm font-semibold text-white shadow-md shadow-sky-500/20 hover:opacity-95"
          >
            <span>{t('goToOnboarding')}</span>
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
            </svg>
          </Link>
        </div>
      </div>
    );
  }

  const business = onboarding.business;
  const settlement = onboarding.settlement;
  const paymentLink = onboarding.paymentLink;
  const isWidgetVisible = (widget: DashboardWidgetId) => !layout.hidden.includes(widget);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8 animate-fadeIn">
      {/* Merchant Header Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-zinc-200/80 pb-6 dark:border-zinc-800">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-900 dark:text-white">
              {business.name || t('merchantDashboard')}
            </h1>
            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
              {t('verified')}
            </span>
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            {business.category || t('ecommerce')} • {business.country || t('global')} • {t('settlesToPrefix')}{' '}
            <span className="font-mono text-zinc-700 dark:text-zinc-300">
              {truncateAddress(settlement.address, 6)}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-3">
          {isChecklistDismissed && (
            <button
              type="button"
              onClick={handleRestoreChecklist}
              className="rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 cursor-pointer"
            >
              {t('showChecklist')}
            </button>
          )}

          <Link
            href="/onboarding"
            className="flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100 dark:border-sky-900 dark:bg-sky-950/60 dark:text-sky-300 transition-colors"
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
            </svg>
            <span>{t('revisitOnboarding')}</span>
          </Link>
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setIsEditingDashboard((editing) => !editing)}
          className="rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
        >
          {isEditingDashboard ? 'Close dashboard editor' : 'Edit dashboard'}
        </button>
      </div>
      {isEditingDashboard && (
        <DashboardCustomizer
          layout={layout}
          onChange={onLayoutChange}
          onToggleEditing={() => setIsEditingDashboard(false)}
        />
      )}

      <div className="flex flex-col gap-8">
      {isWidgetVisible('gettingStarted') && (
      <div style={{ order: layout.order.indexOf('gettingStarted') }}>
        <GettingStartedCard paymentLink={paymentLink} />
      </div>
      )}

      {isWidgetVisible('stats') && (
      <div style={{ order: layout.order.indexOf('stats') }}>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: t('totalSettledVolume'),
            value: totalSettledUsdc,
            change: tPage('paymentsCount', { count: f.number(payments.length) }),
            icon: '💰',
          },
          {
            label: t('activePaymentLinks'),
            value: paymentLink.id ? t('activeLink') : t('noLinks'),
            change: paymentLink.title || t('readyToShare'),
            icon: '🔗',
          },
          {
            label: t('trustlineAssets'),
            value: 'USDC & EURC',
            change: t('stellarTestnet'),
            icon: '⚡',
          },
          {
            label: t('averageSettlementTime'),
            value: '3.2 seconds',
            change: t('nonCustodial'),
            icon: '⏱️',
          },
        ].map((stat, idx) => (
          <div
            key={idx}
            className="p-5 rounded-2xl border border-zinc-200/80 bg-white dark:border-zinc-800 dark:bg-zinc-900/60 shadow-sm"
          >
            <div className="flex items-center justify-between text-xs text-zinc-500 mb-2">
              <span>{stat.label}</span>
              <span className="text-base">{stat.icon}</span>
            </div>
            <div className="text-xl font-bold text-zinc-900 dark:text-white">
              {stat.value}
            </div>
            <div className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 mt-1">
              {stat.change}
            </div>
          </div>
        ))}
      </div>
      </div>
      )}

      {/* Active First Payment Link Card & QR Section */}
      {isWidgetVisible('paymentLink') && paymentLink.id && (
      <div style={{ order: layout.order.indexOf('paymentLink') }}>
        <div className="rounded-2xl border border-zinc-200/80 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900/60 shadow-sm">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-4 border-b border-zinc-100 dark:border-zinc-800">
            <div>
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                  {tPage('activePaymentLink', { title: paymentLink.title })}
                </h3>
              </div>
              <p className="text-xs text-zinc-500 mt-0.5">
                {tPage('sharePaymentLink')}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <span className="font-mono text-lg font-bold text-zinc-900 dark:text-white">
                {f.amount(paymentLink.amount, paymentLink.currency)}
              </span>
            </div>
          </div>

          <div className="mt-4 flex flex-col sm:flex-row items-center gap-6">
            {/* QR Code */}
            {qrCodeSvg && (
              <div className="flex flex-col items-center p-2 rounded-xl border border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 shrink-0">
                <div dangerouslySetInnerHTML={{ __html: qrCodeSvg }} />
                <span className="text-[10px] text-zinc-400 font-mono mt-1">{tPage('scanToPay')}</span>
              </div>
            )}

            {/* Link details */}
            <div className="w-full space-y-3">
              <div className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-2.5 dark:border-zinc-800 dark:bg-zinc-950">
                <input
                  type="text"
                  readOnly
                  value={paymentLink.paymentUrl}
                  className="w-full bg-transparent font-mono text-xs text-zinc-700 dark:text-zinc-300 focus:outline-none truncate"
                />
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="shrink-0 rounded-lg bg-sky-100 px-3 py-1 text-xs font-semibold text-sky-800 hover:bg-sky-200 dark:bg-sky-900 dark:text-sky-200 transition-colors cursor-pointer"
                >
                  {copiedLink ? tPage('copied') : tPage('copyLink')}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-500">
                <span>{tPage('created', { date: f.date(paymentLink.createdAt || Date.now()) })}</span>
                <span>•</span>
                <span>{tPage('settlesTo', { address: truncateAddress(settlement.address, 4) })}</span>
                <span>•</span>
                <span className="text-emerald-600 font-medium">{tPage('liveStatus')}</span>
              </div>

              <Link
                href={`/pay/${encodeURIComponent(paymentLink.id)}/poster`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 px-3 py-2 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <span aria-hidden="true">▧</span>
                {tPage('printPoster')}
              </Link>
            </div>
          </div>
        </div>
      </div>
      )}

      {/* Real-time Horizon On-Chain Payments Stream */}
      {isWidgetVisible('recentPayments') && (
      <div style={{ order: layout.order.indexOf('recentPayments') }}>
      <RecentPaymentsTable maxRows={5} showViewAll={true} />
      </div>
      )}

      {/* Developer Settings Links Grid */}
      {isWidgetVisible('integrations') && (
      <div style={{ order: layout.order.indexOf('integrations') }}>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Link
          href="/settings/webhooks"
          className="p-5 rounded-2xl border border-zinc-200 bg-white hover:border-sky-300 dark:border-zinc-800 dark:bg-zinc-900/60 dark:hover:border-sky-700 transition-colors group flex items-start gap-4"
        >
          <div className="h-10 w-10 rounded-xl bg-sky-50 dark:bg-sky-950/60 flex items-center justify-center text-xl shrink-0 group-hover:scale-105 transition-transform">
            🔔
          </div>
          <div>
            <h4 className="text-sm font-bold text-zinc-900 dark:text-white">
              {tPage('webhookEndpoints')}
            </h4>
            <p className="text-xs text-zinc-500 mt-1 leading-relaxed">
              {tPage('webhookEndpointsDescription')}
            </p>
          </div>
        </Link>

        <Link
          href="/settings/api-keys"
          className="p-5 rounded-2xl border border-zinc-200 bg-white hover:border-sky-300 dark:border-zinc-800 dark:bg-zinc-900/60 dark:hover:border-sky-700 transition-colors group flex items-start gap-4"
        >
          <div className="h-10 w-10 rounded-xl bg-sky-50 dark:bg-sky-950/60 flex items-center justify-center text-xl shrink-0 group-hover:scale-105 transition-transform">
            🔑
          </div>
          <div>
            <h4 className="text-sm font-bold text-zinc-900 dark:text-white">
              {tPage('apiKeysSdk')}
            </h4>
            <p className="text-xs text-zinc-500 mt-1 leading-relaxed">
              {tPage('apiKeysDescription')}
            </p>
          </div>
        </Link>
      </div>
      </div>
      )}
      </div>
    </div>
  );
}

function OverviewController() {
  const { user, isLoading } = useAuth();
  const userId = user?.id || 'anonymous';
  const subscribe = useCallback(
    (listener: () => void) => subscribeToDashboardLayout(userId, listener),
    [userId]
  );
  const getSnapshot = useCallback(() => getDashboardLayoutSnapshot(userId), [userId]);
  const layout = useSyncExternalStore(
    subscribe,
    getSnapshot,
    () => DEFAULT_DASHBOARD_LAYOUT
  );
  const handleLayoutChange = (nextLayout: DashboardLayout) => {
    if (user?.id) saveDashboardLayout(user.id, nextLayout);
  };
  const shouldLoadPayments = !isLoading && layout.order.some(
    (widget) =>
      !layout.hidden.includes(widget) && (widget === 'stats' || widget === 'recentPayments')
  );
  const content = (
    <main className="flex-1">
      <OverviewContent layout={layout} onLayoutChange={handleLayoutChange} />
    </main>
  );

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 font-sans text-zinc-900 dark:text-zinc-100 flex flex-col">
      {shouldLoadPayments ? (
        <PaymentStreamProvider>
          {content}
          <PaymentToast />
        </PaymentStreamProvider>
      ) : (
        content
      )}
    </div>
  );
}

export default function OverviewPage() {
  return (
    <AuthProvider>
      <OverviewController />
    </AuthProvider>
  );
}
