"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Download, Loader2 } from "lucide-react";
import { Can } from "@/components/auth/Can";
import { generateCsv, triggerCsvDownload } from "@/lib/csvExport";
import type { ExportColumn } from "@/lib/types";
import {
  getStoredAuditEvents,
  subscribeToAuditEvents,
  type StoredAuditEvent,
} from "@/lib/storage";

type AuditActionType = "Authentication" | "API keys" | "Webhooks" | "Team" | "Payouts" | "Settings";

interface AuditEvent {
  id: string;
  actor: string;
  actionType: AuditActionType;
  action: string;
  target: string;
  ip: string;
  timestamp: string;
}

const AUDIT_EVENTS: AuditEvent[] = [
  { id: "evt_101", actor: "Morgan Lee", actionType: "Authentication", action: "Logged in", target: "Merchant dashboard", ip: "203.0.113.42", timestamp: "2026-10-21T09:14:00.000Z" },
  { id: "evt_102", actor: "Dara Okafor", actionType: "API keys", action: "API key created", target: "Production · Payments API", ip: "198.51.100.18", timestamp: "2026-10-21T08:52:00.000Z" },
  { id: "evt_103", actor: "Morgan Lee", actionType: "Webhooks", action: "Webhook endpoint updated", target: "Order events endpoint", ip: "203.0.113.42", timestamp: "2026-10-20T16:38:00.000Z" },
  { id: "evt_104", actor: "Alex Chen", actionType: "Team", action: "Team member invited", target: "samira@acme.example · Developer", ip: "192.0.2.77", timestamp: "2026-10-20T13:05:00.000Z" },
  { id: "evt_105", actor: "Morgan Lee", actionType: "Payouts", action: "Payout created", target: "pay_8f12 · 1,250.00 USDC", ip: "203.0.113.42", timestamp: "2026-10-19T11:27:00.000Z" },
  { id: "evt_106", actor: "Dara Okafor", actionType: "API keys", action: "API key rotated", target: "Production · Payments API", ip: "198.51.100.18", timestamp: "2026-10-18T15:41:00.000Z" },
  { id: "evt_107", actor: "Morgan Lee", actionType: "Settings", action: "Business settings changed", target: "Settlement currency · EUR to USD", ip: "203.0.113.42", timestamp: "2026-10-17T10:16:00.000Z" },
  { id: "evt_108", actor: "Alex Chen", actionType: "Team", action: "Team member role changed", target: "jamie@acme.example · Support to Admin", ip: "192.0.2.77", timestamp: "2026-10-16T17:22:00.000Z" },
  { id: "evt_109", actor: "Morgan Lee", actionType: "Webhooks", action: "Webhook endpoint created", target: "Billing notifications", ip: "203.0.113.42", timestamp: "2026-10-15T12:49:00.000Z" },
  { id: "evt_110", actor: "Dara Okafor", actionType: "API keys", action: "API key revoked", target: "Legacy integration", ip: "198.51.100.18", timestamp: "2026-10-14T09:33:00.000Z" },
  { id: "evt_111", actor: "Morgan Lee", actionType: "Authentication", action: "Logged in", target: "Merchant dashboard", ip: "203.0.113.42", timestamp: "2026-10-13T08:12:00.000Z" },
  { id: "evt_112", actor: "Alex Chen", actionType: "Team", action: "Team member removed", target: "lee@acme.example", ip: "192.0.2.77", timestamp: "2026-10-12T14:57:00.000Z" },
  { id: "evt_113", actor: "Morgan Lee", actionType: "Webhooks", action: "Webhook endpoint disabled", target: "Legacy order events", ip: "203.0.113.42", timestamp: "2026-10-10T16:04:00.000Z" },
  { id: "evt_114", actor: "Morgan Lee", actionType: "Settings", action: "Security settings changed", target: "Two-step verification required", ip: "203.0.113.42", timestamp: "2026-10-08T11:39:00.000Z" },
];

const ACTION_TYPES: AuditActionType[] = ["Authentication", "API keys", "Webhooks", "Team", "Payouts", "Settings"];
const EMPTY_AUDIT_EVENTS: StoredAuditEvent[] = [];
const LOAD_BATCH_SIZE = 50;
const MOCK_TOTAL_ROWS = 10_000;
const ROW_HEIGHT = 60;

function getServerAuditEvents(): StoredAuditEvent[] {
  return EMPTY_AUDIT_EVENTS;
}

