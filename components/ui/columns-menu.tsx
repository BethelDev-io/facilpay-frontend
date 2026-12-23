"use client";

import { useEffect, useId, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { ArrowDown, ArrowUp, Columns3, GripVertical, RotateCcw } from "lucide-react";
import type { TableColumnLayout } from "@/lib/local-store";
import { cn } from "@/components/ui/utils";

export interface ColumnOption {
  id: string;
  label: string;
}

interface ColumnsMenuProps {
  columns: readonly ColumnOption[];
  layout: TableColumnLayout;
  onToggle: (id: string) => void;
  onMove: (fromIndex: number, toIndex: number) => void;
  onReset: () => void;
  className?: string;
}

/**
 * Accessible "Columns" menu allowing users to show/hide columns, drag-to-reorder,
 * reorder with the keyboard (ArrowUp/ArrowDown or move buttons), and reset to default.
 */
export function ColumnsMenu({
  columns,
  layout,
  onToggle,
  onMove,
  onReset,
  className,
}: ColumnsMenuProps) {
  const [open, setOpen] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  const columnMap = new Map(columns.map((c) => [c.id, c]));
  const orderedColumns = layout.order
    .map((id) => columnMap.get(id))
    .filter((c): c is ColumnOption => Boolean(c));

  const visibleCount = layout.visible.length;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const moveWithAnnouncement = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= orderedColumns.length || fromIndex === toIndex) return;
    const col = orderedColumns[fromIndex];
    onMove(fromIndex, toIndex);
    setAnnouncement(
      `Moved ${col.label} to position ${toIndex + 1} of ${orderedColumns.length}.`,
    );
  };

  const handleDragStart = (event: DragEvent<HTMLLIElement>, index: number) => {
    setDragIndex(index);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(index));
  };

  const handleDragOver = (event: DragEvent<HTMLLIElement>, index: number) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dropTargetIndex !== index) setDropTargetIndex(index);
  };

  const handleDrop = (event: DragEvent<HTMLLIElement>, targetIndex: number) => {
    event.preventDefault();
    const raw = event.dataTransfer.getData("text/plain");
    const fromIndex = dragIndex ?? (raw !== "" ? Number(raw) : null);
    if (fromIndex !== null && !Number.isNaN(fromIndex) && fromIndex !== targetIndex) {
      moveWithAnnouncement(fromIndex, targetIndex);
    }
    setDragIndex(null);
    setDropTargetIndex(null);
  };

  const handleDragEnd = () => {
    setDragIndex(null);
    setDropTargetIndex(null);
  };

  const handleReorderKeyDown = (
    event: KeyboardEvent<HTMLElement>,
    index: number,
  ) => {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      moveWithAnnouncement(index, index - 1);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      moveWithAnnouncement(index, index + 1);
    }
  };

  return (
    <div ref={containerRef} className={cn("relative inline-block", className)}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          "inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#55C2FF]",
          open
            ? "border-[#55C2FF] bg-[#55C2FF]/10 text-[#0077B6] dark:text-[#55C2FF]"
            : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800",
        )}
      >
        <Columns3 className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Columns</span>
        <span className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
          {visibleCount}/{orderedColumns.length}
        </span>
      </button>

      {open && (
        <div
          id={menuId}
          role="region"
          aria-label="Configure table columns"
          className="absolute right-0 z-40 mt-2 w-72 rounded-xl border border-zinc-200 bg-white p-3 shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
        >
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-xs font-semibold text-zinc-900 dark:text-white">
              Customize columns
            </span>
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Drag or use ↑/↓
            </span>
          </div>

          <ul className="max-h-72 space-y-1 overflow-y-auto" aria-label="Column visibility and order">
            {orderedColumns.map((col, index) => {
              const isVisible = layout.visible.includes(col.id);
              const isLastVisible = isVisible && visibleCount <= 1;
              const isDragging = dragIndex === index;
              const isDropTarget = dropTargetIndex === index && dragIndex !== index;

              return (
                <li
                  key={col.id}
                  draggable
                  onDragStart={(e) => handleDragStart(e, index)}
                  onDragOver={(e) => handleDragOver(e, index)}
                  onDrop={(e) => handleDrop(e, index)}
                  onDragEnd={handleDragEnd}
                  className={cn(
                    "flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs transition-colors",
                    isDragging && "opacity-50",
                    isDropTarget
                      ? "border-[#55C2FF] bg-[#55C2FF]/10"
                      : "border-transparent hover:bg-zinc-50 dark:hover:bg-zinc-800/70",
                  )}
                >
                  <button
                    type="button"
                    aria-label={`Reorder ${col.label} (use Up and Down arrow keys)`}
                    onKeyDown={(e) => handleReorderKeyDown(e, index)}
                    className="cursor-grab rounded p-0.5 text-zinc-400 hover:text-zinc-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#55C2FF] active:cursor-grabbing dark:hover:text-zinc-200"
                  >
                    <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>

                  <label className="flex flex-1 cursor-pointer items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      checked={isVisible}
                      disabled={isLastVisible}
                      onChange={() => onToggle(col.id)}
                      className="h-3.5 w-3.5 rounded border-zinc-300 accent-[#20a7ee] disabled:opacity-50"
                    />
                    <span className="truncate font-medium text-zinc-800 dark:text-zinc-100">
                      {col.label}
                    </span>
                  </label>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => moveWithAnnouncement(index, index - 1)}
                      aria-label={`Move ${col.label} up`}
                      className="rounded p-1 text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700 disabled:opacity-30 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#55C2FF] dark:hover:bg-zinc-700 dark:hover:text-zinc-100"
                    >
                      <ArrowUp className="h-3 w-3" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={index === orderedColumns.length - 1}
                      onClick={() => moveWithAnnouncement(index, index + 1)}
                      aria-label={`Move ${col.label} down`}
                      className="rounded p-1 text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700 disabled:opacity-30 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#55C2FF] dark:hover:bg-zinc-700 dark:hover:text-zinc-100"
                    >
                      <ArrowDown className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="mt-2 border-t border-zinc-100 pt-2 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => {
                onReset();
                setAnnouncement("Columns reset to default layout.");
              }}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#55C2FF] dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset to default
            </button>
          </div>

          <p className="sr-only" role="status" aria-live="polite">
            {announcement}
          </p>
        </div>
      )}
    </div>
  );
}
