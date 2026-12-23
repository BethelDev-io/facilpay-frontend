import {
  billingIntervalLabel,
  buildMrrHistory,
  cancelSubscriptionAtPeriodEnd,
  getRecurringRevenueMetrics,
  getSubscriptionByPortalToken,
  nextBillingDate,
  saveStoredSubscriptions,
  updateSubscriptionPayoutWallet,
  INITIAL_SUBSCRIPTIONS,
  SUBSCRIPTIONS_STORAGE_KEY,
} from "@/lib/subscriptions";

describe("recurring billing schedules", () => {
  test("advances weekly and quarterly schedules by the expected interval", () => {
    expect(nextBillingDate("2026-10-21T10:30:00.000Z", "weekly")).toBe("2026-10-28T10:30:00.000Z");
    expect(nextBillingDate("2026-10-21T10:30:00.000Z", "quarterly")).toBe("2027-01-21T10:30:00.000Z");
  });

  describe("subscription customer portals", () => {
    beforeEach(() => {
      window.localStorage.removeItem(SUBSCRIPTIONS_STORAGE_KEY);
    });

    test("resolves only the subscription owned by a portal token", () => {
      const maya = getSubscriptionByPortalToken("maya-northstar");
      const omar = getSubscriptionByPortalToken("omar-orbitworks");

      expect(maya?.customerEmail).toBe("maya@northstar.studio");
      expect(omar?.customerEmail).toBe("omar@orbitworks.io");
      expect(getSubscriptionByPortalToken("not-a-real-token")).toBeNull();
    });

    test("period-end cancellation and wallet updates persist", () => {
      saveStoredSubscriptions(INITIAL_SUBSCRIPTIONS);

      const cancelled = cancelSubscriptionAtPeriodEnd("sub_01J8F4X9");
      const updated = updateSubscriptionPayoutWallet("sub_01J8F4X9", "GNEWPAYOUTWALLETADDRESS");

      expect(cancelled?.status).toBe("CANCELLED");
      expect(cancelled?.cancelAtPeriodEnd).toBe(true);
      expect(updated?.payoutWalletAddress).toBe("GNEWPAYOUTWALLETADDRESS");
    });
  });

  test("keeps month-end schedules on the last available day", () => {
    expect(nextBillingDate("2026-01-31T10:30:00.000Z", "monthly")).toBe("2026-02-28T10:30:00.000Z");
    expect(nextBillingDate("2024-02-29T10:30:00.000Z", "yearly")).toBe("2025-02-28T10:30:00.000Z");
  });

  test("rejects invalid billing start dates and labels cadence", () => {
    expect(() => nextBillingDate("not-a-date", "monthly")).toThrow("valid billing start date");
    expect(billingIntervalLabel("quarterly")).toBe("Every 3 months");
  });

  test("normalizes subscription cadence and reports period acquisition and churn", () => {
    const subscriptions = [
      {
        ...INITIAL_SUBSCRIPTIONS[0],
        status: "ACTIVE" as const,
        startedAt: "2026-12-10T00:00:00.000Z",
        amount: 120,
        interval: "quarterly" as const,
        cancelledAt: undefined,
      },
      {
        ...INITIAL_SUBSCRIPTIONS[1],
        status: "CANCELLED" as const,
        startedAt: "2026-10-01T00:00:00.000Z",
        cancelledAt: "2026-12-15T00:00:00.000Z",
      },
    ];
    const metrics = getRecurringRevenueMetrics(
      subscriptions,
      new Date("2026-12-01T00:00:00.000Z"),
      new Date("2026-12-20T00:00:00.000Z")
    );

    expect(metrics).toMatchObject({
      mrr: 40,
      activeSubscribers: 1,
      newSubscribers: 1,
      churnedSubscribers: 1,
      churnRate: 1,
    });
    const history = buildMrrHistory(subscriptions, new Date("2026-12-01T00:00:00.000Z"), new Date("2026-12-20T00:00:00.000Z"), 3);
    expect(history[0].mrr).toBe(133);
    expect(history[2].mrr).toBe(40);
  });
});