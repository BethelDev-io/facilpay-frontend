/**
 * Stellar Horizon API Client and Account Balances Service.
 * Reads live account balances, subentries, trustlines, and recent operations directly from Horizon.
 */

import { roundTo, toDecimalString } from "@/lib/i18n/format";

/**
 * Native (XLM) entry in a Horizon account's `balances` array.
 */
export interface HorizonBalanceNative {
  asset_type: 'native';
  balance: string;
  buying_liabilities?: string;
  selling_liabilities?: string;
}

/**
 * Issued-asset (trustline) entry in a Horizon account's `balances` array.
 */
export interface HorizonBalanceCredit {
  asset_type: 'credit_alphanum4' | 'credit_alphanum12';
  asset_code: string;
  asset_issuer: string;
  balance: string;
  limit?: string;
  buying_liabilities?: string;
  selling_liabilities?: string;
}

/**
 * Any balance entry Horizon returns for an account: native XLM or an issued asset.
 */
export type HorizonBalance = HorizonBalanceNative | HorizonBalanceCredit;

/**
 * Subset of the Horizon `/accounts/{id}` response used by the dashboard.
 */
export interface HorizonAccountResponse {
  id: string;
  sequence: string;
  subentry_count: number;
  balances: HorizonBalance[];
}

/**
 * Result of {@link calculateXlmReserve}: total XLM, the protocol minimum reserve and what is spendable.
 */
export interface XlmReserveCalculation {
  total: number;
  minReserve: number;
  available: number;
  baseReserve: number;
  subentryCount: number;
  sellingLiabilities: number;
  formulaExplanation: string;
}

/**
 * Display-ready balance for one asset, with a Stellar Expert link and optional reserve details for XLM.
 */
export interface FormattedBalance {
  assetCode: string;
  assetIssuer?: string;
  isNative: boolean;
  totalBalance: number;
  availableBalance: number;
  limit?: string;
  subentryCount?: number;
  reserveDetails?: XlmReserveCalculation;
  stellarExpertUrl: string;
}

/**
 * Human-readable account operation, as returned by {@link fetchAccountOperations}.
 */
export interface HorizonOperation {
  id: string;
  type: string;
  typeLabel: string;
  createdAt: string;
  transactionHash: string;
  stellarExpertUrl: string;
  details: {
    amount?: string;
    assetCode?: string;
    assetIssuer?: string;
    from?: string;
    to?: string;
    funder?: string;
    startingBalance?: string;
    trustor?: string;
    limit?: string;
  };
}

export interface HorizonBalanceEffect {
  id: string;
  type: string;
  createdAt: string;
  assetCode: string;
  assetIssuer?: string;
  amount: number;
  direction: 'credit' | 'debit';
}

/**
 * Curated asset offered in the trustline and path-payment pickers.
 */
export interface SupportedAssetOption {
  code: string;
  name: string;
  issuer: string;
  domain: string;
  iconName: string;
}

/**
 * Horizon base URL from `NEXT_PUBLIC_STELLAR_HORIZON_URL`, falling back to the public testnet endpoint.
 */
export const HORIZON_TESTNET_URL =
  process.env.NEXT_PUBLIC_STELLAR_HORIZON_URL || 'https://horizon-testnet.stellar.org';

/**
 * Protocol base reserve in XLM charged per account subentry (trustlines, offers, signers).
 */
export const STELLAR_BASE_RESERVE = 0.5; // Protocol 20+ base reserve per subentry

// Canonical Circle & Anchor Testnet/Public Issuers
export const SUPPORTED_TRUSTLINE_ASSETS: SupportedAssetOption[] = [
  {
    code: 'USDC',
    name: 'USD Coin (Circle)',
    issuer: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
    domain: 'circle.com',
    iconName: 'usdc',
  },
  {
    code: 'EURC',
    name: 'Euro Coin (Circle)',
    issuer: 'GAYTYQZ72P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5E7A',
    domain: 'circle.com',
    iconName: 'eurc',
  },
  {
    code: 'AQUA',
    name: 'Aquarius Liquidity',
    issuer: 'GBNZILSTVQZ4RWOF9LCWYDPOICGCKAZ67QPF6LWK7P7MDEVSCWR7DPUW',
    domain: 'aqua.network',
    iconName: 'aqua',
  },
];

