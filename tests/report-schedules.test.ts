import { beforeEach, describe, expect, it } from "vitest";
import { generateReportPreview } from "@/lib/data-export";
import {
  addReportSchedule,
  computeNextReportSend,
  deleteReportSchedule,
  isValidReportEmail,
  recordReportPreviewSent,
  reportSchedulesStore,
  toggleReportSchedule,
  updateReportSchedule,
  validateReportRecipients,
} from "@/lib/notifications";

describe("scheduled summary reports", () => {
  beforeEach(() => {
    reportSchedulesStore.set([]);
    if (typeof window !== "undefined") {
      window.localStorage.removeItem("facilpay_report_schedules");
    }
  });

  it("validates recipient email addresses and deduplicates case-insensitively", () => {
    expect(isValidReportEmail("owner@facilpay.io")).toBe(true);
    expect(isValidReportEmail("not-an-email")).toBe(false);

    const res = validateReportRecipients([
      "owner@facilpay.io",
      "OWNER@facilpay.io",
      "cfo@external.com",
      "bad@",
      " ",
    ]);
    expect(res.valid).toEqual(["owner@facilpay.io", "cfo@external.com"]);
    expect(res.invalid).toEqual(["bad@"]);
  });

  it("computes next send timestamps strictly after reference time", () => {
    const from = new Date("2026-09-01T10:00:00.000Z"); // Tuesday

    const daily = computeNextReportSend("daily", undefined, undefined, "08:00", from);
    expect(daily).toBe("2026-09-02T08:00:00.000Z");

    const weekly = computeNextReportSend("weekly", 1, undefined, "08:00", from); // Monday
    expect(weekly).toBe("2026-09-07T08:00:00.000Z");

    const monthly = computeNextReportSend("monthly", undefined, 1, "08:00", from);
    expect(monthly).toBe("2026-10-01T08:00:00.000Z");
  });

  it("creates, updates, toggles, records preview sends, and deletes schedules", () => {
    const created = addReportSchedule({
      name: "Daily Ops",
      frequency: "daily",
      timeUtc: "09:30",
      sections: ["revenue", "refunds"],
      recipients: ["owner@facilpay.io", "cfo@external.com"],
      enabled: true,
    });

    expect(reportSchedulesStore.get()).toHaveLength(1);
    expect(created.recipients).toEqual(["owner@facilpay.io", "cfo@external.com"]);
    expect(created.lastSentAt).toBeNull();

    toggleReportSchedule(created.id);
    expect(reportSchedulesStore.get()[0].enabled).toBe(false);

    const updated = updateReportSchedule(created.id, {
      name: "Weekly Finance",
      frequency: "weekly",
      dayOfWeek: 5,
      timeUtc: "12:00",
      sections: ["revenue", "payouts", "top_customers"],
      recipients: ["dana@facilpay.io"],
      enabled: true,
    });
    expect(updated?.name).toBe("Weekly Finance");
    expect(updated?.frequency).toBe("weekly");
    expect(updated?.sections).toEqual(["revenue", "payouts", "top_customers"]);

    recordReportPreviewSent(created.id, "2026-09-02T12:00:00.000Z");
    expect(reportSchedulesStore.get()[0].lastSentAt).toBe("2026-09-02T12:00:00.000Z");

    deleteReportSchedule(created.id);
    expect(reportSchedulesStore.get()).toHaveLength(0);
  });

  it("generates report preview containing only the requested sections", () => {
    const preview = generateReportPreview("weekly", ["revenue", "top_customers"]);
    expect(preview.periodLabel).toBe("Last 7 days");
    expect(preview.revenue).toBeDefined();
    expect(preview.topCustomers?.length).toBeGreaterThan(0);
    expect(preview.refunds).toBeUndefined();
    expect(preview.payouts).toBeUndefined();
  });
});
