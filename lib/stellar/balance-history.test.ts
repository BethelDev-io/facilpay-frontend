import { describe, expect, it } from 'vitest';
import { buildBalanceHistorySeries } from './balance-history';
import type { FormattedBalance, HorizonBalanceEffect } from './horizon';

const usdc: FormattedBalance = {
  assetCode: 'USDC',
  assetIssuer: 'GISSUER',
  isNative: false,
  totalBalance: 100,
  availableBalance: 100,
  stellarExpertUrl: '',
};

describe('buildBalanceHistorySeries', () => {
  it('reverses credits and debits to reconstruct each day balance', () => {
    const now = new Date('2026-12-20T12:00:00.000Z');
    const effects: HorizonBalanceEffect[] = [
      { id: 'credit', type: 'trustline_credited', createdAt: '2026-12-19T10:00:00.000Z', assetCode: 'USDC', assetIssuer: 'GISSUER', amount: 25, direction: 'credit' },
      { id: 'debit', type: 'trustline_debited', createdAt: '2026-12-18T10:00:00.000Z', assetCode: 'USDC', assetIssuer: 'GISSUER', amount: 10, direction: 'debit' },
      { id: 'other-issuer', type: 'trustline_credited', createdAt: '2026-12-19T10:00:00.000Z', assetCode: 'USDC', assetIssuer: 'GOTHER', amount: 90, direction: 'credit' },
    ];

    const series = buildBalanceHistorySeries(usdc, effects, 4, now);
    expect(series.map((point) => point.balance)).toEqual([85, 75, 100, 100]);
  });

  it('returns the requested number of points and a flat series without effects', () => {
    const series = buildBalanceHistorySeries(usdc, [], 7, new Date('2026-12-20T12:00:00.000Z'));
    expect(series).toHaveLength(7);
    expect(series.every((point) => point.balance === 100)).toBe(true);
  });

  it('reconstructs zero balance before account creation', () => {
    const xlm: FormattedBalance = {
      ...usdc,
      assetCode: 'XLM',
      assetIssuer: undefined,
      isNative: true,
    };
    const effects: HorizonBalanceEffect[] = [
      { id: 'created', type: 'account_created', createdAt: '2026-12-18T10:00:00.000Z', assetCode: 'XLM', amount: 25, direction: 'credit' },
      { id: 'funded', type: 'account_credited', createdAt: '2026-12-19T10:00:00.000Z', assetCode: 'XLM', amount: 75, direction: 'credit' },
    ];

    const series = buildBalanceHistorySeries(xlm, effects, 4, new Date('2026-12-20T12:00:00.000Z'));
    expect(series.map((point) => point.balance)).toEqual([0, 25, 100, 100]);
  });
});
