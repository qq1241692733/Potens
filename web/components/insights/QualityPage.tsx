"use client";

/**
 * `/insights` — the quality-metrics workspace.
 *
 * The dashboard answers "what should I do today"; this page answers "is the
 * extraction actually good, and where is it not". Four KPI cards share one
 * denominator (valid points in the batch), the trend is per batch rather than
 * per day (one batch = one requirement = one experiment), and every number is
 * clickable through to the rows behind it.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowRight,
  Download,
  FileBarChart,
  Loader2,
  RefreshCw,
  ScanSearch,
  ShieldQuestion,
  ThumbsUp,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Button, InlineAlert, Select, Skeleton, cn } from "@/shared/ui";
import { ErrorNotice } from "@/components/common/ErrorNotice";
import {
  getQuality,
  getQualityReport,
  listAnalysisBatches,
  listQualityReports,
  regenerateQualityReport,
} from "@/lib/testcase-api";
import type { CaseQuality, QualityReport } from "@/lib/testcase-types";
import { ScenarioQualityTable } from "./ScenarioQualityTable";
import { ReasonBreakdown } from "./ReasonBreakdown";
import { QualityTrendChart } from "./QualityTrendChart";
import { ReportView } from "./ReportView";

const REFRESH_MS = 30_000;

function pct(rate: number | undefined): string {
  return typeof rate === "number" ? `${(rate * 100).toFixed(1)}%` : "—";
}

function fmtDate(ts: number): string {
  return new Date(ts * 1000).toLocaleString(undefined, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function QualityPage() {
  const { t } = useTranslation();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const [batchId, setBatchId] = useState<string>(searchParams.get("batch") ?? "");
  const [scope, setScope] = useState<"points" | "cases">("points");
  const [openReport, setOpenReport] = useState<QualityReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");

  const batchesQuery = useQuery({
    queryKey: ["testcase", "analysis-batches", 30],
    queryFn: () => listAnalysisBatches(30),
    refetchInterval: REFRESH_MS,
  });

  // First load: fall back to the newest batch that actually has points.
  useEffect(() => {
    if (batchId || !batchesQuery.data?.length) return;
    const preferred =
      batchesQuery.data.find((b) => b.status === "points_ready") ?? batchesQuery.data[0];
    setBatchId(preferred.id);
  }, [batchId, batchesQuery.data]);

  const qualityQuery = useQuery({
    queryKey: ["testcase", "quality", batchId],
    queryFn: () => getQuality({ batch_id: batchId || undefined, trend_limit: 12 }),
    refetchInterval: REFRESH_MS,
    enabled: Boolean(batchId) || batchesQuery.isSuccess,
  });

  const reportsQuery = useQuery({
    queryKey: ["testcase", "reports", batchId],
    queryFn: () => listQualityReports(batchId, 10),
    enabled: Boolean(batchId),
    refetchInterval: REFRESH_MS,
  });

  const quality = qualityQuery.data ?? null;
  const batches = batchesQuery.data ?? [];
  const loading = batchesQuery.isPending || qualityQuery.isPending;
  const error = batchesQuery.error ?? qualityQuery.error ?? null;

  const currentBatch = useMemo(
    () => batches.find((b) => b.id === batchId) ?? null,
    [batches, batchId],
  );

  // Delta against the previous batch in the trend (pt, not %).
  const deltas = useMemo(() => {
    const trend = quality?.trend ?? [];
    if (trend.length < 2) return null;
    const prev = trend[trend.length - 2];
    const cur = trend[trend.length - 1];
    return {
      adoption: (cur.adoption - prev.adoption) * 100,
      detection: (cur.detection - prev.detection) * 100,
      false_positive_rate: (cur.false_positive_rate - prev.false_positive_rate) * 100,
    };
  }, [quality?.trend]);

  const regenerate = useCallback(async () => {
    if (!batchId) return;
    setBusy(true);
    setActionError("");
    try {
      const report = await regenerateQualityReport(batchId);
      setOpenReport(report);
      await queryClient.invalidateQueries({ queryKey: ["testcase", "reports", batchId] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }, [batchId, queryClient]);

  const openReportById = useCallback(async (id: string) => {
    setActionError("");
    try {
      setOpenReport(await getQualityReport(id));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const points = quality?.points ?? null;
  const cases = quality?.cases ?? null;
  const hasBatch = Boolean(quality?.batch_id);

  return (
    <div className="mx-auto flex h-full w-full max-w-7xl flex-col gap-5 overflow-y-auto p-4 lg:p-6">
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold text-foreground">
            {t("quality.title", { defaultValue: "质量度量" })}
          </h1>
          <p className="text-xs text-muted-foreground">
            {t("quality.subtitle", {
              defaultValue:
                "AI 生成的测试点到底准不准：采纳率、检出率、误报率，以及每一条误报的原因。",
            })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void regenerate()}
            disabled={!batchId || busy}
            icon={
              busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileBarChart className="h-4 w-4" />
              )
            }
          >
            {t("quality.generateReport", { defaultValue: "生成质量报告" })}
          </Button>
          <Link href="/test-points">
            <Button size="sm" icon={<ArrowRight className="h-4 w-4" />}>
              {t("quality.gotoReview", { defaultValue: "去评审" })}
            </Button>
          </Link>
        </div>
      </header>

      {error && (
        <ErrorNotice
          error={error}
          onRetry={() => {
            void batchesQuery.refetch();
            void qualityQuery.refetch();
          }}
        />
      )}
      {actionError && <InlineAlert tone="danger">{actionError}</InlineAlert>}

      {/* Filter bar */}
      <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card px-3 py-2.5">
        <Select
          aria-label={t("quality.filter.batch", { defaultValue: "批次" })}
          className="min-w-[18rem] max-w-[24rem]"
          value={batchId || "__none__"}
          onChange={(v) => setBatchId(v === "__none__" ? "" : v)}
          options={
            batches.length
              ? batches.map((b) => ({
                  value: b.id,
                  label: `${b.objective || b.id} · ${fmtDate(b.created_at)}`,
                }))
              : [{ value: "__none__", label: t("quality.filter.noBatch", { defaultValue: "暂无批次" }) }]
          }
        />
        <div className="flex overflow-hidden rounded-xl border border-border">
          {(["points", "cases"] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setScope(value)}
              className={cn(
                "px-3 py-1.5 text-xs transition-colors",
                scope === value
                  ? "bg-primary text-primary-foreground"
                  : "bg-card text-muted-foreground hover:bg-muted",
              )}
            >
              {value === "points"
                ? t("quality.scope.points", { defaultValue: "测试点" })
                : t("quality.scope.cases", { defaultValue: "生成用例" })}
            </button>
          ))}
        </div>
        <span className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <RefreshCw className="h-3 w-3" aria-hidden />
          {t("quality.autoRefresh", { defaultValue: "每 30 秒自动刷新" })}
        </span>
      </section>

      {!hasBatch && !loading ? (
        <section className="rounded-2xl border border-dashed border-border bg-card p-10 text-center">
          <p className="text-sm font-medium text-foreground">
            {t("quality.empty.title", { defaultValue: "还没有可度量的批次" })}
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">
            {t("quality.empty.desc", {
              defaultValue:
                "先在「用例设计」里用需求生成一批测试点，评审之后这里会自动出现采纳率、检出率与误报率。",
            })}
          </p>
          <Link href="/test-design" className="mt-3 inline-block">
            <Button size="sm">{t("quality.empty.cta", { defaultValue: "去生成测试点" })}</Button>
          </Link>
        </section>
      ) : (
        <>
          {/* KPI row */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiCard
              icon={<ThumbsUp className="h-4 w-4" aria-hidden />}
              label={t("quality.kpi.adoption", { defaultValue: "采纳率" })}
              rate={points?.adoption}
              numerator={points?.approved}
              denominator={points?.total}
              delta={deltas?.adoption}
              loading={loading}
              tone="primary"
              lowSample={points?.low_sample}
            />
            <KpiCard
              icon={<ScanSearch className="h-4 w-4" aria-hidden />}
              label={t("quality.kpi.detection", { defaultValue: "检出率" })}
              rate={points?.detection}
              numerator={points?.verified}
              denominator={points?.total}
              delta={deltas?.detection}
              loading={loading}
              tone="success"
              lowSample={points?.low_sample}
              hint={t("quality.kpi.detectionHint", {
                defaultValue: "引用可在需求原文逐字定位",
              })}
            />
            <KpiCard
              icon={<ShieldQuestion className="h-4 w-4" aria-hidden />}
              label={t("quality.kpi.falsePositive", { defaultValue: "误报率" })}
              rate={points?.false_positive_rate}
              numerator={points?.false_positive}
              denominator={points?.total}
              delta={deltas?.false_positive_rate}
              deltaGoodWhenDown
              loading={loading}
              tone="danger"
              lowSample={points?.low_sample}
              href={
                batchId
                  ? `/test-points?batch=${encodeURIComponent(batchId)}&review_status=rejected`
                  : undefined
              }
              hrefLabel={t("quality.kpi.fpDrill", { defaultValue: "去归因" })}
            />
            <KpiCard
              icon={<FileBarChart className="h-4 w-4" aria-hidden />}
              label={t("quality.kpi.pending", { defaultValue: "待审率" })}
              rate={points?.pending_rate}
              numerator={points?.pending}
              denominator={points?.total}
              loading={loading}
              tone="neutral"
              hint={
                (points?.pending ?? 0) > 0
                  ? t("quality.kpi.pendingHint", { defaultValue: "评审未完成，三率为暂定值" })
                  : t("quality.kpi.converged", { defaultValue: "三率已收敛" })
              }
            />
          </div>

          {scope === "cases" ? (
            <CaseScopeBatch cases={cases} loading={loading} />
          ) : (
            <>
              <div className="grid gap-4 lg:grid-cols-3">
                <section className="rounded-2xl border border-border bg-card p-4 lg:col-span-2">
                  <h2 className="mb-1 text-sm font-medium text-foreground">
                    {t("quality.trend.title", { defaultValue: "三率趋势" })}
                  </h2>
                  <QualityTrendChart points={quality?.trend ?? []} />
                </section>
                <section className="space-y-4 rounded-2xl border border-border bg-card p-4">
                  <ReasonBreakdown
                    title={t("quality.reasons.title", { defaultValue: "拒绝原因分布" })}
                    hint={t("quality.reasons.hint", { defaultValue: "拒绝 ≠ 误报" })}
                    buckets={quality?.reasons ?? []}
                    batchId={batchId}
                    filterKey="rejected"
                    emptyText={t("quality.reasons.empty", {
                      defaultValue: "本批次还没有拒绝的测试点。",
                    })}
                  />
                  <div className="border-t border-border pt-3">
                    <ReasonBreakdown
                      title={t("quality.quoteGaps.title", { defaultValue: "无引用的采用点" })}
                      hint={t("quality.quoteGaps.hint", { defaultValue: "影响检出率" })}
                      buckets={quality?.quote_gaps ?? []}
                      batchId={batchId}
                      emptyText={t("quality.quoteGaps.empty", {
                        defaultValue: "采用的点都能在原文定位。",
                      })}
                    />
                  </div>
                </section>
              </div>

              <section className="rounded-2xl border border-border bg-card p-4">
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <h2 className="text-sm font-medium text-foreground">
                    {t("quality.table.title", { defaultValue: "按场景拆解" })}
                  </h2>
                  <span className="text-[11px] text-muted-foreground">
                    {t("quality.table.hint", {
                      defaultValue: "点击场景名直达该场景的测试点列表",
                    })}
                  </span>
                </div>
                <ScenarioQualityTable
                  batchId={batchId}
                  scenarios={quality?.scenarios ?? []}
                />
              </section>
            </>
          )}

          {/* Reports */}
          <section className="rounded-2xl border border-border bg-card p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium text-foreground">
                {t("quality.reports.title", { defaultValue: "质量报告" })}
              </h2>
              <span className="text-[11px] text-muted-foreground">
                {t("quality.reports.storage", {
                  defaultValue: "Markdown 资产：data/user/testcase/reports/",
                })}
              </span>
            </div>
            {(reportsQuery.data ?? []).length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">
                {t("quality.reports.empty", {
                  defaultValue:
                    "本批次还没有报告。评审完成或点击右上角「生成质量报告」即会归档一份。",
                })}
              </p>
            ) : (
              <ul className="divide-y divide-border/60">
                {(reportsQuery.data ?? []).map((row) => (
                  <li key={row.id}>
                    <button
                      type="button"
                      onClick={() => void openReportById(row.id)}
                      className="flex w-full flex-wrap items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-muted"
                    >
                      <FileBarChart className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                      <span className="min-w-0 flex-1 truncate text-xs text-foreground">
                        {row.title}
                      </span>
                      <span className="text-[11px] tabular-nums text-muted-foreground">
                        {t("quality.kpi.adoption", { defaultValue: "采纳率" })}{" "}
                        {pct(row.summary.adoption)} ·{" "}
                        {t("quality.kpi.falsePositive", { defaultValue: "误报率" })}{" "}
                        {pct(row.summary.false_positive_rate)}
                      </span>
                      <span className="w-24 shrink-0 text-right text-[11px] text-muted-foreground">
                        {fmtDate(row.created_at)}
                      </span>
                      <Download className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {currentBatch && (
            <p className="pb-2 text-center text-[11px] text-muted-foreground">
              {t("quality.footer.caliber", {
                defaultValue:
                  "口径：N = 本批次有效测试点数（排除失效点）；误报是拒绝的子集；检出率与采纳率正交。",
              })}
            </p>
          )}
        </>
      )}

      {openReport && (
        <ReportView
          report={openReport}
          onClose={() => setOpenReport(null)}
          onRegenerated={(next) => {
            setOpenReport(next);
            void queryClient.invalidateQueries({ queryKey: ["testcase", "reports", batchId] });
            void queryClient.invalidateQueries({ queryKey: ["testcase", "quality", batchId] });
          }}
        />
      )}
    </div>
  );
}

function KpiCard({
  icon,
  label,
  rate,
  numerator,
  denominator,
  delta,
  deltaGoodWhenDown,
  loading,
  tone,
  lowSample,
  hint,
  href,
  hrefLabel,
}: {
  icon: React.ReactNode;
  label: string;
  rate?: number;
  numerator?: number;
  denominator?: number;
  delta?: number;
  deltaGoodWhenDown?: boolean;
  loading: boolean;
  tone: "primary" | "success" | "danger" | "neutral";
  lowSample?: boolean;
  hint?: string;
  href?: string;
  hrefLabel?: string;
}) {
  const { t } = useTranslation();
  const toneClass =
    tone === "danger"
      ? "bg-destructive/10 text-destructive"
      : tone === "success"
        ? "bg-[var(--success-surface)] text-[var(--success)]"
        : tone === "neutral"
          ? "bg-muted text-muted-foreground"
          : "bg-primary/10 text-primary";

  const deltaGood = typeof delta === "number" && (deltaGoodWhenDown ? delta <= 0 : delta >= 0);

  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className={cn("flex h-6 w-6 items-center justify-center rounded-lg", toneClass)}>
          {icon}
        </span>
        <span className="truncate">{label}</span>
        {lowSample && (
          <span
            className="ml-auto shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground"
            title={t("quality.kpi.smallSampleHint", {
              defaultValue: "样本量 N<10，比例仅作方向参考",
            })}
          >
            {t("quality.kpi.smallSample", { defaultValue: "样本偏少" })}
          </span>
        )}
      </div>
      <div className="mt-2 text-2xl font-semibold tabular-nums text-foreground">
        {loading ? <Skeleton className="h-7 w-16" /> : pct(rate)}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
        {typeof numerator === "number" && typeof denominator === "number" && (
          <span className="tabular-nums">
            {numerator}/{denominator}
          </span>
        )}
        {typeof delta === "number" && (
          <span
            className={cn(
              "tabular-nums",
              Math.abs(delta) < 0.05
                ? "text-muted-foreground"
                : deltaGood
                  ? "text-[var(--success)]"
                  : "text-destructive",
            )}
          >
            {delta >= 0 ? "+" : ""}
            {delta.toFixed(1)}pt
          </span>
        )}
        {href && hrefLabel && (
          <Link href={href} className="text-primary hover:underline">
            {hrefLabel}
          </Link>
        )}
        {hint && !href && <span className="truncate">{hint}</span>}
      </div>
    </section>
  );
}

function CaseScopeBatch({
  cases,
  loading,
}: {
  cases: CaseQuality | null;
  loading: boolean;
}) {
  const { t } = useTranslation();
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium text-foreground">
          {t("quality.cases.title", { defaultValue: "生成用例的质量" })}
        </h2>
        <Link href="/cases" className="text-[11px] text-primary hover:underline">
          {t("quality.cases.openLibrary", { defaultValue: "打开用例库 →" })}
        </Link>
      </div>
      {loading ? (
        <Skeleton className="h-24 w-full" />
      ) : !cases || cases.total === 0 ? (
        <p className="py-6 text-center text-xs text-muted-foreground">
          {t("quality.cases.empty", {
            defaultValue: "该批次还没有生成用例；评审通过后在「用例设计」里生成。",
          })}
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MiniStat label={t("quality.cases.total", { defaultValue: "用例总数" })} value={String(cases.total)} />
          <MiniStat
            label={t("quality.cases.adoption", { defaultValue: "用例采纳率" })}
            value={pct(cases.adoption)}
            sub={`${cases.adopted}/${cases.total}`}
          />
          <MiniStat
            label={t("quality.cases.traced", { defaultValue: "可追溯率" })}
            value={pct(cases.detection)}
            sub={`${cases.traced}/${cases.total}`}
          />
          <MiniStat
            label={t("quality.cases.fp", { defaultValue: "用例误报率" })}
            value={pct(cases.false_positive_rate)}
            sub={`${cases.pending} ${t("quality.kpi.pendingUnit", { defaultValue: "条待定" })}`}
          />
        </div>
      )}
    </section>
  );
}

function MiniStat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-border/70 p-3">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">{value}</p>
      {sub && <p className="text-[10px] tabular-nums text-muted-foreground">{sub}</p>}
    </div>
  );
}
