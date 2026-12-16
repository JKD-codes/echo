"use client";

import { useMemo } from "react";
import { motion } from "motion/react";
import type { Transaction } from "@/lib/schema";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { EASE_OUT } from "@/lib/motion";

const DAYS = 30;

function sameMonth(d: Date, ref: Date) {
  return (
    d.getFullYear() === ref.getFullYear() && d.getMonth() === ref.getMonth()
  );
}

export function useMonthStats(expenses: Transaction[]) {
  return useMemo(() => {
    const now = new Date();
    const lastMonthRef = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    let spent = 0;
    let earned = 0;
    let count = 0;
    let lastMonthToDate = 0;
    const daily = Array<number>(DAYS).fill(0);
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (DAYS - 1));

    for (const t of expenses) {
      const d = new Date(t.transactedAt);
      const out = t.direction !== "income";
      if (sameMonth(d, now)) {
        count++;
        if (out) spent += t.amountMinor;
        else earned += t.amountMinor;
      } else if (
        out &&
        sameMonth(d, lastMonthRef) &&
        d.getDate() <= now.getDate()
      ) {
        lastMonthToDate += t.amountMinor;
      }
      if (out && d >= start) {
        const i = Math.floor((d.getTime() - start.getTime()) / 86_400_000);
        if (i >= 0 && i < DAYS) daily[i] += t.amountMinor;
      }
    }
    const delta =
      lastMonthToDate > 0 ? (spent - lastMonthToDate) / lastMonthToDate : null;
    return {
      spent,
      earned,
      count,
      daily,
      delta,
      monthName: now.toLocaleDateString("en-IN", { month: "long" }),
    };
  }, [expenses]);
}

/** A smooth path through the points (Catmull-Rom to cubic Bézier). */
function smoothPath(pts: [number, number][]) {
  if (pts.length < 2) return "";
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

export function Sparkline({ values }: { values: number[] }) {
  const W = 600;
  const H = 120;
  // Running 3-day mean so single big days don't spike the line.
  const smooth = values.map((_, i) => {
    const s = values.slice(Math.max(0, i - 2), i + 1);
    return s.reduce((a, b) => a + b, 0) / s.length;
  });
  const max = Math.max(1, ...smooth);
  const pts = smooth.map(
    (v, i) =>
      [(i / (smooth.length - 1)) * W, H - 8 - (v / max) * (H - 24)] as [
        number,
        number,
      ],
  );
  const line = smoothPath(pts);
  const area = `${line} L${W},${H} L0,${H} Z`;
  const last = pts[pts.length - 1];

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="sparkline"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="spark-fill" x1="0" x2="0" y1="0" y2="1">
          <stop
            offset="0%"
            stopColor="var(--accent-solid)"
            stopOpacity="0.22"
          />
          <stop offset="100%" stopColor="var(--accent-solid)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <motion.path
        d={area}
        fill="url(#spark-fill)"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.6, delay: 0.5 }}
      />
      <motion.path
        d={line}
        fill="none"
        stroke="var(--accent-solid)"
        strokeWidth={2}
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.9, ease: EASE_OUT, delay: 0.15 }}
      />
      {last && <circle cx={last[0]} cy={last[1]} r={4} className="spark-dot" />}
    </svg>
  );
}

/** Whole rupees: the hero shows totals, not paise. */
const rupees = (v: number) =>
  v.toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  });

export function HeroStats({
  expenses,
  loading,
}: {
  expenses: Transaction[];
  loading: boolean;
}) {
  const s = useMonthStats(expenses);
  const pct = s.delta == null ? null : Math.round(s.delta * 100);

  return (
    <section className="hero-stats">
      <p className="eyebrow">Spent in {s.monthName}</p>
      <div className="mt-2 flex flex-wrap items-end gap-x-4 gap-y-1">
        {loading ? (
          <div className="skeleton h-14 w-56" />
        ) : (
          <p className="hero-figure tabular-nums">
            <AnimatedNumber value={s.spent} duration={0.8} format={rupees} />
          </p>
        )}
        {pct != null && (
          <span className="delta-pill">
            {pct > 0 ? "+" : ""}
            {pct}% vs this point last month
          </span>
        )}
      </div>

      <Sparkline values={s.daily} />
      <p className="mt-1 text-xs text-muted-foreground">
        Daily spending, last 30 days
      </p>

      <dl className="hero-inline-stats">
        <div>
          <dt>Spent</dt>
          <dd>{rupees(s.spent)}</dd>
        </div>
        <div>
          <dt>Earned</dt>
          <dd className="text-emerald">+{rupees(s.earned)}</dd>
        </div>
        <div>
          <dt>Entries</dt>
          <dd>{s.count}</dd>
        </div>
      </dl>
    </section>
  );
}
