"use client";

/**
 * QualityStrip — one row on the dashboard: how good was the last batch.
 *
 * Deliberately a strip, not a fifth KPI card: the four KPI cards answer "how
 * much do I have", this answers "can I trust it", and mixing the two makes
 * both harder to scan. It reads the same ``/quality`` payload as `/insights`,
 * so the two can never disagree.
 *
 * Layout note (3.4): a single full-width row of three numbers read as
 * undersized next to the KPI grid above it — the eye counted it as a caption,
 * not a section. So the strip is now a two-column card: the numbers keep the
 * left, and a small figure on the right gives the block mass and a second
 * reading of the same data. The figure is a trend sparkline once there are
 * two or more batches, and a composition ring while there is only one (a
 * one-point "trend" would be a dot, which reads as a rendering bug).
 */
import Link from "next/link";
import { useMemo } from "react";
import { ArrowRight, ShieldQuestion } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Skeleton, cn } from "@/shared/ui";
import type { QualityMetrics, QualityTrendPoint } from "@/lib/testcase-types";

function pct(rate: number | undefined): string {
  return typeof rate === "number" ? `${(rate * 100).toFixed(1)}%` : "—";
}

/** Last ≤8 batches, in chronological order — the same window `/insights` uses. */
function recentTrend(trend: QualityTrendPoint[] | undefined): QualityTrendPoint[] {
  if (!trend || trend.length < 2) return [];
  return trend.slice(-8);
}

/**
 * Two series over the recent batches. Only adoption and detection are drawn:
 * three lines inside a 160px box turn into noise, and the false-positive rate
 * is already the loudest number on the left.
 */
