"use client";

/**
 * RejectDialog — the one place a rejection reason is captured.
 *
 * A rejection is not one fact but several: "the requirement never said this"
 * (false positive) is a hallucination, while "duplicate" or "out of scope" is
 * a *correct* extraction the person does not want this round. Only the first
 * one feeds the false-positive rate, so the dialog forces the distinction and
 * requires a written explanation for the two kinds where the reason is the
 * evidence. The source quote is shown next to the form so the judgement is
 * made against the text, not from memory.
 */
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button, Dialog, FILTER_INPUT_CLASS, InlineAlert, cn } from "@/shared/ui";
import {
  REVIEW_KINDS_REQUIRING_REASON,
  type ReviewKind,
  type TestPoint,
} from "@/lib/testcase-types";

const KIND_ORDER: ReviewKind[] = [
  "false_positive",
  "duplicate",
  "out_of_scope",
  "wrong_quote",
  "other",
];

export function RejectDialog({
  points,
  onClose,
  onSubmit,
  title,
}: {
  /** The points being rejected — used for the count and the quote preview. */
  points: TestPoint[];
  onClose: () => void;
  onSubmit: (kind: ReviewKind, reason: string) => Promise<void>;
  title?: string;
}) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<ReviewKind>("false_positive");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showStandard, setShowStandard] = useState(false);

  const needsReason = REVIEW_KINDS_REQUIRING_REASON.includes(kind);
  const blocked = needsReason && !reason.trim();
  const quote = points[0]?.source_quotes?.[0]?.quote ?? "";

  const submit = async () => {
    if (blocked) {
      setError(
        t("quality.reject.reasonRequired", {
          defaultValue: "请填写原因：误报判定需要可复核的证据。",
        }),
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onSubmit(kind, reason.trim());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      title={
        title ??
        t("quality.reject.title", {
          defaultValue: "拒绝 {{count}} 条测试点",
          count: points.length,
        })
      }
      onClose={onClose}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("Cancel", { defaultValue: "Cancel" })}
          </Button>
          <Button
            variant="danger"
            onClick={() => void submit()}
            disabled={busy || blocked}
            title={
              blocked
                ? t("quality.reject.reasonRequiredShort", {
                    defaultValue: "误报与其他原因必须填写说明",
                  })
                : undefined
            }
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              t("quality.reject.submit", { defaultValue: "确认拒绝" })
            )}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t("quality.reject.intro", {
            defaultValue:
              "拒绝原因决定这条点如何计入质量指标：只有「误报」计入误报率，「重复 / 超出范围 / 引用错误」属于正常拒绝。",
          })}
        </p>

        <fieldset className="space-y-1.5">
          <legend className="mb-1 text-xs font-medium text-foreground">
            {t("quality.reject.kindLabel", { defaultValue: "拒绝原因" })}
          </legend>
          {KIND_ORDER.map((option) => (
            <label
              key={option}
              className={cn(
                "flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2 transition-colors",
                kind === option
                  ? "border-primary/50 bg-primary/5"
                  : "border-border hover:bg-muted/60",
              )}
            >
              <input
                type="radio"
                name="reject-kind"
                className="mt-0.5"
                checked={kind === option}
                onChange={() => {
                  setKind(option);
                  setError("");
                }}
              />
              <span className="min-w-0">
                <span className="block text-xs font-medium text-foreground">
                  {t(`quality.reject.kind.${option}`, { defaultValue: option })}
                </span>
                <span className="block text-[11px] leading-relaxed text-muted-foreground">
                  {t(`quality.reject.kindDesc.${option}`, { defaultValue: "" })}
                </span>
              </span>
              {option === "false_positive" && (
                <span className="ml-auto shrink-0 rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] text-destructive">
                  {t("quality.reject.countsToFp", { defaultValue: "计入误报率" })}
                </span>
              )}
            </label>
          ))}
        </fieldset>

        <div>
          <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-foreground">
            {t("quality.reject.reasonLabel", { defaultValue: "说明" })}
            {needsReason && (
              <span className="text-destructive" aria-hidden>
                *
              </span>
            )}
          </label>
          <textarea
            data-autofocus
            className={cn(FILTER_INPUT_CLASS, "min-h-20 w-full resize-y")}
            placeholder={t("quality.reject.reasonPlaceholder", {
              defaultValue: "例如：需求只描述了正常路径，未定义该异常码，属于模型臆测。",
            })}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (e.target.value.trim()) setError("");
            }}
          />
          {blocked && (
            <p className="mt-1 text-[11px] text-muted-foreground">
              {t("quality.reject.reasonHint", {
                defaultValue: "该原因必须填写说明后才能提交；说明会进入质量报告的误报清单。",
              })}
            </p>
          )}
        </div>

        {quote && (
          <div className="rounded-xl border border-border bg-muted/40 p-3">
            <p className="mb-1 text-[11px] font-medium text-muted-foreground">
              {t("quality.reject.quoteLabel", {
                defaultValue: "该点引用的需求原文（用于对照判断）",
              })}
            </p>
            <p className="whitespace-pre-wrap text-xs leading-relaxed text-foreground">
              {quote.length > 400 ? `${quote.slice(0, 400)}…` : quote}
            </p>
            {points[0]?.quote_status && (
              <p className="mt-1.5 text-[10px] text-muted-foreground">
                quote_status = {points[0].quote_status}
              </p>
            )}
          </div>
        )}

        <button
          type="button"
          className="text-[11px] text-primary hover:underline"
          onClick={() => setShowStandard((v) => !v)}
        >
          {showStandard
            ? t("quality.reject.hideStandard", { defaultValue: "收起判定标准" })
            : t("quality.reject.showStandard", { defaultValue: "判定标准是什么？" })}
        </button>
        {showStandard && (
          <ul className="list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-muted-foreground">
            <li>
              {t("quality.reject.standard.fp", {
                defaultValue:
                  "误报：需求原文中没有该行为 / 规则 / 约束，模型自行补充了业务逻辑。",
              })}
            </li>
            <li>
              {t("quality.reject.standard.duplicate", {
                defaultValue: "重复：与同批次另一条测试点验证同一行为，保留一条即可。",
              })}
            </li>
            <li>
              {t("quality.reject.standard.scope", {
                defaultValue: "超出范围：确有该需求，但不属于本期交付范围（如二期）。",
              })}
            </li>
            <li>
              {t("quality.reject.standard.wrongQuote", {
                defaultValue: "引用错误：点本身合理，但引用的原文位置 / 片段不对应。",
              })}
            </li>
          </ul>
        )}

        {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      </div>
    </Dialog>
  );
}
