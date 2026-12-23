'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import dynamic from 'next/dynamic';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Download, Loader2 } from 'lucide-react';
import { ASSET_TYPES, PAYMENT_STATUSES, type ExportColumn, type PaymentRecord } from '@/lib/types';
import { PaymentStatusBadge } from '@/components/payments/PaymentStatusBadge';
import InvoiceRemindersPanel from '@/components/payments/InvoiceRemindersPanel';
import { PAYMENT_STATUS_META } from '@/components/payments/payment-status';
import { SavedViewsTabs } from '@/components/payments/SavedViewsTabs';
import { ColumnsMenu, type ColumnOption } from '@/components/ui/columns-menu';
import { generateCsv, triggerCsvDownload } from '@/lib/csvExport';
import { useColumnLayout } from '@/lib/local-store';
import {
  EMPTY_PAYMENT_LIST_STATE,
  findActiveView,
  getViewStore,
  parsePaymentListState,
  serializePaymentListState,
  useSavedViews,
  type PaymentListState,
  type PaymentSort,
} from '@/lib/saved-views';
import { getMerchantUser } from '@/lib/storage';
import {
  INITIAL_PAYMENTS,
  INITIAL_INVOICES,
  PAYMENT_EXPORT_COLUMNS,
  generateLargePayments,
} from '@/lib/mockData';
import { useFormat } from '@/lib/i18n/use-format';

// next/dynamic drops the generic signature, so restore it for typed columns.
const ExportModal = dynamic(() => import('@/components/ExportModal'), {
  ssr: false,
}) as typeof import('@/components/ExportModal').default;
const PaymentDetailModal = dynamic(() => import('@/components/PaymentDetailModal'), { ssr: false });

const SORT_OPTIONS: { value: PaymentSort; label: string }[] = [
  { value: 'date_desc', label: 'Newest first' },
  { value: 'date_asc', label: 'Oldest first' },
  { value: 'amount_desc', label: 'Amount: high to low' },
  { value: 'amount_asc', label: 'Amount: low to high' },
];

type PaymentColumnId = 'id' | 'date' | 'customer' | 'amount' | 'status' | 'txHash' | 'actions';

const TABLE_COLUMNS: readonly ColumnOption[] = [
  { id: 'id', label: 'Payment ID' },
  { id: 'date', label: 'Date (UTC)' },
  { id: 'customer', label: 'Customer' },
  { id: 'amount', label: 'Amount' },
  { id: 'status', label: 'Status' },
  { id: 'txHash', label: 'Stellar Tx' },
  { id: 'actions', label: 'Actions' },
];

const DEFAULT_COLUMN_ORDER: readonly PaymentColumnId[] = [
  'id',
  'date',
  'customer',
  'amount',
  'status',
  'txHash',
  'actions',
];

const SEARCH_DEBOUNCE_MS = 250;
const LOAD_BATCH_SIZE = 50;
const ROW_HEIGHT = 60;

function sortPayments(items: PaymentRecord[], sort: PaymentSort): PaymentRecord[] {
  const sorted = [...items];
  switch (sort) {
    case 'date_asc':
      return sorted.sort((a, b) => a.date.localeCompare(b.date));
    case 'amount_desc':
      return sorted.sort((a, b) => b.amount - a.amount);
    case 'amount_asc':
      return sorted.sort((a, b) => a.amount - b.amount);
    default:
      return sorted.sort((a, b) => b.date.localeCompare(a.date));
  }
}

export default function PaymentsPage() {
  // useSearchParams needs a Suspense boundary for static prerendering.
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-zinc-100 dark:bg-zinc-900" aria-busy="true" />}>
      <PaymentsPageContent />
    </Suspense>
  );
}

