"use client";

import { ChartDataTable } from "@/components/ui/chart-data-table";
import type { Subscription } from "@/lib/types";
import { buildMrrHistory, getRecurringRevenueMetrics } from "@/lib/subscriptions";
import { useFormat } from "@/lib/i18n/use-format";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

type RangePreset = "7d" | "30d" | "90d" | "1y";

export default function RecurringRevenueSection({
  subscriptions,
  range,
  compare,
  compareLabel,
}: {
  subscriptions: Subscription[];
  range: RangePreset;
  compare: boolean;
  compareLabel: string;
}) {
  const f = useFormat();
  const days = range === "7d" ? 7 : range === "30d" ? 30 : range === "90d" ? 90 : 365;
  const end = new Date();
  const start = new Date(end.getTime() - days * 86_400_000);
  const previousStart = new Date(start.getTime() - days * 86_400_000);
  const currentMetrics = getRecurringRevenueMetrics(subscriptions, start, end);
  const previousMetrics = getRecurringRevenueMetrics(subscriptions, previousStart, start);
  const currentSeries = buildMrrHistory(subscriptions, start, end, days <= 30 ? 8 : 13);
  const previousSeries = buildMrrHistory(subscriptions, previousStart, start, currentSeries.length);
  const chartData = currentSeries.map((point, index) => ({
    ...point,
    compareMrr: previousSeries[index]?.mrr ?? 0,
  }));
  const formatMoney = (value: number) => f.fiat(value, "USD", { compact: true });

  const cards = [
    { label: "Monthly recurring revenue", value: formatMoney(currentMetrics.mrr), previous: previousMetrics.mrr, tone: "primary" },
    { label: "Active subscribers", value: f.number(currentMetrics.activeSubscribers), previous: previousMetrics.activeSubscribers, tone: "success" },
    { label: "New vs churned", value: `${currentMetrics.newSubscribers} / ${currentMetrics.churnedSubscribers}`, previous: null, tone: "secondary" },
    { label: "Churn rate", value: f.percent(currentMetrics.churnRate), previous: previousMetrics.churnRate, tone: "warning" },
  ] as const;

  return (
    <section className="space-y-4" aria-labelledby="recurring-revenue-heading">
      <div>
        <p className="eyebrow">Recurring revenue</p>
        <h2 id="recurring-revenue-heading" className="text-lg font-semibold text-zinc-900 dark:text-white">Subscription performance</h2>
      </div>
      <div className="stats-grid">
        {cards.map((card) => {
          const delta = compare && card.previous !== null ? card.previous : null;
          const currentValue = card.label === "Monthly recurring revenue"
            ? currentMetrics.mrr
            : card.label === "Active subscribers"
            ? currentMetrics.activeSubscribers
            : card.label === "Churn rate"
            ? currentMetrics.churnRate
            : null;
          const change = currentValue !== null && delta !== null
            ? delta === 0 ? null : ((currentValue - delta) / Math.abs(delta)) * 100
            : null;
          const changeIsPositive = card.label === "Churn rate" ? (change ?? 0) <= 0 : (change ?? 0) >= 0;
          return (
            <div key={card.label} className="stat-card">
              <div className={`stat-accent ${card.tone}`} />
              <div>
                <span>{card.label}</span>
                <strong>{card.value}</strong>
                {compare && change !== null && (
                  <small className={changeIsPositive ? "delta-badge positive" : "delta-badge negative"}>
                    {change >= 0 ? "+" : ""}{change.toFixed(1)}% vs {compareLabel.toLowerCase()}
                  </small>
                )}
                {compare && card.label === "New vs churned" && (
                  <small>{previousMetrics.newSubscribers} new / {previousMetrics.churnedSubscribers} churned vs {compareLabel.toLowerCase()}</small>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <section className="chart-card" aria-labelledby="mrr-chart-title">
        <div className="chart-header">
          <div>
            <h2 id="mrr-chart-title">MRR over time</h2>
            <p>Active subscription run-rate, normalized to USD per month.</p>
          </div>
        </div>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} stroke="var(--muted)" />
              <YAxis tickFormatter={formatMoney} tickLine={false} axisLine={false} stroke="var(--muted)" />
              <Tooltip formatter={(value: number) => f.fiat(value, "USD")} contentStyle={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", borderRadius: 12 }} />
              <Line type="stepAfter" dataKey="mrr" name="MRR" stroke="#20a7ee" strokeWidth={3} dot={false} />
              {compare && <Line type="stepAfter" dataKey="compareMrr" name={compareLabel} stroke="#94a3b8" strokeDasharray="5 5" strokeWidth={2} dot={false} />}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <ChartDataTable
          caption="Monthly recurring revenue over time"
          rows={chartData}
          rowKey={(point) => point.date}
          columns={[
            { key: "date", header: "Date" },
            { key: "mrr", header: "MRR", align: "right", cell: (point) => f.fiat(point.mrr, "USD") },
            ...(compare ? [{ key: "compareMrr" as const, header: compareLabel, align: "right" as const, cell: (point: typeof chartData[number]) => f.fiat(point.compareMrr, "USD") }] : []),
          ]}
        />
      </section>
    </section>
  );
}
