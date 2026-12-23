import type { FormattedBalance, HorizonBalanceEffect } from './horizon';

export type BalanceHistoryRange = 7 | 30 | 90;

export interface BalanceHistoryPoint {
  date: string;
  label: string;
  balance: number;
}

/**
 * Reconstructs daily end-of-day balances by reversing later Horizon effects
 * from the current balance snapshot.
 */
export function buildBalanceHistorySeries(
  balance: FormattedBalance,
  effects: HorizonBalanceEffect[],
  range: number,
  now = new Date()
): BalanceHistoryPoint[] {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const start = today - (range - 1) * 86_400_000;
  const applicableEffects = effects
    .filter((effect) =>
      effect.assetCode === balance.assetCode &&
      (balance.isNative || effect.assetIssuer === balance.assetIssuer) &&
      Number.isFinite(Date.parse(effect.createdAt)) &&
      Date.parse(effect.createdAt) >= start
    )
    .map((effect) => ({
      timestamp: Date.parse(effect.createdAt),
      signedAmount: effect.direction === 'credit' ? effect.amount : -effect.amount,
    }));

  return Array.from({ length: range }, (_, index) => {
    const dayStart = start + index * 86_400_000;
    const dayEnd = Math.min(dayStart + 86_400_000, now.getTime());
    const movementsAfterDay = applicableEffects.reduce(
      (total, effect) => total + (effect.timestamp > dayEnd ? effect.signedAmount : 0),
      0
    );
    const date = new Date(dayStart);
    return {
      date: date.toISOString().slice(0, 10),
      label: date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }),
      balance: Math.max(0, balance.totalBalance - movementsAfterDay),
    };
  });
}