function PaymentsPageContent() {
  const f = useFormat();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [payments, setPayments] = useState<PaymentRecord[]>(INITIAL_PAYMENTS);
  const [isLargeDataSimulated, setIsLargeDataSimulated] = useState(false);

  // Filters, search and sort live in the URL so views can be shared and saved.
  const query = searchParams.toString();
  const listState = useMemo(() => parsePaymentListState(query), [query]);
  const { q: searchTerm, status: statusFilter, asset: assetFilter, from: startDate, to: endDate, sort } = listState;

  const navigate = useCallback(
    (next: PaymentListState | string) => {
      const qs = typeof next === 'string' ? next : serializePaymentListState(next);
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router],
  );

  const updateFilters = useCallback(
    (patch: Partial<PaymentListState>) => navigate({ ...listState, ...patch }),
    [listState, navigate],
  );

  // Search box keeps a local draft and writes to the URL after a pause.
  const [searchDraft, setSearchDraft] = useState(searchTerm);
  const [syncedSearch, setSyncedSearch] = useState(searchTerm);
  if (syncedSearch !== searchTerm) {
    setSyncedSearch(searchTerm);
    setSearchDraft(searchTerm);
  }
  useEffect(() => {
    if (searchDraft.trim() === searchTerm) return;
    const timer = window.setTimeout(() => updateFilters({ q: searchDraft }), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchDraft, searchTerm, updateFilters]);

  // Saved views & per-user column layout, persisted per merchant/user.
  const [merchantId] = useState(() => getMerchantUser().id);
  const savedViews = useSavedViews(merchantId);
  const activeView = findActiveView(savedViews.views, query);
  const columnLayout = useColumnLayout(
    'payments_page',
    merchantId,
    DEFAULT_COLUMN_ORDER,
    DEFAULT_COLUMN_ORDER,
  );
  const visibleColumnIds = columnLayout.layout.visible as PaymentColumnId[];

  // Open the merchant's default view when the page loads without filters.
  const defaultApplied = useRef(false);
  useEffect(() => {
    if (defaultApplied.current) return;
    defaultApplied.current = true;
    if (query) return;
    const { views, defaultViewId } = getViewStore(merchantId).get();
    const view = [...views, ...savedViews.views].find((v) => v.id === defaultViewId);
    if (view?.query) navigate(view.query);
    if (view?.columns) columnLayout.setLayout(view.columns);
    // Run once on mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Modal State
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [selectedPayment, setSelectedPayment] = useState<PaymentRecord | null>(null);

  // Virtualisation, infinite loading, bulk selection
  const [loadedCount, setLoadedCount] = useState(LOAD_BATCH_SIZE);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [activeRowIndex, setActiveRowIndex] = useState<number>(-1);
  const scrollParentRef = useRef<HTMLDivElement>(null);
  const loadingTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (loadingTimerRef.current) window.clearTimeout(loadingTimerRef.current);
    };
  }, []);

  // Toggle large dataset simulation (10,000 rows)
  const toggleLargeData = () => {
    if (isLargeDataSimulated) {
      setPayments(INITIAL_PAYMENTS);
      setIsLargeDataSimulated(false);
      setLoadedCount(LOAD_BATCH_SIZE);
    } else {
      const largeList = generateLargePayments(10_000);
      setPayments(largeList);
      setIsLargeDataSimulated(true);
      setLoadedCount(LOAD_BATCH_SIZE);
      updateFilters({ from: '2026-01-01', to: '2026-12-31' });
    }
  };

  // Filtered Payments Calculation (Strictly respects all active filters and date range)
  const filteredPayments = useMemo(() => {
    const matching = payments.filter((item) => {
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const matchesQuery =
          item.id.toLowerCase().includes(q) ||
          item.customerEmail.toLowerCase().includes(q) ||
          item.customerWallet.toLowerCase().includes(q) ||
          item.txHash.toLowerCase().includes(q) ||
          item.memo.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q);
        if (!matchesQuery) return false;
      }
      if (statusFilter && item.status !== statusFilter) return false;
      if (assetFilter && item.asset !== assetFilter) return false;
      const itemDate = item.date.slice(0, 10);
      if (startDate && itemDate < startDate) return false;
      if (endDate && itemDate > endDate) return false;
      return true;
    });
    return sortPayments(matching, sort);
  }, [payments, searchTerm, statusFilter, assetFilter, startDate, endDate, sort]);

  const loadedPayments = useMemo(
    () => filteredPayments.slice(0, loadedCount),
    [filteredPayments, loadedCount],
  );
  const hasMore = loadedCount < filteredPayments.length;

  const loadMore = useCallback(() => {
    if (!hasMore || isLoadingMore) return;
    setIsLoadingMore(true);
    loadingTimerRef.current = window.setTimeout(() => {
      setLoadedCount((prev) => Math.min(prev + LOAD_BATCH_SIZE, filteredPayments.length));
      setIsLoadingMore(false);
    }, 80);
  }, [hasMore, isLoadingMore, filteredPayments.length]);

  const rowVirtualizer = useVirtualizer({
    count: loadedPayments.length,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
  });

  const virtualItems = rowVirtualizer.getVirtualItems();
  const totalSize = rowVirtualizer.getTotalSize();
  const paddingTop = virtualItems.length > 0 ? virtualItems[0].start : 0;
  const paddingBottom =
    virtualItems.length > 0 ? totalSize - virtualItems[virtualItems.length - 1].end : 0;

  const handleScroll = useCallback(() => {
    const el = scrollParentRef.current;
    if (!el || !hasMore || isLoadingMore) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 240) {
      loadMore();
    }
  }, [hasMore, isLoadingMore, loadMore]);

  // Selection helpers
  const loadedAllSelected =
    loadedPayments.length > 0 && loadedPayments.every((p) => selectedIds.has(p.id));

  const toggleSelectAllLoaded = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (loadedAllSelected) {
        loadedPayments.forEach((p) => next.delete(p.id));
      } else {
        loadedPayments.forEach((p) => next.add(p.id));
      }
      return next;
    });
  };

  const toggleRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const focusRow = useCallback((nextIndex: number) => {
    setActiveRowIndex(nextIndex);
    rowVirtualizer.scrollToIndex(nextIndex);
    window.requestAnimationFrame(() => {
      scrollParentRef.current
        ?.querySelector<HTMLTableRowElement>(`tr[data-index="${nextIndex}"]`)
        ?.focus();
    });
  }, [rowVirtualizer]);

  const handleRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, index: number, payment: PaymentRecord) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const nextIndex = Math.min(index + 1, loadedPayments.length - 1);
      focusRow(nextIndex);
      if (nextIndex >= loadedPayments.length - 10) loadMore();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const nextIndex = Math.max(index - 1, 0);
      focusRow(nextIndex);
    } else if (event.key === ' ') {
      event.preventDefault();
      toggleRow(payment.id);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      setSelectedPayment(payment);
    }
  };

  // Export columns derived from currently visible & ordered columns
  const currentViewExportColumns = useMemo<ExportColumn<Record<string, unknown>>[]>(() => {
    const map: Partial<Record<PaymentColumnId, ExportColumn<PaymentRecord>[]>> = {
      id: [{ key: 'id', label: 'Payment ID', selected: true }],
      date: [{ key: 'date', label: 'Date (UTC)', selected: true }],
      customer: [
        { key: 'customerEmail', label: 'Customer Email', selected: true },
        { key: 'customerWallet', label: 'Customer Wallet', selected: true },
      ],
      amount: [
        { key: 'amount', label: 'Amount', selected: true },
        { key: 'asset', label: 'Asset', selected: true },
      ],
      status: [{ key: 'status', label: 'Status', selected: true }],
      txHash: [{ key: 'txHash', label: 'Transaction Hash', selected: true }],
    };

    const cols: ExportColumn<PaymentRecord>[] = [];
    for (const colId of visibleColumnIds) {
      const matched = map[colId];
      if (matched) cols.push(...matched);
    }
    return cols as unknown as ExportColumn<Record<string, unknown>>[];
  }, [visibleColumnIds]);

  const handleExportCurrentView = () => {
    const rows = filteredPayments as unknown as Record<string, unknown>[];
    const csv = generateCsv(rows, currentViewExportColumns);
    triggerCsvDownload(csv, `facilpay-payments-view-${new Date().toISOString().slice(0, 10)}.csv`);
  };

  const filterSummary = useMemo(() => {
    const parts = [];
    if (statusFilter) parts.push(`Status: ${PAYMENT_STATUS_META[statusFilter].label}`);
    if (assetFilter) parts.push(`Asset: ${assetFilter}`);
    if (startDate && endDate) parts.push(`${startDate} to ${endDate}`);
    return parts.length > 0 ? parts.join(' • ') : 'All Dates & Assets';
  }, [statusFilter, assetFilter, startDate, endDate]);

  const hasActiveFilters = serializePaymentListState({ ...listState, sort: EMPTY_PAYMENT_LIST_STATE.sort }) !== '';

  const handleResetFilters = () => {
    setSearchDraft('');
    setLoadedCount(LOAD_BATCH_SIZE);
    navigate({ ...EMPTY_PAYMENT_LIST_STATE, sort });
  };

  const columnLabels: Record<PaymentColumnId, string> = {
    id: 'Payment ID',
    date: 'Date (UTC)',
    customer: 'Customer',
    amount: 'Amount',
    status: 'Status',
    txHash: 'Stellar Tx',
    actions: 'Actions',
  };

  const renderCell = (colId: PaymentColumnId, payment: PaymentRecord) => {
    switch (colId) {
      case 'id':
        return (
          <td key={colId} className="px-5 py-3 font-mono font-semibold text-zinc-900 dark:text-white whitespace-nowrap">
            {payment.id}
          </td>
        );
      case 'date':
        return (
          <td key={colId} className="px-5 py-3 text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
            {payment.date.slice(0, 10)}{' '}
            <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
              {payment.date.slice(11, 16)} UTC
            </span>
          </td>
        );
      case 'customer':
        return (
          <td key={colId} className="px-5 py-3">
            <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate max-w-[180px]">
              {payment.customerEmail}
            </div>
            <div className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400 truncate max-w-[140px]">
              {payment.customerWallet}
            </div>
          </td>
        );
      case 'amount':
        return (
          <td key={colId} className="px-5 py-3 font-semibold text-zinc-900 dark:text-white whitespace-nowrap tabular-nums">
            {f.amount(payment.amount, payment.asset, { withCode: false })}{' '}
            <span className="font-normal text-zinc-500 dark:text-zinc-400">
              {payment.asset}
            </span>
          </td>
        );
      case 'status':
        return (
          <td key={colId} className="px-5 py-3">
            <PaymentStatusBadge status={payment.status} size="sm" />
          </td>
        );
      case 'txHash':
        return (
          <td key={colId} className="px-5 py-3 whitespace-nowrap">
            <a
              href={payment.stellarExpertUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="font-mono text-[11px] text-sky-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded dark:text-sky-400"
              title="View on Stellar Expert"
            >
              {payment.txHash.slice(0, 8)}...{payment.txHash.slice(-6)}
            </a>
          </td>
        );
      case 'actions':
        return (
          <td key={colId} className="px-5 py-3 text-right whitespace-nowrap">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedPayment(payment);
              }}
              className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-zinc-700 shadow-sm hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
            >
              Details &amp; Receipt
            </button>
          </td>
        );
    }
  };

  return (
    <>
      <div className="space-y-6">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-white">
              Payments
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
              Monitor incoming transactions, export reports, and download payment receipts.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Simulation button for Large Export (10,000 rows) */}
            <button
              type="button"
              onClick={toggleLargeData}
              className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                isLargeDataSimulated
                  ? 'border-amber-400 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:border-amber-700 dark:text-amber-200'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200'
              }`}
              title="Toggle a 10,000-row dataset to test virtualised scrolling and large export progress tracking"
            >
              {isLargeDataSimulated
                ? 'Large Dataset Active (10,000 rows)'
                : 'Simulate 10,000 Rows'}
            </button>

            <ColumnsMenu
              columns={TABLE_COLUMNS}
              layout={columnLayout.layout}
              onToggle={columnLayout.toggleColumn}
              onMove={columnLayout.moveColumn}
              onReset={columnLayout.resetLayout}
            />

            <button
              type="button"
              onClick={handleExportCurrentView}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export current view
            </button>

            {/* Export CSV Button */}
            <button
              type="button"
              id="export-payments-btn"
              onClick={() => setIsExportModalOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-[#000F24] px-4 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:bg-[#55C2FF] dark:text-black dark:hover:bg-[#A5D4FF]"
            >
              <span>Export CSV</span>
              <span className="rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-mono dark:bg-black/20">
                {f.number(filteredPayments.length)}
              </span>
            </button>
          </div>
        </div>

        {/* Saved views */}
        <SavedViewsTabs
          views={savedViews.views}
          customViews={savedViews.state.views}
          activeViewId={activeView?.id ?? null}
          defaultViewId={savedViews.state.defaultViewId}
          canAddMore={savedViews.canAddMore}
          controlsId="payments-table"
          onSelect={(view) => {
            setSearchDraft(parsePaymentListState(view.query).q);
            navigate(view.query);
            if (view.columns) columnLayout.setLayout(view.columns);
          }}
          onSave={(name) => savedViews.add(name, query, columnLayout.layout)}
          onRename={savedViews.rename}
          onDelete={savedViews.remove}
          onSetDefault={savedViews.setDefault}
        />

        {/* Filters Card */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
            {/* Search Input */}
            <div className="lg:col-span-2">
              <label htmlFor="payments-search" className="mb-1.5 block text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                Search Transactions
              </label>
              <div className="relative">
                <input
                  id="payments-search"
                  type="search"
                  data-shortcut-search
                  value={searchDraft}
                  onChange={(e) => setSearchDraft(e.target.value)}
                  placeholder="ID, customer, hash, or memo..."
                  className="w-full rounded-xl border border-zinc-200 bg-zinc-50/50 px-3 py-2 text-xs text-zinc-900 focus:border-sky-500 focus:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white pr-8 placeholder-zinc-500"
                />
                {searchDraft && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setSearchDraft('');
                      updateFilters({ q: '' });
                    }}
                    className="absolute right-2 top-1.5 rounded px-1 text-zinc-500 hover:text-zinc-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-zinc-400 dark:hover:text-zinc-200"
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                )}
              </div>
            </div>

            {/* Status Filter */}
            <div>
              <label htmlFor="payments-status" className="mb-1.5 block text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                Status
              </label>
              <select
                id="payments-status"
                value={statusFilter ?? ''}
                onChange={(e) => updateFilters({ status: parsePaymentListState(`status=${e.target.value}`).status })}
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/50 px-3 py-2 text-xs text-zinc-900 focus:border-sky-500 focus:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
              >
                <option value="">All Statuses</option>
                {PAYMENT_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {PAYMENT_STATUS_META[status].label}
                  </option>
                ))}
              </select>
            </div>

            {/* Asset Filter */}
            <div>
              <label htmlFor="payments-asset" className="mb-1.5 block text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                Asset
              </label>
              <select
                id="payments-asset"
                value={assetFilter ?? ''}
                onChange={(e) => updateFilters({ asset: parsePaymentListState(`asset=${e.target.value}`).asset })}
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/50 px-3 py-2 text-xs text-zinc-900 focus:border-sky-500 focus:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
              >
                <option value="">All Assets</option>
                {ASSET_TYPES.map((asset) => (
                  <option key={asset} value={asset}>
                    {asset}
                  </option>
                ))}
              </select>
            </div>

            {/* Sort */}
            <div>
              <label htmlFor="payments-sort" className="mb-1.5 block text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                Sort by
              </label>
              <select
                id="payments-sort"
                value={sort}
                onChange={(e) => updateFilters({ sort: parsePaymentListState(`sort=${e.target.value}`).sort })}
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/50 px-3 py-2 text-xs text-zinc-900 focus:border-sky-500 focus:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Date Range Start & End */}
            <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-6 xl:col-span-6">
              <div className="flex-1">
                <label htmlFor="payments-from" className="mb-1.5 block text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                  Start Date
                </label>
                <input
                  id="payments-from"
                  type="date"
                  value={startDate}
                  max={endDate || undefined}
                  onChange={(e) => updateFilters({ from: e.target.value })}
                  className="w-full rounded-xl border border-zinc-200 bg-zinc-50/50 px-3 py-2 text-xs text-zinc-900 focus:border-sky-500 focus:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
                />
              </div>
              <div className="flex-1">
                <label htmlFor="payments-to" className="mb-1.5 block text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                  End Date
                </label>
                <input
                  id="payments-to"
                  type="date"
                  value={endDate}
                  min={startDate || undefined}
                  onChange={(e) => updateFilters({ to: e.target.value })}
                  className="w-full rounded-xl border border-zinc-200 bg-zinc-50/50 px-3 py-2 text-xs text-zinc-900 focus:border-sky-500 focus:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
                />
              </div>
            </div>
          </div>

          {/* Active Filter Pills Bar */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-3 text-xs text-zinc-600 dark:border-zinc-800 dark:text-zinc-400">
            <div className="flex items-center gap-2">
              <span role="status" aria-live="polite">
                Loaded{' '}
                <strong className="text-zinc-900 dark:text-white">
                  {f.number(loadedPayments.length)}
                </strong>{' '}
                of {f.number(filteredPayments.length)} transactions
              </span>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="ml-2 text-xs font-medium text-sky-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded dark:text-sky-400"
                >
                  Clear all filters
                </button>
              )}
            </div>

            {selectedIds.size > 0 ? (
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sky-700 dark:text-sky-300">
                  {selectedIds.size.toLocaleString()} selected
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="text-xs font-medium text-zinc-600 hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded dark:text-zinc-400 dark:hover:text-white"
                >
                  Clear selection
                </button>
              </div>
            ) : (
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Export reflects {f.number(filteredPayments.length)} filtered records
              </div>
            )}
          </div>
        </div>

        <InvoiceRemindersPanel
          invoices={INITIAL_INVOICES.filter((invoice) => invoice.status === 'open')}
        />

        {/* Payments Data Table */}
        <div className="rounded-2xl border border-zinc-200 bg-white shadow-sm overflow-hidden dark:border-zinc-800 dark:bg-zinc-900/60">
          <div
            id="payments-table"
            role="tabpanel"
            aria-labelledby={activeView ? `saved-view-tab-${activeView.id}` : undefined}
            aria-label={activeView ? undefined : 'Payments'}
            ref={scrollParentRef}
            onScroll={handleScroll}
            className="max-h-[560px] overflow-auto"
          >
            <table className="w-full text-left text-xs" aria-rowcount={filteredPayments.length + 1}>
              <caption className="sr-only">
                Payments matching the current filters, {f.number(filteredPayments.length)} results
              </caption>
              <thead className="sticky top-0 z-10 border-b border-zinc-200 bg-zinc-50 uppercase tracking-wider text-[11px] font-semibold text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                <tr>
                  <th scope="col" className="w-10 px-4 py-3.5">
                    <input
                      type="checkbox"
                      aria-label="Select all loaded payments"
                      checked={loadedAllSelected}
                      onChange={toggleSelectAllLoaded}
                      className="h-4 w-4 rounded border-zinc-300 accent-[#20a7ee] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                    />
                  </th>
                  {visibleColumnIds.map((colId) => (
                    <th
                      key={colId}
                      scope="col"
                      className={`px-5 py-3.5 ${colId === 'actions' ? 'text-right' : ''}`}
                    >
                      {columnLabels[colId]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200/80 dark:divide-zinc-800">
                {loadedPayments.length === 0 ? (
                  <tr>
                    <td colSpan={visibleColumnIds.length + 1} className="px-6 py-12 text-center text-zinc-500">
                      <div className="flex flex-col items-center justify-center space-y-2">
                        <p className="text-sm font-medium">
                          No transactions found matching your filters.
                        </p>
                        <button
                          type="button"
                          onClick={handleResetFilters}
                          className="text-xs text-sky-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded dark:text-sky-400"
                        >
                          Reset filters
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredPayments.slice(0, 50).map((payment) => (
                    <tr
                      key={payment.id}
                      onClick={() => setSelectedPayment(payment)}
                      className="cursor-pointer transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/40"
                    >
                      <td className="px-5 py-4 font-mono font-semibold text-zinc-900 dark:text-white">
                        {payment.id}
                      </td>
                      <td className="px-5 py-4 text-zinc-600 dark:text-zinc-400">
                        {payment.date.slice(0, 10)}{' '}
                        <span className="text-[10px] text-zinc-400">
                          {payment.date.slice(11, 16)} UTC
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <div className="font-medium text-zinc-900 dark:text-zinc-100">
                          {payment.customerEmail}
                        </div>
                        <div className="font-mono text-[10px] text-zinc-400 truncate max-w-[120px]">
                          {payment.customerWallet}
                        </div>
                      </td>
                      <td className="px-5 py-4 font-semibold text-zinc-900 dark:text-white">
                        {f.amount(payment.amount, payment.asset, { withCode: false })}{' '}
                        <span className="font-normal text-zinc-500">
                          {payment.asset}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <PaymentStatusBadge status={payment.status} size="sm" />
                      </td>
                      <td className="px-5 py-4">
                        {payment.txHash ? (
                          <a
                            href={payment.stellarExpertUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="font-mono text-[11px] text-sky-600 hover:underline dark:text-sky-400"
                            title="View on Stellar Expert"
                          >
                            {payment.txHash.slice(0, 8)}...{payment.txHash.slice(-6)}
                          </a>
                        ) : <span className="text-zinc-400">—</span>}
                      </td>
                      <td className="px-5 py-4 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedPayment(payment);
                          }}
                          className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-zinc-700 shadow-sm hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                        >
                          <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              aria-label={`Select payment ${payment.id}`}
                              checked={isSelected}
                              onChange={() => toggleRow(payment.id)}
                              className="h-4 w-4 rounded border-zinc-300 accent-[#20a7ee] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                            />
                          </td>
                          {visibleColumnIds.map((colId) => renderCell(colId, payment))}
                        </tr>
                      );
                    })}
                    {paddingBottom > 0 && (
                      <tr aria-hidden="true">
                        <td colSpan={visibleColumnIds.length + 1} style={{ height: paddingBottom, padding: 0, border: 0 }} />
                      </tr>
                    )}
                  </>
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 bg-zinc-50/50 px-5 py-3 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-400">
            <span>
              {hasMore
                ? `Scroll down to load more (${f.number(loadedPayments.length)} / ${f.number(filteredPayments.length)})`
                : `All ${f.number(filteredPayments.length)} matching record(s) loaded`}
            </span>
            {hasMore && (
              <button
                type="button"
                onClick={loadMore}
                disabled={isLoadingMore}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
              >
                {isLoadingMore && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
                Load more
              </button>
            )}
          </div>
        </div>
      </div>

      {/* CSV Column Picker & Export Modal */}
      <ExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        type="payments"
        title="Payments"
        data={filteredPayments as unknown as Record<string, unknown>[]}
        columns={PAYMENT_EXPORT_COLUMNS as unknown as ExportColumn<Record<string, unknown>>[]}
        currentViewColumns={currentViewExportColumns}
        filterStartDate={startDate}
        filterEndDate={endDate}
        filterSummary={filterSummary}
      />

      {/* Payment Detail Modal with "Download Receipt" Button */}
      <PaymentDetailModal
        payment={selectedPayment}
        isOpen={!!selectedPayment}
        onClose={() => setSelectedPayment(null)}
      />
    </>
  );
}