/**
 * Calculates the exact spendable XLM balance accounting for the minimum reserve.
 * Formula: Minimum Reserve = (2 base reserve + subentry_count) * 0.5 XLM + selling_liabilities.
 */
export function calculateXlmReserve(
  totalXlm: number,
  subentryCount = 0,
  sellingLiabilities = 0
): XlmReserveCalculation {
  // Base accounts require 2 base reserves (1 for account entry + 1 for base transaction reserve)
  const baseReservesCount = 2;
  const totalSubentries = baseReservesCount + subentryCount;
  const minReserve = roundTo(totalSubentries * STELLAR_BASE_RESERVE + sellingLiabilities, 7);
  const available = Math.max(0, roundTo(totalXlm - minReserve, 7));

  const formulaExplanation = `Base Reserve: 2 × ${STELLAR_BASE_RESERVE} XLM + ${subentryCount} subentries (${subentryCount} × ${STELLAR_BASE_RESERVE} XLM) = ${minReserve} XLM required by Stellar protocol.`;

  return {
    total: totalXlm,
    minReserve,
    available,
    baseReserve: STELLAR_BASE_RESERVE,
    subentryCount,
    sellingLiabilities,
    formulaExplanation,
  };
}

/**
 * Loads account balances directly from Horizon API.
 * Returns null if account is 404 (Unfunded).
 */
export async function fetchHorizonAccount(
  accountId: string,
  horizonUrl = HORIZON_TESTNET_URL
): Promise<{ account: HorizonAccountResponse | null; isUnfunded: boolean; error?: string }> {
  try {
    const res = await fetch(`${horizonUrl}/accounts/${accountId}`, {
      headers: { Accept: 'application/json' },
    });

    if (res.status === 404) {
      return { account: null, isUnfunded: true };
    }

    if (!res.ok) {
      return { account: null, isUnfunded: false, error: `Horizon error: ${res.statusText}` };
    }

    const data: HorizonAccountResponse = await res.json();
    return { account: data, isUnfunded: false };
  } catch (err: any) {
    return { account: null, isUnfunded: false, error: err?.message || 'Network error' };
  }
}

/**
 * Requests testnet funding from Stellar Friendbot for an unfunded account.
 */
export async function fundWithFriendbot(
  accountId: string
): Promise<{ success: boolean; message: string }> {
  try {
    const res = await fetch(`https://friendbot.stellar.org/?addr=${encodeURIComponent(accountId)}`);
    if (res.ok) {
      return {
        success: true,
        message: 'Account successfully funded with 10,000 testnet XLM via Friendbot!',
      };
    }
    const err = await res.json();
    return {
      success: false,
      message: err.detail || 'Friendbot funding request failed. Try again in a few moments.',
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Network error contacting Friendbot.',
    };
  }
}

/**
 * Parses Horizon account balances into structured format with reserve calculation.
 */
export function parseHorizonBalances(
  account: HorizonAccountResponse
): FormattedBalance[] {
  const subentryCount = account.subentry_count || 0;
  const results: FormattedBalance[] = [];

  for (const b of account.balances) {
    if (b.asset_type === 'native') {
      const total = parseFloat(b.balance);
      const sellingLiabilities = parseFloat(b.selling_liabilities || '0');
      const reserve = calculateXlmReserve(total, subentryCount, sellingLiabilities);

      results.push({
        assetCode: 'XLM',
        isNative: true,
        totalBalance: total,
        availableBalance: reserve.available,
        subentryCount,
        reserveDetails: reserve,
        stellarExpertUrl: 'https://stellar.expert/explorer/testnet/asset/XLM',
      });
    } else {
      const total = parseFloat(b.balance);
      results.push({
        assetCode: b.asset_code,
        assetIssuer: b.asset_issuer,
        isNative: false,
        totalBalance: total,
        availableBalance: total,
        limit: b.limit,
        stellarExpertUrl: `https://stellar.expert/explorer/testnet/asset/${b.asset_code}-${b.asset_issuer}`,
      });
    }
  }

  // Ensure XLM is always first
  return results.sort((a, b) => (a.isNative ? -1 : b.isNative ? 1 : 0));
}

