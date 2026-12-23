import { ASSET_TYPES, type AssetType } from "@/lib/types";
import { StrKey } from "@/lib/stellar/strkey";

export interface BulkPayoutCsvRow {
  line: number;
  address: string;
  amount: number;
  asset: string;
  memo: string;
}

export interface ValidatedBulkPayoutRow extends BulkPayoutCsvRow {
  errors: string[];
}

export function isSupportedPayoutAsset(asset: string): asset is AssetType {
  return ASSET_TYPES.some((supportedAsset) => supportedAsset === asset);
}

function parseCsvCells(source: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) {
      if (character === '"' && source[index + 1] === '"') {
        value += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        value += character;
      }
    } else if (character === '"' && value.length === 0) {
      quoted = true;
    } else if (character === ",") {
      row.push(value.trim());
      value = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && source[index + 1] === "\n") index += 1;
      row.push(value.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      value = "";
    } else {
      value += character;
    }
  }

  if (quoted) throw new Error("CSV contains an unclosed quoted field.");
  row.push(value.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

export function parseBulkPayoutCsv(source: string): BulkPayoutCsvRow[] {
  const rows = parseCsvCells(source.replace(/^\uFEFF/, ""));
  if (rows.length < 2) throw new Error("CSV must include a header and at least one payout row.");

  const headers = rows[0].map((header) => header.toLowerCase());
  const required = ["address", "amount", "asset"];
  const missing = required.filter((header) => !headers.includes(header));
  if (missing.length) throw new Error(`CSV is missing required columns: ${missing.join(", ")}.`);
  const positions = Object.fromEntries(headers.map((header, index) => [header, index]));

  return rows.slice(1).map((cells, index) => {
    const amount = Number(cells[positions.amount] ?? "");
    const assetValue = (cells[positions.asset] ?? "").toUpperCase();
    return {
      line: index + 2,
      address: cells[positions.address] ?? "",
      amount,
      asset: assetValue,
      memo: cells[positions.memo] ?? "",
    };
  });
}

export function validateBulkPayoutRows(
  rows: BulkPayoutCsvRow[],
  availableBalances: Partial<Record<AssetType, number>>
): ValidatedBulkPayoutRow[] {
  const spent: Partial<Record<AssetType, number>> = {};
  return rows.map((row) => {
    const errors: string[] = [];
    if (!StrKey.isValidEd25519PublicKey(row.address)) errors.push("Invalid Stellar G-address.");
    if (!Number.isFinite(row.amount) || row.amount <= 0) errors.push("Amount must be greater than zero.");
    if (!isSupportedPayoutAsset(row.asset)) errors.push(`Unsupported asset: ${row.asset || "(blank)"}.`);
    if (new TextEncoder().encode(row.memo).length > 28) errors.push("Memo exceeds Stellar's 28-byte limit.");

    if (errors.length === 0 && isSupportedPayoutAsset(row.asset)) {
      const nextSpent = (spent[row.asset] ?? 0) + row.amount;
      if (nextSpent > (availableBalances[row.asset] ?? 0)) {
        errors.push(`Insufficient ${row.asset} balance for this row and earlier valid rows.`);
      } else {
        spent[row.asset] = nextSpent;
      }
    }
    return { ...row, errors };
  });
}
