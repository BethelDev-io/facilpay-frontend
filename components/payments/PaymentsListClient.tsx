"use client";

import {
  useState,
  useMemo,
  useCallback,
  useTransition,
  useRef,
  useEffect,
  type KeyboardEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Download, Loader2 } from "lucide-react";

import { getPaymentsSync } from "@/app/lib/api/payments";
import { PaymentStatusBadge } from "@/components/payments/PaymentStatusBadge";
import { ColumnsMenu, type ColumnOption } from "@/components/ui/columns-menu";
import { SimpleSelect as Select } from "@/components/ui/select";
import { DateRangeInput } from "@/components/ui/date-range-input";
import { generateCsv, triggerCsvDownload } from "@/lib/csvExport";
import { useColumnLayout } from "@/lib/local-store";
import { useCurrentMember } from "@/lib/team";
import type {
  ExportColumn,
  Payment,
  PaymentStatus,
  PaymentNetwork,
  PaymentSortField,
  PaymentSortOrder,
} from "@/lib/types";
import { useFormat } from "@/lib/i18n/use-format";

// ─── Types ────────────────────────────────────────────────────────────────────

interface FilterState {
  search: string;
  status: PaymentStatus | "";
  network: PaymentNetwork | "";
  dateFrom: string;
  dateTo: string;
}

const INITIAL_FILTERS: FilterState = {
  search: "",
  status: "",
  network: "",
  dateFrom: "",
  dateTo: "",
};

type PaymentListColumnId =
  | "reference"
  | "status"
  | "parties"
  | "network"
  | "createdAt"
  | "amount";

const PAYMENT_LIST_COLUMNS: readonly ColumnOption[] = [
  { id: "reference", label: "Reference" },
  { id: "status", label: "Status" },
  { id: "parties", label: "Parties" },
  { id: "network", label: "Network" },
  { id: "createdAt", label: "Date" },
  { id: "amount", label: "Amount" },
];

const DEFAULT_COLUMN_ORDER: readonly PaymentListColumnId[] = [
  "reference",
  "status",
  "parties",
  "network",
  "createdAt",
  "amount",
];

const LOAD_BATCH_SIZE = 50;
const MOCK_TOTAL_ROWS = 10_000;
const ROW_HEIGHT = 60;

// ─── Mock large dataset generator ─────────────────────────────────────────────

function generateMockPayments(count = MOCK_TOTAL_ROWS): Payment[] {
  const statuses: PaymentStatus[] = [
    "completed",
    "completed",
    "pending",
    "processing",
    "failed",
    "refunded",
    "cancelled",
  ];
  const networks: PaymentNetwork[] = ["stellar", "ethereum", "solana", "bitcoin"];
  const currencies = ["USDC", "XLM", "EURC"];
  const baseTime = new Date("2026-09-01T08:00:00.000Z").getTime();

  const items: Payment[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const status = statuses[i % statuses.length];
    const network = networks[i % networks.length];
    const currency = currencies[i % currencies.length];
    const amount = Math.round((15 + ((i * 37.91) % 4800)) * 100) / 100;
    const createdAt = new Date(baseTime - i * 300_000).toISOString();

    items[i] = {
      id: `pay_mock_${String(i + 1).padStart(6, "0")}`,
      reference: `FP-2026-${String(i + 1).padStart(6, "0")}`,
      status,
      method: "crypto",
      network,
      amount,
      currency,
      amountUsd: amount,
      sender: {
        name: `Sender ${i + 1}`,
        accountId: `acc_s_${i}`,
        walletAddress: `GD${String(i).padStart(6, "0")}SENDER`,
      },
      recipient: {
        name: "FacilPay Merchant",
        accountId: "acc_m_01",
        walletAddress: "GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGKEVEFQ3NJ6SZ2WI2ZPFC",
      },
      description: `Automated mock transaction #${i + 1}`,
      createdAt,
      updatedAt: createdAt,
      canRefund: status === "completed",
      canCancel: status === "pending",
      canRetry: status === "failed",
    } as Payment;
  }
  return items;
}

