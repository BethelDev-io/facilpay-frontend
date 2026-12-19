import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PosTerminal } from "@/components/pos/PosTerminal";
import { isMatchingPosPayment } from "@/lib/pos";
import type { PaymentItem } from "@/lib/types";

const stream = vi.hoisted(() => ({
  payments: [] as PaymentItem[],
  status: "connected" as const,
  reconnect: vi.fn(),
}));

vi.mock("@/lib/payment-stream-context", () => ({
  usePaymentStream: () => stream,
}));

vi.mock("@/components/stellar/sep7-payment-qr", () => ({
  Sep7PaymentQR: ({ amount, memo }: { amount: string; memo: string }) => (
    <div data-testid="pos-qr" data-amount={amount} data-memo={memo}>QR for {amount}</div>
  ),
}));

afterEach(() => {
  stream.payments = [];
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const destination = "GMERCHANT";

function payment(overrides: Partial<PaymentItem> = {}): PaymentItem {
  return {
    id: "op_1",
    paging_token: "1",
    type: "payment",
    created_at: "2026-12-19T08:00:00.000Z",
    transaction_hash: "hash_1",
    asset_type: "native",
    asset_code: "XLM",
    from: "GCUSTOMER",
    to: destination,
    amount: "12.5",
    memo: "POS-DEFAULT-123456",
    memo_type: "text",
    isNew: true,
    ...overrides,
  };
}

describe("PosTerminal", () => {
  it("supports keyboard entry and starts a sale with a unique SEP-7 memo", () => {
    render(<PosTerminal destination={destination} />);

    for (const key of ["1", "2", ".", "5", "0", "Enter"]) {
      fireEvent.keyDown(window, { key });
    }

    const qr = screen.getByTestId("pos-qr");
    expect(qr).toHaveAttribute("data-amount", "12.5");
    expect(qr.getAttribute("data-memo")).toMatch(/^POS-/);
    expect(screen.getByText(/Sale memo: POS-/)).toBeInTheDocument();
  });

  it("shows success only after matching amount and memo arrive", async () => {
    const { rerender } = render(<PosTerminal destination={destination} />);
    fireEvent.click(screen.getByRole("button", { name: "Enter 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Enter 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Decimal point" }));
    fireEvent.click(screen.getByRole("button", { name: "Enter 5" }));
    fireEvent.click(screen.getByRole("button", { name: "Generate payment QR" }));

    const qr = screen.getByTestId("pos-qr");
    const memo = qr.getAttribute("data-memo")!;
    stream.payments = [
      payment({ id: "wrong-amount", amount: "12.51", memo }),
      payment({ id: "wrong-memo", memo: "POS-OTHER-123456" }),
    ];
    rerender(<PosTerminal destination={destination} />);
    expect(screen.queryByRole("heading", { name: "Sale complete" })).not.toBeInTheDocument();

    const correctSalePayment = payment({ id: "correct", memo });
    expect(isMatchingPosPayment(correctSalePayment, {
      amount: "12.5",
      asset: "XLM",
      destination,
      memo,
    })).toBe(true);
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ memo, memo_type: "text" }),
    });
    vi.stubGlobal("fetch", fetchMock);
    stream.payments = [payment({ id: "correct", memo: undefined, memo_type: undefined })];
    rerender(<PosTerminal destination={destination} />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByRole("heading", { name: "Sale complete" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New sale" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/transactions/hash_1"),
      expect.objectContaining({ headers: { Accept: "application/json" } })
    );
  });
});
