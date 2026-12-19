import {
  billingIntervalLabel,
  cancelSubscriptionAtPeriodEnd,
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
});