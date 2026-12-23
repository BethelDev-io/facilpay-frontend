'use client';

import { useState, useEffect, useCallback } from 'react';
import { fetchHorizonStatus, type HorizonNetworkStatus } from '@/lib/stellar/horizon';

export type MaxFeeLevel = 'low' | 'standard' | 'high' | 'custom';

export interface FeeStats {
  status: HorizonNetworkStatus | null;
  isLoading: boolean;
  /** Selected fee tier */
  feeLevel: MaxFeeLevel;
  setFeeLevel: (level: MaxFeeLevel) => void;
  /** Custom fee in stroops (only relevant when feeLevel === 'custom') */
  customFee: number;
  setCustomFee: (fee: number) => void;
  /** Resolved max fee in stroops for the current selection */
  maxFeeStroops: number;
  /** Max fee in XLM for display */
  maxFeeXlm: string;
  /** True when the network is in surge pricing */
  isSurging: boolean;
  refresh: () => void;
}

const BASE = 100; // 100 stroops = 0.00001 XLM

function levelToStroops(level: MaxFeeLevel, stats: HorizonNetworkStatus | null, custom: number): number {
  if (level === 'low') return stats?.baseFee ?? BASE;
  if (level === 'standard') return stats?.p50Fee ?? BASE * 2;
  if (level === 'high') return stats?.p90Fee ?? BASE * 5;
  return custom > 0 ? custom : BASE;
}

function stroopsToXlm(stroops: number): string {
  return (stroops / 1e7).toFixed(7);
}

export function useFeeStats(): FeeStats {
  const [status, setStatus] = useState<HorizonNetworkStatus | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [feeLevel, setFeeLevel] = useState<MaxFeeLevel>('standard');
  const [customFee, setCustomFee] = useState<number>(500);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    const result = await fetchHorizonStatus();
    setStatus(result);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
    const interval = setInterval(() => void refresh(), 30_000);
    return () => clearInterval(interval);
  }, [refresh]);

  const maxFeeStroops = levelToStroops(feeLevel, status, customFee);
  const maxFeeXlm = stroopsToXlm(maxFeeStroops);
  const isSurging = status?.isSurging ?? false;

  return {
    status,
    isLoading,
    feeLevel,
    setFeeLevel,
    customFee,
    setCustomFee,
    maxFeeStroops,
    maxFeeXlm,
    isSurging,
    refresh,
  };
}
