"use client";

/**
 * QualityTrendChart — three rates across the recent batches, as inline SVG.
 *
 * Why not chart.js: the series are tiny (≤ 12 points), the chart must render
 * inside a server-rendered page without a canvas lifecycle, and the legend
 * semantics matter more than interactivity. Batch order (not calendar days)
 * is the x axis: one batch = one requirement = one experiment.
 */
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import type { QualityTrendPoint } from "@/lib/testcase-types";

const W = 560;
const H = 150;
const PAD_L = 30;
const PAD_R = 8;
const PAD_T = 10;
const PAD_B = 20;

const SERIES = [
  { key: "adoption" as const, labelKey: "quality.kpi.adoption", fallback: "采纳率", color: "var(--primary)" },
  { key: "detection" as const, labelKey: "quality.kpi.detection", fallback: "检出率", color: "var(--success)" },
  {
    key: "false_positive_rate" as const,
    labelKey: "quality.kpi.falsePositive",
    fallback: "误报率",
    color: "var(--destructive)",
  },
];

export function QualityTrendChart({ points }: { points: QualityTrendPoint[] }) {
  const { t } = useTranslation();
  const geometry = useMemo(() => {
    const innerW = W - PAD_L - PAD_R;
    const innerH = H - PAD_T - PAD_B;
    const x = (i: number) =>
      points.length <= 1 ? PAD_L + innerW / 2 : PAD_L + (i / (points.length - 1)) * innerW;
    const y = (v: number) => PAD_T + (1 - Math.max(0, Math.min(1, v))) * innerH;
    return { x, y, innerW, innerH };
  }, [points.length]);

  if (points.length === 0) {
    return (
      <p className="py-10 text-center text-xs text-muted-foreground">
        {t("quality.empty.noTrend", {
          defaultValue: "还没有历史批次；再跑一次需求分析就能看到趋势。",
        })}
      </p>
    );
  }

  return (
    <div>
      <ul className="mb-2 flex flex-wrap items-center gap-3">
        {SERIES.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span aria-hidden className="h-1.5 w-3 rounded-full" style={{ background: s.color }} />
            {t(s.labelKey, { defaultValue: s.fallback })}
          </li>
        ))}
        <li className="ml-auto text-[10px] text-muted-foreground">
          {t("quality.trend.xAxis", { defaultValue: "按批次（旧 → 新）" })}
        </li>
      </ul>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-[150px] w-full"
        role="img"
        aria-label={t("quality.trend.aria", { defaultValue: "采纳率、检出率与误报率的批次趋势" })}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((v) => (
          <g key={v}>
            <line
              x1={PAD_L}
              x2={W - PAD_R}
              y1={geometry.y(v)}
              y2={geometry.y(v)}
              stroke="var(--border)"
              strokeDasharray={v === 0 ? undefined : "2 3"}
              strokeWidth={1}
            />
            <text
              x={PAD_L - 5}
              y={geometry.y(v) + 3}
              textAnchor="end"
              className="fill-[var(--muted-foreground)] text-[9px]"
            >
              {Math.round(v * 100)}%
            </text>
          </g>
        ))}
        {SERIES.map((s) => {
          const path = points
            .map((p, i) => `${i === 0 ? "M" : "L"}${geometry.x(i)},${geometry.y(p[s.key])}`)
            .join(" ");
          return (
            <g key={s.key}>
              <path d={path} fill="none" stroke={s.color} strokeWidth={1.8} strokeLinejoin="round" />
              {points.map((p, i) => (
                <circle key={p.batch_id} cx={geometry.x(i)} cy={geometry.y(p[s.key])} r={2.4} fill={s.color}>
                  <title>{`${p.objective || p.batch_id} · ${t(s.labelKey, {
                    defaultValue: s.fallback,
                  })} ${(p[s.key] * 100).toFixed(1)}% (n=${p.total})`}</title>
                </circle>
              ))}
            </g>
          );
        })}
        {points.length > 1 ? (
          <>
            <text x={PAD_L} y={H - 5} className="fill-[var(--muted-foreground)] text-[9px]">
              {points[0].objective?.slice(0, 18) || points[0].batch_id.slice(-8)}
            </text>
            <text
              x={W - PAD_R}
              y={H - 5}
              textAnchor="end"
              className="fill-[var(--muted-foreground)] text-[9px]"
            >
              {points[points.length - 1].objective?.slice(0, 18) ||
                points[points.length - 1].batch_id.slice(-8)}
            </text>
          </>
        ) : (
          <text
            x={(PAD_L + W - PAD_R) / 2}
            y={H - 5}
            textAnchor="middle"
            className="fill-[var(--muted-foreground)] text-[9px]"
          >
            {points[0].objective?.slice(0, 24) || points[0].batch_id.slice(-8)}
          </text>
        )}
      </svg>
    </div>
  );
}
