"use client";

/**
 * `/api-automation/governance` — keeping the suite healthy:
 *   coverage (interfaces without validated / published cases), flaky cases
 *   (with auto-quarantine), defect drafts, production write approvals,
 *   audit log and module settings (budgets, repair rounds, parallelism, …).
 */
import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { Sparkles } from "lucide-react";

import { Button, EmptyState, Field, InlineAlert, Select, Skeleton, StatusChip, FILTER_INPUT_CLASS, FORM_INPUT_CLASS, cn } from "@/shared/ui";
import RichMarkdownRenderer from "@/components/common/RichMarkdownRenderer";
import {
  bulkCaseStatus,
  decideApproval,
  getApiSettings,
  getCoverage,
  getFlaky,
  listApprovals,
  listAudit,
  listDefects,
  putApiSettings,
  updateDefect,
  type ApiSettings,
  type Approval,
  type AuditEntry,
  type CoverageRow,
  type Defect,
  type FlakyCase,
} from "@/lib/apiauto-api";
import { useWaT } from "@/components/webauto/ops/i18n";
import { approvalStatusChip } from "./EnvsPage";
import { ApiShell, Card, CaseStatusChip, ExecStatusChip, MethodBadge, StatCard, Tabs, errMsg, fmtTime, strengthLabel, useEnvs, useQueryParam } from "./shared";

type TabKey = "coverage" | "flaky" | "defects" | "approvals" | "audit" | "settings";