// ─── Icons ────────────────────────────────────────────────────────────────────

function SearchIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="M9 3.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11zM2 9a7 7 0 1112.452 4.391l3.328 3.329a.75.75 0 11-1.06 1.06l-3.329-3.328A7 7 0 012 9z" clipRule="evenodd" />
    </svg>
  );
}

function XIcon() {
  return (
    <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
    </svg>
  );
}

function SortIcon({ active, order }: { field: string; active: boolean; order: PaymentSortOrder }) {
  if (!active) {
    return (
      <svg className="h-3.5 w-3.5 text-zinc-300" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
        <path fillRule="evenodd" d="M10 3a.75.75 0 01.55.24l3.25 3.5a.75.75 0 11-1.1 1.02L10 4.852 7.3 7.76a.75.75 0 01-1.1-1.02l3.25-3.5A.75.75 0 0110 3zm-3.76 9.2a.75.75 0 011.06.04l2.7 2.908 2.7-2.908a.75.75 0 111.1 1.02l-3.25 3.5a.75.75 0 01-1.1 0l-3.25-3.5a.75.75 0 01.04-1.06z" clipRule="evenodd" />
      </svg>
    );
  }
  return order === "asc" ? (
    <svg className="h-3.5 w-3.5 text-[#55C2FF]" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="M10 17a.75.75 0 01-.55-.24l-3.25-3.5a.75.75 0 111.1-1.02L10 15.148l2.7-2.908a.75.75 0 111.1 1.02l-3.25 3.5A.75.75 0 0110 17z" clipRule="evenodd" />
    </svg>
  ) : (
    <svg className="h-3.5 w-3.5 text-[#55C2FF]" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="M10 3a.75.75 0 01.55.24l3.25 3.5a.75.75 0 11-1.1 1.02L10 4.852 7.3 7.76a.75.75 0 01-1.1-1.02l3.25-3.5A.75.75 0 0110 3z" clipRule="evenodd" />
    </svg>
  );
}

function FilterIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="M2.628 1.601C5.028 1.206 7.49 1 10 1s4.973.206 7.372.601a.75.75 0 01.628.74v2.288a2.25 2.25 0 01-.659 1.59l-4.682 4.683a2.25 2.25 0 00-.659 1.59v3.037c0 .684-.31 1.33-.844 1.757l-1.937 1.55A.75.75 0 018 18.25v-5.757a2.25 2.25 0 00-.659-1.591L2.659 6.22A2.25 2.25 0 012 4.629V2.34a.75.75 0 01.628-.74z" clipRule="evenodd" />
    </svg>
  );
}

function ArrowRightIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="M3 10a.75.75 0 01.75-.75h10.638L10.23 5.29a.75.75 0 111.04-1.08l5.5 5.25a.75.75 0 010 1.08l-5.5 5.25a.75.75 0 11-1.04-1.08l4.158-3.96H3.75A.75.75 0 013 10z" clipRule="evenodd" />
    </svg>
  );
}

// ─── Status tab strip ─────────────────────────────────────────────────────────

const STATUS_TABS: { value: PaymentStatus | ""; label: string }[] = [
  { value: "",           label: "All"        },
  { value: "pending",    label: "Pending"    },
  { value: "processing", label: "Processing" },
  { value: "completed",  label: "Completed"  },
  { value: "failed",     label: "Failed"     },
  { value: "refunded",   label: "Refunded"   },
  { value: "cancelled",  label: "Cancelled"  },
];

const STATUS_ACTIVE   = "bg-[#000F24] text-white";
const STATUS_INACTIVE = "bg-transparent text-zinc-600 hover:bg-zinc-100";

// ─── Network select options ───────────────────────────────────────────────────