function generateMockAuditEvents(count = MOCK_TOTAL_ROWS): AuditEvent[] {
  const actors = ["Morgan Lee", "Dara Okafor", "Alex Chen", "Samira Patel"];
  const actions: Record<AuditActionType, string[]> = {
    Authentication: ["Logged in", "Logged out", "2FA verified"],
    "API keys": ["API key created", "API key rotated", "API key revoked"],
    Webhooks: ["Webhook endpoint updated", "Webhook endpoint created", "Webhook secret rotated"],
    Team: ["Team member invited", "Team member role changed", "Team member removed"],
    Payouts: ["Payout created", "Payout settled", "Schedule updated"],
    Settings: ["Business settings changed", "Security settings changed", "Tax rate updated"],
  };
  const ips = ["203.0.113.42", "198.51.100.18", "192.0.2.77", "203.0.113.99"];
  const baseTime = new Date("2026-10-21T09:00:00.000Z").getTime();

  const list: AuditEvent[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const actionType = ACTION_TYPES[i % ACTION_TYPES.length];
    const actionList = actions[actionType];
    list[i] = {
      id: `evt_mock_${i + 1}`,
      actor: actors[i % actors.length],
      actionType,
      action: actionList[i % actionList.length],
      target: `Resource #${i + 1}`,
      ip: ips[i % ips.length],
      timestamp: new Date(baseTime - i * 180_000).toISOString(),
    };
  }
  return list;
}

const EXPORT_COLUMNS: ExportColumn<AuditEvent>[] = [
  { key: "actor", label: "Actor", selected: true },
  { key: "action", label: "Action", selected: true },
  { key: "target", label: "Target", selected: true },
  { key: "ip", label: "IP", selected: true },
  { key: "timestamp", label: "Time (UTC)", selected: true },
];

const timestampFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

function formatTimestamp(timestamp: string): string {
  return timestampFormatter.format(new Date(timestamp));
}

