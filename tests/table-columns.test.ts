import { beforeEach, describe, expect, it } from "vitest";
import {
  columnLayoutStorageKey,
  getColumnLayoutStore,
  moveColumnOrder,
  sanitizeColumnLayout,
} from "@/lib/local-store";
import { savedViewsReducer, type SavedViewsState } from "@/lib/saved-views";

const DEFAULTS = ["id", "date", "customer", "amount", "status"] as const;

describe("table column layout", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("sanitizes corrupt layouts, appends missing columns, and keeps at least one visible", () => {
    const sanitized = sanitizeColumnLayout(
      { order: ["amount", "unknown", "amount", "id"], visible: [] },
      DEFAULTS,
    );
    expect(sanitized.order).toEqual(["amount", "id", "date", "customer", "status"]);
    expect(sanitized.visible).toEqual(["amount"]);
  });

  it("moves columns cleanly and ignores out-of-range moves", () => {
    expect(moveColumnOrder(DEFAULTS, 3, 1)).toEqual([
      "id",
      "amount",
      "date",
      "customer",
      "status",
    ]);
    expect(moveColumnOrder(DEFAULTS, 0, -1)).toEqual([...DEFAULTS]);
    expect(moveColumnOrder(DEFAULTS, 4, 5)).toEqual([...DEFAULTS]);
  });

  it("persists layouts per user under distinct storage keys", () => {
    const userA = getColumnLayoutStore("payments_test", "user_a", DEFAULTS);
    const userB = getColumnLayoutStore("payments_test", "user_b", DEFAULTS);

    userA.set({ order: ["amount", "id", "date", "customer", "status"], visible: ["amount", "id"] });

    expect(window.localStorage.getItem(columnLayoutStorageKey("payments_test", "user_a"))).toContain(
      '"amount"',
    );
    expect(userB.get().order).toEqual([...DEFAULTS]);
  });

  it("includes column layout in saved views when provided", () => {
    const empty: SavedViewsState = { views: [], defaultViewId: null };
    const cols = { order: ["amount", "id", "date"], visible: ["amount", "id"] };

    const withCols = savedViewsReducer.add(empty, "Compact", "status=completed", cols);
    expect(withCols.views[0].columns).toEqual(cols);

    const updated = savedViewsReducer.updateColumns(withCols, withCols.views[0].id, {
      order: ["id", "amount", "date"],
      visible: ["id"],
    });
    expect(updated.views[0].columns).toEqual({
      order: ["id", "amount", "date"],
      visible: ["id"],
    });

    const withoutCols = savedViewsReducer.add(empty, "Plain", "status=pending");
    expect("columns" in withoutCols.views[0]).toBe(false);
  });
});
