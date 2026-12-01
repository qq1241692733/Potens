"use client";

/**
 * ReportView — the archived quality report, read-only.
 *
 * The report is a Markdown document on purpose: it downloads as `.md`, pastes
 * into a weekly review, and survives outside the product. The drawer adds the
 * three actions people actually need around it — download, copy the summary
 * line, and regenerate after more review.
 */
import { useState } from "react";
import { Copy, Download, FileText, Loader2, RotateCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button, Dialog, InlineAlert } from "@/shared/ui";
import MarkdownRenderer from "@/components/common/MarkdownRenderer";
import { regenerateQualityReport } from "@/lib/testcase-api";
import type { QualityReport } from "@/lib/testcase-types";

function downloadMarkdown(report: QualityReport) {
  const body = report.body_md ?? "";
  const blob = new Blob([body], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `quality-report-${report.batch_id}.md`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function summaryLine(report: QualityReport): string {
  const s = report.summary;
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  return `采纳率 ${pct(s.adoption)} (${s.total} 点) · 检出率 ${pct(s.detection)} · 误报率 ${pct(
    s.false_positive_rate,
  )}${s.pending ? ` · 待审 ${s.pending}` : ""}`;
}

export function ReportView({
  report,
  onClose,
  onRegenerated,
}: {
  report: QualityReport;
  onClose: () => void;
  onRegenerated?: (next: QualityReport) => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [current, setCurrent] = useState(report);

  const regenerate = async () => {
    setBusy(true);
    setError("");
    try {
      const next = await regenerateQualityReport(current.batch_id);
      setCurrent({ ...next });
      onRegenerated?.(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const copySummary = async () => {
    try {
      await navigator.clipboard.writeText(summaryLine(current));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setError(
        t("quality.report.copyFailed", {
          defaultValue: "浏览器拒绝写入剪贴板，请手动选中摘要复制。",
        }),
      );
    }
  };

  return (
    <Dialog
      open
      title={current.title}
      onClose={onClose}
      size="xl"
      footer={
        <div className="flex w-full flex-wrap items-center gap-2">
          <span className="mr-auto inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <FileText className="h-3.5 w-3.5" aria-hidden />
            {current.path ?? `data/user/testcase/reports/${current.batch_id}.md`}
          </span>
          <Button size="sm" variant="secondary" onClick={() => void copySummary()}>
            <Copy className="mr-1 h-3.5 w-3.5" />
            {copied
              ? t("quality.report.copied", { defaultValue: "已复制" })
              : t("quality.report.copy", { defaultValue: "复制摘要" })}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => downloadMarkdown(current)}>
            <Download className="mr-1 h-3.5 w-3.5" />
            {t("quality.report.download", { defaultValue: "下载 .md" })}
          </Button>
          <Button size="sm" onClick={() => void regenerate()} disabled={busy}>
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RotateCw className="mr-1 h-3.5 w-3.5" />
            )}
            {t("quality.report.regenerate", { defaultValue: "重新生成" })}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}
        <div className="max-h-[65vh] overflow-y-auto pr-1">
          {current.body_md ? (
            <MarkdownRenderer content={current.body_md} variant="compact" />
          ) : (
            <p className="text-xs text-muted-foreground">
              {t("quality.report.empty", { defaultValue: "报告正文为空，请重新生成。" })}
            </p>
          )}
        </div>
      </div>
    </Dialog>
  );
}