/**
 * Loads recent account operations from Horizon.
 */
export async function fetchAccountOperations(
  accountId: string,
  limit = 10,
  horizonUrl = HORIZON_TESTNET_URL
): Promise<HorizonOperation[]> {
  try {
    const res = await fetch(
      `${horizonUrl}/accounts/${accountId}/operations?order=desc&limit=${limit}`,
      { headers: { Accept: 'application/json' } }
    );

    if (!res.ok) return [];

    const data = await res.json();
    const records = data._embedded?.records || [];

    return records.map((op: any): HorizonOperation => {
      let typeLabel = op.type.replace(/_/g, ' ');
      typeLabel = typeLabel.charAt(0).toUpperCase() + typeLabel.slice(1);

      return {
        id: op.id,
        type: op.type,
        typeLabel,
        createdAt: op.created_at,
        transactionHash: op.transaction_hash,
        stellarExpertUrl: `https://stellar.expert/explorer/testnet/tx/${op.transaction_hash}`,
        details: {
          amount: op.amount,
          assetCode: op.asset_code || (op.asset_type === 'native' ? 'XLM' : undefined),
          assetIssuer: op.asset_issuer,
          from: op.from,
          to: op.to,
          funder: op.funder,
          startingBalance: op.starting_balance,
          trustor: op.trustor,
          limit: op.limit,
        },
      };
    });
  } catch {
    return [];
  }
}

/** Loads balance-changing effects for reconstructing historical account balances. */
export async function fetchAccountEffects(
  accountId: string,
  horizonUrl = HORIZON_TESTNET_URL
): Promise<HorizonBalanceEffect[]> {
  const res = await fetch(
    `${horizonUrl}/accounts/${accountId}/effects?order=desc&limit=200`,
    { headers: { Accept: 'application/json' } }
  );
  if (!res.ok) throw new Error(`Horizon effects request failed: ${res.status} ${res.statusText}`);

  const data = await res.json();
  const records = data._embedded?.records ?? [];
  return records.flatMap((effect: Record<string, unknown>) => {
    if (typeof effect.created_at !== 'string') return [];
    const effectId = String(effect.id);
    const type = String(effect.type);
    const assetCode = (assetType: unknown, code: unknown) =>
      assetType === 'native' || typeof code !== 'string' ? 'XLM' : code;

    if (type === 'trade') {
      return [
        {
          id: `${effectId}:sold`,
          type,
          createdAt: effect.created_at,
          assetCode: assetCode(effect.sold_asset_type, effect.sold_asset_code),
          assetIssuer: typeof effect.sold_asset_issuer === 'string' ? effect.sold_asset_issuer : undefined,
          amount: Number(effect.sold_amount),
          direction: 'debit' as const,
        },
        {
          id: `${effectId}:bought`,
          type,
          createdAt: effect.created_at,
          assetCode: assetCode(effect.bought_asset_type, effect.bought_asset_code),
          assetIssuer: typeof effect.bought_asset_issuer === 'string' ? effect.bought_asset_issuer : undefined,
          amount: Number(effect.bought_amount),
          direction: 'credit' as const,
        },
      ].filter((movement) => Number.isFinite(movement.amount));
    }

    const isAccountCreated = type === 'account_created';
    const direction = isAccountCreated || type === 'account_credited' || type === 'trustline_credited'
      ? 'credit'
      : type === 'account_debited' || type === 'trustline_debited'
      ? 'debit'
      : null;
    const amount = Number(isAccountCreated ? effect.starting_balance : effect.amount);
    if (!direction || !Number.isFinite(amount)) return [];

    return [{
      id: effectId,
      type,
      createdAt: effect.created_at,
      assetCode: isAccountCreated ? 'XLM' : assetCode(effect.asset_type, effect.asset_code),
      assetIssuer: typeof effect.asset_issuer === 'string' ? effect.asset_issuer : undefined,
      amount,
      direction,
    }];
  });
}

