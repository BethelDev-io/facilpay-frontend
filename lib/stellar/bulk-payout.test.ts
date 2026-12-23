import { describe, expect, it } from "vitest";
import { parseBulkPayoutCsv, validateBulkPayoutRows } from "./bulk-payout";

const validAddress = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

describe("bulk payout CSV", () => {
  it("parses quoted memos and optional memo cells", () => {
    const rows = parseBulkPayoutCsv(
      `address,amount,asset,memo\r\n${validAddress},10.25,USDC,"Consulting, phase 1"\r\n${validAddress},2,XLM,`
    );
    expect(rows.map((row) => row.memo)).toEqual(["Consulting, phase 1", ""]);
    expect(rows[0].line).toBe(2);
  });

  it("requires payout columns and validates addresses, amounts, memo length, and cumulative balances", () => {
    expect(() => parseBulkPayoutCsv("address,amount\nx,1")).toThrow("asset");
    const rows = parseBulkPayoutCsv(
      `address,amount,asset,memo\n${validAddress},6,USDC,\nG123,6,USDC,${"é".repeat(15)}\n${validAddress},6,USDC,`
    );
    const result = validateBulkPayoutRows(rows, { USDC: 10 });
    expect(result[0].errors).toHaveLength(0);
    expect(result[1].errors).toEqual(expect.arrayContaining([
      "Invalid Stellar G-address.",
      "Memo exceeds Stellar's 28-byte limit.",
    ]));
    expect(result[2].errors).toEqual(expect.arrayContaining([
      "Insufficient USDC balance for this row and earlier valid rows.",
    ]));
  });
});