const NETWORK_OPTIONS: { value: PaymentNetwork | ""; label: string }[] = [
  { value: "",         label: "All networks" },
  { value: "stellar",  label: "Stellar"      },
  { value: "ethereum", label: "Ethereum"     },
  { value: "solana",   label: "Solana"       },
  { value: "bitcoin",  label: "Bitcoin"      },
];

// ─── Sort column header ───────────────────────────────────────────────────────

interface SortHeaderProps {
  field: PaymentSortField;
  label: string;
  currentField: PaymentSortField;
  currentOrder: PaymentSortOrder;
  onSort: (field: PaymentSortField) => void;
  className?: string;
}

function SortHeader({ field, label, currentField, currentOrder, onSort, className = "" }: SortHeaderProps) {
  const isActive = currentField === field;
  return (
    <button
      type="button"
      onClick={() => onSort(field)}
      className={`inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#55C2FF] rounded ${
        isActive ? "text-[#0077B6]" : "text-zinc-500 hover:text-zinc-800"
      } ${className}`}
      aria-label={`Sort by ${label}${isActive ? (currentOrder === "asc" ? ", ascending" : ", descending") : ""}`}
    >
      {label}
      <SortIcon field={field} active={isActive} order={currentOrder} />
    </button>
  );
}

// ─── Active filter pills ──────────────────────────────────────────────────────

