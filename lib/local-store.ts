"use client";

import { useSyncExternalStore } from "react";

/** Minimal localStorage-backed store usable from React via `useStore`. */
export function createLocalStore<T>(key: string, initial: T) {
  let state = initial;
  let loaded = false;
  const listeners = new Set<() => void>();

  const load = () => {
    if (loaded || typeof window === "undefined") return;
    loaded = true;
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) state = JSON.parse(raw) as T;
    } catch {
      /* ignore corrupt storage */
    }
  };

  const get = () => {
    load();
    return state;
  };

  const set = (next: T | ((prev: T) => T)) => {
    state = typeof next === "function" ? (next as (prev: T) => T)(get()) : next;
    try {
      window.localStorage.setItem(key, JSON.stringify(state));
    } catch {
      /* storage unavailable */
    }
    listeners.forEach((l) => l());
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  const useStore = () => useSyncExternalStore(subscribe, get, () => initial);

  return { get, set, subscribe, useStore };
}

/** Per-user column layout persisted per table. */
export interface TableColumnLayout {
  /** Column IDs in display order. */
  order: string[];
  /** Subset of `order` representing visible columns. */
  visible: string[];
}

export function columnLayoutStorageKey(tableId: string, userId: string): string {
  return `facilpay_columns:${tableId}:${encodeURIComponent(userId)}`;
}

/**
 * Normalises a persisted or imported column layout against the table's known
 * column IDs, preserving valid order, appending any newly added columns, and
 * guaranteeing at least one column remains visible.
 */
export function sanitizeColumnLayout(
  raw: unknown,
  defaultOrder: readonly string[],
  defaultVisible: readonly string[] = defaultOrder,
): TableColumnLayout {
  const fallback: TableColumnLayout = {
    order: [...defaultOrder],
    visible: [...defaultVisible],
  };
  if (!raw || typeof raw !== "object") return fallback;

  const candidate = raw as Partial<TableColumnLayout>;
  const validSet = new Set(defaultOrder);

  const rawOrder = Array.isArray(candidate.order) ? candidate.order : [];
  const dedupedOrder: string[] = [];
  for (const id of rawOrder) {
    if (typeof id === "string" && validSet.has(id) && !dedupedOrder.includes(id)) {
      dedupedOrder.push(id);
    }
  }
  for (const id of defaultOrder) {
    if (!dedupedOrder.includes(id)) dedupedOrder.push(id);
  }

  const rawVisible = Array.isArray(candidate.visible) ? candidate.visible : fallback.visible;
  const visibleSet = new Set(
    rawVisible.filter((id): id is string => typeof id === "string" && validSet.has(id)),
  );
  const visible = dedupedOrder.filter((id) => visibleSet.has(id));

  if (visible.length === 0 && dedupedOrder.length > 0) {
    return { order: dedupedOrder, visible: [dedupedOrder[0]] };
  }

  return { order: dedupedOrder, visible };
}

/** Moves an item in an ordered column array from `fromIndex` to `toIndex`. */
export function moveColumnOrder(
  order: readonly string[],
  fromIndex: number,
  toIndex: number,
): string[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= order.length ||
    toIndex >= order.length
  ) {
    return [...order];
  }
  const next = [...order];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

const scopedStores = new Map<string, ReturnType<typeof createLocalStore<TableColumnLayout>>>();

/** Returns a cached per-user localStorage store for a table's column layout. */
export function getColumnLayoutStore(
  tableId: string,
  userId: string,
  defaultOrder: readonly string[],
  defaultVisible: readonly string[] = defaultOrder,
) {
  const key = columnLayoutStorageKey(tableId, userId);
  const existing = scopedStores.get(key);
  if (existing) return existing;

  const initial: TableColumnLayout = {
    order: [...defaultOrder],
    visible: [...defaultVisible],
  };
  const store = createLocalStore<TableColumnLayout>(key, initial);
  scopedStores.set(key, store);
  return store;
}

/** React hook for reading and updating a user's persisted table column layout. */
export function useColumnLayout(
  tableId: string,
  userId: string,
  defaultOrder: readonly string[],
  defaultVisible: readonly string[] = defaultOrder,
) {
  const store = getColumnLayoutStore(tableId, userId, defaultOrder, defaultVisible);
  const raw = store.useStore();
  const layout = sanitizeColumnLayout(raw, defaultOrder, defaultVisible);

  const setLayout = (next: TableColumnLayout) => {
    store.set(sanitizeColumnLayout(next, defaultOrder, defaultVisible));
  };

  const toggleColumn = (id: string) => {
    const current = sanitizeColumnLayout(store.get(), defaultOrder, defaultVisible);
    const isVisible = current.visible.includes(id);
    if (isVisible && current.visible.length <= 1) return; // keep at least one visible column
    const nextVisibleSet = new Set(current.visible);
    if (isVisible) nextVisibleSet.delete(id);
    else nextVisibleSet.add(id);
    setLayout({
      order: current.order,
      visible: current.order.filter((colId) => nextVisibleSet.has(colId)),
    });
  };

  const moveColumn = (fromIndex: number, toIndex: number) => {
    const current = sanitizeColumnLayout(store.get(), defaultOrder, defaultVisible);
    const nextOrder = moveColumnOrder(current.order, fromIndex, toIndex);
    const visibleSet = new Set(current.visible);
    setLayout({
      order: nextOrder,
      visible: nextOrder.filter((colId) => visibleSet.has(colId)),
    });
  };

  const resetLayout = () => {
    store.set({ order: [...defaultOrder], visible: [...defaultVisible] });
  };

  return {
    layout,
    setLayout,
    toggleColumn,
    moveColumn,
    resetLayout,
  };
}
