"use client";

import { createLocalStore } from "./local-store";
import type { CustomerColumnMapping } from "./csvExport";
import { StrKey } from "./stellar/strkey";

export interface StoredCustomer {
  identifier: string;
  name: string;
  email?: string;
  walletAddress?: string;
  tags: string[];
  paymentCount: number;
  totalAmount: number;
  lastPaymentAt: string;
  importedAt?: string;
}

export const importedCustomersStore = createLocalStore<StoredCustomer[]>(
  "facilpay_imported_customers",
  [],
);
export const useImportedCustomers = importedCustomersStore.useStore;

export type DuplicateStrategy = "skip" | "merge";

export type CustomerImportRowStatus = "valid" | "duplicate" | "invalid";

export interface ValidatedCustomerRow {
  rowNumber: number;
  name: string;
  email?: string;
  walletAddress?: string;
  tags: string[];
  status: CustomerImportRowStatus;
  reasons: string[];
  /** Identifier of the existing customer matched when status === "duplicate". */
  duplicateOf?: string;
}

export interface CustomerImportSummary {
  total: number;
  added: number;
  merged: number;
  skipped: number;
  invalid: number;
  strategy: DuplicateStrategy;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseTagsCell(raw: string): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const part of raw.split(/[,;|]/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(trimmed);
  }
  return tags;
}

export interface ExistingCustomerRef {
  identifier: string;
  name?: string;
  email?: string;
  walletAddress?: string;
  tags?: string[];
}

/**
 * Validates mapped CSV rows against existing customers and flags invalid
 * emails, invalid Stellar addresses, missing identifiers, and duplicates.
 */
export function validateCustomerImportRows(
  rows: string[][],
  mapping: CustomerColumnMapping,
  existingCustomers: ExistingCustomerRef[],
): ValidatedCustomerRow[] {
  const emailIndex = new Map<string, string>();
  const walletIndex = new Map<string, string>();

  for (const customer of existingCustomers) {
    if (customer.email) emailIndex.set(customer.email.trim().toLowerCase(), customer.identifier);
    if (customer.walletAddress) {
      walletIndex.set(customer.walletAddress.trim().toUpperCase(), customer.identifier);
    } else if (
      customer.identifier &&
      !customer.identifier.includes("@") &&
      (customer.identifier.startsWith("G") || customer.identifier.startsWith("M"))
    ) {
      walletIndex.set(customer.identifier.trim().toUpperCase(), customer.identifier);
    }
  }

  return rows.map((row, idx) => {
    const cell = (colIdx: number | null) =>
      colIdx !== null && colIdx >= 0 && colIdx < row.length ? row[colIdx].trim() : "";

    const rawName = cell(mapping.name);
    const rawEmail = cell(mapping.email);
    const rawWallet = cell(mapping.walletAddress);
    const rawTags = cell(mapping.tags);

    const email = rawEmail || undefined;
    const walletAddress = rawWallet || undefined;
    const tags = parseTagsCell(rawTags);
    const name = rawName || (email ? email.split("@")[0] : walletAddress ? `${walletAddress.slice(0, 6)}…` : "Unknown");

    const errors: string[] = [];

    if (!email && !walletAddress) {
      errors.push("Missing both email and wallet address");
    }

    if (email && !EMAIL_REGEX.test(email)) {
      errors.push(`Invalid email address: "${email}"`);
    }

    if (walletAddress && !StrKey.isValidAddress(walletAddress)) {
      errors.push(`Invalid Stellar address: "${walletAddress}"`);
    }

    if (errors.length > 0) {
      return {
        rowNumber: idx + 1,
        name,
        email,
        walletAddress,
        tags,
        status: "invalid",
        reasons: errors,
      };
    }

    const emailKey = email?.toLowerCase();
    const walletKey = walletAddress?.toUpperCase();
    const duplicateReasons: string[] = [];
    let duplicateOf: string | undefined;

    if (emailKey && emailIndex.has(emailKey)) {
      duplicateReasons.push(`Duplicate email (${email})`);
      duplicateOf = emailIndex.get(emailKey);
    }
    if (walletKey && walletIndex.has(walletKey)) {
      duplicateReasons.push(`Duplicate wallet address`);
      duplicateOf = duplicateOf ?? walletIndex.get(walletKey);
    }

    if (duplicateReasons.length > 0) {
      return {
        rowNumber: idx + 1,
        name,
        email,
        walletAddress,
        tags,
        status: "duplicate",
        reasons: duplicateReasons,
        duplicateOf,
      };
    }

    // Track newly accepted identifiers so intra-file duplicates are also caught.
    const identifier = email || walletAddress!;
    if (emailKey) emailIndex.set(emailKey, identifier);
    if (walletKey) walletIndex.set(walletKey, identifier);

    return {
      rowNumber: idx + 1,
      name,
      email,
      walletAddress,
      tags,
      status: "valid",
      reasons: [],
    };
  });
}

