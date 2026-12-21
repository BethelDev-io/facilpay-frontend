import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  calculateTax,
  calculateTaxInclusive,
  calculateTaxExclusive,
  roundToAssetPrecision,
} from '../lib/tax';
import { useTaxStore } from '../lib/tax-store';

describe('roundToAssetPrecision', () => {
  it('rounds to 2 decimals for fiat-like precision', () => {
    expect(roundToAssetPrecision(1.005, 2)).toBe(1.01);
    expect(roundToAssetPrecision(1.004, 2)).toBe(1.0);
    expect(roundToAssetPrecision(2.675, 2)).toBe(2.68);
  });

  it('rounds to 8 decimals for high-precision assets', () => {
    expect(roundToAssetPrecision(0.000000015, 8)).toBe(0.00000002);
    expect(roundToAssetPrecision(0.000000014, 8)).toBe(0.00000001);
  });

  it('handles zero precision', () => {
    expect(roundToAssetPrecision(1.5, 0)).toBe(2);
    expect(roundToAssetPrecision(1.4, 0)).toBe(1);
  });
});

describe('calculateTaxExclusive', () => {
  it('adds tax on top of the base amount', () => {
    const result = calculateTaxExclusive(100, 10, 2);
    expect(result.taxAmount).toBe(10);
    expect(result.total).toBe(110);
    expect(result.subtotal).toBe(100);
  });

  it('rounds tax per asset precision', () => {
    const result = calculateTaxExclusive(19.99, 8.25, 2);
    expect(result.taxAmount).toBe(1.65);
    expect(result.total).toBe(21.64);
  });

  it('handles 0% tax', () => {
    const result = calculateTaxExclusive(100, 0, 2);
    expect(result.taxAmount).toBe(0);
    expect(result.total).toBe(100);
  });

  it('handles 100% tax', () => {
    const result = calculateTaxExclusive(100, 100, 2);
    expect(result.taxAmount).toBe(100);
    expect(result.total).toBe(200);
  });
});

describe('calculateTaxInclusive', () => {
  it('extracts tax from the total amount', () => {
    const result = calculateTaxInclusive(110, 10, 2);
    expect(result.taxAmount).toBe(10);
    expect(result.subtotal).toBe(100);
    expect(result.total).toBe(110);
  });

  it('rounds extracted tax per asset precision', () => {
    const result = calculateTaxInclusive(21.64, 8.25, 2);
    expect(result.taxAmount).toBe(1.65);
    expect(result.subtotal).toBe(19.99);
  });

  it('handles 0% tax', () => {
    const result = calculateTaxInclusive(100, 0, 2);
    expect(result.taxAmount).toBe(0);
    expect(result.subtotal).toBe(100);
  });

  it('handles 100% tax', () => {
    const result = calculateTaxInclusive(100, 100, 2);
    expect(result.taxAmount).toBe(50);
    expect(result.subtotal).toBe(50);
  });
});

describe('calculateTax', () => {
  it('delegates to exclusive calculation when inclusive is false', () => {
    const result = calculateTax(100, 10, 2, false);
    expect(result.taxAmount).toBe(10);
    expect(result.total).toBe(110);
  });

  it('delegates to inclusive calculation when inclusive is true', () => {
    const result = calculateTax(110, 10, 2, true);
    expect(result.taxAmount).toBe(10);
    expect(result.subtotal).toBe(100);
  });
});

describe('tax store', () => {
  beforeEach(() => {
    useTaxStore.setState({ settings: null });
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('creates tax settings', () => {
    useTaxStore.getState().create({ rate: 10, inclusive: false, precision: 2 });
    const settings = useTaxStore.getState().settings;
    expect(settings).not.toBeNull();
    expect(settings?.rate).toBe(10);
    expect(settings?.inclusive).toBe(false);
    expect(settings?.precision).toBe(2);
  });

  it('updates tax settings', () => {
    useTaxStore.getState().create({ rate: 10, inclusive: false, precision: 2 });
    useTaxStore.getState().update({ rate: 15, inclusive: true });
    const settings = useTaxStore.getState().settings;
    expect(settings?.rate).toBe(15);
    expect(settings?.inclusive).toBe(true);
    expect(settings?.precision).toBe(2);
  });

  it('deletes tax settings', () => {
    useTaxStore.getState().create({ rate: 10, inclusive: false, precision: 2 });
    useTaxStore.getState().delete();
    expect(useTaxStore.getState().settings).toBeNull();
  });

  it('is SSR-safe when localStorage is unavailable', () => {
    const original = globalThis.localStorage;
    // Simulate SSR where localStorage is undefined
    Object.defineProperty(globalThis, 'localStorage', {
      value: undefined,
      configurable: true,
    });
    try {
      expect(() => {
        useTaxStore.getState().create({ rate: 5, inclusive: false, precision: 2 });
      }).not.toThrow();
      expect(useTaxStore.getState().settings?.rate).toBe(5);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        value: original,
        configurable: true,
      });
    }
  });
});
