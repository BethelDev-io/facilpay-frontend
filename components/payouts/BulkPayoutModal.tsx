"use client";

import { useMemo, useState, type ChangeEvent } from "react";
import { Asset, Memo, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import type { AssetType, PayoutRecord } from "@/lib/types";
import { useStepUp } from "@/components/security/use-step-up";
import { ConnectWalletButton } from "@/components/wallet/connect-wallet-button";
import { useWallet } from "@/components/wallet/wallet-provider";
import { BASE_FEE, horizonServer, stellarNetwork } from "@/lib/stellar";
import { fetchHorizonAccount, parseHorizonBalances, SUPPORTED_TRUSTLINE_ASSETS } from "@/lib/stellar/horizon";
import { isSupportedPayoutAsset, parseBulkPayoutCsv, validateBulkPayoutRows, type BulkPayoutCsvRow, type ValidatedBulkPayoutRow } from "@/lib/stellar/bulk-payout";
import { toDecimalString } from "@/lib/i18n/format";
import { useFormat } from "@/lib/i18n/use-format";

const MAX_OPERATIONS_PER_TRANSACTION = 100;
const STROOPS_PER_XLM = 10_000_000;

interface BulkPayoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCompletePayout: (payout: PayoutRecord, deductedAmount: number, asset: AssetType) => void;
}

interface RowResult {
  status: "completed" | "failed";
  txHash?: string;
  error?: string;
}

function groupByMemo(rows: ValidatedBulkPayoutRow[]) {
  const groups = new Map<string, ValidatedBulkPayoutRow[]>();
  for (const row of rows) {
    const group = groups.get(row.memo) ?? [];
    group.push(row);
    groups.set(row.memo, group);
  }
  return [...groups.values()].flatMap((group) => {
    const chunks: ValidatedBulkPayoutRow[][] = [];
    for (let index = 0; index < group.length; index += MAX_OPERATIONS_PER_TRANSACTION) {
      chunks.push(group.slice(index, index + MAX_OPERATIONS_PER_TRANSACTION));
    }
    return chunks;
  });
}