function TrendSpark({ points }: { points: QualityTrendPoint[] }) {
  const { t } = useTranslation();
  const w = 160;
  const h = 54;
  const pad = 5;
  const innerW = w - pad * 2;
  const innerH = h - pad * 2;

  const x = (i: number) => pad + (i / Math.max(1, points.length - 1)) * innerW;
  const y = (v: number) => pad + (1 - Math.max(0, Math.min(1, v))) * innerH;

  const line = (pick: (p: QualityTrendPoint) => number) =>
    points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(pick(p)).toFixed(1)}`).join(" ");

  const last = points.length - 1;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-[54px] w-[160px]" role="img">
      <line x1={pad} y1={y(1)} x2={w - pad} y2={y(1)} stroke="var(--border)" strokeDasharray="2 3" />
      <line x1={pad} y1={y(0)} x2={w - pad} y2={y(0)} stroke="var(--border)" />
      <path d={line((p) => p.adoption)} fill="none" stroke="var(--primary)" strokeWidth={1.6} strokeLinejoin="round" />
      <path d={line((p) => p.detection)} fill="none" stroke="var(--success)" strokeWidth={1.6} strokeLinejoin="round" />
      <circle cx={x(last)} cy={y(points[last].adoption)} r={2.4} fill="var(--primary)" />
      <circle cx={x(last)} cy={y(points[last].detection)} r={2.4} fill="var(--success)" />
      <title>
        {t("quality.strip.trendTitle", {
          defaultValue: "最近 {{count}} 个批次的采纳率与检出率",
          count: points.length,
        })}
      </title>
    </svg>
  );
}

/** Composition ring for the single-batch case: what the points turned into. */
function CompositionRing({
  approved,
  falsePositive,
  pending,
  total,
}: {
  approved: number;
  falsePositive: number;
  pending: number;
  total: number;
}) {
  const { t } = useTranslation();
  const r = 21;
  const C = 2 * Math.PI * r;
  const other = Math.max(0, total - approved - falsePositive - pending);

  const parts = [
    { key: "approved", value: approved, color: "var(--primary)", label: t("quality.strip.approved", { defaultValue: "通过" }) },
    {
      key: "fp",
      value: falsePositive,
      color: "var(--destructive)",
      label: t("quality.strip.falsePositive", { defaultValue: "误报" }),
    },
    {
      key: "other",
      value: other,
      color: "var(--muted-foreground)",
      label: t("quality.strip.other", { defaultValue: "其它拒绝" }),
    },
    { key: "pending", value: pending, color: "var(--border)", label: t("quality.strip.pendingShort", { defaultValue: "待审" }) },
  ].filter((p) => p.value > 0);

  let acc = 0;
  const arcs = parts.map((p) => {
    const len = total > 0 ? (p.value / total) * C : 0;
    const arc = { ...p, len, offset: acc };
    acc += len;
    return arc;
  });

  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 56 56" className="h-14 w-14 shrink-0" role="img">
        <circle cx={28} cy={28} r={r} fill="none" stroke="var(--muted)" strokeWidth={6} />
        {arcs.map((arc) => (
          <circle
            key={arc.key}
            cx={28}
            cy={28}
            r={r}
            fill="none"
            stroke={arc.color}
            strokeWidth={6}
            strokeDasharray={`${arc.len} ${C - Math.min(C, arc.len)}`}
            strokeDashoffset={-arc.offset}
            transform="rotate(-90 28 28)"
          />
        ))}
        <text
          x={28}
          y={29}
          textAnchor="middle"
          dominantBaseline="middle"
          className="fill-[var(--foreground)] text-[11px] font-semibold tabular-nums"
        >
          {total}
        </text>
      </svg>
      <ul className="space-y-0.5">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
            <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: p.color }} />
            <span className="tabular-nums">{p.value}</span>
            <span>{p.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function QualityStrip({
  quality,
  loading,
}: {
  quality: QualityMetrics | null;
  loading: boolean;
}) {
  const { t } = useTranslation();
  const points = quality?.points ?? null;
  const batchId = quality?.batch_id ?? "";
  const trend = useMemo(() => recentTrend(quality?.trend), [quality?.trend]);
  if (!loading && !points) return null;

  const cells = [
    {
      key: "adoption",
      label: t("quality.kpi.adoption", { defaultValue: "采纳率" }),
      value: points?.adoption,
      num: points?.approved,
      tone: "text-foreground",
    },
    {
      key: "detection",
      label: t("quality.kpi.detection", { defaultValue: "检出率" }),
      value: points?.detection,
      num: points?.verified,
      tone: "text-[var(--success)]",
    },
    {
      key: "fp",
      label: t("quality.kpi.falsePositive", { defaultValue: "误报率" }),
      value: points?.false_positive_rate,
      num: points?.false_positive,
      tone: (points?.false_positive_rate ?? 0) > 0 ? "text-destructive" : "text-muted-foreground",
    },
  ];

  return (
    <section className="grid gap-4 rounded-2xl border border-border bg-card p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-6">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <ShieldQuestion className="h-4 w-4" aria-hidden />
          </span>
          <h2 className="text-sm font-medium text-foreground">
            {t("quality.strip.title", { defaultValue: "最近批次质量" })}
          </h2>
          <span className="min-w-0 max-w-[22rem] truncate text-[11px] text-muted-foreground">
            {quality?.batch?.objective ||
              t("quality.strip.noBatch", { defaultValue: "还没有分析批次" })}
          </span>
          {(points?.pending ?? 0) > 0 && (
            <span className="shrink-0 rounded-full bg-[var(--warning-surface)] px-2 py-0.5 text-[10px] text-[var(--warning-foreground)]">
              {t("quality.strip.pending", {
                defaultValue: "{{count}} 条待审，三率为暂定值",
                count: points?.pending ?? 0,
              })}
            </span>
          )}
        </div>

        <dl className="mt-3 grid gap-2 sm:grid-cols-3 sm:gap-2.5">
          {cells.map((cell) => (
            <div
              key={cell.key}
              className="min-w-0 rounded-xl border border-border bg-muted/25 px-3 py-2"
            >
              <dt className="text-[10.5px] text-muted-foreground">{cell.label}</dt>
              <dd className="mt-0.5 flex items-baseline gap-1.5">
                {loading ? (
                  <Skeleton className="h-6 w-14" />
                ) : (
                  <>
                    <span className={cn("text-[20px] font-semibold leading-7 tabular-nums", cell.tone)}>
                      {pct(cell.value)}
                    </span>
                    {typeof cell.num === "number" && points?.total ? (
                      <span className="text-[10px] tabular-nums text-muted-foreground">
                        {cell.num}/{points.total}
                      </span>
                    ) : null}
                  </>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="flex items-end justify-between gap-3 border-t border-border pt-3 sm:block sm:border-0 sm:pt-0">
        <div>
          <p className="mb-1.5 text-[10px] text-muted-foreground">
            {trend.length
              ? t("quality.strip.trendLabel", { defaultValue: "近 {{count}} 批次趋势", count: trend.length })
              : t("quality.strip.compositionLabel", { defaultValue: "本批次构成" })}
          </p>
          {loading ? (
            <Skeleton className="h-14 w-40" />
          ) : trend.length ? (
            <TrendSpark points={trend} />
          ) : (
            <CompositionRing
              approved={points?.approved ?? 0}
              falsePositive={points?.false_positive ?? 0}
              pending={points?.pending ?? 0}
              total={points?.total ?? 0}
            />
          )}
        </div>
        <Link
          href={batchId ? `/insights?batch=${encodeURIComponent(batchId)}` : "/insights"}
          className="flex shrink-0 items-center gap-1 text-[11.5px] text-primary hover:underline sm:mt-2"
        >
          {t("quality.strip.viewAll", { defaultValue: "查看完整报告" })}
          <ArrowRight className="h-3 w-3" aria-hidden />
        </Link>
      </div>
    </section>
  );
}
