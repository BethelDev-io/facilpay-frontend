import { describe, expect, it } from "vitest";
import {
  autoMapCustomerHeaders,
  generateCustomerImportTemplateCsv,
  parseCsv,
} from "@/lib/csvExport";
import {
  applyCustomerImport,
  parseTagsCell,
  validateCustomerImportRows,
  type StoredCustomer,
} from "@/lib/customers";

const VALID_STELLAR_1 = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const VALID_STELLAR_2 = "MA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVAAAAAAAAAAAAAJLK";

describe("customer CSV import", () => {
  it("parses RFC 4180 CSV with BOM, quotes, commas, and escaped quotes", () => {
    const raw = '\uFEFFName,Email,Wallet Address,Tags\r\n"Ada, ""Lead""",ada@example.com,' + VALID_STELLAR_1 + ',"vip, enterprise"\r\n';
    const parsed = parseCsv(raw);
    expect(parsed.headers).toEqual(["Name", "Email", "Wallet Address", "Tags"]);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]).toEqual([
      'Ada, "Lead"',
      "ada@example.com",
      VALID_STELLAR_1,
      "vip, enterprise",
    ]);
  });

  it("round-trips the customer import template CSV and auto-maps headers", () => {
    const csv = generateCustomerImportTemplateCsv();
    const parsed = parseCsv(csv);
    expect(parsed.rows.length).toBeGreaterThanOrEqual(2);
    const mapping = autoMapCustomerHeaders(parsed.headers);
    expect(mapping).toEqual({
      name: 0,
      email: 1,
      walletAddress: 2,
      tags: 3,
    });
    const validated = validateCustomerImportRows(parsed.rows, mapping, []);
    expect(validated.every((r) => r.status === "valid")).toBe(true);
  });

  it("deduplicates tags case-insensitively", () => {
    expect(parseTagsCell("vip, Enterprise; VIP | migrated")).toEqual([
      "vip",
      "Enterprise",
      "migrated",
    ]);
  });

  it("flags invalid Stellar addresses, invalid emails, and duplicate rows", () => {
    const existing: StoredCustomer[] = [
      {
        identifier: "existing@example.com",
        name: "Existing Co",
        email: "existing@example.com",
        walletAddress: VALID_STELLAR_1,
        tags: ["core"],
        paymentCount: 2,
        totalAmount: 500,
        lastPaymentAt: "2026-09-01T00:00:00.000Z",
      },
    ];

    const rows = [
      ["New User", "new@example.com", VALID_STELLAR_2, "vip"],
      ["Dup Email", "EXISTING@example.com", "", "enterprise"],
      ["Dup Intrafile", "new@example.com", "", "extra"],
      ["Bad Stellar", "bad@example.com", "GBADADDRESS123", ""],
      ["Bad Email", "not-an-email", VALID_STELLAR_2, ""],
      ["Empty Row", "", "", ""],
    ];

    const validated = validateCustomerImportRows(
      rows,
      { name: 0, email: 1, walletAddress: 2, tags: 3 },
      existing,
    );

    expect(validated[0].status).toBe("valid");
    expect(validated[1].status).toBe("duplicate");
    expect(validated[1].reasons.some((r) => /duplicate email/i.test(r))).toBe(true);
    expect(validated[2].status).toBe("duplicate");
    expect(validated[3].status).toBe("invalid");
    expect(validated[3].reasons.some((r) => /invalid stellar address/i.test(r))).toBe(true);
    expect(validated[4].status).toBe("invalid");
    expect(validated[5].status).toBe("invalid");

    // Skip strategy
    const skippedRes = applyCustomerImport(validated, existing, "skip", "2026-09-10T00:00:00.000Z");
    expect(skippedRes.summary).toEqual({
      total: 6,
      added: 1,
      merged: 0,
      skipped: 2,
      invalid: 3,
      strategy: "skip",
    });
    expect(skippedRes.nextCustomers.find((c) => c.identifier === "existing@example.com")?.tags).toEqual(["core"]);

    // Merge strategy
    const mergedRes = applyCustomerImport(validated, existing, "merge", "2026-09-10T00:00:00.000Z");
    expect(mergedRes.summary).toEqual({
      total: 6,
      added: 1,
      merged: 2,
      skipped: 0,
      invalid: 3,
      strategy: "merge",
    });
    expect(mergedRes.nextCustomers.find((c) => c.identifier === "existing@example.com")?.tags).toEqual([
      "core",
      "enterprise",
    ]);
    expect(mergedRes.nextCustomers.find((c) => c.identifier === "new@example.com")?.tags).toEqual([
      "vip",
      "extra",
    ]);
  });
});