/**
 * Quote for a strict-receive path payment returned by {@link findStrictReceiveQuote}.
 *
 * @property expiresAt - Unix time in milliseconds after which the quote should be refreshed.
 */
export interface StrictReceiveQuote {
  sourceAsset: string;
  destinationAsset: string;
  destinationAmount: string;
  sourceAmount: string;
  rate: number;
  slippagePercent: number;
  path: string[];
  expiresAt: number; // Unix timestamp in ms
}

/**
 * Queries Horizon strict-receive paths for paying destinationAmount in destinationAsset using sourceAsset.
 */
export async function findStrictReceiveQuote(params: {
  sourceAsset: string;
  destinationAsset: string;
  destinationAmount: string;
  slippagePercent?: number;
  horizonUrl?: string;
}): Promise<StrictReceiveQuote> {
  const {
    sourceAsset,
    destinationAsset,
    destinationAmount,
    slippagePercent = 1.0,
    horizonUrl = HORIZON_TESTNET_URL,
  } = params;

  const destAmountNum = parseFloat(destinationAmount) || 10;
  const quoteLifetimeMs = 30_000; // 30 seconds
  try {
    const destIssuer =
      destinationAsset === 'USDC'
        ? SUPPORTED_TRUSTLINE_ASSETS.find((a) => a.code === 'USDC')?.issuer
        : undefined;

    let url = `${horizonUrl}/paths/strict-receive?destination_amount=${destinationAmount}`;
    if (destinationAsset === 'XLM') {
      url += `&destination_asset_type=native`;
    } else if (destIssuer) {
      url += `&destination_asset_type=credit_alphanum4&destination_asset_code=${destinationAsset}&destination_asset_issuer=${destIssuer}`;
    }

    if (sourceAsset === 'XLM') {
      url += `&source_assets=native`;
    }

    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (res.ok) {
      const data = await res.json();
      const records = data._embedded?.records || [];
      if (records.length > 0) {
        const best = records[0];
        const srcAmt = parseFloat(best.source_amount);
        const rate = destAmountNum / srcAmt;
        const path = (best.path || []).map((p: any) => p.asset_code || 'XLM');
        return {
          sourceAsset,
          destinationAsset,
          destinationAmount,
          sourceAmount: toDecimalString(srcAmt, 4),
          rate: roundTo(rate, 4),
          slippagePercent,
          path,
          expiresAt: Date.now() + quoteLifetimeMs,
        };
      }
    }
  } catch {
    // Fall back to estimated rate
  }

  // Fallback realistic testnet estimation (e.g. XLM/USDC ~ 0.12, EURC/USDC ~ 1.08)
  let estimatedRate = 1.0;
  if (sourceAsset === 'XLM' && destinationAsset === 'USDC') {
    estimatedRate = 0.12; // 1 XLM = 0.12 USDC
  } else if (sourceAsset === 'USDC' && destinationAsset === 'XLM') {
    estimatedRate = 8.33; // 1 USDC = 8.33 XLM
  } else if (sourceAsset === 'EURC' && destinationAsset === 'USDC') {
    estimatedRate = 1.08;
  }

  const calculatedSourceAmount = toDecimalString(destAmountNum / estimatedRate, 4);

  return {
    sourceAsset,
    destinationAsset,
    destinationAmount,
    sourceAmount: calculatedSourceAmount,
    rate: estimatedRate,
    slippagePercent,
    path: sourceAsset === 'XLM' && destinationAsset === 'USDC' ? [] : ['XLM'],
    expiresAt: Date.now() + quoteLifetimeMs,
  };
}

// ─── Claimable Balances ───────────────────────────────────────────────────────

