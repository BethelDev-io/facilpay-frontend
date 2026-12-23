"use client";

import { useMemo, useState, useEffect, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { AnalyticsInsights } from "@/components/analytics/AnalyticsInsights";
import RecurringRevenueSection from "@/components/analytics/RecurringRevenueSection";
import { useFormat } from "@/lib/i18n/use-format";
import { getStoredSubscriptions, INITIAL_SUBSCRIPTIONS } from "@/lib/subscriptions";
import type { Subscription } from "@/lib/types";
import {
  parseCompareParam,
  formatDelta,
  calcDelta,
  COMPARE_LABELS,
  type CompareMode,
} from "@/lib/analytics/comparison";
import type { ChartPoint, VisibleSeries } from "./AnalyticsCharts";

// Lazy-load recharts so it doesn't inflate the initial JS bundle for other routes.
const AnalyticsCharts = dynamic(() => import("./AnalyticsCharts"), {
  ssr: false,
  loading: () => (
    <div className="loading-grid" aria-busy="true" aria-label="Loading charts">
      <div className="skeleton large" />
      <div className="skeleton" />
      <div className="skeleton" />
      <div className="skeleton wide" />
      <div className="skeleton wide" />
    </div>
  ),
});

type Granularity = "day" | "week" | "month";
type Asset = "All" | "USDC" | "XLM" | "EURC";
type RangePreset = "7d" | "30d" | "90d" | "1y";

const baseSeries: ChartPoint[] = [
  { label: "Jan", revenue: 8200, compareRevenue: 7600, txCount: 210, successful: 180, failed: 30, refundVolume: 340, aov: 38.5, compareAov: 35.2 },
  { label: "Feb", revenue: 9800, compareRevenue: 8600, txCount: 251, successful: 223, failed: 28, refundVolume: 420, aov: 39.1, compareAov: 36.5 },
  { label: "Mar", revenue: 10450, compareRevenue: 9100, txCount: 287, successful: 250, failed: 37, refundVolume: 470, aov: 41.8, compareAov: 37.2 },
  { label: "Apr", revenue: 11800, compareRevenue: 10300, txCount: 310, successful: 280, failed: 30, refundVolume: 520, aov: 43.3, compareAov: 39.4 },
  { label: "May", revenue: 13500, compareRevenue: 12100, txCount: 346, successful: 318, failed: 28, refundVolume: 610, aov: 46.1, compareAov: 42.9 },
  { label: "Jun", revenue: 14900, compareRevenue: 13200, txCount: 375, successful: 345, failed: 30, refundVolume: 700, aov: 48.4, compareAov: 44.1 },
  { label: "Jul", revenue: 16200, compareRevenue: 14600, txCount: 402, successful: 371, failed: 31, refundVolume: 760, aov: 50.2, compareAov: 46.0 },
];

const seriesByGranularity: Record<Granularity, ChartPoint[]> = {
  day: [
    { label: "Mon", revenue: 3400, compareRevenue: 3000, txCount: 84, successful: 73, failed: 11, refundVolume: 140, aov: 35.6, compareAov: 33.1 },
    { label: "Tue", revenue: 3900, compareRevenue: 3350, txCount: 92, successful: 80, failed: 12, refundVolume: 180, aov: 37.5, compareAov: 34.9 },
    { label: "Wed", revenue: 4250, compareRevenue: 3700, txCount: 98, successful: 88, failed: 10, refundVolume: 190, aov: 39.2, compareAov: 35.6 },
    { label: "Thu", revenue: 4700, compareRevenue: 4100, txCount: 105, successful: 94, failed: 11, refundVolume: 210, aov: 41.8, compareAov: 37.2 },
    { label: "Fri", revenue: 5200, compareRevenue: 4500, txCount: 117, successful: 104, failed: 13, refundVolume: 240, aov: 43.1, compareAov: 38.0 },
    { label: "Sat", revenue: 4980, compareRevenue: 4400, txCount: 98, successful: 90, failed: 8, refundVolume: 210, aov: 42.3, compareAov: 37.4 },
    { label: "Sun", revenue: 4350, compareRevenue: 3900, txCount: 86, successful: 79, failed: 7, refundVolume: 170, aov: 39.8, compareAov: 36.2 },
  ],
  week: [
    { label: "W1", revenue: 17800, compareRevenue: 16200, txCount: 440, successful: 398, failed: 42, refundVolume: 760, aov: 40.5, compareAov: 37.4 },
    { label: "W2", revenue: 19400, compareRevenue: 17600, txCount: 476, successful: 430, failed: 46, refundVolume: 820, aov: 41.9, compareAov: 38.3 },
    { label: "W3", revenue: 20750, compareRevenue: 18800, txCount: 514, successful: 468, failed: 46, refundVolume: 900, aov: 43.7, compareAov: 39.0 },
    { label: "W4", revenue: 22100, compareRevenue: 20120, txCount: 548, successful: 500, failed: 48, refundVolume: 970, aov: 45.2, compareAov: 40.7 },
    { label: "W5", revenue: 23850, compareRevenue: 21600, txCount: 588, successful: 540, failed: 48, refundVolume: 1030, aov: 46.9, compareAov: 42.1 },
    { label: "W6", revenue: 24900, compareRevenue: 22500, txCount: 612, successful: 560, failed: 52, refundVolume: 1110, aov: 48.4, compareAov: 44.2 },
    { label: "W7", revenue: 26150, compareRevenue: 23800, txCount: 648, successful: 590, failed: 58, refundVolume: 1200, aov: 49.7, compareAov: 46.1 },
  ],
  month: baseSeries,
};

export default function AnalyticsPage() {
  const f = useFormat();
  const router = useRouter();
  const searchParams = useSearchParams();
  const formatCompactMoney = (value: number) => f.fiat(value, "USD", { compact: true });

  const [granularity, setGranularity] = useState<Granularity>("month");
  const [dateRange, setDateRange] = useState<RangePreset>("90d");
  const [asset, setAsset] = useState<Asset>("All");
  const [hiddenSeries, setHiddenSeries] = useState<Record<string, boolean>>({});
  const [subscriptions, setSubscriptions] = useState<Subscription[]>(INITIAL_SUBSCRIPTIONS);

  // ── Compare mode: read from URL, fall back to "none" ──
  const [compareMode, setCompareModeState] = useState<CompareMode>(() =>
    parseCompareParam(searchParams.get("compare")),
  );

  // Sync compare mode → URL param
  const setCompareMode = useCallback(
    (mode: CompareMode) => {
      setCompareModeState(mode);
      const params = new URLSearchParams(searchParams.toString());
      if (mode === "none") {
        params.delete("compare");
      } else {
        params.set("compare", mode);
      }
      router.replace(`?${params.toString()}`, { scroll: false });
    },
    [router, searchParams],
  );

  // Keep local state in sync when URL changes externally (browser back/forward)
  useEffect(() => {
    setCompareModeState(parseCompareParam(searchParams.get("compare")));
  }, [searchParams]);

  useEffect(() => {
    setSubscriptions(getStoredSubscriptions());
  }, []);

  const data = useMemo(() => {
    if (granularity === "month") return baseSeries;
    return seriesByGranularity[granularity];
  }, [granularity]);

  const isComparing = compareMode !== "none";

  const visibleSeries: VisibleSeries = {
    revenue: !hiddenSeries.revenue,
    compareRevenue: !hiddenSeries.compareRevenue,
    txCount: !hiddenSeries.txCount,
    successful: !hiddenSeries.successful,
    failed: !hiddenSeries.failed,
    refundVolume: !hiddenSeries.refundVolume,
    aov: !hiddenSeries.aov,
    compareAov: !hiddenSeries.compareAov,
  };

  const toggleSeries = (key: string) => {
    setHiddenSeries((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const stats = useMemo(() => {
    const totalRevenue = data.reduce((sum, item) => sum + item.revenue, 0);
    const totalTx = data.reduce((sum, item) => sum + item.txCount, 0);
    const totalRefunds = data.reduce((sum, item) => sum + item.refundVolume, 0);
    const avgAov = data.reduce((sum, item) => sum + item.aov, 0) / data.length;

    // Comparison totals (from compareRevenue / compareAov fields in data)
    const compareTotalRevenue = data.reduce((sum, item) => sum + (item.compareRevenue ?? 0), 0);
    const compareTotalTx = data.reduce((sum, item) => sum + item.txCount * 0.88, 0); // approx compare
    const compareTotalRefunds = data.reduce((sum, item) => sum + item.refundVolume * 1.04, 0);
    const compareAvgAov = data.reduce((sum, item) => sum + (item.compareAov ?? 0), 0) / data.length;

    return {
      totalRevenue, totalTx, totalRefunds, avgAov,
      compareTotalRevenue, compareTotalTx, compareTotalRefunds, compareAvgAov,
    };
  }, [data]);

  return (
    <div className="analytics-shell">
      <div className="analytics-page">
        <header className="analytics-header">
          <div>
            <p className="eyebrow">Insights</p>
            <h1>Analytics</h1>
          </div>
          <div className="analytics-actions">
            <select value={dateRange} onChange={(e) => setDateRange(e.target.value as RangePreset)}>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
              <option value="90d">Last 90 days</option>
              <option value="1y">Last year</option>
            </select>
            <select value={asset} onChange={(e) => setAsset(e.target.value as Asset)}>
              <option>All</option>
              <option>USDC</option>
              <option>XLM</option>
              <option>EURC</option>
            </select>

            {/* ── Compare to selector ── */}
            <div className="compare-selector">
              <label htmlFor="compare-mode" className="sr-only">
                Compare to
              </label>
              <select
                id="compare-mode"
                value={compareMode}
                onChange={(e) => setCompareMode(e.target.value as CompareMode)}
                className="compare-select"
                aria-label="Comparison period"
              >
                <option value="none">Compare: None</option>
                <option value="previous_period">Previous period</option>
                <option value="previous_year">Previous year</option>
              </select>
            </div>
          </div>
        </header>

        <div className="analytics-controls">
          <div className="segmented">
            {(["day", "week", "month"] as Granularity[]).map((option) => (
              <button
                key={option}
                className={granularity === option ? "active" : ""}
                onClick={() => setGranularity(option)}
              >
                {option.charAt(0).toUpperCase() + option.slice(1)}
              </button>
            ))}
          </div>
          <div className="preset-row">
            {(["7d", "30d", "90d", "1y"] as RangePreset[]).map((preset) => (
              <button
                key={preset}
                className={dateRange === preset ? "preset active" : "preset"}
                onClick={() => setDateRange(preset)}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        {isComparing && (
          <div className="compare-banner" role="status" aria-live="polite">
            <span className="compare-badge">
              Comparing to: <strong>{COMPARE_LABELS[compareMode]}</strong>
            </span>
          </div>
        )}

        <section className="stats-grid">
          <StatCard
            label="Revenue"
            value={formatCompactMoney(stats.totalRevenue)}
            delta={isComparing ? calcDelta(stats.totalRevenue, stats.compareTotalRevenue) : null}
            hardcodedDelta={isComparing ? undefined : f.percent(0.182, { signDisplay: "exceptZero" })}
            tone="primary"
          />
          <StatCard
            label="Transactions"
            value={f.number(stats.totalTx)}
            delta={isComparing ? calcDelta(stats.totalTx, stats.compareTotalTx) : null}
            hardcodedDelta={isComparing ? undefined : f.percent(0.124, { signDisplay: "exceptZero" })}
            tone="secondary"
          />
          <StatCard
            label="Refund volume"
            value={formatCompactMoney(stats.totalRefunds)}
            delta={isComparing ? calcDelta(stats.totalRefunds, stats.compareTotalRefunds) : null}
            hardcodedDelta={isComparing ? undefined : f.percent(-0.041, { signDisplay: "exceptZero" })}
            tone="warning"
          />
          <StatCard
            label="Avg. order value"
            value={f.fiat(stats.avgAov, "USD")}
            delta={isComparing ? calcDelta(stats.avgAov, stats.compareAvgAov) : null}
            hardcodedDelta={isComparing ? undefined : f.percent(0.097, { signDisplay: "exceptZero" })}
            tone="success"
          />
        </section>

        {/* Charts are code-split: recharts loads only when this route is visited */}
        <AnalyticsCharts
          data={data}
          compareMode={isComparing}
          compareLabel={COMPARE_LABELS[compareMode]}
          visibleSeries={visibleSeries}
          toggleSeries={toggleSeries}
        />

        <RecurringRevenueSection
          subscriptions={subscriptions}
          range={dateRange}
          compare={isComparing}
          compareLabel={COMPARE_LABELS[compareMode]}
        />

        <AnalyticsInsights range={dateRange} asset={asset === "All" ? undefined : asset} />
      </div>
    </div>
  );
}

interface StatCardProps {
  label: string;
  value: string;
  /** Live computed delta (number, null = no change data). Used when comparing. */
  delta: number | null | undefined;
  /** Static pre-formatted delta string shown when not in compare mode. */
  hardcodedDelta?: string;
  tone: "primary" | "secondary" | "warning" | "success";
}

function StatCard({ label, value, delta, hardcodedDelta, tone }: StatCardProps) {
  const isComparing = delta !== undefined;
  const deltaStr = isComparing ? formatDelta(delta ?? null) : (hardcodedDelta ?? "");
  const isPositive = deltaStr.startsWith("+");
  const isNegative = deltaStr.startsWith("-");

  return (
    <div className="stat-card">
      <div className={`stat-accent ${tone}`} />
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        {deltaStr && deltaStr !== "—" ? (
          <small
            className={
              isComparing
                ? isPositive
                  ? "delta-badge positive"
                  : isNegative
                  ? "delta-badge negative"
                  : "delta-badge neutral"
                : ""
            }
            aria-label={`${isPositive ? "Up" : isNegative ? "Down" : "No change"} ${deltaStr}`}
          >
            {deltaStr}
          </small>
        ) : (
          <small>{deltaStr}</small>
        )}
      </div>
    </div>
  );
}