export default function BulkPayoutModal({ isOpen, onClose, onCompletePayout }: BulkPayoutModalProps) {
  const f = useFormat();
  const { address, isConnected, isNetworkMismatch, isNetworkUnverified, signTransaction } = useWallet();
  const { requestStepUp, stepUpDialog } = useStepUp();
  const [fileName, setFileName] = useState("");
  const [parsedRows, setParsedRows] = useState<BulkPayoutCsvRow[]>([]);
  const [rows, setRows] = useState<ValidatedBulkPayoutRow[]>([]);
  const [results, setResults] = useState<Record<number, RowResult>>({});
  const [error, setError] = useState<string | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const validRows = useMemo(() => rows.filter((row) => row.errors.length === 0), [rows]);

  if (!isOpen) return null;

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);
    setRows([]);
    setParsedRows([]);
    setResults({});
    setFileName(file.name);
    try {
      setParsedRows(parseBulkPayoutCsv(await file.text()));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not read the CSV file.");
    }
  };

  const validate = async () => {
    if (!address || !isConnected) {
      setError("Connect the Stellar wallet that will send these payouts.");
      return;
    }
    setIsValidating(true);
    setError(null);
    setRows([]);
    setResults({});
    try {
      const sender = await fetchHorizonAccount(address);
      if (!sender.account) {
        throw new Error(sender.error ?? "The connected sender account is not funded on the selected Stellar network.");
      }

      const available: Partial<Record<AssetType, number>> = {};
      const currentBalances = parseHorizonBalances(sender.account);
      available.XLM = currentBalances.find((balance) => balance.isNative)?.availableBalance ?? 0;
      for (const asset of SUPPORTED_TRUSTLINE_ASSETS) {
        const horizonBalance = sender.account.balances.find((entry) =>
          entry.asset_type !== "native" &&
          entry.asset_code === asset.code &&
          entry.asset_issuer === asset.issuer
        );
        if (horizonBalance && (asset.code === "USDC" || asset.code === "EURC")) {
          available[asset.code] = Math.max(
            0,
            Number(horizonBalance.balance) - Number(horizonBalance.selling_liabilities ?? 0)
          );
        }
      }

      const syntaxValidated = validateBulkPayoutRows(parsedRows, {
        USDC: Number.POSITIVE_INFINITY,
        XLM: Number.POSITIVE_INFINITY,
        EURC: Number.POSITIVE_INFINITY,
      });
      const addresses = [...new Set(syntaxValidated.filter((row) => row.errors.length === 0).map((row) => row.address))];
      const recipientAccounts = new Map<string, Awaited<ReturnType<typeof fetchHorizonAccount>>>();
      await Promise.all(addresses.map(async (recipient) => {
        recipientAccounts.set(recipient, await fetchHorizonAccount(recipient));
      }));

      const recipientValidated = syntaxValidated.map((row) => {
        if (row.errors.length > 0) return row;
        const recipientAccount = recipientAccounts.get(row.address);
        if (!recipientAccount?.account) {
          return {
            ...row,
            errors: [recipientAccount?.error ?? "Recipient account is not funded on the Stellar network."],
          };
        }
        if (!isSupportedPayoutAsset(row.asset)) return row;
        if (row.asset === "XLM") return row;
        const assetDefinition = SUPPORTED_TRUSTLINE_ASSETS.find((asset) => asset.code === row.asset);
        if (!assetDefinition) {
          return { ...row, errors: [`${row.asset} is not configured for payouts on this network.`] };
        }
        const hasTrustline = recipientAccount.account.balances.some((balance) =>
          balance.asset_type !== "native" &&
          balance.asset_code === row.asset &&
          balance.asset_issuer === assetDefinition.issuer
        );
        return hasTrustline ? row : { ...row, errors: [`Recipient has no ${row.asset} trustline for this issuer.`] };
      });
      const rowsWithRecipients = recipientValidated.filter((row) => row.errors.length === 0);
      const preliminaryBalances = validateBulkPayoutRows(rowsWithRecipients, available);
      const feeReserve = preliminaryBalances.filter((row) => row.errors.length === 0).length *
        Number(BASE_FEE) / STROOPS_PER_XLM;
      const senderXlm = available.XLM ?? 0;
      const insufficientFeeBalance = senderXlm < feeReserve;
      const finalAvailable = { ...available, XLM: Math.max(0, senderXlm - feeReserve) };
      const finalBalanceRows = validateBulkPayoutRows(rowsWithRecipients, finalAvailable);
      const balanceByLine = new Map(finalBalanceRows.map((row) => [row.line, row]));
      setRows(recipientValidated.map((row) => {
        if (row.errors.length > 0) return row;
        const balanceErrors = balanceByLine.get(row.line)?.errors ?? [];
        return {
          ...row,
          errors: insufficientFeeBalance && balanceErrors.length === 0
            ? ["Insufficient XLM balance to cover network fees for the payout batches."]
            : balanceErrors,
        };
      }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not validate payouts against Horizon.");
    } finally {
      setIsValidating(false);
    }
  };

  const submit = async () => {
    if (!address || validRows.length === 0 || isNetworkMismatch || isNetworkUnverified) return;
    setIsSubmitting(true);
    setError(null);
    try {
      const grant = await requestStepUp("create_payout");
      if (!grant) return;
      const batches = groupByMemo(validRows);
      for (const batch of batches) {
        try {
          const typedBatch = batch.map((row) => {
            if (!isSupportedPayoutAsset(row.asset)) {
              throw new Error(`${row.asset} is not a supported payout asset.`);
            }
            return { row, asset: row.asset };
          });
          const sourceAccount = await horizonServer.loadAccount(address);
          const transaction = new TransactionBuilder(sourceAccount, {
            fee: String(Number(BASE_FEE) * typedBatch.length),
            networkPassphrase: stellarNetwork,
          });
          for (const { row, asset: assetCode } of typedBatch) {
            let asset: Asset;
            if (assetCode === "XLM") {
              asset = Asset.native();
            } else {
              const issuer = SUPPORTED_TRUSTLINE_ASSETS.find((item) => item.code === assetCode)?.issuer;
              if (!issuer) throw new Error(`${assetCode} is not configured for payouts on this network.`);
              asset = new Asset(assetCode, issuer);
            }
            transaction.addOperation(Operation.payment({
              destination: row.address,
              asset,
              amount: toDecimalString(row.amount, 7),
            }));
          }
          if (batch[0].memo) transaction.addMemo(Memo.text(batch[0].memo));
          const unsignedXdr = transaction.setTimeout(180).build().toXDR();
          const signedXdr = await signTransaction(unsignedXdr);
          const submitted = await horizonServer.submitTransaction(
            TransactionBuilder.fromXDR(signedXdr, stellarNetwork)
          );
          const completedAt = new Date().toISOString();
          for (const { row, asset } of typedBatch) {
            const payout: PayoutRecord = {
              id: `pout_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
              date: completedAt,
              amount: row.amount,
              asset,
              status: "completed",
              destinationWallet: row.address,
              destinationLabel: "Bulk payout",
              payoutMethod: "Stellar Direct Transfer (Bulk)",
              txHash: submitted.hash,
              fee: Number(BASE_FEE) / STROOPS_PER_XLM,
              memo: row.memo || undefined,
            };
            onCompletePayout(payout, row.amount, asset);
            setResults((current) => ({ ...current, [row.line]: { status: "completed", txHash: submitted.hash } }));
          }
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : "The transaction failed.";
          setResults((current) => batch.reduce(
            (next, row) => ({ ...next, [row.line]: { status: "failed", error: message } }),
            current
          ));
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Bulk payout authorization failed.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
        <div role="dialog" aria-modal="true" aria-labelledby="bulk-payout-title" className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4 dark:border-zinc-800">
            <div>
              <h2 id="bulk-payout-title" className="text-lg font-bold text-zinc-900 dark:text-white">Bulk payout</h2>
              <p className="mt-1 text-xs text-zinc-500">Validate recipients and submit Stellar payments in signed batches.</p>
            </div>
            <button type="button" aria-label="Close" onClick={onClose} className="rounded-lg px-2 py-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">✕</button>
          </div>
          <div className="space-y-4 p-6">
            {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">{error}</p>}
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <label htmlFor="bulk-payout-csv" className="mb-1.5 block text-xs font-semibold text-zinc-700 dark:text-zinc-300">CSV file</label>
                <input id="bulk-payout-csv" type="file" accept=".csv,text/csv" onChange={handleFile} disabled={isValidating || isSubmitting} className="max-w-full text-xs text-zinc-600 file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-100 file:px-3 file:py-2 file:text-xs file:font-semibold disabled:opacity-50 dark:text-zinc-300 dark:file:bg-zinc-800" />
                <p className="mt-1 text-[11px] text-zinc-400">Columns: address, amount, asset, memo. Memo can be blank.</p>
                {fileName && <p className="mt-1 text-[11px] text-zinc-500">{fileName}</p>}
              </div>
              <div className="flex items-center gap-3">
                <span className="max-w-56 truncate text-[11px] text-zinc-500">{address ? `Sender: ${address.slice(0, 7)}…${address.slice(-5)}` : "Wallet not connected"}</span>
                <ConnectWalletButton />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              {isNetworkMismatch && <p role="alert" className="text-xs text-rose-600">Switch the connected wallet to the configured Stellar network before sending.</p>}
              {isNetworkUnverified && <p role="alert" className="text-xs text-rose-600">Wallet network could not be verified; signing is disabled.</p>}
              <button type="button" disabled={!parsedRows.length || isValidating || !isConnected} onClick={validate} className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800">
                {isValidating ? "Checking balances and trustlines…" : "Validate CSV"}
              </button>
            </div>
            {rows.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-50 text-[10px] uppercase text-zinc-500 dark:bg-zinc-800/70">
                    <tr><th className="px-3 py-2">Row</th><th className="px-3 py-2">Address</th><th className="px-3 py-2">Amount</th><th className="px-3 py-2">Memo</th><th className="px-3 py-2">Validation / result</th></tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {rows.map((row) => {
                      const result = results[row.line];
                      return (
                        <tr key={row.line}>
                          <td className="px-3 py-2 text-zinc-500">{row.line}</td>
                          <td className="max-w-52 truncate px-3 py-2 font-mono">{row.address}</td>
                          <td className="whitespace-nowrap px-3 py-2">{Number.isFinite(row.amount) ? isSupportedPayoutAsset(row.asset) ? f.amount(row.amount, row.asset, { withCode: false }) : row.amount : row.amount} {row.asset}</td>
                          <td className="max-w-36 truncate px-3 py-2">{row.memo || "—"}</td>
                          <td className="px-3 py-2">
                            {row.errors.length > 0 ? <span className="text-rose-700 dark:text-rose-300">{row.errors.join(" ")}</span>
                              : result?.status === "completed" ? <span className="text-emerald-700 dark:text-emerald-300">Sent · {result.txHash?.slice(0, 10)}…</span>
                              : result?.status === "failed" ? <span className="text-rose-700 dark:text-rose-300">{result.error}</span>
                              : <span className="text-emerald-700 dark:text-emerald-300">Valid</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex items-center justify-between gap-3 border-t border-zinc-100 pt-4 dark:border-zinc-800">
              <p className="text-[11px] text-zinc-500">
                {rows.length ? `${validRows.length} valid · ${rows.length - validRows.length} with errors · up to ${MAX_OPERATIONS_PER_TRANSACTION} payments per transaction` : "Each transaction will be reviewed and signed in your connected wallet."}
              </p>
              <button type="button" disabled={!validRows.length || isSubmitting || isValidating || isNetworkMismatch || isNetworkUnverified} onClick={submit} className="rounded-xl bg-[#000F24] px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#55C2FF] dark:text-black">
                {isSubmitting ? "Submitting batches…" : `Submit ${validRows.length} valid payout${validRows.length === 1 ? "" : "s"}`}
              </button>
            </div>
          </div>
        </div>
      </div>
      {stepUpDialog}
    </>
  );
}