function CoverageTab() {
  const { tt } = useWaT();
  const [data, setData] = useState<{ total: number; covered: number; ratio: number | null; defs: CoverageRow[] } | null>(null);
  const [only, setOnly] = useState<"uncovered" | "all">("uncovered");
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    getCoverage()
      .then(setData)
      .catch((err) => setError(errMsg(err)));
  }, []);
  const rows = useMemo(() => {
    let r = data?.defs ?? [];
    if (only === "uncovered") r = r.filter((d) => !d.published && !d.validated);
    const n = q.trim().toLowerCase();
    if (n) r = r.filter((d) => `${d.method} ${d.path} ${d.summary} ${d.service_name}`.toLowerCase().includes(n));
    return r;
  }, [data, only, q]);
  if (error) return <InlineAlert tone="danger">{error}</InlineAlert>;
  if (!data) return <Skeleton className="h-64" />;
  const uncoveredIds = (data.defs ?? []).filter((d) => !d.published && !d.validated).map((d) => d.id);
  const anyCases = data.defs.filter((d) => d.cases > 0).length;
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label={tt("aa.gov.covRatio", "Covered by validated / published cases", "已验证 / 已发布用例覆盖")} value={data.ratio == null ? "—" : `${Math.round(data.ratio * 100)}%`} hint={`${data.covered}/${data.total}`} tone={data.ratio != null && data.ratio >= 0.6 ? "success" : "warning"} />
        <StatCard label={tt("aa.gov.covAny", "Interfaces with any case", "有任意用例的接口")} value={anyCases} hint={`/${data.total}`} />
        <StatCard label={tt("aa.gov.uncovered", "Uncovered", "未覆盖")} value={uncoveredIds.length} tone={uncoveredIds.length ? "warning" : "success"} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input className={cn(FILTER_INPUT_CLASS, "min-w-[220px] flex-1")} value={q} onChange={(e) => setQ(e.target.value)} placeholder={tt("aa.assets.search", "Search path, summary, tag…", "搜索路径、名称、标签…")} />
        <Select
          value={only}
          onChange={(v) => setOnly(v as "uncovered" | "all")}
          aria-label={tt("aa.gov.show", "Show", "显示")}
          options={[
            { value: "uncovered", label: tt("aa.gov.onlyUncovered", "Uncovered only", "仅未覆盖") },
            { value: "all", label: tt("aa.rd.all", "All", "全部") },
          ]}
        />
        {uncoveredIds.length > 0 && (
          <Link href={`/api-automation/generate?defs=${uncoveredIds.slice(0, 200).join(",")}`}>
            <Button size="sm">
              <Sparkles className="mr-1.5 h-4 w-4" />
              {tt("aa.gov.genUncovered", "Generate for uncovered", "为未覆盖接口生成用例")}
            </Button>
          </Link>
        )}
      </div>
      {rows.length === 0 ? (
        <EmptyState compact title={tt("aa.gov.allCovered", "Every interface is covered", "所有接口均已覆盖")} />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-normal">{tt("aa.assets.colApi", "Interface", "接口")}</th>
                <th className="hidden px-3 py-2 font-normal md:table-cell">{tt("aa.assets.colService", "Service", "服务")}</th>
                <th className="px-3 py-2 text-right font-normal">{tt("aa.gov.colCases", "Cases (pub / val / all)", "用例（发布 / 验证 / 全部）")}</th>
                <th className="hidden px-3 py-2 font-normal lg:table-cell">{tt("aa.gov.colDoc", "Documented status codes", "文档状态码")}</th>
                <th className="px-3 py-2 font-normal">{tt("aa.cases.colLast", "Last run", "最近结果")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id} className="border-t border-border">
                  <td className="max-w-[380px] px-3 py-2">
                    <span className="flex items-center gap-2">
                      <MethodBadge method={d.method} />
                      <span className="truncate font-mono text-[13px]" title={d.summary}>
                        {d.path}
                      </span>
                    </span>
                  </td>
                  <td className="hidden px-3 py-2 text-xs text-muted-foreground md:table-cell">{d.service_name}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {d.published} / {d.validated} / {d.cases}
                  </td>
                  <td className="hidden px-3 py-2 font-mono text-xs text-muted-foreground lg:table-cell">{d.documented_statuses.join(" ")}</td>
                  <td className="px-3 py-2">{d.last_status ? <ExecStatusChip status={d.last_status} /> : <span className="text-xs text-muted-foreground">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function FlakyTab() {
  const { tt } = useWaT();
  const [data, setData] = useState<{ cases: FlakyCase[]; window: number } | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    getFlaky()
      .then(setData)
      .catch((err) => setError(errMsg(err)));
  }, []);
  useEffect(load, [load]);
  const quarantine = async (ids: number[]) => {
    try {
      await bulkCaseStatus(ids, "quarantined");
      load();
    } catch (err) {
      setError(errMsg(err));
    }
  };
  if (error) return <InlineAlert tone="danger">{error}</InlineAlert>;
  if (!data) return <Skeleton className="h-48" />;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {tt(
          "aa.gov.flakyDesc",
          "Cases that passed only after a retry, or flipped between pass and fail, within the last {{n}} executions. Quarantined cases still run but no longer fail suites.",
          "最近 {{n}} 次执行中「重试后才通过」或「通过 / 失败来回切换」的用例。被隔离的用例仍会执行，但不再导致套件失败。",
          { n: data.window },
        )}
      </p>
      {data.cases.length === 0 ? (
        <EmptyState compact title={tt("aa.gov.noFlaky", "No flaky cases", "没有不稳定的用例")} />
      ) : (
        <>
          <Button size="sm" variant="secondary" onClick={() => quarantine(data.cases.filter((c) => c.status === "published").map((c) => c.id))}>
            {tt("aa.gov.quarantineAll", "Quarantine all published", "隔离全部已发布的")}
          </Button>
          <ul className="divide-y divide-border rounded-xl border border-border">
            {data.cases.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                <Link href={`/api-automation/cases/${c.id}`} className="min-w-0 flex-1 truncate hover:underline">
                  #{c.id} {c.title}
                </Link>
                <CaseStatusChip status={c.status} />
                <span className="text-xs text-muted-foreground">
                  {tt("aa.gov.flakyStats", "pass {{p}}% · {{f}} retries passed · {{x}} flips / {{n}} runs", "通过率 {{p}}% · 重试通过 {{f}} 次 · 切换 {{x}} 次 / {{n}} 次执行", {
                    p: c.pass_rate != null ? Math.round(c.pass_rate * 100) : "—",
                    f: c.flaky,
                    x: c.flips,
                    n: c.runs,
                  })}
                </span>
                {c.status !== "quarantined" && (
                  <Button size="sm" variant="ghost" onClick={() => quarantine([c.id])}>
                    {tt("aa.cases.quarantine", "Quarantine", "隔离")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function DefectsTab() {
  const { tt, lang } = useWaT();
  const [defects, setDefects] = useState<Defect[] | null>(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const load = useCallback(() => {
    listDefects()
      .then(setDefects)
      .catch((err) => setError(errMsg(err)));
  }, []);
  useEffect(load, [load]);
  const decide = async (id: number, status: Defect["status"]) => {
    setBusyId(id);
    setError("");
    try {
      await updateDefect(id, { status });
      load();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusyId(null);
    }
  };
  const toggle = (id: number) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const pending = (defects ?? []).filter((d) => d.status === "draft").length;
  if (error) return <InlineAlert tone="danger">{error}</InlineAlert>;
  if (!defects) return <Skeleton className="h-48" />;
  if (!defects.length) return <EmptyState compact title={tt("aa.gov.noDefects", "No defect drafts", "暂无缺陷草稿")} description={tt("aa.gov.noDefectsDesc", "Create them from failed cases on an execution page.", "可在执行详情页从失败用例生成。")} />;
  return (
    <div className="space-y-3">
      {pending > 0 && (
        <p className="text-sm text-muted-foreground">
          {tt("aa.gov.defectPending", "{{n}} drafts awaiting triage — confirm a real defect or reject a wrong expectation.", "{{n}} 条草稿待处置：确认为真实缺陷，或驳回错误的期望。", { n: pending })}
        </p>
      )}
      <ul className="divide-y divide-border rounded-xl border border-border">
        {defects.map((d) => (
          <li key={d.id} className="px-3 py-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <StatusChip tone={d.status === "confirmed" ? "danger" : d.status === "rejected" ? "neutral" : "warning"}>{d.status}</StatusChip>
              <Link href={`/api-automation/runs/${encodeURIComponent(d.run_id)}${d.item_id ? `?item=${d.item_id}` : ""}`} className="min-w-0 flex-1 truncate hover:underline">
                {d.title}
              </Link>
              <span className="text-xs text-muted-foreground">{d.severity}</span>
              {d.push_result && <span className="text-xs text-muted-foreground">{d.push_result}</span>}
              <span className="text-xs text-muted-foreground">
                {d.created_by} · {fmtTime(d.created_at, lang)}
              </span>
              <span className="flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => toggle(d.id)}>
                  {expanded.has(d.id) ? tt("aa.gov.defectCollapse", "Hide detail", "收起详情") : tt("aa.gov.defectExpand", "Detail", "详情")}
                </Button>
                {d.status !== "confirmed" && (
                  <Button size="sm" variant="secondary" disabled={busyId === d.id} onClick={() => decide(d.id, "confirmed")}>
                    {tt("aa.gov.defectConfirm", "Confirm defect", "确认缺陷")}
                  </Button>
                )}
                {d.status !== "rejected" && (
                  <Button size="sm" variant="ghost" disabled={busyId === d.id} onClick={() => decide(d.id, "rejected")}>
                    {tt("aa.gov.defectReject", "Reject", "驳回")}
                  </Button>
                )}
                {d.status !== "draft" && (
                  <Button size="sm" variant="ghost" disabled={busyId === d.id} onClick={() => decide(d.id, "draft")}>
                    {tt("aa.gov.defectReopen", "Reopen", "重新打开")}
                  </Button>
                )}
              </span>
            </div>
            {expanded.has(d.id) && (
              <div className="mt-2 whitespace-pre-wrap rounded-lg border border-border bg-muted/20 p-3 text-xs">
                <RichMarkdownRenderer content={d.body_md} variant="compact" />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ApprovalsTab() {
  const { tt, lang } = useWaT();
  const { envs } = useEnvs();
  const [items, setItems] = useState<Approval[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    listApprovals()
      .then(setItems)
      .catch((err) => setError(errMsg(err)));
  }, []);
  useEffect(load, [load]);
  const decide = async (id: number, ok: boolean) => {
    try {
      await decideApproval(id, ok);
      load();
    } catch (err) {
      setError(errMsg(err));
    }
  };
  const envName = (id: number) => {
    const e = envs.find((x) => x.id === id);
    return e ? `${e.appName} · ${e.name}` : `#${id}`;
  };
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {tt(
          "aa.gov.apprDesc",
          "Production environments are read-only by default. Writes run only under an approved, unexpired approval; request one on the environment page.",
          "生产环境默认只读，写操作必须有在有效期内的审批。可在「环境与鉴权」页为具体环境申请。",
        )}
      </p>
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      {!items ? (
        <Skeleton className="h-32" />
      ) : items.length === 0 ? (
        <EmptyState compact title={tt("aa.appr.empty", "No approvals", "暂无审批")} />
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {items.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
              {approvalStatusChip(tt, a)}
              <Link href={`/api-automation/envs?env=${a.env_id}`} className="text-xs hover:underline">
                {envName(a.env_id)}
              </Link>
              <span className="min-w-0 flex-1 truncate">{a.reason}</span>
              <span className="text-xs text-muted-foreground">{a.scope.all ? tt("aa.appr.all", "all writes", "全部写操作") : (a.scope.methods ?? []).join("/")}</span>
              <span className="text-xs text-muted-foreground">
                {a.requester}
                {a.approver ? ` → ${a.approver}` : ""}
              </span>
              <span className="text-xs text-muted-foreground">{fmtTime(a.created_at, lang)}</span>
              {a.status === "pending" && (
                <span className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => decide(a.id, false)}>
                    {tt("aa.appr.reject", "Reject", "拒绝")}
                  </Button>
                  <Button size="sm" onClick={() => decide(a.id, true)}>
                    {tt("aa.appr.approve", "Approve", "批准")}
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Audit actions → readable verbs (both locales fall back to the raw action). */
const AUDIT_ACTION_LABELS: Record<string, { en: string; zh: string }> = {
  "env.config": { en: "Updated environment config", zh: "更新环境配置" },
  "auth.profile": { en: "Updated auth profile", zh: "更新鉴权配置" },
  "case.create": { en: "Created case", zh: "新建用例" },
  "case.update": { en: "Updated case", zh: "修改用例" },
  "case.delete": { en: "Deleted cases", zh: "删除用例" },
  "case.status": { en: "Changed case status", zh: "变更用例状态" },
  "case.publish": { en: "Published case", zh: "发布用例" },
  "expectation.change": { en: "Changed assertion expectations", zh: "修改断言期望" },
  "run.ai_repair": { en: "AI auto-repair", zh: "AI 自动修复" },
  "assets.import": { en: "Imported API assets", zh: "导入接口资产" },
  "defect.create": { en: "Created defect draft", zh: "生成缺陷草稿" },
  "defect.update": { en: "Updated defect", zh: "处置缺陷" },
  "approval.request": { en: "Requested write approval", zh: "申请写操作审批" },
  "approval.decide": { en: "Approved / rejected a write", zh: "审批写操作" },
};

/** Flatten the detail JSON into short "key: value" pairs for the summary cell. */
function auditSummary(detail: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(detail)) {
    if (v == null) continue;
    let text: string;
    if (Array.isArray(v)) text = `${v.length} 项`;
    else if (typeof v === "object") {
      const keys = Object.keys(v as object);
      text = keys.length ? `${keys.slice(0, 3).join(" / ")}${keys.length > 3 ? "…" : ""}` : "{}";
    } else text = String(v);
    if (text.length > 60) text = `${text.slice(0, 60)}…`;
    parts.push(`${k}: ${text}`);
  }
  return parts.join(" · ");
}

function AuditTab() {
  const { tt, lang } = useWaT();
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  useEffect(() => {
    listAudit(500)
      .then(setEntries)
      .catch((err) => setError(errMsg(err)));
  }, []);
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return n ? (entries ?? []).filter((e) => `${e.actor} ${e.action} ${e.target}`.toLowerCase().includes(n)) : entries ?? [];
  }, [entries, q]);
  if (error) return <InlineAlert tone="danger">{error}</InlineAlert>;
  if (!entries) return <Skeleton className="h-48" />;
  const zh = lang === "zh";
  const actionLabel = (action: string) => {
    const label = AUDIT_ACTION_LABELS[action];
    return label ? (zh ? label.zh : label.en) : action;
  };
  const toggle = (id: number) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const hasDetail = (e: AuditEntry) => Object.keys(e.detail).length > 0;
  return (
    <div className="space-y-3">
      <input className={cn(FILTER_INPUT_CLASS, "w-full")} value={q} onChange={(e) => setQ(e.target.value)} placeholder={tt("aa.gov.auditSearch", "Filter by user, action or target…", "按用户、操作或对象筛选…")} />
      {shown.length === 0 ? (
        <EmptyState compact title={tt("aa.gov.noAudit", "No audit entries", "暂无审计记录")} />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-left text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-normal">{tt("aa.gov.colTime", "Time", "时间")}</th>
                <th className="px-3 py-2 font-normal">{tt("aa.gov.colActor", "User", "用户")}</th>
                <th className="px-3 py-2 font-normal">{tt("aa.gov.colAction", "Action", "操作")}</th>
                <th className="px-3 py-2 font-normal">{tt("aa.gov.colTarget", "Target", "对象")}</th>
                <th className="px-3 py-2 font-normal">{tt("aa.gov.colDetail", "Detail", "变更摘要")}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((e) => (
                <Fragment key={e.id}>
                  <tr className="border-t border-border align-top">
                    <td className="whitespace-nowrap px-3 py-1.5 text-muted-foreground">{fmtTime(e.at, lang)}</td>
                    <td className="px-3 py-1.5">{e.actor}</td>
                    <td className={cn("px-3 py-1.5", e.action.includes("expectation") && "text-amber-600")}>{actionLabel(e.action)}</td>
                    <td className="px-3 py-1.5">
                      <span className="block max-w-[220px] truncate font-mono" title={e.target}>
                        {e.target}
                      </span>
                    </td>
                    <td className="max-w-[420px] px-3 py-1.5">
                      {hasDetail(e) ? (
                        <button type="button" className="text-left text-muted-foreground hover:text-foreground hover:underline" onClick={() => toggle(e.id)}>
                          {expanded.has(e.id) ? "▾ " : "▸ "}
                          {auditSummary(e.detail) || "{}"}
                        </button>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                  {expanded.has(e.id) && (
                    <tr className="border-t border-border bg-muted/20">
                      <td colSpan={5} className="px-3 py-2">
                        <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] text-muted-foreground">
                          {JSON.stringify(e.detail, null, 2)}
                        </pre>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function SettingsTab() {
  const { tt } = useWaT();
  const [s, setS] = useState<ApiSettings | null>(null);
  const [egress, setEgress] = useState("");
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    getApiSettings()
      .then((d) => {
        setS(d);
        setEgress((d.egress_allow ?? []).join("\n"));
      })
      .catch((err) => setMsg({ tone: "danger", text: errMsg(err) }));
  }, []);
  if (!s) return msg ? <InlineAlert tone="danger">{msg.text}</InlineAlert> : <Skeleton className="h-64" />;
  const num = (k: keyof ApiSettings, v: string) => setS({ ...s, [k]: Number(v) });
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const next = await putApiSettings({
        egress_allow: egress
          .split(/[\n,]/)
          .map((x) => x.trim())
          .filter(Boolean),
        ai_job_budget_tokens: s.ai_job_budget_tokens,
        ai_daily_budget_tokens: s.ai_daily_budget_tokens,
        repair_rounds: s.repair_rounds,
        flaky_window: s.flaky_window,
        auto_quarantine: s.auto_quarantine,
        network_retries: s.network_retries,
        max_body_bytes: s.max_body_bytes,
        latency_drift_ratio: s.latency_drift_ratio,
        api_parallel: s.api_parallel,
        publish_min_strength: s.publish_min_strength,
        publish_gate_priorities: s.publish_gate_priorities,
      });
      setS({ ...s, ...next });
      setMsg({ tone: "success", text: tt("aa.saved", "Saved", "已保存") });
    } catch (err) {
      setMsg({ tone: "danger", text: errMsg(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <StatusChip tone={s.ai_available ? "success" : "warning"}>{s.ai_available ? tt("aa.set.aiOk", "LLM configured", "大模型已配置") : tt("aa.set.aiNo", "No LLM", "未配置大模型")}</StatusChip>
        <span className="text-xs text-muted-foreground">
          {tt("aa.set.used", "Tokens used in the last 24h: {{n}} / {{m}}", "近 24 小时已用 token：{{n}} / {{m}}", {
            n: (s.daily_tokens_used ?? 0).toLocaleString(),
            m: s.ai_daily_budget_tokens.toLocaleString(),
          })}
        </span>
        <Link href="/settings" className="ml-auto text-xs text-primary hover:underline">
          {tt("aa.set.models", "Model routing (Settings → task models)", "模型路由（设置 → 任务模型）")}
        </Link>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <Field label={tt("aa.set.jobBudget", "Token budget per generation job", "单次生成 token 预算")}>
          <input type="number" min={1000} className={FORM_INPUT_CLASS} value={s.ai_job_budget_tokens} onChange={(e) => num("ai_job_budget_tokens", e.target.value)} />
        </Field>
        <Field label={tt("aa.set.dailyBudget", "Daily token budget", "每日 token 预算")}>
          <input type="number" min={1000} className={FORM_INPUT_CLASS} value={s.ai_daily_budget_tokens} onChange={(e) => num("ai_daily_budget_tokens", e.target.value)} />
        </Field>
        <Field label={tt("aa.set.repair", "Auto-repair rounds", "自动修复轮次")}>
          <input type="number" min={0} max={5} className={FORM_INPUT_CLASS} value={s.repair_rounds} onChange={(e) => num("repair_rounds", e.target.value)} />
        </Field>
        <Field label={tt("aa.set.parallel", "Parallel cases per execution", "单次执行并发用例数")}>
          <input type="number" min={1} max={64} className={FORM_INPUT_CLASS} value={s.api_parallel} onChange={(e) => num("api_parallel", e.target.value)} />
        </Field>
        <Field label={tt("aa.set.retries", "Network retries (idempotent requests)", "网络重试次数（幂等请求）")}>
          <input type="number" min={0} max={5} className={FORM_INPUT_CLASS} value={s.network_retries} onChange={(e) => num("network_retries", e.target.value)} />
        </Field>
        <Field label={tt("aa.set.flakyWindow", "Flaky detection window (runs)", "不稳定判定窗口（次）")}>
          <input type="number" min={3} max={100} className={FORM_INPUT_CLASS} value={s.flaky_window} onChange={(e) => num("flaky_window", e.target.value)} />
        </Field>
        <Field label={tt("aa.set.maxBody", "Max stored body (bytes)", "响应体最大留存（字节）")}>
          <input type="number" min={1024} className={FORM_INPUT_CLASS} value={s.max_body_bytes} onChange={(e) => num("max_body_bytes", e.target.value)} />
        </Field>
        <Field label={tt("aa.set.drift", "Latency drift alert ratio", "耗时漂移告警比例")} hint={tt("aa.set.driftHint", "0.3 = alert when P95 grows by 30%", "0.3 表示 P95 增长 30% 时告警")}>
          <input type="number" min={0.05} max={10} step={0.05} className={FORM_INPUT_CLASS} value={s.latency_drift_ratio} onChange={(e) => num("latency_drift_ratio", e.target.value)} />
        </Field>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <Field
          label={tt("aa.set.gate", "Publish gate: minimum assertion strength", "发布门禁：最低断言强度")}
          hint={tt("aa.set.gateHint", "Publishing weaker cases needs an explicit, audited confirmation.", "低于该强度的用例发布时需显式确认，并记入审计。")}
        >
          <Select
            value={s.publish_min_strength}
            onChange={(v) => setS({ ...s, publish_min_strength: v as ApiSettings["publish_min_strength"] })}
            aria-label={tt("aa.set.gate", "Publish gate: minimum assertion strength", "发布门禁：最低断言强度")}
            options={[
              { value: "none", label: tt("aa.set.gateOff", "Off", "关闭") },
              ...(["status", "business", "data", "cross"] as const).map((l) => ({ value: l, label: strengthLabel(tt, l) })),
            ]}
          />
        </Field>
        <Field label={tt("aa.set.gatePri", "Gated priorities", "受门禁约束的优先级")}>
          <div className="flex flex-wrap gap-3 pt-1.5 text-sm">
            {["P0", "P1", "P2", "P3"].map((p) => (
              <label key={p} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={s.publish_gate_priorities.includes(p)}
                  onChange={(e) =>
                    setS({
                      ...s,
                      publish_gate_priorities: e.target.checked ? [...s.publish_gate_priorities, p] : s.publish_gate_priorities.filter((x) => x !== p),
                    })
                  }
                />
                {p}
              </label>
            ))}
          </div>
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={s.auto_quarantine} onChange={(e) => setS({ ...s, auto_quarantine: e.target.checked })} />
        {tt("aa.set.autoQ", "Automatically quarantine flaky published cases", "自动隔离不稳定的已发布用例")}
      </label>
      <Field label={tt("aa.set.egress", "Global egress allow-list", "全局出网白名单")} hint={tt("aa.set.egressHint", "Hosts every environment may call in addition to its own service URLs. One per line.", "除各环境自身服务地址外，所有环境都允许访问的域名，每行一个。")}>
        <textarea className={cn(FORM_INPUT_CLASS, "h-24 font-mono text-xs")} value={egress} onChange={(e) => setEgress(e.target.value)} />
      </Field>
      {msg && <InlineAlert tone={msg.tone}>{msg.text}</InlineAlert>}
      <div className="flex justify-end">
        <Button onClick={save} disabled={busy}>
          {busy ? tt("aa.saving", "Saving…", "保存中…") : tt("aa.save", "Save", "保存")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{tt("aa.set.adminOnly", "Only administrators can change these settings.", "仅管理员可修改这些设置。")}</p>
    </Card>
  );
}

export default function GovernancePage() {
  const { tt } = useWaT();
  const [tab, setTab] = useQueryParam("tab", "coverage");
  const t = (["coverage", "flaky", "defects", "approvals", "audit", "settings"].includes(tab) ? tab : "coverage") as TabKey;
  return (
    <ApiShell
      title={tt("aa.gov.title", "Governance", "质量治理")}
      subtitle={tt("aa.gov.subtitle", "Coverage, stability, defects, approvals and audit for the API test suite.", "接口测试资产的覆盖率、稳定性、缺陷、审批与审计。")}
    >
      <div className="space-y-4">
        <Tabs
          value={t}
          onChange={setTab}
          tabs={[
            { key: "coverage", label: tt("aa.gov.tabCoverage", "Coverage", "覆盖率") },
            { key: "flaky", label: tt("aa.gov.tabFlaky", "Flaky cases", "不稳定用例") },
            { key: "defects", label: tt("aa.gov.tabDefects", "Defects", "缺陷草稿") },
            { key: "approvals", label: tt("aa.gov.tabApprovals", "Approvals", "审批") },
            { key: "audit", label: tt("aa.gov.tabAudit", "Audit log", "审计日志") },
            { key: "settings", label: tt("aa.gov.tabSettings", "Settings", "设置") },
          ]}
        />
        {t === "coverage" && <CoverageTab />}
        {t === "flaky" && <FlakyTab />}
        {t === "defects" && <DefectsTab />}
        {t === "approvals" && <ApprovalsTab />}
        {t === "audit" && <AuditTab />}
        {t === "settings" && <SettingsTab />}
      </div>
    </ApiShell>
  );
}
