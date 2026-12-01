"use client";

/**
 * Scenario quality table — where the rate stops being one number.
 *
 * Rows deep-link into the review page pre-filtered to that scenario, so the
 * path from "this scenario's false-positive rate is 20%" to "these are the
 * three points behind it" is one click, not a manual search. The cross-cutting
 * bucket (``scenario_id: null``) is rendered last and links to
 * ``?scenario=none``.
 */
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/shared/ui";
import type { ScenarioQuality } from "@/lib/testcase-types";

function pct(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

/** Colour is semantic, not "higher is better": only FP is a failure rate. */
function rateTone(kind: "adoption" | "detection" | "fp", rate: number): string {
  if (kind === "fp") {
    if (rate === 0) return "text-muted-foreground";
    return rate >= 0.2 ? "text-destructive" : "text-[var(--warning-foreground)]";
  }
  if (rate >= 0.8) return "text-[var(--success)]";
  if (rate >= 0.5) return "text-foreground";
  return "text-[var(--warning-foreground)]";
}

export function ScenarioQualityTable({
  batchId,
  scenarios,
}: {
  batchId: string;
  scenarios: ScenarioQuality[];
}) {
  const { t } = useTranslation();

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-b border-border text-left text-[11px] text-muted-foreground">
            <th className="py-2 pr-3 font-medium">
              {t("quality.table.scenario", { defaultValue: "场景" })}
            </th>
            <th className="px-2 py-2 text-right font-medium">
              {t("quality.table.points", { defaultValue: "点数" })}
            </th>
            <th className="px-2 py-2 text-right font-medium">
              {t("quality.kpi.adoption", { defaultValue: "采纳率" })}
            </th>
            <th className="px-2 py-2 text-right font-medium">
              {t("quality.kpi.detection", { defaultValue: "检出率" })}
            </th>
            <th className="px-2 py-2 text-right font-medium">
              {t("quality.kpi.falsePositive", { defaultValue: "误报率" })}
            </th>
            <th className="px-2 py-2 text-right font-medium">
              {t("quality.kpi.pending", { defaultValue: "待审" })}
            </th>
            <th className="w-6 py-2" />
          </tr>
        </thead>
        <tbody>
          {scenarios.length === 0 && (
            <tr>
              <td colSpan={7} className="py-6 text-center text-muted-foreground">
                {t("quality.empty.noPoints", {
                  defaultValue: "该批次还没有测试点，先去「用例设计」生成。",
                })}
              </td>
            </tr>
          )}
          {scenarios.map((row) => {
            const href = `/test-points?batch=${encodeURIComponent(batchId)}${
              row.scenario_id == null ? "&scenario=none" : `&scenario=${row.scenario_id}`
            }`;
            return (
              <tr
                key={row.scenario_id ?? "none"}
                className="group border-b border-border/50 last:border-0 hover:bg-muted/50"
              >
                <td className="max-w-[16rem] truncate py-2 pr-3">
                  <Link href={href} className="hover:text-primary hover:underline">
                    {row.name}
                  </Link>
                </td>
                <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">
                  {row.total}
                </td>
                <td
                  className={cn(
                    "px-2 py-2 text-right tabular-nums",
                    rateTone("adoption", row.adoption),
                  )}
                >
                  {pct(row.adoption)}
                </td>
                <td
                  className={cn(
                    "px-2 py-2 text-right tabular-nums",
                    rateTone("detection", row.detection),
                  )}
                >
                  {pct(row.detection)}
                </td>
                <td
                  className={cn(
                    "px-2 py-2 text-right tabular-nums",
                    rateTone("fp", row.false_positive_rate),
                  )}
                >
                  {pct(row.false_positive_rate)}
                </td>
                <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">
                  {row.pending}
                </td>
                <td className="py-2 pl-1">
                  <Link
                    href={href}
                    aria-label={t("quality.table.drill", { defaultValue: "查看该场景的测试点" })}
                    className="text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
