'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import Link from 'next/link';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Download, Loader2, Upload } from 'lucide-react';
import DashboardLayout from '@/components/DashboardLayout';
import { ImportCustomersModal } from '@/components/customers/ImportCustomersModal';
import { useToast } from '@/components/ui/toast';
import { generateCsv, triggerCsvDownload } from '@/lib/csvExport';
import { useImportedCustomers, type CustomerImportSummary } from '@/lib/customers';
import { getPaymentFixtures } from '@/lib/mocks/fixtures';
import type { ExportColumn } from '@/lib/types';

interface Customer {
  identifier: string;
  email?: string;
  walletAddress?: string;
  name?: string;
  tags: string[];
  paymentCount: number;
  totalAmount: number;
  lastPaymentAt: string;
}

const LOAD_BATCH_SIZE = 50;
const MOCK_TOTAL_ROWS = 10_000;
const ROW_HEIGHT = 64;

function generateMockCustomers(count = MOCK_TOTAL_ROWS): Customer[] {
  const results: Customer[] = new Array(count);
  const baseTime = new Date('2026-01-01T00:00:00.000Z').getTime();
  const tagPool = ['vip', 'enterprise', 'recurring', 'api', 'retail', 'migrated'];

  for (let i = 0; i < count; i++) {
    const email = `customer${i + 1}@merchant-demo.example`;
    const wallet = `GD${String(i).padStart(6, '0')}QZ72P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5E`;
    results[i] = {
      identifier: email,
      email,
      walletAddress: wallet,
      name: `Customer #${i + 1}`,
      tags: i % 3 === 0 ? [tagPool[i % tagPool.length]] : [],
      paymentCount: (i % 42) + 1,
      totalAmount: Math.round(((i * 137.45) % 25_000) * 100) / 100,
      lastPaymentAt: new Date(baseTime + (i % 365) * 86_400_000).toISOString(),
    };
  }
  return results;
}

const CUSTOMER_EXPORT_COLUMNS: ExportColumn<Customer>[] = [
  { key: 'name', label: 'Name', selected: true },
  { key: 'email', label: 'Email', selected: true },
  { key: 'walletAddress', label: 'Wallet Address', selected: true },
  {
    key: 'tags',
    label: 'Tags',
    selected: true,
    formatter: (_val, item) => item.tags.join(', '),
  },
  { key: 'totalAmount', label: 'Total Paid', selected: true },
  { key: 'paymentCount', label: 'Payments', selected: true },
  { key: 'lastPaymentAt', label: 'Last Payment', selected: true },
];