export default function AuditLogPage() {
  const storedEvents = useSyncExternalStore(
    subscribeToAuditEvents,
    getStoredAuditEvents,
    getServerAuditEvents
  );
  const [simulateLarge, setSimulateLarge] = useState(false);
  const [loadedCount, setLoadedCount] = useState(LOAD_BATCH_SIZE);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [activeRowIndex, setActiveRowIndex] = useState<number>(-1);

  const [actorFilter, setActorFilter] = useState("ALL");
  const [actionFilter, setActionFilter] = useState("ALL");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const scrollParentRef = useRef<HTMLDivElement>(null);
  const loadingTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (loadingTimerRef.current) window.clearTimeout(loadingTimerRef.current);
    };
  }, []);

  const mockLargeEvents = useMemo(
    () => (simulateLarge ? generateMockAuditEvents(MOCK_TOTAL_ROWS) : []),
    [simulateLarge]
  );

  const events: AuditEvent[] = useMemo(
    () => [...storedEvents, ...AUDIT_EVENTS, ...mockLargeEvents],
    [storedEvents, mockLargeEvents]
  );

  const actors = useMemo(
    () => Array.from(new Set(events.map((event) => event.actor))),
    [events]
  );

  const filteredEvents = useMemo(
    () =>
      events.filter((event) => {
        const eventDate = event.timestamp.slice(0, 10);
        return (
          (actorFilter === "ALL" || event.actor === actorFilter) &&
          (actionFilter === "ALL" || event.actionType === actionFilter) &&
          (!startDate || eventDate >= startDate) &&
          (!endDate || eventDate <= endDate)
        );
      }),
    [events, actorFilter, actionFilter, startDate, endDate]
  );

  const visibleLoadedEvents = useMemo(
    () => filteredEvents.slice(0, loadedCount),
    [filteredEvents, loadedCount]
  );
  const hasMore = loadedCount < filteredEvents.length;

  const loadMore = useCallback(() => {
    if (!hasMore || isLoadingMore) return;
    setIsLoadingMore(true);
    loadingTimerRef.current = window.setTimeout(() => {
      setLoadedCount((prev) => Math.min(prev + LOAD_BATCH_SIZE, filteredEvents.length));
      setIsLoadingMore(false);
    }, 80);
  }, [hasMore, isLoadingMore, filteredEvents.length]);

  const rowVirtualizer = useVirtualizer({
    count: visibleLoadedEvents.length,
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

  const loadedAllSelected =
    visibleLoadedEvents.length > 0 &&
    visibleLoadedEvents.every((evt) => selectedIds.has(evt.id));

  const toggleSelectAllLoaded = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (loadedAllSelected) {
        visibleLoadedEvents.forEach((evt) => next.delete(evt.id));
      } else {
        visibleLoadedEvents.forEach((evt) => next.add(evt.id));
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

  const handleRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, index: number, item: AuditEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const nextIndex = Math.min(index + 1, visibleLoadedEvents.length - 1);
      focusRow(nextIndex);
      if (nextIndex >= visibleLoadedEvents.length - 10) loadMore();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const nextIndex = Math.max(index - 1, 0);
      focusRow(nextIndex);
    } else if (event.key === " ") {
      event.preventDefault();
      toggleRow(item.id);
    }
  };

  const exportEvents = (onlySelected = false) => {
    const rows = onlySelected
      ? filteredEvents.filter((evt) => selectedIds.has(evt.id))
      : filteredEvents;
    const csv = generateCsv(rows, EXPORT_COLUMNS);
    const today = new Date().toISOString().slice(0, 10);
    const range = startDate || endDate
      ? `${startDate || "start"}_${endDate || "end"}`
      : today;
    triggerCsvDownload(csv, `facilpay-audit-log-${range}.csv`);
  };

  const resetFilters = () => {
    setActorFilter("ALL");
    setActionFilter("ALL");
    setStartDate("");
    setEndDate("");
    setLoadedCount(LOAD_BATCH_SIZE);
    setActiveRowIndex(-1);
  };

  return (
    <Can
      permission="team:manage"
      fallback={
        <div className="rounded-lg border border-zinc-200 bg-white p-6 text-sm text-zinc-600">
          Audit logs are available to account owners and admins.
        </div>
      }
    >
      <section className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-zinc-900">Account audit log</h1>
              <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">Sample data</span>
            </div>
            <p className="mt-1 text-sm text-zinc-500">Review sample account access and changes made by your team.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSimulateLarge((prev) => !prev);
                setLoadedCount(LOAD_BATCH_SIZE);
              }}
              className={`rounded-md border px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                simulateLarge
                  ? "border-amber-400 bg-amber-50 text-amber-900"
                  : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50"
              }`}
            >
              {simulateLarge ? "10,000 Mock Events Active" : "Simulate 10,000 Events"}
            </button>
            <button
              type="button"
              onClick={() => exportEvents(false)}
              disabled={filteredEvents.length === 0}
              className="inline-flex items-center justify-center gap-2 rounded-md bg-[#000F24] px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Download aria-hidden="true" size={16} />
              Export CSV
            </button>
          </div>
        </div>

        <div className="grid gap-3 rounded-lg border border-zinc-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1.5 text-xs font-medium text-zinc-600">
            Actor
            <select
              value={actorFilter}
              onChange={(event) => {
                setActorFilter(event.target.value);
                setLoadedCount(LOAD_BATCH_SIZE);
              }}
              className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              <option value="ALL">All actors</option>
              {actors.map((actor) => (
                <option key={actor} value={actor}>{actor}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-zinc-600">
            Action type
            <select
              value={actionFilter}
              onChange={(event) => {
                setActionFilter(event.target.value);
                setLoadedCount(LOAD_BATCH_SIZE);
              }}
              className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              <option value="ALL">All action types</option>
              {ACTION_TYPES.map((actionType) => <option key={actionType} value={actionType}>{actionType}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-zinc-600">
            From
            <input
              type="date"
              value={startDate}
              onChange={(event) => {
                setStartDate(event.target.value);
                setLoadedCount(LOAD_BATCH_SIZE);
              }}
              className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-zinc-600">
            To
            <input
              type="date"
              value={endDate}
              onChange={(event) => {
                setEndDate(event.target.value);
                setLoadedCount(LOAD_BATCH_SIZE);
              }}
              className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            />
          </label>
        </div>

        <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3">
            <p className="text-sm font-medium text-zinc-800">Activity</p>
            <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-500">
              <span role="status" aria-live="polite">
                Loaded {visibleLoadedEvents.length.toLocaleString()} of {filteredEvents.length.toLocaleString()} events
              </span>
              {selectedIds.size > 0 && (
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-sky-700">
                    {selectedIds.size.toLocaleString()} selected
                  </span>
                  <button
                    type="button"
                    onClick={() => exportEvents(true)}
                    className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 font-medium text-sky-800 hover:bg-sky-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                  >
                    Export selected
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="font-medium text-zinc-600 hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded"
                  >
                    Clear
                  </button>
                </div>
              )}
              {(actorFilter !== "ALL" || actionFilter !== "ALL" || startDate || endDate) && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="font-medium text-sky-700 hover:text-sky-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded"
                >
                  Clear filters
                </button>
              )}
            </div>
          </div>

          <div
            ref={scrollParentRef}
            onScroll={handleScroll}
            className="max-h-[560px] overflow-auto"
          >
            <table
              className="w-full min-w-[780px] text-left text-sm"
              aria-rowcount={filteredEvents.length + 1}
            >
              <thead className="sticky top-0 z-10 border-b border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-600">
                <tr>
                  <th scope="col" className="w-10 px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label="Select all loaded audit events"
                      checked={loadedAllSelected}
                      onChange={toggleSelectAllLoaded}
                      className="h-4 w-4 rounded border-zinc-300 accent-[#20a7ee] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                    />
                  </th>
                  <th scope="col" className="px-4 py-3">Actor</th>
                  <th scope="col" className="px-4 py-3">Action</th>
                  <th scope="col" className="px-4 py-3">Target</th>
                  <th scope="col" className="px-4 py-3">IP</th>
                  <th scope="col" className="px-4 py-3">Time (UTC)</th>
                </tr>
              </thead>
              <tbody>
                {visibleLoadedEvents.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-sm text-zinc-500">
                      No events match these filters.
                    </td>
                  </tr>
                ) : (
                  <>
                    {paddingTop > 0 && (
                      <tr aria-hidden="true">
                        <td colSpan={6} style={{ height: paddingTop, padding: 0, border: 0 }} />
                      </tr>
                    )}
                    {virtualItems.map((virtualRow) => {
                      const event = visibleLoadedEvents[virtualRow.index];
                      if (!event) return null;
                      const isSelected = selectedIds.has(event.id);
                      const isFocused = activeRowIndex === virtualRow.index;

                      return (
                        <tr
                          key={event.id}
                          data-index={virtualRow.index}
                          data-selected={isSelected || undefined}
                          aria-rowindex={virtualRow.index + 2}
                          tabIndex={virtualRow.index === Math.max(0, activeRowIndex) ? 0 : -1}
                          onFocus={() => setActiveRowIndex(virtualRow.index)}
                          onKeyDown={(e) => handleRowKeyDown(e, virtualRow.index, event)}
                          style={{ height: ROW_HEIGHT }}
                          className={`border-b border-zinc-100 last:border-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500 ${
                            isSelected
                              ? "bg-sky-50/70"
                              : isFocused
                              ? "bg-zinc-50"
                              : "hover:bg-zinc-50/80"
                          }`}
                        >
                          <td className="px-4 py-2.5">
                            <input
                              type="checkbox"
                              aria-label={`Select audit event ${event.id}`}
                              checked={isSelected}
                              onChange={() => toggleRow(event.id)}
                              className="h-4 w-4 rounded border-zinc-300 accent-[#20a7ee] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                            />
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-medium text-zinc-900">{event.actor}</td>
                          <td className="px-4 py-2.5">
                            <span className="block text-zinc-800">{event.action}</span>
                            <span className="text-xs text-zinc-500">{event.actionType}</span>
                          </td>
                          <td className="px-4 py-2.5 text-zinc-600">{event.target}</td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-zinc-600">{event.ip}</td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-zinc-600">{formatTimestamp(event.timestamp)}</td>
                        </tr>
                      );
                    })}
                    {paddingBottom > 0 && (
                      <tr aria-hidden="true">
                        <td colSpan={6} style={{ height: paddingBottom, padding: 0, border: 0 }} />
                      </tr>
                    )}
                  </>
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 bg-zinc-50/70 px-4 py-2.5 text-xs text-zinc-600">
            <span>
              {hasMore
                ? `Scroll down to load more (${visibleLoadedEvents.length.toLocaleString()} / ${filteredEvents.length.toLocaleString()})`
                : `All ${filteredEvents.length.toLocaleString()} event(s) loaded`}
            </span>
            {hasMore && (
              <button
                type="button"
                onClick={loadMore}
                disabled={isLoadingMore}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:opacity-50"
              >
                {isLoadingMore && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
                Load more
              </button>
            )}
          </div>
        </div>
      </section>
    </Can>
  );
}