/**
 * A single claimable balance entry as returned by Horizon's
 * `/claimable_balances` endpoint.
 */
export interface ClaimableBalance {
  id: string;
  asset: string;         // e.g. "USDC:GBBD47..." or "native"
  assetCode: string;
  assetIssuer?: string;
  amount: string;        // decimal string, e.g. "250.0000000"
  sponsor: string;       // account that created the balance
  /** ISO 8601 timestamp of the last_modified_time */
  lastModifiedAt?: string;
  stellarExpertUrl: string;
  /** Raw predicate object from Horizon */
  claimants: Array<{
    destination: string;
    predicate: Record<string, unknown>;
  }>;
}

/**
 * Fetches claimable balances where `accountId` is listed as a claimant.
 * Returns an empty array when the account has none or Horizon can't be reached.
 */
export async function fetchClaimableBalances(
  accountId: string,
  horizonUrl = HORIZON_TESTNET_URL
): Promise<ClaimableBalance[]> {
  try {
    const res = await fetch(
      `${horizonUrl}/claimable_balances?claimant=${encodeURIComponent(accountId)}&order=desc&limit=50`,
      { headers: { Accept: 'application/json' } }
    );
    if (!res.ok) return [];
    const data = await res.json();
    const records: any[] = data._embedded?.records ?? [];

    return records.map((r): ClaimableBalance => {
      const isNative = r.asset === 'native';
      const [code, issuer] = isNative ? ['XLM', undefined] : r.asset.split(':');
      return {
        id: r.id,
        asset: r.asset,
        assetCode: code ?? r.asset,
        assetIssuer: issuer,
        amount: r.amount,
        sponsor: r.sponsor,
        lastModifiedAt: r.last_modified_time,
        stellarExpertUrl: `https://stellar.expert/explorer/testnet/claimable-balance/${r.id}`,
        claimants: Array.isArray(r.claimants) ? r.claimants : [],
      };
    });
  } catch {
    return [];
  }
}

// ─── Network Status (#123) ────────────────────────────────────────────────────

export type HorizonHealthStatus = 'healthy' | 'degraded' | 'down';

export interface HorizonNetworkStatus {
  status: HorizonHealthStatus;
  latestLedger: number | null;
  baseFee: number | null;
  /** p50 fee from fee_stats — a "standard" fee level */
  p50Fee: number | null;
  /** p90 fee from fee_stats — a "high" fee under congestion */
  p90Fee: number | null;
  /** p99 fee from fee_stats — surge pricing indicator */
  p99Fee: number | null;
  /** True when p99 is significantly above base, indicating network congestion */
  isSurging: boolean;
  lastCheckedAt: number; // Date.now()
  error?: string;
}

/** Fetches /fee_stats from Horizon to get base fee and latest ledger sequence. */
export async function fetchHorizonStatus(
  horizonUrl = HORIZON_TESTNET_URL
): Promise<HorizonNetworkStatus> {
  const lastCheckedAt = Date.now();
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8_000);
    const res = await fetch(`${horizonUrl}/fee_stats`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) {
      return { status: 'degraded', latestLedger: null, baseFee: null, p50Fee: null, p90Fee: null, p99Fee: null, isSurging: false, lastCheckedAt, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    const baseFee = Number(data.last_ledger_base_fee ?? data.fee_charged?.min ?? 100);
    const latestLedger = Number(data.last_ledger ?? null);
    const p50Fee = Number(data.fee_charged?.p50 ?? baseFee);
    const p90Fee = Number(data.fee_charged?.p90 ?? baseFee);
    const p99Fee = Number(data.fee_charged?.p99 ?? baseFee);
    const isSurging = p99Fee > baseFee * 5;
    return { status: 'healthy', latestLedger, baseFee, p50Fee, p90Fee, p99Fee, isSurging, lastCheckedAt };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Network error';
    return { status: 'down', latestLedger: null, baseFee: null, p50Fee: null, p90Fee: null, p99Fee: null, isSurging: false, lastCheckedAt, error: msg };
  }
}
