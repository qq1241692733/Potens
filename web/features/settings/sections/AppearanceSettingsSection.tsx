"use client";

import dynamic from "next/dynamic";
import { useTranslation } from "react-i18next";

import type { CodeBlockThemeId } from "@/components/common/code-block-themes";
import { CODE_BLOCK_THEME_OPTIONS } from "@/components/common/code-block-themes";
import { Toggle } from "@/components/settings/Toggle";
import { useUiSettings } from "@/features/settings/store";
import { ThemePreviewCard } from "@/components/settings/ThemePreviewCard";
import {
  SettingRow,
  SettingSection,
  SettingsPageHeader,
  selectClass,
  selectOptionClass,
} from "@/components/settings/shared";

const CODE_BLOCK_PREVIEW_SNIPPET = `def fibonacci(n):
    """Generate the first n Fibonacci numbers."""
    a, b = 0, 1
    result = []
    for _ in range(n):
        result.append(a)
        a, b = b, a + b
    return result


# Build a deliberately long summary so the wrapping preference is easy to see
summary = f"First twenty Fibonacci values rendered with the selected syntax theme, line-number setting, and wrapping preference: {', '.join(str(value) for value in fibonacci(20))}"
print(summary)
`;

const RichCodeBlockPreview = dynamic(
  () => import("@/components/common/RichCodeBlock"),
  { ssr: false },
);

export default function AppearanceSettingsPage() {
  const { t } = useTranslation();
  const {
    codeBlockTheme,
    codeBlockShowLineNumbers,
    codeBlockWrapLongLines,
    updateCodeBlockTheme,
    updateCodeBlockShowLineNumbers,
    updateCodeBlockWrapLongLines,
  } = useUiSettings();

  // All code-block values come straight from the settings context (backed by
  // AppShellContext, the single source of truth), so the toggles reflect the
  // current preference without any local mirror state.
  const handleShowLineNumbersChange = (next: boolean) => {
    void updateCodeBlockShowLineNumbers(next);
  };

  const handleWrapLongLinesChange = (next: boolean) => {
    void updateCodeBlockWrapLongLines(next);
  };

  return (
    <div data-tour="tour-appearance">
      <SettingsPageHeader
        title={t("Appearance")}
        description={t(
          "The interface palette is fixed; code blocks are yours to adjust. Apply changes using the bar below.",
        )}
      />

      <SettingSection
        title={t("Theme")}
        description={t(
          "The interface ships in one palette. There is no theme switch.",
        )}
      >
        <div className="flex flex-col gap-5 py-3.5 sm:flex-row sm:items-start">
          <div className="w-full max-w-[232px] shrink-0">
            <ThemePreviewCard theme="light" label={t("Mist")} />
          </div>
          <div className="min-w-0 text-[12px] leading-relaxed text-[var(--muted-foreground)]">
            <p className="text-[13px] font-medium text-[var(--foreground)]">
              {t("Paper white — default, and the only look")}
            </p>
            <p className="mt-1.5 max-w-[52ch]">
              {t(
                "One sheet of paper, not a stack of panels: the page and the cards share the same white, and hairline borders do the separating. Ink blue is the only accent — no warm cast, no gradient, no glow.",
              )}
            </p>
            <dl className="mt-3 grid max-w-[340px] grid-cols-2 gap-x-5 gap-y-1.5">
              {[
                { name: t("Page and card"), value: "#FFFFFF" },
                { name: t("Border"), value: "#E2E6EA" },
                { name: t("Primary"), value: "#1B6091" },
                { name: t("Focus ring"), value: "#2272B4" },
              ].map(({ name, value }) => (
                <div key={value} className="flex items-center gap-1.5">
                  <span
                    className="h-3 w-3 rounded-[3px] ring-1 ring-[var(--border)]"
                    style={{ background: value }}
                  />
                  <dt className="text-[11px] text-[var(--muted-foreground)]">
                    {name}
                  </dt>
                  <dd className="text-[11px] tabular-nums text-[var(--foreground)]/80">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </SettingSection>

      <SettingSection
        title={t("Code blocks")}
        description={t(
          "Choose how code snippets look across the app after you apply changes.",
        )}
      >
        <div className="border-t border-[var(--border)]/50 py-3.5 first:border-t-0">
          <div className="text-[13.5px] font-medium text-[var(--foreground)]">
            {t("Preview")}
          </div>
          <p className="mb-3 mt-1 text-[12px] leading-relaxed text-[var(--muted-foreground)]">
            {t("Updates live as you change the settings below.")}
          </p>
          <RichCodeBlockPreview
            raw={CODE_BLOCK_PREVIEW_SNIPPET}
            lang="python"
          />
        </div>

        <SettingRow
          title={t("Syntax theme")}
          description={t(
            "Select the Prism theme used for highlighted code blocks.",
          )}
          control={
            <select
              value={codeBlockTheme}
              onChange={(event) =>
                void updateCodeBlockTheme(
                  event.target.value as CodeBlockThemeId,
                )
              }
              className={`${selectClass} min-w-[220px] pr-8`}
            >
              {CODE_BLOCK_THEME_OPTIONS.map((option) => (
                <option
                  key={option.id}
                  value={option.id}
                  className={selectOptionClass}
                >
                  {option.label}
                </option>
              ))}
            </select>
          }
        />

        <SettingRow
          title={t("Show line numbers")}
          description={t(
            "Display a gutter with line numbers beside each code block.",
          )}
          control={
            <Toggle
              checked={codeBlockShowLineNumbers}
              onChange={handleShowLineNumbersChange}
            />
          }
        />

        <SettingRow
          title={t("Wrap long lines")}
          description={t(
            "Wrap long code lines instead of forcing horizontal scrolling.",
          )}
          control={
            <Toggle
              checked={codeBlockWrapLongLines}
              onChange={handleWrapLongLinesChange}
            />
          }
        />
      </SettingSection>
    </div>
  );
}