function mergeTags(existing: string[] = [], incoming: string[] = []): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const tag of [...existing, ...incoming]) {
    const key = tag.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(tag.trim());
  }
  return merged;
}

/**
 * Pure import applicator that computes the updated stored customer list and a
 * detailed import summary based on the chosen duplicate handling strategy.
 */
export function applyCustomerImport(
  validatedRows: ValidatedCustomerRow[],
  existingStored: StoredCustomer[],
  strategy: DuplicateStrategy,
  nowIso: string = new Date().toISOString(),
): { nextCustomers: StoredCustomer[]; summary: CustomerImportSummary } {
  const nextCustomers = existingStored.map((c) => ({ ...c, tags: [...c.tags] }));
  let added = 0;
  let merged = 0;
  let skipped = 0;
  let invalid = 0;

  const findIndex = (row: ValidatedCustomerRow): number => {
    const emailKey = row.email?.toLowerCase();
    const walletKey = row.walletAddress?.toUpperCase();
    return nextCustomers.findIndex(
      (c) =>
        (row.duplicateOf && c.identifier === row.duplicateOf) ||
        (emailKey && c.email?.toLowerCase() === emailKey) ||
        (walletKey && c.walletAddress?.toUpperCase() === walletKey),
    );
  };

  for (const row of validatedRows) {
    if (row.status === "invalid") {
      invalid++;
      continue;
    }

    if (row.status === "duplicate") {
      if (strategy === "skip") {
        skipped++;
        continue;
      }

      // Merge strategy
      const existingIdx = findIndex(row);
      if (existingIdx >= 0) {
        const current = nextCustomers[existingIdx];
        nextCustomers[existingIdx] = {
          ...current,
          name: current.name && current.name !== "Unknown" ? current.name : row.name,
          email: current.email || row.email,
          walletAddress: current.walletAddress || row.walletAddress,
          tags: mergeTags(current.tags, row.tags),
        };
      } else {
        // Duplicate matched a fixture-backed customer not yet in importedCustomersStore
        const id = row.duplicateOf ?? row.email ?? row.walletAddress!;
        nextCustomers.push({
          identifier: id,
          name: row.name,
          email: row.email,
          walletAddress: row.walletAddress,
          tags: mergeTags([], row.tags),
          paymentCount: 0,
          totalAmount: 0,
          lastPaymentAt: nowIso,
          importedAt: nowIso,
        });
      }
      merged++;
      continue;
    }

    // Valid new customer
    const identifier = row.email || row.walletAddress!;
    nextCustomers.push({
      identifier,
      name: row.name,
      email: row.email,
      walletAddress: row.walletAddress,
      tags: [...row.tags],
      paymentCount: 0,
      totalAmount: 0,
      lastPaymentAt: nowIso,
      importedAt: nowIso,
    });
    added++;
  }

  return {
    nextCustomers,
    summary: {
      total: validatedRows.length,
      added,
      merged,
      skipped,
      invalid,
      strategy,
    },
  };
}
