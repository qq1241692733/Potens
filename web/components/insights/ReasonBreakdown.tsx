"use client";

/**
 * ReasonBreakdown — the "why" behind a rejection rate.
 *
 * A bar list rather than a pie: the counts are small and the labels are long,
 * and a bar makes 3 vs 1 easier to read than two arcs. Clicking a bucket
 * opens the review page filtered to rejected points, so attribution leads
 * straight to the evidence.
 */
import Link from "next/link";
import { useTranslation } from "react-i18next";

import { cn } from "@/shared/ui";
import type { ReasonBucket } from "@/lib/testcase-types";

export function ReasonBreakdown({
  title,
  hint,
  buckets,
  batchId,
  filterKey,
  emptyText,
}: {
  title: string;
  hint?: string;
  buckets: ReasonBucket[];
  batchId: string;
  /** ``review_kind`` buckets link to rejected points; others have no filter. */
  filterKey?: "rejected";
  emptyText: string;
}) {
  const { t } = useTranslation();
  const total = buckets.reduce((sum, b) => sum + b.count, 0);
  const max = Math.max(1, ...buckets.map((b) => b.count));

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-xs font-medium text-foreground">{title}</h3>
        {hint && <span className="text-[10px] text-muted-foreground">{hint}</span>}
      </div>
      {buckets.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted-foreground">{emptyText}</p>
      ) : (
        <ul className="space-y-1.5">
          {buckets.map((bucket) => {
            const key = bucket.kind ?? bucket.status ?? bucket.label;
            const href =
              filterKey === "rejected"
                ? `/test-points?batch=${encodeURIComponent(batchId)}&review_status=rejected`
                : "";
            const row = (
              <>
                <span className="w-28 shrink-0 truncate text-[11px] text-muted-foreground">
                  {bucket.label}
                </span>
                <span className="relative h-2.5 flex-1 overflow-hidden rounded-full bg-muted">
                  <span
                    className={cn(
                      "absolute inset-y-0 left-0 rounded-full",
                      bucket.kind === "false_positive" ? "bg-destructive" : "bg-primary/60",
                    )}
                    style={{ width: `${(bucket.count / max) * 100}%` }}
                  />
                </span>
                <span className="w-12 shrink-0 text-right text-[11px] tabular-nums text-foreground">
                  {bucket.count}
                  {total > 0 && (
                    <span className="ml-1 text-muted-foreground">
                      {Math.round((bucket.count / total) * 100)}%
                    </span>
                  )}
                </span>
              </>
            );
            return (
              <li key={key}>
                {href ? (
                  <Link href={href} className="flex items-center gap-2 rounded-lg px-1 py-1 hover:bg-muted">
                    {row}
                  </Link>
                ) : (
                  <div className="flex items-center gap-2 px-1 py-1">{row}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {filterKey === "rejected" && buckets.length > 0 && (
        <Link
          href={`/test-points?batch=${encodeURIComponent(batchId)}&review_status=rejected`}
          className="mt-2 inline-block text-[11px] text-primary hover:underline"
        >
          {t("quality.reasons.viewRejected", { defaultValue: "查看被拒绝的测试点 →" })}
        </Link>
      )}
    </div>
  );
}
