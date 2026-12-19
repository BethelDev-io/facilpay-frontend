import { describe, expect, it } from "vitest";
import { createUniqueQrMemo } from "@/lib/qr";
import { isMatchingPosPayment, isPosPaymentCandidate, normalizeStellarAmount, type PosSale } from "@/lib/pos";
import type { PaymentItem } from "@/lib/types";

const sale: PosSale = {
  amount: "12.5",
  asset: "USDC",
  assetIssuer: "GUSDCISSUER",
  destination: "GMERCHANT",
  memo: "POS-ABC-123456",
};

function payment(overrides: Partial<PaymentItem> = {}): PaymentItem {
  return {
    id: "op_1",
    paging_token: "1",
    type: "payment",
    created_at: "2026-12-19T08:00:00.000Z",
    transaction_hash: "hash_1",
    asset_type: "credit_alphanum4",
    asset_code: "USDC",
    asset_issuer: "GUSDCISSUER",
    from: "GCUSTOMER",
    to: "GMERCHANT",
    amount: "12.5000000",
    memo: "POS-ABC-123456",
    memo_type: "text",
    isNew: true,
    ...overrides,
  };
}

describe("POS payment matching", () => {
  it("only matches a new payment with the exact amount, destination, asset and text memo", () => {
    expect(isMatchingPosPayment(payment(), sale)).toBe(true);
    expect(isMatchingPosPayment(payment({ amount: "12.51" }), sale)).toBe(false);
    expect(isMatchingPosPayment(payment({ memo: "POS-WRONG-123456" }), sale)).toBe(false);
    expect(isMatchingPosPayment(payment({ memo_type: "id" }), sale)).toBe(false);
    expect(isMatchingPosPayment(payment({ asset_issuer: "GOTHERISSUER" }), sale)).toBe(false);
    expect(isMatchingPosPayment(payment({ isNew: false }), sale)).toBe(false);
  });

  it("does not accept a matching amount/asset candidate until its memo is verified", () => {
    const withoutMemo = payment({ memo: undefined, memo_type: undefined });
    expect(isPosPaymentCandidate(withoutMemo, sale)).toBe(true);
    expect(isMatchingPosPayment(withoutMemo, sale)).toBe(false);
  });

  it("normalizes Stellar decimal precision without floating-point comparisons", () => {
    expect(normalizeStellarAmount("00012.5000000")).toBe("12.5");
    expect(normalizeStellarAmount("12.")).toBe("12");
    expect(normalizeStellarAmount("12.12345678")).toBeNull();
  });

  it("creates compact unique QR memos for each sale", () => {
    const first = createUniqueQrMemo(1_800_000_000_000, 0.1);
    const second = createUniqueQrMemo(1_800_000_000_000, 0.2);
    expect(first).not.toBe(second);
    expect(first).toMatch(/^POS-[A-Z0-9]+-[A-Z0-9]{6}$/);
    expect(first.length).toBeLessThanOrEqual(28);
  });
});
