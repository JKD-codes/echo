"use client";

import { useMemo } from "react";
import { motion } from "motion/react";
import type { Transaction } from "@/lib/schema";
import { money } from "@/lib/fmt";
import { EASE_OUT } from "@/lib/motion";

/** The biggest category gets the accent; the rest step down one neutral. */
const PALETTE = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--surface-3)",
];
const TOP = 5;

/** This month's spending by category: one stacked bar and a ranked list. */
export function CategorySplit({ expenses }: { expenses: Transaction[] }) {
  const rows = useMemo(() => {
    const now = new Date();
    const totals = new Map<string, number>();
    for (const t of expenses) {
      const d = new Date(t.transactedAt);
      if (t.direction === "income") continue;
      if (
        d.getFullYear() !== now.getFullYear() ||
        d.getMonth() !== now.getMonth()
      )
        continue;
      const key = t.categoryName ?? "Other";
      totals.set(key, (totals.get(key) ?? 0) + t.amountMinor);
    }
    const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
    const head = sorted.slice(0, TOP);
    const rest = sorted.slice(TOP).reduce((a, [, v]) => a + v, 0);
    if (rest > 0) head.push(["Everything else", rest]);
    const sum = head.reduce((a, [, v]) => a + v, 0) || 1;
    return head.map(([name, value], i) => ({
      name,
      value,
      share: value / sum,
      color: PALETTE[i % PALETTE.length],
    }));
  }, [expenses]);

  if (rows.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Nothing spent yet this month.
      </p>
    );
  }

  return (
    <div>
      <motion.div
        className="split-bar"
        role="img"
        aria-label="Spending by category"
        initial={{ scaleX: 0 }}
        whileInView={{ scaleX: 1 }}
        viewport={{ once: true }}
        transition={{ duration: 0.6, ease: EASE_OUT }}
      >
        {rows.map((r) => (
          <span
            key={r.name}
            style={{ background: r.color, flexGrow: r.share }}
          />
        ))}
      </motion.div>
      <ul className="mt-5 flex flex-col">
        {rows.map((r) => (
          <li key={r.name} className="split-row">
            <span className="split-swatch" style={{ background: r.color }} />
            <span className="flex-1 truncate text-sm">{r.name}</span>
            <span className="text-xs tabular-nums text-muted-foreground">
              {Math.round(r.share * 100)}%
            </span>
            <span className="w-24 text-right text-sm font-medium tabular-nums">
              {money(r.value, "INR")}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