export default function CustomersPage() {
  const payments = getPaymentFixtures();
  const importedCustomers = useImportedCustomers();
  const toast = useToast();

  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<'name' | 'amount' | 'count' | 'recent'>('amount');
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [simulateLarge, setSimulateLarge] = useState(false);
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

  const mockLargeCustomers = useMemo(
    () => (simulateLarge ? generateMockCustomers(MOCK_TOTAL_ROWS) : []),
    [simulateLarge],
  );

  // Aggregate customers from payments + merge imported customers
  const customers = useMemo(() => {
    const customerMap = new Map<string, Customer>();

    payments.forEach((payment) => {
      const legacy = payment as unknown as {
        customerEmail?: string;
        customerWallet?: string;
        date?: string;
        amount?: number;
      };
      const email = legacy.customerEmail ?? payment.sender?.email;
      const wallet = legacy.customerWallet ?? payment.sender?.walletAddress;
      const date = legacy.date ?? payment.createdAt;
      const identifier = email || wallet;
      if (!identifier) return;

      if (!customerMap.has(identifier)) {
        customerMap.set(identifier, {
          identifier,
          email,
          walletAddress: wallet,
          name: payment.sender?.name || email?.split('@')[0] || 'Unknown',
          tags: [],
          paymentCount: 0,
          totalAmount: 0,
          lastPaymentAt: date,
        });
      }

      const customer = customerMap.get(identifier)!;
      customer.paymentCount += 1;
      customer.totalAmount += legacy.amount ?? payment.amount ?? 0;
      if (new Date(date) > new Date(customer.lastPaymentAt)) {
        customer.lastPaymentAt = date;
      }
    });

    for (const imported of importedCustomers) {
      const existing = customerMap.get(imported.identifier);
      if (existing) {
        existing.name = existing.name && existing.name !== 'Unknown' ? existing.name : imported.name;
        existing.email = existing.email || imported.email;
        existing.walletAddress = existing.walletAddress || imported.walletAddress;
        existing.tags = Array.from(new Set([...existing.tags, ...imported.tags]));
      } else {
        customerMap.set(imported.identifier, {
          identifier: imported.identifier,
          email: imported.email,
          walletAddress: imported.walletAddress,
          name: imported.name,
          tags: imported.tags,
          paymentCount: imported.paymentCount,
          totalAmount: imported.totalAmount,
          lastPaymentAt: imported.lastPaymentAt,
        });
      }
    }

    if (simulateLarge) {
      for (const mock of mockLargeCustomers) {
        if (!customerMap.has(mock.identifier)) {
          customerMap.set(mock.identifier, mock);
        }
      }
    }

    return Array.from(customerMap.values());
  }, [payments, importedCustomers, simulateLarge, mockLargeCustomers]);

  // Filter customers
  const filteredCustomers = useMemo(() => {
    if (!searchTerm.trim()) return customers;
    const query = searchTerm.toLowerCase();
    return customers.filter((customer) => {
      return (
        customer.identifier.toLowerCase().includes(query) ||
        (customer.email && customer.email.toLowerCase().includes(query)) ||
        (customer.walletAddress && customer.walletAddress.toLowerCase().includes(query)) ||
        (customer.name && customer.name.toLowerCase().includes(query)) ||
        customer.tags.some((tag) => tag.toLowerCase().includes(query))
      );
    });
  }, [customers, searchTerm]);

  // Sort customers
  const sortedCustomers = useMemo(() => {
    const sorted = [...filteredCustomers];
    switch (sortBy) {
      case 'name':
        return sorted.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      case 'amount':
        return sorted.sort((a, b) => b.totalAmount - a.totalAmount);
      case 'count':
        return sorted.sort((a, b) => b.paymentCount - a.paymentCount);
      case 'recent':
        return sorted.sort(
          (a, b) =>
            new Date(b.lastPaymentAt).getTime() - new Date(a.lastPaymentAt).getTime(),
        );
      default:
        return sorted;
    }
  }, [filteredCustomers, sortBy]);

  const visibleLoadedCustomers = useMemo(
    () => sortedCustomers.slice(0, loadedCount),
    [sortedCustomers, loadedCount],
  );
  const hasMore = loadedCount < sortedCustomers.length;

  const loadMore = useCallback(() => {
    if (!hasMore || isLoadingMore) return;
    setIsLoadingMore(true);
    loadingTimerRef.current = window.setTimeout(() => {
      setLoadedCount((prev) => Math.min(prev + LOAD_BATCH_SIZE, sortedCustomers.length));
      setIsLoadingMore(false);
    }, 80);
  }, [hasMore, isLoadingMore, sortedCustomers.length]);

  const rowVirtualizer = useVirtualizer({
    count: visibleLoadedCustomers.length,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
  });

  const virtualItems = rowVirtualizer.getVirtualItems();
  const totalSize = rowVirtualizer.getTotalSize();
  const paddingTop = virtualItems.length > 0 ? virtualItems[0].start : 0;
  const paddingBottom =
    virtualItems.length > 0 ? totalSize - virtualItems[virtualItems.length - 1].end : 0;

  // Trigger infinite loading when nearing bottom
  const handleScroll = useCallback(() => {
    const el = scrollParentRef.current;
    if (!el || !hasMore || isLoadingMore) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 240) {
      loadMore();
    }
  }, [hasMore, isLoadingMore, loadMore]);

  // Selection helpers (persisted across loaded pages)
  const loadedAllSelected =
    visibleLoadedCustomers.length > 0 &&
    visibleLoadedCustomers.every((c) => selectedIds.has(c.identifier));

  const toggleSelectAllLoaded = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (loadedAllSelected) {
        visibleLoadedCustomers.forEach((c) => next.delete(c.identifier));
      } else {
        visibleLoadedCustomers.forEach((c) => next.add(c.identifier));
      }
      return next;
    });
  };

  const toggleRow = (identifier: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(identifier)) next.delete(identifier);
      else next.add(identifier);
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

  const handleRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, index: number, customer: Customer) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const nextIndex = Math.min(index + 1, visibleLoadedCustomers.length - 1);
      focusRow(nextIndex);
      if (nextIndex >= visibleLoadedCustomers.length - 10) loadMore();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const nextIndex = Math.max(index - 1, 0);
      focusRow(nextIndex);
    } else if (event.key === ' ') {
      event.preventDefault();
      toggleRow(customer.identifier);
    }
  };

  const handleExportSelected = () => {
    const rows = sortedCustomers.filter((c) => selectedIds.has(c.identifier));
    const csv = generateCsv(rows, CUSTOMER_EXPORT_COLUMNS);
    triggerCsvDownload(csv, `facilpay-customers-selected-${new Date().toISOString().slice(0, 10)}.csv`);
  };

  const handleResetFilters = () => {
    setSearchTerm('');
    setSortBy('amount');
    setLoadedCount(LOAD_BATCH_SIZE);
    setActiveRowIndex(-1);
  };

  const handleImported = (summary: CustomerImportSummary) => {
    toast(
      `Imported ${summary.added} new, merged ${summary.merged}, skipped ${summary.skipped} duplicate(s).`,
      'success',
    );
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-white">
              Customers
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
              View, import, and manage customer payment history and profiles.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSimulateLarge((prev) => !prev);
                setLoadedCount(LOAD_BATCH_SIZE);
              }}
              className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                simulateLarge
                  ? 'border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800'
              }`}
            >
              {simulateLarge ? '10,000 Mock Rows Active' : 'Simulate 10,000 Rows'}
            </button>

            <button
              type="button"
              onClick={() => setIsImportOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#000F24] px-3.5 py-2 text-xs font-semibold text-white hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:bg-[#55C2FF] dark:text-black dark:hover:bg-[#A5D4FF]"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Import customers
            </button>
          </div>
        </div>

        {/* Filters Card */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="lg:col-span-2">
              <label
                htmlFor="customers-search"
                className="block text-xs font-semibold text-zinc-600 dark:text-zinc-300 mb-1.5"
              >
                Search Customers
              </label>
              <input
                id="customers-search"
                type="text"
                data-shortcut-search
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setLoadedCount(LOAD_BATCH_SIZE);
                }}
                placeholder="Name, email, wallet address, or tag..."
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/50 px-3.5 py-2 text-xs text-zinc-900 placeholder-zinc-400 focus:border-sky-500 focus:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
              />
            </div>

            <div>
              <label
                htmlFor="customers-sort"
                className="block text-xs font-semibold text-zinc-600 dark:text-zinc-300 mb-1.5"
              >
                Sort By
              </label>
              <select
                id="customers-sort"
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value as 'name' | 'amount' | 'count' | 'recent');
                  setLoadedCount(LOAD_BATCH_SIZE);
                }}
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/50 px-3 py-2 text-xs text-zinc-900 focus:border-sky-500 focus:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
              >
                <option value="amount">Total Amount (High to Low)</option>
                <option value="count">Payment Count</option>
                <option value="recent">Most Recent</option>
                <option value="name">Name (A-Z)</option>
              </select>
            </div>

            <div className="flex items-end">
              {(searchTerm || sortBy !== 'amount') && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="w-full px-3 py-2 text-xs font-medium text-sky-600 hover:text-sky-700 dark:text-sky-400 bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/40 dark:hover:bg-sky-950/60 rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                >
                  Reset Filters
                </button>
              )}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 border-t border-zinc-100 pt-3 dark:border-zinc-800">
            <span role="status" aria-live="polite">
              Loaded <strong className="text-zinc-900 dark:text-white">{visibleLoadedCustomers.length.toLocaleString()}</strong> of{' '}
              <strong className="text-zinc-900 dark:text-white">{sortedCustomers.length.toLocaleString()}</strong> customers
            </span>

            {selectedIds.size > 0 && (
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sky-700 dark:text-sky-300">
                  {selectedIds.size.toLocaleString()} selected
                </span>
                <button
                  type="button"
                  onClick={handleExportSelected}
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-800 hover:bg-sky-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-300"
                >
                  <Download className="h-3 w-3" aria-hidden="true" />
                  Export selected
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="text-xs font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded"
                >
                  Clear selection
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Virtualized Customers Table */}
        <div className="rounded-2xl border border-zinc-200 bg-white shadow-sm overflow-hidden dark:border-zinc-800 dark:bg-zinc-900/60">
          <div
            ref={scrollParentRef}
            onScroll={handleScroll}
            className="max-h-[560px] overflow-auto"
          >
            <table
              className="w-full text-left text-xs"
              aria-rowcount={sortedCustomers.length + 1}
            >
              <caption className="sr-only">
                Customers list showing {sortedCustomers.length} matching records
              </caption>
              <thead className="sticky top-0 z-10 border-b border-zinc-200 bg-zinc-50 uppercase tracking-wider text-[11px] font-semibold text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                <tr>
                  <th scope="col" className="w-10 px-4 py-3.5">
                    <input
                      type="checkbox"
                      aria-label="Select all loaded customers"
                      checked={loadedAllSelected}
                      onChange={toggleSelectAllLoaded}
                      className="h-4 w-4 rounded border-zinc-300 accent-[#20a7ee] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                    />
                  </th>
                  <th scope="col" className="px-5 py-3.5">Name / Email</th>
                  <th scope="col" className="px-5 py-3.5">Address / Identifier</th>
                  <th scope="col" className="px-5 py-3.5">Tags</th>
                  <th scope="col" className="px-5 py-3.5">Total Paid</th>
                  <th scope="col" className="px-5 py-3.5">Payments</th>
                  <th scope="col" className="px-5 py-3.5">Last Payment</th>
                  <th scope="col" className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200/80 dark:divide-zinc-800">
                {visibleLoadedCustomers.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-6 py-12 text-center text-zinc-500 dark:text-zinc-400">
                      No customers found matching your search.
                    </td>
                  </tr>
                ) : (
                  <>
                    {paddingTop > 0 && (
                      <tr aria-hidden="true">
                        <td colSpan={8} style={{ height: paddingTop, padding: 0, border: 0 }} />
                      </tr>
                    )}
                    {virtualItems.map((virtualRow) => {
                      const customer = visibleLoadedCustomers[virtualRow.index];
                      if (!customer) return null;
                      const isSelected = selectedIds.has(customer.identifier);
                      const isFocused = activeRowIndex === virtualRow.index;

                      return (
                        <tr
                          key={customer.identifier}
                          data-index={virtualRow.index}
                          data-selected={isSelected || undefined}
                          aria-rowindex={virtualRow.index + 2}
                          tabIndex={virtualRow.index === Math.max(0, activeRowIndex) ? 0 : -1}
                          onFocus={() => setActiveRowIndex(virtualRow.index)}
                          onKeyDown={(e) => handleRowKeyDown(e, virtualRow.index, customer)}
                          style={{ height: ROW_HEIGHT }}
                          className={`transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500 ${
                            isSelected
                              ? 'bg-sky-50/70 dark:bg-sky-950/30'
                              : isFocused
                              ? 'bg-zinc-50 dark:bg-zinc-800/50'
                              : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                          }`}
                        >
                          <td className="px-4 py-3">
                            <input
                              type="checkbox"
                              aria-label={`Select customer ${customer.name || customer.identifier}`}
                              checked={isSelected}
                              onChange={() => toggleRow(customer.identifier)}
                              className="h-4 w-4 rounded border-zinc-300 accent-[#20a7ee] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                            />
                          </td>
                          <td className="px-5 py-3">
                            <div className="font-semibold text-zinc-900 dark:text-white truncate max-w-[200px]">
                              {customer.name || 'Unknown'}
                            </div>
                            {customer.email && (
                              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate max-w-[220px]">
                                {customer.email}
                              </div>
                            )}
                          </td>
                          <td className="px-5 py-3">
                            <div className="font-mono text-[11px] text-zinc-600 dark:text-zinc-400 truncate max-w-[180px]">
                              {(customer.walletAddress || customer.identifier).substring(0, 22)}
                              {(customer.walletAddress || customer.identifier).length > 22 ? '...' : ''}
                            </div>
                          </td>
                          <td className="px-5 py-3">
                            {customer.tags.length > 0 ? (
                              <div className="flex flex-wrap gap-1 max-w-[160px]">
                                {customer.tags.slice(0, 3).map((tag) => (
                                  <span
                                    key={tag}
                                    className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                                  >
                                    {tag}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-zinc-500 dark:text-zinc-400">—</span>
                            )}
                          </td>
                          <td className="px-5 py-3 font-semibold text-zinc-900 dark:text-white tabular-nums">
                            ${customer.totalAmount.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                          </td>
                          <td className="px-5 py-3 text-zinc-600 dark:text-zinc-400 tabular-nums">
                            {customer.paymentCount}
                          </td>
                          <td className="px-5 py-3 text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                            {new Date(customer.lastPaymentAt).toLocaleDateString()}
                          </td>
                          <td className="px-5 py-3 text-right">
                            <Link
                              href={`/customers/${encodeURIComponent(customer.identifier)}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-700 hover:bg-sky-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-300"
                            >
                              View
                              <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                              </svg>
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                    {paddingBottom > 0 && (
                      <tr aria-hidden="true">
                        <td colSpan={8} style={{ height: paddingBottom, padding: 0, border: 0 }} />
                      </tr>
                    )}
                  </>
                )}
              </tbody>
            </table>
          </div>

          {/* Infinite scroll footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 bg-zinc-50/70 px-5 py-2.5 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-400">
            <span>
              {hasMore
                ? `Scroll down to load more (${visibleLoadedCustomers.length.toLocaleString()} / ${sortedCustomers.length.toLocaleString()})`
                : `All ${sortedCustomers.length.toLocaleString()} customer(s) loaded`}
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

      <ImportCustomersModal
        open={isImportOpen}
        onOpenChange={setIsImportOpen}
        existingCustomers={customers}
        existingStored={importedCustomers}
        onImported={handleImported}
      />
    </DashboardLayout>
  );
}
