'use client';

import { useMemo, useState } from 'react';

/**
 * Pure projection helper: given revenue so far this month and the day of the
 * month, project the month-end total. Exported for unit testing.
 */
export function projectMonthEnd(
  revenueSoFar: number,
  dayOfMonth: number,
  daysInMonth: number
): number {
  if (dayOfMonth <= 0 || daysInMonth <= 0) return 0;
  const clampedDay = Math.min(dayOfMonth, daysInMonth);
  return (revenueSoFar / clampedDay) * daysInMonth;
}

export function getProgressPercent(revenueSoFar: number, target: number): number {
  if (target <= 0) return 0;
  return Math.min(100, Math.max(0, (revenueSoFar / target) * 100));
}

interface RevenueGoalWidgetProps {
  revenueSoFar?: number;
  defaultTarget?: number;
  currency?: string;
  now?: Date;
}

function formatCurrency(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${currency} ${Math.round(value).toLocaleString()}`;
  }
}

function daysInMonthOf(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
}

export default function RevenueGoalWidget({
  revenueSoFar = 0,
  defaultTarget = 10000,
  currency = 'USD',
  now,
}: RevenueGoalWidgetProps) {
  const [target, setTarget] = useState<number>(defaultTarget);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string>(String(defaultTarget));

  const today = now ?? new Date();
  const dayOfMonth = today.getDate();
  const daysInMonth = daysInMonthOf(today);

  const projected = useMemo(
    () => projectMonthEnd(revenueSoFar, dayOfMonth, daysInMonth),
    [revenueSoFar, dayOfMonth, daysInMonth]
  );
  const progress = getProgressPercent(revenueSoFar, target);
  const onTrack = projected >= target;

  const saveTarget = () => {
    const parsed = Number(draft);
    if (Number.isFinite(parsed) && parsed > 0) {
      setTarget(parsed);
    } else {
      setDraft(String(target));
    }
    setEditing(false);
  };

  return (
    <section
      className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm"
      aria-labelledby="revenue-goal-heading"
    >
      <div className="flex items-center justify-between">
        <h3 id="revenue-goal-heading" className="text-sm font-semibold text-gray-900">
          Revenue goal
        </h3>
        {!editing && (
          <button
            type="button"
            onClick={() => {
              setDraft(String(target));
              setEditing(true);
            }}
            className="text-xs font-medium text-blue-600 hover:text-blue-700"
          >
            Set target
          </button>
        )}
      </div>

      {editing ? (
        <div className="mt-3 flex items-center gap-2">
          <label htmlFor="revenue-goal-target" className="sr-only">
            Monthly revenue target
          </label>
          <input
            id="revenue-goal-target"
            type="number"
            min={0}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="w-32 rounded border border-gray-300 px-2 py-1 text-sm"
          />
          <button
            type="button"
            onClick={saveTarget}
            className="rounded bg-blue-600 px-2 py-1 text-xs font-medium text-white hover:bg-blue-700"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="text-xs text-gray-500 hover:text-gray-700"
          >
            Cancel
          </button>
        </div>
      ) : (
        <p className="mt-1 text-xs text-gray-500">
          Target: {formatCurrency(target, currency)}
        </p>
      )}

      <div className="mt-4">
        <div className="flex items-baseline justify-between text-sm">
          <span className="font-medium text-gray-900">
            {formatCurrency(revenueSoFar, currency)}
          </span>
          <span className="text-gray-500">{Math.round(progress)}%</span>
        </div>
        <div
          className="mt-2 h-2 w-full overflow-hidden rounded-full bg-gray-100"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress)}
          aria-label={`Revenue goal progress: ${Math.round(progress)}% of ${formatCurrency(
            target,
            currency
          )}`}
        >
          <div
            className="h-full rounded-full bg-blue-600"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      <p className="mt-3 text-xs text-gray-600">
        Projected month-end:{' '}
        <span className="font-medium text-gray-900">
          {formatCurrency(projected, currency)}
        </span>{' '}
        <span className={onTrack ? 'text-green-600' : 'text-amber-600'}>
          ({onTrack ? 'on track' : 'behind target'})
        </span>
      </p>
    </section>
  );
}
