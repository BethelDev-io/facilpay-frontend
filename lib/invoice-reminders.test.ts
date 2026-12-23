import { describe, expect, it } from "vitest";
import { getDaysOverdue } from "./invoice-reminders";

describe("invoice due dates", () => {
  const now = new Date("2026-12-20T21:00:00.000Z");

  it("calculates overdue days using calendar dates", () => {
    expect(getDaysOverdue("2026-12-17", now)).toBe(3);
    expect(getDaysOverdue("2026-12-20", now)).toBe(0);
    expect(getDaysOverdue("2026-12-21", now)).toBe(0);
  });

  it("ignores missing and invalid due dates", () => {
    expect(getDaysOverdue(null, now)).toBeNull();
    expect(getDaysOverdue("not-a-date", now)).toBeNull();
  });
});
