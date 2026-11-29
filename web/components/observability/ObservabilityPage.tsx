"use client";

/**
 * `/observability` — per-account LLM call traces.
 *
 * Answers "what did my account's calls cost and where did they go": the list is
 * already scoped by the backend to the signed-in account (admins can switch to
 * another account or look at all of them), so this component never filters by
 * user itself. Clicking a row opens the span tree with inputs and outputs.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ChevronRight,
  Coins,
  ExternalLink,
  Gauge,
  RefreshCw,
  Timer,
  UserRound,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";

import { Button, cn, Skeleton } from "@/shared/ui";
import {
  getHandoffUrl,
  getObservabilityStatus,
  getTrace,
  listObservabilityAccounts,
  listTraces,
  type ObservabilityStatus,
  type TraceDetail,
  type TraceRow,
  type TracesResponse,
} from "@/lib/observability-api";

const ALL_ACCOUNTS = "*";

function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return new Intl.NumberFormat("zh-CN").format(Math.round(value));
}

function formatLatency(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "—";
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${Math.round(ms)} ms`;
}

function formatTime(iso: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("zh-CN", { hour12: false });
}

function shortPreview(value: string, limit = 110): string {
  const text = (value || "").replace(/\s+/g, " ").trim();
  return text.length > limit ? `${text.slice(0, limit)}…` : text || "（无预览）";
}

function StateChip({ state, t }: { state: string; t: TFunction }) {
  const error = state === "ERROR";
  const running = state === "IN_PROGRESS";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
        error
          ? "bg-rose-500/10 text-rose-600 dark:text-rose-400"
          : running
            ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
            : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
      )}
    >
      {error
        ? t("observability.stateError", { defaultValue: "Failed" })
        : running
          ? t("observability.stateRunning", { defaultValue: "Running" })
          : t("observability.stateOk", { defaultValue: "OK" })}
    </span>
  );
}

function KpiCard({
  icon,
  label,
  value,
  hint,
  tone,
  loading = false,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
  tone?: "warning" | "danger";
  loading?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span
          className={cn(
            "flex h-7 w-7 items-center justify-center rounded-lg",
            tone === "danger"
              ? "bg-rose-500/10 text-rose-500"
              : tone === "warning"
                ? "bg-amber-500/10 text-amber-500"
                : "bg-primary/10 text-primary",
          )}
        >
          {icon}
        </span>
        {label}
      </div>
      {loading ? (
        <Skeleton className="mt-2 h-7 w-20" />
      ) : (
        <p className="mt-2 text-xl font-semibold tabular-nums text-foreground">{value}</p>
      )}
      {hint ? (
        <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>
      ) : loading ? (
        <p className="mt-1 text-[11px] text-muted-foreground">加载中…</p>
      ) : null}
    </div>
  );
}

function SeriesBars({ points }: { points: { date: string; calls: number; errors: number }[] }) {
  const peak = Math.max(1, ...points.map(point => point.calls));
  return (
    <div className="flex h-16 items-end gap-1.5">
      {points.map(point => (
        <div key={point.date} className="group relative flex flex-1 flex-col items-center gap-1">
          <div
            className={cn(
              "w-full rounded-t-sm",
              point.errors > 0 ? "bg-rose-500/60" : "bg-primary/60",
              "transition-colors group-hover:bg-primary",
            )}
            style={{ height: `${Math.max(3, (point.calls / peak) * 52)}px` }}
            title={`${point.date}: ${point.calls}`}
          />
          <span className="text-[9px] text-muted-foreground">{point.date.slice(5)}</span>
        </div>
      ))}
    </div>
  );
}

export default function ObservabilityPage() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<ObservabilityStatus | null>(null);
  const [data, setData] = useState<TracesResponse | null>(null);
  const [accounts, setAccounts] = useState<string[]>([]);
  const [days, setDays] = useState(7);
  const [owner, setOwner] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>("");
  const [detail, setDetail] = useState<TraceDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [openTraceId, setOpenTraceId] = useState<string>("");

  useEffect(() => {
    let cancelled = false;
    getObservabilityStatus()
      .then(next => {
        if (cancelled) return;
        setStatus(next);
        setOwner(next.can_view_all ? ALL_ACCOUNTS : "");
        if (next.can_view_all) {
          listObservabilityAccounts().then(names => {
            if (!cancelled) setAccounts(names);
          });
        }
      })
      .catch(reason => {
        if (!cancelled) setError(String(reason));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const next = await listTraces({ days, user: owner || undefined });
      setData(next);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setLoading(false);
    }
  }, [days, owner]);

  useEffect(() => {
    if (!status) return;
    if (!status.enabled) {
      setLoading(false);
      return;
    }
    void load();
  }, [status, load]);

  const summary = data?.summary;
  const openDetail = useCallback(async (traceId: string) => {
    if (openTraceId === traceId) {
      setOpenTraceId("");
      setDetail(null);
      return;
    }
    setOpenTraceId(traceId);
    setDetail(null);
    setDetailLoading(true);
    try {
      setDetail(await getTrace(traceId));
    } catch (reason) {
      setError(String(reason));
    } finally {
      setDetailLoading(false);
    }
  }, [openTraceId]);

  const openConsole = useCallback(async () => {
    try {
      const url = await getHandoffUrl();
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (reason) {
      setError(String(reason));
    }
  }, []);

  const ownerOptions = useMemo(() => {
    const base = [{ value: ALL_ACCOUNTS, label: t("observability.allAccounts", { defaultValue: "All accounts" }) }];
    return base.concat(accounts.map(name => ({ value: name, label: name })));
  }, [accounts, t]);

  return (
    <div className="mx-auto flex h-full w-full max-w-7xl flex-col gap-5 overflow-y-auto p-4 lg:p-6">
      <header className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold text-foreground">
            {t("observability.title", { defaultValue: "LLM call observability" })}
          </h1>
          <p className="text-xs text-muted-foreground">
            {t("observability.subtitle", {
              defaultValue:
                "Every model call is traced with the account that made it. You only see your own calls; admins can switch accounts.",
            })}
          </p>
        </div>
        {status?.enabled && (
          <div className="flex items-center gap-2">
            {status.can_view_all && (
              <select
                value={owner}
                onChange={event => setOwner(event.target.value)}
                className="h-8 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 text-xs text-foreground"
              >
                {ownerOptions.map(option => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            )}
            <select
              value={days}
              onChange={event => setDays(Number(event.target.value))}
              className="h-8 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 text-xs text-foreground"
            >
              <option value={1}>{t("observability.lastDay", { defaultValue: "Last 24 h" })}</option>
              <option value={7}>{t("observability.last7", { defaultValue: "Last 7 days" })}</option>
              <option value={30}>{t("observability.last30", { defaultValue: "Last 30 days" })}</option>
            </select>
            <Button size="sm" variant="secondary" onClick={() => void load()} icon={<RefreshCw className="h-3.5 w-3.5" />}>
              {t("observability.refresh", { defaultValue: "Refresh" })}
            </Button>
            {status.sso_available && (
              <Button size="sm" variant="secondary" onClick={() => void openConsole()} icon={<ExternalLink className="h-3.5 w-3.5" />}>
                {t("observability.openConsole", { defaultValue: "Full console" })}
              </Button>
            )}
          </div>
        )}
      </header>

      {error && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-700 dark:text-amber-300">
          {error}
        </div>
      )}

      {status && !status.enabled && (
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Activity className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                {t("observability.disabledTitle", { defaultValue: "Tracing is not enabled on this deployment" })}
              </h2>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">
                {t("observability.disabledBody", {
                  defaultValue:
                    "Start the MLflow stack (docker-compose.mlflow.yml) and enable the tracing hook in the backend. Once the first call runs, this page fills up automatically.",
                })}
              </p>
              <code className="mt-3 block rounded-lg bg-black/5 px-3 py-2 text-[11px] text-muted-foreground dark:bg-white/5">
                DEEPTUTOR_MLFLOW_ENABLED=true · DEEPTUTOR_MLFLOW_SERVER_URL=http://mlflow:5000
              </code>
            </div>
          </div>
        </section>
      )}

      {status?.enabled && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiCard
              icon={<Activity className="h-4 w-4" />}
              label={t("observability.kpiCalls", { defaultValue: "Calls" })}
              value={formatNumber(summary?.calls)}
              hint={data?.owner === ALL_ACCOUNTS ? t("observability.allAccounts", { defaultValue: "All accounts" }) : undefined}
              loading={loading && !data}
            />
            <KpiCard
              icon={<Coins className="h-4 w-4" />}
              label={t("observability.kpiTokens", { defaultValue: "Tokens" })}
              value={formatNumber(summary?.tokens_total)}
              hint={`in ${formatNumber(summary?.tokens_input)} · out ${formatNumber(summary?.tokens_output)}`}
              loading={loading && !data}
            />
            <KpiCard
              icon={<Timer className="h-4 w-4" />}
              label={t("observability.kpiLatency", { defaultValue: "Avg latency" })}
              value={formatLatency(summary?.latency_avg_ms)}
              hint={`P95 ${formatLatency(summary?.latency_p95_ms)}`}
              loading={loading && !data}
            />
            <KpiCard
              icon={summary && summary.errors > 0 ? <AlertTriangle className="h-4 w-4" /> : <Gauge className="h-4 w-4" />}
              label={t("observability.kpiErrors", { defaultValue: "Errors" })}
              value={formatNumber(summary?.errors)}
              hint={summary ? `${(summary.error_rate * 100).toFixed(1)}%` : undefined}
              tone={summary && summary.errors > 0 ? "danger" : undefined}
              loading={loading && !data}
            />
          </div>

          {summary && summary.series.length > 0 && (
            <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-xs font-medium text-muted-foreground">
                  {t("observability.daily", { defaultValue: "Calls per day" })}
                </h2>
                <span className="text-[11px] text-muted-foreground">
                  {t("observability.experiment", { defaultValue: "Experiment" })}: {data?.experiment ?? status.experiment}
                </span>
              </div>
              <SeriesBars points={summary.series} />
            </section>
          )}

          {status.can_view_all && summary && summary.accounts.length > 1 && (
            <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4">
              <h2 className="mb-2 text-xs font-medium text-muted-foreground">
                {t("observability.byAccount", { defaultValue: "Calls by account" })}
              </h2>
              <div className="flex flex-wrap gap-2">
                {summary.accounts.map(item => (
                  <button
                    key={item.user}
                    onClick={() => setOwner(item.user)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-2.5 py-1 text-[11px] text-foreground hover:border-primary/40 hover:text-primary"
                  >
                    <UserRound className="h-3 w-3" />
                    {item.user}
                    <span className="tabular-nums text-muted-foreground">{item.calls}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border)] text-[11px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">{t("observability.colTime", { defaultValue: "Time" })}</th>
                  {status.can_view_all && (
                    <th className="px-3 py-2.5 font-medium">{t("observability.colAccount", { defaultValue: "Account" })}</th>
                  )}
                  <th className="px-3 py-2.5 font-medium">{t("observability.colStatus", { defaultValue: "Status" })}</th>
                  <th className="px-3 py-2.5 text-right font-medium">{t("observability.colLatency", { defaultValue: "Latency" })}</th>
                  <th className="px-3 py-2.5 text-right font-medium">{t("observability.colTokens", { defaultValue: "Tokens" })}</th>
                  <th className="px-3 py-2.5 font-medium">{t("observability.colInput", { defaultValue: "Input" })}</th>
                  <th className="w-8 px-2" />
                </tr>
              </thead>
              <tbody>
                {(data?.traces ?? []).map(trace => (
                  <tr
                    key={trace.trace_id}
                    onClick={() => void openDetail(trace.trace_id)}
                    className={cn(
                      "cursor-pointer border-b border-[var(--border)]/60 last:border-0 hover:bg-black/[0.02] dark:hover:bg-white/[0.03]",
                      openTraceId === trace.trace_id && "bg-primary/[0.04]",
                    )}
                  >
                    <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">{formatTime(trace.request_time)}</td>
                    {status.can_view_all && <td className="px-3 py-2.5 text-foreground">{trace.user || "—"}</td>}
                    <td className="px-3 py-2.5">
                      <StateChip state={trace.state} t={t} />
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-foreground">{formatLatency(trace.duration_ms)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-foreground">
                      {formatNumber(trace.tokens?.total)}
                    </td>
                    <td className="max-w-[420px] truncate px-3 py-2.5 text-muted-foreground">{shortPreview(trace.input_preview)}</td>
                    <td className="px-2">
                      <ChevronRight
                        className={cn(
                          "h-3.5 w-3.5 text-muted-foreground transition-transform",
                          openTraceId === trace.trace_id && "rotate-90",
                        )}
                      />
                    </td>
                  </tr>
                ))}
                {!loading && (data?.traces?.length ?? 0) === 0 && (
                  <tr>
                    <td colSpan={status.can_view_all ? 7 : 6} className="px-4 py-10 text-center text-xs text-muted-foreground">
                      {t("observability.empty", {
                        defaultValue: "No calls in this window yet. Send a message in a conversation and refresh.",
                      })}
                    </td>
                  </tr>
                )}
                {loading && (
                  <tr>
                    <td colSpan={status.can_view_all ? 7 : 6} className="px-4 py-10 text-center text-xs text-muted-foreground">
                      {t("observability.loading", { defaultValue: "Loading calls…" })}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </section>

          {openTraceId && (
            <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4">
              {detailLoading && <p className="text-xs text-muted-foreground">{t("observability.loading", { defaultValue: "Loading calls…" })}</p>}
              {detail && (
                <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="truncate text-sm font-semibold text-foreground">{detail.name || detail.trace_id}</h2>
                      <p className="mt-0.5 break-all text-[11px] text-muted-foreground">
                        {detail.trace_id} · {formatTime(detail.request_time)} · {detail.user || "—"}
                        {detail.session_id ? ` · session ${detail.session_id.slice(0, 8)}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span>{formatLatency(detail.duration_ms)}</span>
                      <span>·</span>
                      <span>{formatNumber(detail.tokens?.total)} tokens</span>
                      <StateChip state={detail.state} t={t} />
                    </div>
                  </div>

                  <div>
                    <h3 className="mb-2 text-xs font-medium text-muted-foreground">
                      {t("observability.spans", { defaultValue: "Spans" })} ({detail.spans.length})
                    </h3>
                    <div className="flex flex-col gap-1.5">
                      {detail.spans.map((span, index) => (
                        <details
                          key={span.span_id || index}
                          className="rounded-lg border border-[var(--border)]/70 bg-black/[0.015] px-3 py-2 dark:bg-white/[0.02]"
                          style={{ marginLeft: `${Math.min(span.depth, 6) * 14}px` }}
                        >
                          <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-[11px] text-foreground">
                            <span className="font-medium">{span.name || "(span)"}</span>
                            {span.type && (
                              <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">{span.type}</span>
                            )}
                            {span.model && <span className="text-[10px] text-muted-foreground">{span.model}</span>}
                            <span className="text-muted-foreground">{formatLatency(span.duration_ms)}</span>
                          </summary>
                          <div className="mt-2 grid gap-2 md:grid-cols-2">
                            <div>
                              <p className="mb-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                                {t("observability.input", { defaultValue: "Input" })}
                              </p>
                              <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-black/5 p-2 text-[10px] text-foreground dark:bg-white/5">
                                {span.inputs || "—"}
                              </pre>
                            </div>
                            <div>
                              <p className="mb-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                                {t("observability.output", { defaultValue: "Output" })}
                              </p>
                              <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-black/5 p-2 text-[10px] text-foreground dark:bg-white/5">
                                {span.outputs || "—"}
                              </pre>
                            </div>
                          </div>
                        </details>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