function FilterPill({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#55C2FF]/10 border border-[#55C2FF]/30 text-[#0077B6] text-xs font-medium px-2.5 py-0.5">
      {label}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove filter: ${label}`}
        className="text-[#55C2FF] hover:text-[#0077B6] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#55C2FF] rounded-full"
      >
        <XIcon />
      </button>
    </span>
  );
}

// ─── Empty state ──────────────────────────────────────────────────────────────

function EmptyState({ hasFilters, onReset }: { hasFilters: boolean; onReset: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 gap-4 text-center px-6">
      <div className="h-14 w-14 rounded-2xl bg-zinc-100 flex items-center justify-center">
        <svg className="h-7 w-7 text-zinc-400" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path fillRule="evenodd" d="M2.5 4A1.5 1.5 0 001 5.5V6h18v-.5A1.5 1.5 0 0017.5 4h-15zM19 8.5H1v6A1.5 1.5 0 002.5 16h15a1.5 1.5 0 001.5-1.5v-6zM6 13.25a.75.75 0 01.75-.75h.5a.75.75 0 010 1.5h-.5a.75.75 0 01-.75-.75zm3.25-.75a.75.75 0 000 1.5h.5a.75.75 0 000-1.5h-.5z" clipRule="evenodd" />
        </svg>
      </div>
      <div>
        <p className="text-sm font-semibold text-zinc-700">No payments found</p>
        <p className="text-xs text-zinc-500 mt-1 max-w-xs">
          {hasFilters
            ? "No payments match your current filters. Try adjusting or clearing them."
            : "No payments have been recorded yet."}
        </p>
      </div>
      {hasFilters && (
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-4 h-9 text-sm font-medium text-zinc-700 hover:bg-zinc-50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#55C2FF]"
        >
          Clear all filters
        </button>
      )}
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export interface PaymentsListClientProps {
  /** Total payments count (unfiltered, from server) for the stat bar */
  totalCount: number;
  completedCount: number;
  inProgressCount: number;
  failedCount: number;
  totalVolumeUsd: number;
}

export function PaymentsListClient({
  totalCount,
  completedCount,
  inProgressCount,
  failedCount,
  totalVolumeUsd,
}: PaymentsListClientProps) {
  const f = useFormat();
  const router = useRouter();
  const currentMember = useCurrentMember();
  const userId = currentMember?.id ?? "anonymous";

  // ── Filter state ────────────────────────────────────────────────────────────
  const [filters, setFilters] = useState<FilterState>(INITIAL_FILTERS);
  const [showAdvanced, setShowAdvanced] = useState(false);

  // ── Sort state ──────────────────────────────────────────────────────────────
  const [sortField, setSortField] = useState<PaymentSortField>("createdAt");
  const [sortOrder, setSortOrder] = useState<PaymentSortOrder>("desc");

  // ── Configurable columns (per user) ─────────────────────────────────────────
  const columnLayout = useColumnLayout(
    "payments_list_client",
    userId,
    DEFAULT_COLUMN_ORDER,
    DEFAULT_COLUMN_ORDER,
  );
  const visibleColumnIds = columnLayout.layout.visible as PaymentListColumnId[];

  // ── Virtualisation, infinite loading & bulk selection ───────────────────────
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

  const [, startTransition] = useTransition();

  const mockLargeRows = useMemo(
    () => (simulateLarge ? generateMockPayments(MOCK_TOTAL_ROWS) : []),
    [simulateLarge],
  );

  // Full filtered + sorted result set
  const allRows = useMemo(() => {
    if (!simulateLarge) {
      return getPaymentsSync(
        {
          search: filters.search || undefined,
          status: filters.status || undefined,
          network: filters.network || undefined,
          dateFrom: filters.dateFrom || undefined,
          dateTo: filters.dateTo || undefined,
        },
        1,
        10_000,
        sortField,
        sortOrder,
      ).data;
    }

    const q = filters.search.trim().toLowerCase();
    const filtered = mockLargeRows.filter((p) => {
      if (filters.status && p.status !== filters.status) return false;
      if (filters.network && p.network !== filters.network) return false;
      const day = p.createdAt.slice(0, 10);
      if (filters.dateFrom && day < filters.dateFrom) return false;
      if (filters.dateTo && day > filters.dateTo) return false;
      if (q) {
        const match =
          p.reference.toLowerCase().includes(q) ||
          p.sender.name.toLowerCase().includes(q) ||
          p.recipient.name.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });

    const dir = sortOrder === "asc" ? 1 : -1;
    return filtered.sort((a, b) => {
      if (sortField === "amount") return (a.amount - b.amount) * dir;
      if (sortField === "reference") return a.reference.localeCompare(b.reference) * dir;
      return a.createdAt.localeCompare(b.createdAt) * dir;
    });
  }, [simulateLarge, mockLargeRows, filters, sortField, sortOrder]);

  const loadedRows = useMemo(() => allRows.slice(0, loadedCount), [allRows, loadedCount]);
  const hasMore = loadedCount < allRows.length;

  const loadMore = useCallback(() => {
    if (!hasMore || isLoadingMore) return;
    setIsLoadingMore(true);
    loadingTimerRef.current = window.setTimeout(() => {
      setLoadedCount((prev) => Math.min(prev + LOAD_BATCH_SIZE, allRows.length));
      setIsLoadingMore(false);
    }, 80);
  }, [hasMore, isLoadingMore, allRows.length]);

  const rowVirtualizer = useVirtualizer({
    count: loadedRows.length,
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

  const hasFilters = !!(
    filters.search || filters.status || filters.network ||
    filters.dateFrom || filters.dateTo
  );

  function patch(delta: Partial<FilterState>) {
    startTransition(() => {
      setFilters((prev) => ({ ...prev, ...delta }));
      setLoadedCount(LOAD_BATCH_SIZE);
    });
  }

  function handleSort(field: PaymentSortField) {
    startTransition(() => {
      if (field === sortField) {
        setSortOrder((o) => (o === "asc" ? "desc" : "asc"));
      } else {
        setSortField(field);
        setSortOrder("desc");
      }
      setLoadedCount(LOAD_BATCH_SIZE);
    });
  }

  const resetFilters = useCallback(() => {
    setFilters(INITIAL_FILTERS);
    setLoadedCount(LOAD_BATCH_SIZE);
  }, []);

  // ── Selection helpers (bulk selection across loaded pages) ──────────────────
  const loadedAllSelected =
    loadedRows.length > 0 && loadedRows.every((p) => selectedIds.has(p.id));

  const toggleSelectAllLoaded = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (loadedAllSelected) {
        loadedRows.forEach((p) => next.delete(p.id));
      } else {
        loadedRows.forEach((p) => next.add(p.id));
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

  const handleRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, index: number, payment: Payment) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const nextIndex = Math.min(index + 1, loadedRows.length - 1);
      focusRow(nextIndex);
      if (nextIndex >= loadedRows.length - 10) loadMore();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const nextIndex = Math.max(index - 1, 0);
      focusRow(nextIndex);
    } else if (event.key === " ") {
      event.preventDefault();
      toggleRow(payment.id);
    } else if (event.key === "Enter") {
      event.preventDefault();
      router.push(`/payments/${payment.id}`);
    }
  };

  // ── Export current view (respects visible columns and order) ────────────────
  const handleExportCurrentView = (onlySelected = false) => {
    const colDefMap: Record<PaymentListColumnId, ExportColumn<Payment>> = {
      reference: { key: "reference", label: "Reference", selected: true },
      status: { key: "status", label: "Status", selected: true },
      parties: {
        key: "parties",
        label: "Parties",
        selected: true,
        formatter: (_val, item) => `${item.sender.name} -> ${item.recipient.name}`,
      },
      network: { key: "network", label: "Network", selected: true },
      createdAt: { key: "createdAt", label: "Date", selected: true },
      amount: {
        key: "amount",
        label: "Amount",
        selected: true,
        formatter: (_val, item) => `${item.amount.toFixed(2)} ${item.currency}`,
      },
    };

    const columns = visibleColumnIds.map((id) => colDefMap[id]).filter(Boolean);
    const rows = onlySelected ? allRows.filter((p) => selectedIds.has(p.id)) : allRows;
    const csv = generateCsv(rows as unknown as Record<string, unknown>[], columns as unknown as ExportColumn<Record<string, unknown>>[]);
    triggerCsvDownload(csv, `facilpay-payments-view-${new Date().toISOString().slice(0, 10)}.csv`);
  };

  // ── Active filter pills ─────────────────────────────────────────────────────
  const pills: { key: keyof FilterState; label: string }[] = [];
  if (filters.status)   pills.push({ key: "status",   label: `Status: ${filters.status}` });
  if (filters.network)  pills.push({ key: "network",  label: `Network: ${filters.network}` });
  if (filters.dateFrom) pills.push({ key: "dateFrom", label: `From: ${filters.dateFrom}` });
  if (filters.dateTo)   pills.push({ key: "dateTo",   label: `To: ${filters.dateTo}` });

  const fmt2 = (n: number) => f.number(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const renderHeaderCell = (colId: PaymentListColumnId) => {
    switch (colId) {
      case "reference":
        return (
          <th key={colId} scope="col" className="px-4 py-2.5 text-left">
            <SortHeader field="reference" label="Reference" currentField={sortField} currentOrder={sortOrder} onSort={handleSort} />
          </th>
        );
      case "status":
        return (
          <th key={colId} scope="col" className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Status
          </th>
        );
      case "parties":
        return (
          <th key={colId} scope="col" className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Parties
          </th>
        );
      case "network":
        return (
          <th key={colId} scope="col" className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Network
          </th>
        );
      case "createdAt":
        return (
          <th key={colId} scope="col" className="px-4 py-2.5 text-right">
            <SortHeader field="createdAt" label="Date" currentField={sortField} currentOrder={sortOrder} onSort={handleSort} />
          </th>
        );
      case "amount":
        return (
          <th key={colId} scope="col" className="px-4 py-2.5 text-right">
            <SortHeader field="amount" label="Amount" currentField={sortField} currentOrder={sortOrder} onSort={handleSort} />
          </th>
        );
    }
  };

  const renderBodyCell = (colId: PaymentListColumnId, payment: Payment) => {
    switch (colId) {
      case "reference":
        return (
          <td key={colId} className="px-4 py-2.5">
            <Link
              href={`/payments/${payment.id}`}
              onClick={(e) => e.stopPropagation()}
              className="text-sm font-semibold text-zinc-900 hover:text-[#0077B6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#55C2FF] rounded"
            >
              {payment.reference}
            </Link>
            {payment.description && (
              <p className="text-xs text-zinc-500 truncate max-w-[220px]">{payment.description}</p>
            )}
          </td>
        );
      case "status":
        return (
          <td key={colId} className="px-4 py-2.5">
            <PaymentStatusBadge status={payment.status} size="sm" dot />
          </td>
        );
      case "parties":
        return (
          <td key={colId} className="px-4 py-2.5 whitespace-nowrap">
            <span className="text-xs text-zinc-700 font-medium">{payment.sender.name}</span>
            <span className="mx-1.5 text-zinc-300" aria-hidden="true">→</span>
            <span className="text-xs text-zinc-700 font-medium">{payment.recipient.name}</span>
          </td>
        );
      case "network":
        return (
          <td key={colId} className="px-4 py-2.5">
            <span className="text-xs text-zinc-600 capitalize">{payment.network ?? "—"}</span>
          </td>
        );
      case "createdAt":
        return (
          <td key={colId} className="px-4 py-2.5 text-right whitespace-nowrap">
            <span className="text-xs text-zinc-600 tabular-nums">{f.date(payment.createdAt)}</span>
          </td>
        );
      case "amount":
        return (
          <td key={colId} className="px-4 py-2.5 text-right whitespace-nowrap">
            <span className="text-sm font-bold text-zinc-900 tabular-nums">
              {f.amount(payment.amount, payment.currency, { withCode: false })}
            </span>
            <span className="text-xs text-zinc-500 ml-1">{payment.currency}</span>
          </td>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* ── Summary stat cards ── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {[
          { label: "Total Volume",  value: `$${fmt2(totalVolumeUsd)}`, sub: "USD equivalent",       accent: "bg-[#55C2FF]/10", icon: "💳" },
          { label: "Completed",     value: String(completedCount),     sub: "Settled on-chain",     accent: "bg-emerald-100",  icon: "✅" },
          { label: "In Progress",   value: String(inProgressCount),    sub: "Pending or processing",accent: "bg-amber-100",    icon: "⏳" },
          { label: "Failed",        value: String(failedCount),        sub: "Requires attention",   accent: "bg-red-100",      icon: "❌" },
        ].map(({ label, value, sub, accent, icon }) => (
          <div key={label} className="bg-white rounded-2xl border border-zinc-200 shadow-sm p-5">
            <div className={`inline-flex h-8 w-8 items-center justify-center rounded-xl ${accent} mb-3 text-base select-none`}>
              {icon}
            </div>
            <p className="text-2xl font-bold text-zinc-900 tabular-nums">{value}</p>
            <p className="text-sm text-zinc-500 mt-0.5">{label}</p>
            <p className="text-xs text-zinc-400 mt-1">{sub}</p>
          </div>
        ))}
      </div>

      {/* ── Table card ── */}
      <div className="bg-white rounded-2xl border border-zinc-200 shadow-sm overflow-hidden">
        {/* ── Status tab strip ── */}
        <div className="px-5 pt-4 border-b border-zinc-100">
          <div
            role="tablist"
            aria-label="Filter by status"
            className="flex items-center gap-0.5 overflow-x-auto pb-3 scrollbar-hide"
          >
            {STATUS_TABS.map(({ value, label }) => {
              const isActive = filters.status === value;
              const tabCount = value === ""
                ? (simulateLarge ? MOCK_TOTAL_ROWS : totalCount)
                : simulateLarge
                ? mockLargeRows.filter((p) => p.status === value).length
                : getPaymentsSync({ status: value || undefined }, 1, 9999).total;

              return (
                <button
                  key={value}
                  role="tab"
                  aria-selected={isActive}
                  type="button"
                  onClick={() => patch({ status: value })}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 h-8 text-xs font-medium transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#55C2FF] ${
                    isActive ? STATUS_ACTIVE : STATUS_INACTIVE
                  }`}
                >
                  {label}
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                    isActive ? "bg-white/20 text-white" : "bg-zinc-100 text-zinc-500"
                  }`}>
                    {tabCount.toLocaleString()}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* ── Search + filter + columns toolbar ── */}
        <div className="px-5 py-3 border-b border-zinc-100 space-y-3">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative flex-1 min-w-[180px] max-w-sm">
              <div className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-zinc-400">
                <SearchIcon />
              </div>
              <input
                type="search"
                placeholder="Search reference, sender, recipient…"
                aria-label="Search payments"
                value={filters.search}
                onChange={(e) => patch({ search: e.target.value })}
                className="w-full h-9 rounded-xl border border-zinc-200 bg-zinc-50 pl-9 pr-3 text-sm text-zinc-800 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#55C2FF] focus:border-transparent transition"
              />
            </div>

            <Select
              options={NETWORK_OPTIONS}
              value={filters.network}
              onChange={(v) => patch({ network: v })}
              className="w-40"
              aria-label="Filter by network"
            />

            <button
              type="button"
              onClick={() => setShowAdvanced((s) => !s)}
              className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#55C2FF] ${
                showAdvanced || filters.dateFrom || filters.dateTo
                  ? "border-[#55C2FF] bg-[#55C2FF]/10 text-[#0077B6]"
                  : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
              }`}
              aria-expanded={showAdvanced}
            >
              <FilterIcon />
              Date range
            </button>

            <ColumnsMenu
              columns={PAYMENT_LIST_COLUMNS}
              layout={columnLayout.layout}
              onToggle={columnLayout.toggleColumn}
              onMove={columnLayout.moveColumn}
              onReset={columnLayout.resetLayout}
            />

            <button
              type="button"
              onClick={() => handleExportCurrentView(false)}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-zinc-200 bg-white text-xs font-medium text-zinc-700 hover:bg-zinc-50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#55C2FF]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export current view
            </button>

            <button
              type="button"
              onClick={() => {
                setSimulateLarge((prev) => !prev);
                setLoadedCount(LOAD_BATCH_SIZE);
              }}
              className={`inline-flex items-center h-9 px-3 rounded-xl border text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#55C2FF] ${
                simulateLarge
                  ? "border-amber-400 bg-amber-50 text-amber-900"
                  : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
              }`}
            >
              {simulateLarge ? "10,000 Rows Active" : "Simulate 10,000 Rows"}
            </button>

            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 h-9 px-3 rounded-xl border border-zinc-200 bg-white text-sm text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#55C2FF]"
              >
                <XIcon />
                Clear
              </button>
            )}
          </div>

          {showAdvanced && (
            <div className="flex flex-wrap gap-3 items-end pt-1 pb-0.5">
              <DateRangeInput
                label="Date range"
                fromValue={filters.dateFrom}
                toValue={filters.dateTo}
                onFromChange={(v) => patch({ dateFrom: v })}
                onToChange={(v) => patch({ dateTo: v })}
                className="flex-1 min-w-[240px] max-w-sm"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
            <div className="flex flex-wrap items-center gap-1.5">
              <span role="status" aria-live="polite">
                Loaded <strong className="text-zinc-900">{loadedRows.length.toLocaleString()}</strong> of{" "}
                <strong className="text-zinc-900">{allRows.length.toLocaleString()}</strong> payments
              </span>
              {pills.map(({ key, label }) => (
                <FilterPill
                  key={key}
                  label={label}
                  onRemove={() => patch({ [key]: "" } as Partial<FilterState>)}
                />
              ))}
            </div>

            {selectedIds.size > 0 && (
              <div className="flex items-center gap-2">
                <span className="font-semibold text-[#0077B6]">
                  {selectedIds.size.toLocaleString()} selected
                </span>
                <button
                  type="button"
                  onClick={() => handleExportCurrentView(true)}
                  className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-800 hover:bg-sky-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#55C2FF]"
                >
                  Export selected view
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="text-xs font-medium text-zinc-600 hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#55C2FF] rounded"
                >
                  Clear selection
                </button>
              </div>
            )}
          </div>
        </div>

        {/* ── Virtualized table ── */}
        {loadedRows.length === 0 ? (
          <EmptyState hasFilters={hasFilters} onReset={resetFilters} />
        ) : (
          <div
            ref={scrollParentRef}
            onScroll={handleScroll}
            className="max-h-[560px] overflow-auto"
          >
            <table className="w-full text-left" aria-rowcount={allRows.length + 1}>
              <caption className="sr-only">
                Payment transactions showing {allRows.length} matching records
              </caption>
              <thead className="sticky top-0 z-10 bg-zinc-50 border-b border-zinc-200">
                <tr>
                  <th scope="col" className="w-10 px-4 py-2.5">
                    <input
                      type="checkbox"
                      aria-label="Select all loaded payments"
                      checked={loadedAllSelected}
                      onChange={toggleSelectAllLoaded}
                      className="h-4 w-4 rounded border-zinc-300 accent-[#20a7ee] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#55C2FF]"
                    />
                  </th>
                  {visibleColumnIds.map((colId) => renderHeaderCell(colId))}
                  <th scope="col" className="w-10 px-3 py-2.5 text-right">
                    <span className="sr-only">Open payment</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {paddingTop > 0 && (
                  <tr aria-hidden="true">
                    <td colSpan={visibleColumnIds.length + 2} style={{ height: paddingTop, padding: 0, border: 0 }} />
                  </tr>
                )}
                {virtualItems.map((virtualRow) => {
                  const payment = loadedRows[virtualRow.index];
                  if (!payment) return null;
                  const isSelected = selectedIds.has(payment.id);
                  const isFocused = activeRowIndex === virtualRow.index;

                  return (
                    <tr
                      key={payment.id}
                      data-index={virtualRow.index}
                      data-selected={isSelected || undefined}
                      aria-rowindex={virtualRow.index + 2}
                      tabIndex={virtualRow.index === Math.max(0, activeRowIndex) ? 0 : -1}
                      onFocus={() => setActiveRowIndex(virtualRow.index)}
                      onKeyDown={(e) => handleRowKeyDown(e, virtualRow.index, payment)}
                      onClick={() => router.push(`/payments/${payment.id}`)}
                      style={{ height: ROW_HEIGHT }}
                      className={`border-b border-zinc-100 last:border-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#55C2FF] ${
                        isSelected
                          ? "bg-sky-50/70"
                          : isFocused
                          ? "bg-zinc-50"
                          : "hover:bg-[#F5F7FA]"
                      }`}
                    >
                      <td
                        className="px-4 py-2.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Select payment ${payment.reference}`}
                          checked={isSelected}
                          onChange={() => toggleRow(payment.id)}
                          className="h-4 w-4 rounded border-zinc-300 accent-[#20a7ee] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#55C2FF]"
                        />
                      </td>
                      {visibleColumnIds.map((colId) => renderBodyCell(colId, payment))}
                      <td className="px-3 py-2.5 text-right text-zinc-400" aria-hidden="true">
                        <ArrowRightIcon />
                      </td>
                    </tr>
                  );
                })}
                {paddingBottom > 0 && (
                  <tr aria-hidden="true">
                    <td colSpan={visibleColumnIds.length + 2} style={{ height: paddingBottom, padding: 0, border: 0 }} />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* ── Infinite scroll footer ── */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-t border-zinc-100 bg-zinc-50/60 text-xs text-zinc-600">
          <span>
            {hasMore
              ? `Scroll down to load more (${loadedRows.length.toLocaleString()} / ${allRows.length.toLocaleString()})`
              : `All ${allRows.length.toLocaleString()} payment(s) loaded`}
          </span>
          {hasMore && (
            <button
              type="button"
              onClick={loadMore}
              disabled={isLoadingMore}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#55C2FF] disabled:opacity-50"
            >
              {isLoadingMore && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
              Load more
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
