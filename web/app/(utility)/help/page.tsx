"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Code2,
  FlaskConical,
  KeyRound,
  LifeBuoy,
  Loader2,
  MessageSquare,
  MonitorSmartphone,
  Puzzle,
  Rocket,
  Sparkles,
  Wrench,
  type LucideIcon,
} from "lucide-react";

import {
  HOME_NAV_ENTRY,
  PRIMARY_NAV,
  SECONDARY_NAV,
  type NavEntry,
} from "@/components/sidebar/nav-entries";
import { settingsAnchorHref } from "@/features/settings/navigation/settings-nav";
import {
  fetchSettingsReadiness,
  readinessRowHref,
  readinessRowSeverity,
  USABLE_READINESS_STATES,
  type SettingsReadinessSnapshot,
} from "@/lib/settings-readiness";

/**
 * `/help` — the onboarding surface, written for someone who has never opened
 * the platform. One vertical path, four stops:
 *
 *   1. Setup      — what must be configured, and what can wait (the browser
 *                   extension is only needed for Web automation)
 *   2. First run  — the five surfaces that carry a requirement to a report
 *   3. Map        — every sidebar entry in one line, grouped like the sidebar
 *   4. FAQ        — the questions the first week actually produces
 *
 * Copy is written in English and used as the translation key (the house style
 * for prose — see `locales/zh/app.json`), so nav labels such as "Test Design"
 * inherit the one approved translation instead of a second copy of it.
 *
 * New registrants land here via `/login?registered=1` → `/help?welcome=1`.
 */

type TagTone = "required" | "optional" | "verify";

interface SetupStep {
  icon: LucideIcon;
  tone: TagTone;
  title: string;
  desc: string;
  actions: { href: string; label: string }[];
}

