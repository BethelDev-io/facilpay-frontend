import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuoteCheckout } from "@/components/checkout/QuoteCheckout";
import { findStrictReceiveQuote } from "@/lib/stellar/horizon";

vi.mock("@/lib/stellar/horizon", () => ({
  findStrictReceiveQuote: vi.fn(),
}));

vi.mock("@/components/stellar/sep7-payment-qr", () => ({
  Sep7PaymentQR: ({ amount }: { amount: string }) => <div data-testid="payment-qr">{amount} XLM QR</div>,
}));

const mockedFindQuote = vi.mocked(findStrictReceiveQuote);

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("QuoteCheckout", () => {
  it("disables payment at expiry, offers refresh, and regenerates the QR amount", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T08:00:00.000Z"));
    mockedFindQuote
      .mockResolvedValueOnce({
        sourceAsset: "XLM",
        destinationAsset: "USDC",
        destinationAmount: "25.00",
        sourceAmount: "208.3333",
        rate: 0.12,
        slippagePercent: 1,
        path: [],
        expiresAt: Date.now() + 1_000,
      })
      .mockResolvedValueOnce({
        sourceAsset: "XLM",
        destinationAsset: "USDC",
        destinationAmount: "25.00",
        sourceAmount: "200.0000",
        rate: 0.125,
        slippagePercent: 1,
        path: [],
        expiresAt: Date.now() + 30_000,
      });

    render(<QuoteCheckout />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByTestId("payment-qr")).toHaveTextContent("208.3333 XLM QR");
    expect(screen.getByRole("button", { name: "Pay with wallet" })).toBeEnabled();

    await act(async () => {
      vi.advanceTimersByTime(1_100);
    });

    expect(screen.queryByTestId("payment-qr")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pay with wallet" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Refresh quote" }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByTestId("payment-qr")).toHaveTextContent("200.0000 XLM QR");
    expect(mockedFindQuote).toHaveBeenCalledTimes(2);
  });

  it("does not announce every countdown second", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T08:00:00.000Z"));
    mockedFindQuote.mockResolvedValue({
      sourceAsset: "XLM",
      destinationAsset: "USDC",
      destinationAmount: "25.00",
      sourceAmount: "208.3333",
      rate: 0.12,
      slippagePercent: 1,
      path: [],
      expiresAt: Date.now() + 30_000,
    });

    const { container } = render(<QuoteCheckout />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const liveRegion = container.querySelector('[aria-live="polite"]');
    expect(liveRegion).toHaveTextContent("Quote expires in 30 seconds.");

    await act(async () => {
      vi.advanceTimersByTime(1_000);
    });
    expect(liveRegion).toHaveTextContent("Quote expires in 30 seconds.");

    await act(async () => {
      vi.advanceTimersByTime(9_000);
    });
    expect(liveRegion).toHaveTextContent("Quote expires in 20 seconds.");
  });
});
