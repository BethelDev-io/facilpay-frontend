import type { AssetType, PaymentItem } from "@/lib/types";

export interface PosSale {
  amount: string;
  asset: AssetType;
  assetIssuer?: string;
  destination: string;
  memo: string;
}

export function normalizeStellarAmount(amount: string): string | null {
  const value = amount.trim();
  if (!/^\d+(?:\.\d{0,7})?$/.test(value)) return null;

  const [whole, fraction = ""] = value.split(".");
  const normalizedWhole = whole.replace(/^0+(?=\d)/, "");
  const normalizedFraction = fraction.replace(/0+$/, "");
  return normalizedFraction ? `${normalizedWhole}.${normalizedFraction}` : normalizedWhole;
}

export function isPosPaymentCandidate(payment: PaymentItem, sale: PosSale): boolean {
  if (!payment.isNew || payment.to !== sale.destination) return false;
  if (payment.type !== "payment" && payment.type !== "path_payment_strict_receive") return false;
  if (normalizeStellarAmount(payment.amount) !== normalizeStellarAmount(sale.amount)) return false;

  if (sale.asset === "XLM") {
    return payment.asset_type === "native" && payment.asset_code === "XLM";
  }

  return (
    payment.asset_type !== "native" &&
    payment.asset_code === sale.asset &&
    payment.asset_issuer === sale.assetIssuer
  );
}

export function isMatchingPosPayment(payment: PaymentItem, sale: PosSale): boolean {
  return (
    isPosPaymentCandidate(payment, sale) &&
    payment.memo === sale.memo &&
    payment.memo_type === "text"
  );
}