const TAG_STYLES: Record<TagTone, { label: string; className: string }> = {
  required: {
    label: "Required step",
    className: "border-primary/40 bg-primary/10 text-primary",
  },
  optional: {
    label: "Optional: for Web automation",
    className: "border-border bg-muted text-muted-foreground",
  },
  verify: {
    label: "Final step",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
};

const SETUP_STEPS: SetupStep[] = [
  {
    icon: KeyRound,
    tone: "required",
    title: "Connect a model provider",
    desc: "Open Settings → Providers, paste an API key — any OpenAI-compatible service works — and save.",
    actions: [
      { href: settingsAnchorHref("connections"), label: "Open Providers" },
    ],
  },
  {
    icon: Wrench,
    tone: "required",
    title: "Pick a default model",
    desc: "Under Settings → Language models, choose the default chat model. Add an embedding model only if you plan to build knowledge bases.",
    actions: [
      { href: settingsAnchorHref("llm"), label: "Language models" },
      { href: settingsAnchorHref("embedding"), label: "Embedding models" },
    ],
  },
  {
    icon: Puzzle,
    tone: "optional",
    title: "Install the browser extension (Potens Bridge)",
    desc: "Lets the agent drive your real, logged-in browser: read pages, click, fill forms. Download the package, unzip it into a folder you will keep, turn on Developer mode at chrome://extensions, then Load unpacked. Download, install notes and pairing status all live on one settings page.",
    actions: [
      { href: settingsAnchorHref("automation"), label: "Open browser connection" },
      { href: "/automation", label: "See Web automation" },
    ],
  },
  {
    icon: FlaskConical,
    tone: "verify",
    title: "Run your first generation",
    desc: "Open Test Design, paste or upload a requirement, and start an analysis. Every stage streams live: research → scenario modelling → test points → cases.",
    actions: [{ href: "/test-design", label: "Open Test Design" }],
  },
];

interface FlowItem {
  href: string;
  title: string;
  desc: string;
}

const WORKFLOW: FlowItem[] = [
  {
    href: "/learning/reading",
    title: "Document Study",
    desc: "Upload requirement documents, parse them, and align on scope in conversation.",
  },
  {
    href: "/test-design",
    title: "Test Design",
    desc: "Start an analysis: the agent researches, models scenarios and extracts test points, stage by stage in real time.",
  },
  {
    href: "/test-points",
    title: "Test Point Review",
    desc: "Approve, edit or reject each point — every one carries the quote it came from.",
  },
  {
    href: "/cases",
    title: "Case Library",
    desc: "Approved points become cases: browse, batch-edit and export them to your test-management tool.",
  },
  {
    href: "/co-writer",
    title: "Test Docs",
    desc: "Co-write the test plan and report with AI, grounded in your own cases.",
  },
];

/**
 * The feature map follows the sidebar, not an invented taxonomy: a reader who
 * finds a row here can find the same row on the left. `/help` itself is left
 * out — a link to the page you are reading is noise.
 */
const MAP_SECTIONS: { label: string; entries: NavEntry[] }[] = [
  {
    label: "Testing",
    entries: [
      HOME_NAV_ENTRY,
      ...PRIMARY_NAV.filter((entry) => entry.section === "testing"),
    ],
  },
  {
    label: "Knowledge Assets",
    entries: PRIMARY_NAV.filter((entry) => entry.section === "knowledge"),
  },
  {
    label: "Settings & more",
    entries: SECONDARY_NAV.filter((entry) => entry.href !== "/help"),
  },
];

const FAQ: { q: string; a: string }[] = [
  {
    q: "Which model providers are supported?",
    a: "Any OpenAI-compatible API — OpenAI, DeepSeek, Qwen, Kimi, and self-hosted gateways. Add the provider under Settings → Providers, then select its models.",
  },
  {
    q: "What is the difference between review mode and direct mode?",
    a: "Review mode pauses after test-point extraction so a human approves each point before case generation; direct mode runs straight through. Both keep the full traceability chain — you can switch per batch.",
  },
  {
    q: "Do I need an embedding model?",
    a: "Only for knowledge-base features (Document Study retrieval, Knowledge Wiki, Partner knowledge). Plain test design works with just a chat model.",
  },
  {
    q: "Where do exported test cases go?",
    a: "The Case Library exports standard formats for test-management tools, and Test Docs assembles plans/reports you can download.",
  },
  {
    q: "Is my API key and data safe?",
    a: "Keys are stored server-side per account and never exposed to other users; each account's data is isolated in its own workspace.",
  },
  {
    q: "Why download a zip instead of installing from the store?",
    a: "The store build is the upstream release, and its major protocol can drift from the bsk CLI this server runs. The packaged zip is pinned to it (CLI 0.5 / protocol 1.9), so the extension connects on the first try. If it ever reports an outdated service, run bsk update and restart the daemon from the same settings page.",
  },
  {
    q: "Local mode or remote mode?",
    a: "Local mode: browser and server share one machine, so the extension talks to the local daemon directly — no pairing. Remote mode: the browser is elsewhere, so copy the one-use pairing link (valid for 5 minutes) into the extension's connection settings. Switch modes under Settings → Web automation.",
  },
  {
    q: "Which page should I start on?",
    a: "Have a requirement document? Start with Document Study and align on scope first. Only a sentence or a user story? Go straight to Test Design. Want the agent to drive a browser or build regression? Start from Web Automation.",
  },
];

const TOC: { href: string; label: string }[] = [
  { href: "#help-setup", label: "Setup" },
  { href: "#help-flow", label: "First workflow" },
  { href: "#help-map", label: "Feature map" },
  { href: "#help-faq", label: "FAQ" },
];

function HelpPageContent() {
  const { t } = useTranslation();
  const searchParams = useSearchParams();
  const welcome = searchParams.get("welcome") === "1";

  const [readiness, setReadiness] = useState<SettingsReadinessSnapshot | null>(null);
  const [readinessError, setReadinessError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchSettingsReadiness()
      .then((snapshot) => {
        if (!cancelled) setReadiness(snapshot);
      })
      .catch(() => {
        if (!cancelled) setReadinessError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Anything the install needs, plus anything already configured that now
  // fails. An optional service nobody set up is not a fault and stays out.
  // Blockers and warnings are kept apart: "4/4 required ready" followed by an
  // amber row reads as a contradiction unless the two groups are labelled.
  const attentionRows =
    readiness?.rows.filter((row) => readinessRowSeverity(row) !== null) ?? [];
  const blockers = attentionRows.filter(
    (row) => readinessRowSeverity(row) === "blocker",
  );
  const requiredRows = readiness?.rows.filter((row) => row.required) ?? [];
  const requiredReady = requiredRows.filter((row) =>
    USABLE_READINESS_STATES.has(row.state),
  ).length;

  return (
    <div className="mx-auto flex h-full w-full max-w-4xl flex-col gap-8 overflow-y-auto p-4 pb-16 lg:p-8">
      {/* Header */}
      <header>
        <span className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground">
          <LifeBuoy className="h-3.5 w-3.5 text-primary" aria-hidden />
          {t("Beginner's guide")}
        </span>
        <h1 className="font-serif text-2xl font-semibold tracking-tight text-foreground lg:text-3xl">
          {t("Your first ten minutes with Potens")}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          {t(
            "First model key, first generated cases, first automated regression — walk this once and you own the platform.",
          )}
        </p>
      </header>

      {/* Welcome banner for fresh registrants */}
      {welcome && (
        <p className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          {t(
            "🎉 Account created — welcome! Work through the four steps below; the whole setup takes about two minutes.",
          )}
        </p>
      )}

      {/* Section jump bar — the page is long, and a reader arrives knowing
          which of the four stops they need. */}
      <nav
        aria-label={t("Help sections")}
        className="sticky top-0 z-20 -mx-4 flex flex-wrap gap-2 border-b border-border/60 bg-background/90 px-4 py-2 backdrop-blur lg:-mx-8 lg:px-8"
      >
        {TOC.map((item) => (
          <a
            key={item.href}
            href={item.href}
            className="rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
          >
            {t(item.label)}
          </a>
        ))}
      </nav>

      {/* Setup */}
      <section aria-labelledby="help-setup">
        <h2 id="help-setup" className="text-base font-semibold text-foreground">
          {t("Get configured")}
        </h2>
        <p className="mb-4 mt-1 text-xs leading-relaxed text-muted-foreground">
          {t(
            "Steps 1 and 2 are mandatory. Step 3 only matters for Web automation — skip it today and add it when you need it. Step 4 proves the chain works end to end.",
          )}
        </p>
        <ol className="grid gap-3 sm:grid-cols-2">
          {SETUP_STEPS.map((step, index) => {
            const tag = TAG_STYLES[step.tone];
            return (
              <li
                key={step.title}
                className="flex flex-col rounded-2xl border border-border bg-card p-5"
              >
                <div className="mb-3 flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-primary">
                      <step.icon className="h-4 w-4" aria-hidden />
                    </span>
                    <span className="text-xs font-medium tabular-nums text-muted-foreground">
                      {t("Step {{n}}", { n: index + 1 })}
                    </span>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-medium leading-tight ${tag.className}`}
                  >
                    {t(tag.label)}
                  </span>
                </div>
                <h3 className="text-sm font-semibold text-foreground">
                  {t(step.title)}
                </h3>
                <p className="mt-1.5 flex-1 text-xs leading-relaxed text-muted-foreground">
                  {t(step.desc)}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {step.actions.map((action) => (
                    <Link
                      key={action.href}
                      href={action.href}
                      className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                    >
                      {t(action.label)}
                      <ArrowRight className="h-3 w-3" aria-hidden />
                    </Link>
                  ))}
                </div>
              </li>
            );
          })}
        </ol>

        {/* Live readiness self-check, folded into the setup stop so "done" is
            measured right where the steps are, not on another page. */}
        <div className="mt-3 rounded-2xl border border-border bg-card p-5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">
              {t("Configuration self-check")}
            </h3>
            <Link
              href="/settings"
              className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
            >
              {t("Open full settings")}
              <ArrowRight className="h-3 w-3" aria-hidden />
            </Link>
          </div>
          {readiness === null && !readinessError && (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              {t("Checking your configuration…")}
            </p>
          )}
          {readinessError && (
            <p className="text-xs text-muted-foreground">
              {t("Could not run the self-check — open Settings to review configuration.")}
            </p>
          )}
          {readiness && (
            <>
              {requiredRows.length > 0 && (
                <p className="mb-2 text-xs tabular-nums text-muted-foreground">
                  {t("{{done}} of {{total}} required services ready", {
                    done: requiredReady,
                    total: requiredRows.length,
                  })}
                </p>
              )}
              {blockers.length === 0 && (
                <p className="flex items-center gap-2 text-sm text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" aria-hidden />
                  {t("All required services are configured — you are ready to generate.")}
                </p>
              )}
              {attentionRows.length > 0 && (
                <>
                  <p className="mb-1.5 mt-3 text-xs text-muted-foreground">
                    {blockers.length > 0
                      ? t("Blocking generation — fix these first:")
                      : t("Configured but currently unavailable — generation still works without them:")}
                  </p>
                  <ul className="space-y-2">
                    {attentionRows.slice(0, 5).map((row) => {
                      const href = readinessRowHref(row.id);
                      const isBlocker = readinessRowSeverity(row) === "blocker";
                      return (
                        <li key={row.id} className="flex items-center gap-2 text-sm">
                          <CircleAlert
                            className={`h-4 w-4 shrink-0 ${
                              isBlocker
                                ? "text-destructive"
                                : "text-amber-600 dark:text-amber-400"
                            }`}
                            aria-hidden
                          />
                          <span className="min-w-0 flex-1 truncate text-foreground">
                            {row.label}
                          </span>
                          {!isBlocker && (
                            <span className="shrink-0 rounded-full border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground">
                              {t("Optional")}
                            </span>
                          )}
                          {href && (
                            <Link
                              href={href}
                              className="shrink-0 text-xs text-primary hover:underline"
                            >
                              {t("Fix")}
                            </Link>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </>
          )}
        </div>
      </section>

      {/* First workflow */}
      <section aria-labelledby="help-flow">
        <h2 id="help-flow" className="text-base font-semibold text-foreground">
          {t("Your first testing workflow")}
        </h2>
        <p className="mb-4 mt-1 text-xs text-muted-foreground">
          {t(
            "Five surfaces, one straight line from a requirement to shippable test assets.",
          )}
        </p>
        <ol className="space-y-2">
          {WORKFLOW.map((item, index) => (
            <li key={item.title}>
              <Link
                href={item.href}
                className="group flex items-start gap-3 rounded-2xl border border-border bg-card p-4 transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
              >
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold tabular-nums text-primary">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-foreground">
                    {t(item.title)}
                  </span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                    {t(item.desc)}
                  </span>
                </span>
                <ArrowRight
                  className="mt-1.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                  aria-hidden
                />
              </Link>
            </li>
          ))}
        </ol>

        {/* Cases are mile one; this card is the signpost to mile two. */}
        <div className="mt-3 rounded-2xl border border-primary/30 bg-gradient-to-br from-primary/10 via-card to-card p-5">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
              <Rocket className="h-4 w-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  {t("Automation is live")}
                </h3>
                <span className="inline-flex items-center rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10px] font-medium leading-none text-primary">
                  {t("Shipped")}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {t(
                  "Cases are not the finish line. Approved test points turn into Web automation scripts and API cases — Playwright generated from a real browser session, API cases verified against the live service.",
                )}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link
                  href="/automation"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background/70 px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-muted"
                >
                  <MonitorSmartphone className="h-3.5 w-3.5 text-primary" aria-hidden />
                  {t("Web Automation")}
                  <ArrowRight className="h-3 w-3" aria-hidden />
                </Link>
                <Link
                  href="/api-automation"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background/70 px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-muted"
                >
                  <Code2 className="h-3.5 w-3.5 text-primary" aria-hidden />
                  {t("API automation")}
                  <ArrowRight className="h-3 w-3" aria-hidden />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Feature map */}
      <section aria-labelledby="help-map">
        <h2 id="help-map" className="text-base font-semibold text-foreground">
          {t("What every menu entry does")}
        </h2>
        <p className="mb-4 mt-1 text-xs text-muted-foreground">
          {t("Grouped the way the sidebar is — one line on what each entry is for.")}
        </p>
        <div className="space-y-5">
          {MAP_SECTIONS.map((section) => (
            <div key={section.label}>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t(section.label)}
              </h3>
              <div className="grid gap-2 sm:grid-cols-2">
                {section.entries.map((entry) => (
                  <Link
                    key={entry.href}
                    href={entry.href}
                    className="flex items-start gap-3 rounded-xl border border-border bg-card px-4 py-3 transition-colors hover:border-primary/40 hover:bg-muted"
                  >
                    <entry.icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-foreground">
                        {t(entry.label)}
                      </span>
                      {entry.tooltipKey && (
                        <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                          {t(entry.tooltipKey)}
                        </span>
                      )}
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section aria-labelledby="help-faq">
        <h2 id="help-faq" className="text-base font-semibold text-foreground">
          {t("Common questions")}
        </h2>
        <p className="mb-4 mt-1 text-xs text-muted-foreground">
          {t("The questions the first week actually produces.")}
        </p>
        <div className="space-y-2">
          {FAQ.map((item, index) => (
            <details
              key={item.q}
              open={index === 0}
              className="group rounded-xl border border-border bg-card px-4 py-3 open:border-primary/30 open:bg-muted/40"
            >
              {/* A bare <summary> reads as a heading, not a control — the
                  rotating chevron is the only affordance saying "click me". */}
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium text-foreground marker:hidden">
                <span className="min-w-0">{t(item.q)}</span>
                <ChevronDown
                  className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180"
                  aria-hidden
                />
              </summary>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                {t(item.a)}
              </p>
            </details>
          ))}
        </div>
      </section>

      {/* Where to go next */}
      <div className="grid gap-3 sm:grid-cols-2">
        <Link
          href="/chat"
          className="group flex items-start gap-3 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-muted"
        >
          <MessageSquare className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-foreground">
              {t("Stuck? Ask in a conversation")}
            </span>
            <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
              {t(
                "Describe where you got stuck — the agent walks you through the step, or does it with you.",
              )}
            </span>
          </span>
          <ArrowRight
            className="mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
            aria-hidden
          />
        </Link>
        <Link
          href="/showcase"
          className="group flex items-start gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-4 transition-colors hover:bg-primary/10"
        >
          <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-foreground">
              {t("See the full capability tour")}
            </span>
            <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
              {t("Core features, signature capabilities and engineering highlights, on one page.")}
            </span>
          </span>
          <ArrowRight
            className="mt-1 h-4 w-4 shrink-0 text-primary transition-transform group-hover:translate-x-0.5"
            aria-hidden
          />
        </Link>
      </div>
    </div>
  );
}

export default function HelpPage() {
  return (
    <Suspense>
      <HelpPageContent />
    </Suspense>
  );
}
