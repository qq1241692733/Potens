"use client";

import { AlertTriangle, RotateCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import { describeApiError } from "@/lib/api-error";
import { Button } from "@/shared/ui/Button";
import { cn } from "@/shared/ui/styles";

/**
 * The single way a failed request is shown to a person.
 *
 * Replaces ad-hoc `<p className="bg-destructive/10">{error.message}</p>`
 * blocks: those printed the raw HTTP error ("list cases failed: 500") and,
 * worse, sat next to an empty state that said the library had no data —
 * so a backend outage looked like an empty account.
 */
export interface ErrorNoticeProps {
  error: unknown;
  onRetry?: () => void;
  /** Override the headline when the failure is scoped to one action. */
  title?: string;
  className?: string;
}

export function ErrorNotice({ error, onRetry, title, className }: ErrorNoticeProps) {
  const { t } = useTranslation();
  const copy = describeApiError(error);

  return (
    <section
      role="alert"
      aria-live="polite"
      className={cn(
        "flex items-start gap-3 rounded-xl border border-destructive/25 bg-destructive/[0.05] px-4 py-3",
        className,
      )}
    >
      <AlertTriangle
        className="mt-0.5 h-4 w-4 shrink-0 text-destructive"
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium text-foreground">
          {title ?? t(copy.titleKey, { defaultValue: copy.titleDefault })}
        </p>
        <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">
          {t(copy.bodyKey, { defaultValue: copy.bodyDefault })}
        </p>
      </div>
      {onRetry && copy.retryable ? (
        <Button
          size="sm"
          variant="secondary"
          onClick={onRetry}
          icon={<RotateCw className="h-3.5 w-3.5" />}
        >
          {t("Retry", { defaultValue: "重试" })}
        </Button>
      ) : null}
    </section>
  );
}
