"use client";

import Link from "next/link";
import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Globe,
  Layers,
  Lock,
  Network,
  ShieldCheck,
} from "lucide-react";

/**
 * `/showcase` — the public product page.
 *
 * The page argues one thing, and it is the thing this product actually does
 * differently: **quality here means every artefact can be traced back**. A
 * test point is pinned to a sentence in the source, the server compares the
 * quote itself, an assertion carries a strength level and a stated origin,
 * and where the source is silent nothing is generated at all.
 *
 * So the page is built as an evidence chain rather than a feature list:
 *
 *   1. hero          → the promise, plus a real review card (not a mock browser)
 *   2. band          → the four surfaces, one line each
 *   3. chain         → one requirement, four artefacts, and one thing that was
 *                      deliberately *not* generated
 *   4. gates         → the three places where a claim has to survive: quote,
 *                      assertion strength, unresolved questions
 *   5. automation    → what both ends do, and the floor they share (envs, guards)
 *   6. impact        → a change note lands on the source layer; only the cases
 *                      hanging on that sentence are named
 *   7. operations    → governance and deployment facts, one line each
 *   8. CTA
 *
 * Copy rules learned the hard way on this page: no self-measured percentages,
 * no "100%", no engine counts. Those read as advertising and invite disbelief.
 * Every claim below is checkable in the codebase — quote verification, the
 * 0–4 assertion scale, the publish gate, the seven importers, the nine rule
 * strategies, production read-only with approval, quarantine of flaky cases.
 *
 * It is a *product* page: no course marketing, no consultant funnel. The only
 * call to action is 体验 and it opens the workspace directly.
 */

/**
 * Split a headline into clause-sized pieces so a narrow screen breaks between
 * clauses instead of mid-word (Chinese has no spaces, so the browser is free
 * to split "用例|出" without this). Each piece renders as its own
 * `inline-block`: unbreakable inside, wrappable between.
 */
function splitClauses(text: string): string[] {
  const parts = text.match(/[^，。.!?]+[，。.!?]?\s*/g);
  return parts && parts.length ? parts : [text];
}

function renderClauses(text: string) {
  const clauses = splitClauses(text);
  return clauses.map((clause, i) => {
    const body = clause.trimEnd();
    const needsSpace = i < clauses.length - 1 && /[.!?,]$/.test(body);
    return (
      <Fragment key={i}>
        <span className="inline-block whitespace-nowrap">{body}</span>
        {needsSpace ? " " : null}
      </Fragment>
    );
  });
}

/** Small label above each section heading — the page's table of contents. */
function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-2.5 text-[11px] font-medium tracking-[0.16em] text-primary/80">{children}</p>
  );
}

/* -------------------------------------------------------------------------
 * Data. Everything with a `key` is translated; the fallback is the English
 * source string, so a missing locale never blanks the page.
 * ---------------------------------------------------------------------- */

/** Four surfaces, one line each. Not a metrics strip — a map of the product. */
const BAND: { tKey: string; tFb: string; dKey: string; dFb: string }[] = [
  {
    tKey: "showcase.band.1t",
    tFb: "Design",
    dKey: "showcase.band.1d",
    dFb: "Pick what to test, not more of it",
  },
  {
    tKey: "showcase.band.2t",
    tFb: "Review",
    dKey: "showcase.band.2d",
    dFb: "Approve, rewrite or reject, one by one",
  },
  {
    tKey: "showcase.band.3t",
    tFb: "Cases",
    dKey: "showcase.band.3d",
    dFb: "Exported with their source quotes",
  },
  {
    tKey: "showcase.band.4t",
    tFb: "Automation",
    dKey: "showcase.band.4d",
    dFb: "Web and API, run inside an environment",
  },
];

/**
 * Assertion strength (services/apiauto/quality.py). The scale is the reason
 * "passed" can mean something here: a case that only checks a status code
 * scores 1 and is not publishable by default.
 */
const LEVELS: string[] = [
  "showcase.g2.l0",
  "showcase.g2.l1",
  "showcase.g2.l2",
  "showcase.g2.l3",
  "showcase.g2.l4",
];

const LEVEL_FB = ["No assertion", "Status only", "Business code", "Data values", "Cross-step"];

/** Where a quote can come from — the three verification outcomes. */
const QUOTE_STATES: { key: string; fb: string; tone: "ok" | "warn" | "bad" }[] = [
  { key: "showcase.g1.s1", fb: "Verified", tone: "ok" },
  { key: "showcase.g1.s2", fb: "Partial match", tone: "warn" },
  { key: "showcase.g1.s3", fb: "Unverified → queued", tone: "bad" },
];

const TONE: Record<string, string> = {
  ok: "bg-emerald-600",
  warn: "bg-amber-500",
  bad: "bg-destructive",
};

const WEB_STEPS: { key: string; fb: string }[] = [
  { key: "showcase.auto.web.s1", fb: "Explore the real pages" },
  { key: "showcase.auto.web.s2", fb: "Record pages, elements, flows" },
  { key: "showcase.auto.web.s3", fb: "Generate the scripts" },
  { key: "showcase.auto.web.s4", fb: "Validate in a sandbox" },
];

const API_STEPS: { key: string; fb: string }[] = [
  { key: "showcase.auto.api.s1", fb: "Import the interface docs" },
  { key: "showcase.auto.api.s2", fb: "Rules generate first" },
  { key: "showcase.auto.api.s3", fb: "AI fills the gaps" },
  { key: "showcase.auto.api.s4", fb: "Run, then repair" },
];

/** Six cases out of a batch: three hang on the changed sentence, three do not. */
const IMPACT_CASES: { id: string; key: string; fb: string; touched: boolean }[] = [
  { id: "TC-CART-001-03", key: "showcase.impact.c1", fb: "Boundary: 99 items", touched: true },
  { id: "TC-CART-001-04", key: "showcase.impact.c2", fb: "101 items rejected", touched: true },
  { id: "TC-CART-003-05", key: "showcase.impact.c3", fb: "Typed 999 items", touched: true },
  { id: "TC-CART-003-01", key: "showcase.impact.c4", fb: "Press + adds one", touched: false },
  { id: "TC-CART-003-04", key: "showcase.impact.c5", fb: "Invalid input restored", touched: false },
  { id: "TC-CART-004-02", key: "showcase.impact.c6", fb: "Clear invalid items", touched: false },
];

const OPS_GOV: { key: string; fb: string }[] = [
  { key: "showcase.ops.gov1", fb: "Coverage of interfaces with no validated case" },
  { key: "showcase.ops.gov2", fb: "Flaky cases quarantined automatically" },
  { key: "showcase.ops.gov3", fb: "Defect drafts from failed runs" },
  { key: "showcase.ops.gov4", fb: "Production writes need approval" },
  { key: "showcase.ops.gov5", fb: "An audit entry for every change" },
];

const OPS_ENG: { key: string; fb: string }[] = [
  { key: "showcase.ops.eng1", fb: "Self-hosted, one container" },
  { key: "showcase.ops.eng2", fb: "Any OpenAI-compatible model" },
  { key: "showcase.ops.eng3", fb: "Per-user isolation" },
  { key: "showcase.ops.eng4", fb: "Pluggable retrieval engine" },
];

export default function ShowcasePage() {
  const { t } = useTranslation();

  const ctaTitle = t("showcase.cta.title", { defaultValue: "Bring one requirement." });

  return (
    <div className="flex min-h-screen flex-col">
      {/* Top bar — no sign-in or register entry anywhere. */}
      <header className="sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-3 px-4 lg:px-6">
          <Link href="/showcase" className="flex min-w-0 items-center gap-2">
            <img src="/logo.svg" alt="Potens" className="h-7 w-7 shrink-0 select-none" draggable={false} />
            <span className="font-serif text-base font-semibold tracking-tight">Potens</span>
            <span aria-hidden className="ml-0.5 hidden h-3.5 w-px shrink-0 bg-border sm:inline-block" />
            <span className="hidden truncate text-[11.5px] font-normal text-muted-foreground sm:inline">
              {t("showcase.header.tagline", { defaultValue: "专注质量的智能测试平台" })}
            </span>
          </Link>
          <nav className="ml-auto flex shrink-0 items-center gap-0.5">
            <a
              href="#chain"
              className="hidden rounded-lg px-3 py-1.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground md:inline-flex"
            >
              {t("showcase.nav.chain", { defaultValue: "证据链" })}
            </a>
            <a
              href="#automation"
              className="hidden rounded-lg px-3 py-1.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground md:inline-flex"
            >
              {t("showcase.nav.automation", { defaultValue: "自动化" })}
            </a>
            <a
              href="#impact"
              className="hidden rounded-lg px-3 py-1.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground lg:inline-flex"
            >
              {t("showcase.nav.impact", { defaultValue: "需求变更" })}
            </a>
            <Link
              href="/chat"
              className="ml-1 rounded-lg bg-primary px-3.5 py-1.5 text-[13px] font-medium text-primary-foreground transition-opacity hover:opacity-90"
            >
              {t("showcase.nav.cta", { defaultValue: "体验" })}
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* ── Hero ────────────────────────────────────────────────────────
            Two columns from lg: the promise on the left, one real artefact on
            the right. The card is the product's most distinctive screen — a
            test point under review with its quote and its verification chip —
            drawn flat, without fake browser chrome. */}
        <section className="relative overflow-hidden border-b border-border">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(55%_45%_at_35%_0%,var(--primary)_0%,transparent_72%)] opacity-[0.06]"
          />
          <div className="relative mx-auto grid w-full max-w-6xl items-center gap-12 px-4 pb-12 pt-12 lg:grid-cols-[minmax(0,1.02fr)_minmax(0,0.98fr)] lg:gap-14 lg:px-6 lg:pb-16 lg:pt-20">
            <div>
              <h1 className="font-serif text-[2.1rem] font-semibold leading-[1.34] tracking-tight lg:text-[2.9rem] lg:leading-[1.28]">
                <span className="block">
                  {t("showcase.hero.line1", { defaultValue: "让测试更专注于质量，" })}
                </span>
                <span className="block">
                  {t("showcase.hero.line2", { defaultValue: "让质量有据可查。" })}
                </span>
              </h1>
              <p className="mt-6 max-w-md text-[15px] leading-8 text-muted-foreground">
                {t("showcase.hero.sub", {
                  defaultValue: "需求进，用例出，自动化跑通。人只做两件事：评审与决策。",
                })}
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  href="/chat"
                  className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-sm transition-all hover:opacity-90 hover:shadow-md"
                >
                  {t("showcase.hero.primaryCta", { defaultValue: "打开工作台" })}
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
                <a
                  href="#chain"
                  className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-5 py-2.5 text-sm font-medium transition-colors hover:bg-muted"
                >
                  {t("showcase.hero.secondaryCta", { defaultValue: "看一条证据链" })}
                </a>
              </div>
            </div>

            {/* One review card, drawn flat. Everything on it is a field the
                real screen shows: batch progress, the point, its quote, the
                server's verdict, the design method, the three decisions. */}
            <div className="relative">
              <div className="rounded-2xl border border-border bg-card p-4 shadow-sm lg:p-5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[11.5px] font-medium text-foreground">
                    {t("showcase.hero.card.kicker", { defaultValue: "测试点评审" })}
                  </span>
                  <span className="truncate text-[10.5px] text-muted-foreground">
                    {t("showcase.hero.card.batch", { defaultValue: "购物车 PRD v2.3" })}
                  </span>
                </div>
                <div className="mt-2.5 flex items-center gap-2">
                  <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                    <span className="block h-full w-[32%] rounded-full bg-primary/70" />
                  </span>
                  <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                    {t("showcase.hero.card.progress", { defaultValue: "12 / 38" })}
                  </span>
                </div>

                <div className="mt-4 rounded-xl border border-border bg-background p-3">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      TP-03
                    </span>
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                      <CheckCircle2 className="mr-1 inline h-2.5 w-2.5 align-[-1px]" aria-hidden />
                      {t("showcase.hero.card.verified", { defaultValue: "已校验" })}
                    </span>
                  </div>
                  <h2 className="mt-2 text-[13px] font-medium leading-[1.65]">
                    {t("showcase.hero.card.title", {
                      defaultValue: "数量为 1 时点「−」，数量不变且商品不被删除",
                    })}
                  </h2>
                  <blockquote className="mt-2 border-l-2 border-primary/35 pl-2 text-[11px] leading-relaxed text-muted-foreground">
                    {t("showcase.hero.card.quote", { defaultValue: "「数量不得低于 1。」" })}
                    <span className="mt-0.5 block text-[10px] text-muted-foreground/70">
                      {t("showcase.hero.card.source", { defaultValue: "PRD 购物车 v2.3 · 4.3" })}
                    </span>
                  </blockquote>
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                    <span className="rounded border border-border px-1.5 py-0.5">
                      {t("showcase.hero.card.m1", { defaultValue: "边界值" })}
                    </span>
                    <span className="rounded border border-border px-1.5 py-0.5">
                      {t("showcase.hero.card.m2", { defaultValue: "P1" })}
                    </span>
                    <span className="rounded border border-border px-1.5 py-0.5">
                      {t("showcase.hero.card.m3", { defaultValue: "界面" })}
                    </span>
                  </div>
                </div>

                <div className="mt-3 flex items-center gap-1.5 text-[11px]">
                  <span className="rounded-md bg-primary/10 px-2.5 py-1 font-medium text-primary">
                    {t("showcase.hero.card.approve", { defaultValue: "通过" })}
                  </span>
                  <span className="rounded-md border border-border px-2.5 py-1 text-muted-foreground">
                    {t("showcase.hero.card.rewrite", { defaultValue: "改写" })}
                  </span>
                  <span className="rounded-md border border-border px-2.5 py-1 text-muted-foreground">
                    {t("showcase.hero.card.reject", { defaultValue: "驳回" })}
                  </span>
                </div>
              </div>

              <p className="mt-2.5 flex items-start gap-2 rounded-xl border border-dashed border-border bg-card/60 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
                <Lock className="mt-[2px] h-3 w-3 shrink-0 text-muted-foreground/70" aria-hidden />
                {t("showcase.hero.card.blocked", {
                  defaultValue: "另有 6 条挂在未澄清的问题上，暂不生成。",
                })}
              </p>
            </div>
          </div>
        </section>

        {/* ── Band ──────────────────────────────────────────────────────
            Four surfaces, not four metrics. A metrics strip invites the
            question "says who?"; a map tells the visitor where they are. */}
        <div className="border-b border-border bg-card/60">
          <dl className="mx-auto grid w-full max-w-6xl grid-cols-2 gap-y-6 px-4 py-6 sm:grid-cols-4 sm:divide-x sm:divide-border lg:px-6">
            {BAND.map((cell) => (
              <div key={cell.tKey} className="px-3 text-center sm:px-5">
                <dt className="font-serif text-[17px] font-semibold tracking-tight">
                  {t(cell.tKey, { defaultValue: cell.tFb })}
                </dt>
                <dd className="mt-1.5 text-[11.5px] leading-relaxed text-muted-foreground">
                  {t(cell.dKey, { defaultValue: cell.dFb })}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        {/* ── The chain ─────────────────────────────────────────────────
            The centrepiece. Four artefacts from one sentence of a real
            requirement, then — underneath, inside the same frame — the one
            thing the batch refused to generate. That refusal is the proof
            that the other four are not decoration. */}
        <section id="chain" className="mx-auto w-full max-w-6xl scroll-mt-16 px-4 pt-14 lg:px-6 lg:pt-20">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <div>
              <SectionLabel>{t("showcase.chain.eyebrow", { defaultValue: "一条需求" })}</SectionLabel>
              <h2 className="font-serif text-2xl font-semibold tracking-tight lg:text-3xl">
                {t("showcase.chain.title", { defaultValue: "一句原文，一路走到执行" })}
              </h2>
            </div>
            <span className="pb-1 text-[11px] text-muted-foreground">
              {t("showcase.chain.note", { defaultValue: "每一格都能在产品里点开核对" })}
            </span>
          </div>

          <div className="rounded-3xl border border-border bg-muted/40 p-3 lg:p-4">
            <ol className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
              {/* 01 — the source sentence, read-only */}
              <li className="relative flex flex-col rounded-2xl border border-border bg-card p-4">
                <div className="flex items-baseline justify-between gap-2 text-[11px]">
                  <span className="flex items-baseline gap-1.5">
                    <span className="font-mono text-[9.5px] text-muted-foreground/50">01</span>
                    <span className="font-medium text-muted-foreground">
                      {t("showcase.chain.s1.kind", { defaultValue: "原文" })}
                    </span>
                  </span>
                  <span className="truncate text-[10px] text-muted-foreground/70">
                    {t("showcase.chain.s1.meta", { defaultValue: "PRD · 4.3" })}
                  </span>
                </div>
                <p className="mt-3 text-[12.5px] leading-[1.85] text-foreground/80">
                  {t("showcase.chain.s1.before", {
                    defaultValue: "点击 + / − 调整数量，每次 1 件。输入非数字、负数、0 时，恢复为修改前的值。",
                  })}
                  <span className="whitespace-nowrap font-medium text-foreground underline decoration-primary/40 decoration-[1.5px] underline-offset-[3px]">
                    {t("showcase.chain.s1.mark", { defaultValue: "数量不得低于 1。" })}
                  </span>
                </p>
                <p className="mt-auto pt-3 text-[10.5px] text-muted-foreground">
                  {t("showcase.chain.s1.foot", { defaultValue: "只读 · 留版本 · 可引用" })}
                </p>
                <ArrowRight
                  aria-hidden
                  className="absolute -right-[19px] top-1/2 z-10 hidden h-3.5 w-3.5 -translate-y-1/2 text-primary/45 lg:block"
                />
              </li>

              {/* 02 — the point carved out of it, with the server's verdict */}
              <li className="relative flex flex-col rounded-2xl border border-border bg-card p-4">
                <div className="flex items-baseline justify-between gap-2 text-[11px]">
                  <span className="flex items-baseline gap-1.5">
                    <span className="font-mono text-[9.5px] text-muted-foreground/50">02</span>
                    <span className="font-medium text-muted-foreground">
                      {t("showcase.chain.s2.kind", { defaultValue: "测试点" })}
                    </span>
                  </span>
                  <span className="font-mono text-[10px] text-muted-foreground/70">TP-03</span>
                </div>
                <h3 className="mt-3 text-[12.5px] font-medium leading-[1.7]">
                  {t("showcase.chain.s2.title", {
                    defaultValue: "数量为 1 时点「−」，数量不变且商品不被删除",
                  })}
                </h3>
                <blockquote className="mt-2 border-l-2 border-primary/35 pl-2 text-[10.5px] leading-relaxed text-muted-foreground">
                  {t("showcase.chain.s2.quote", { defaultValue: "「数量不得低于 1。」" })}
                </blockquote>
                <p className="mt-2 flex items-center gap-1 text-[10.5px] text-emerald-700">
                  <CheckCircle2 className="h-3 w-3" aria-hidden />
                  {t("showcase.chain.s2.verified", { defaultValue: "出处已由服务端校验" })}
                </p>
                <p className="mt-auto pt-3 text-[10.5px] text-muted-foreground">
                  {t("showcase.chain.s2.foot", { defaultValue: "原文没写的预期标为推断" })}
                </p>
                <ArrowRight
                  aria-hidden
                  className="absolute -right-[19px] top-1/2 z-10 hidden h-3.5 w-3.5 -translate-y-1/2 text-primary/45 lg:block"
                />
              </li>

              {/* 03 — the case, expanded from an approved point */}
              <li className="relative flex flex-col rounded-2xl border border-border bg-card p-4">
                <div className="flex items-baseline justify-between gap-2 text-[11px]">
                  <span className="flex items-baseline gap-1.5">
                    <span className="font-mono text-[9.5px] text-muted-foreground/50">03</span>
                    <span className="font-medium text-muted-foreground">
                      {t("showcase.chain.s3.kind", { defaultValue: "用例" })}
                    </span>
                  </span>
                  <span className="truncate font-mono text-[10px] text-muted-foreground/70">
                    TC-CART-003-03
                  </span>
                </div>
                <dl className="mt-3 space-y-2 text-[11.5px] leading-relaxed">
                  <div>
                    <dt className="text-[10px] text-muted-foreground">
                      {t("showcase.chain.s3.preLabel", { defaultValue: "前置" })}
                    </dt>
                    <dd className="text-foreground/85">
                      {t("showcase.chain.s3.pre", { defaultValue: "购物车 1 件商品，数量 1" })}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-muted-foreground">
                      {t("showcase.chain.s3.stepLabel", { defaultValue: "步骤" })}
                    </dt>
                    <dd className="text-foreground/85">
                      {t("showcase.chain.s3.step", { defaultValue: "点「−」" })}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-muted-foreground">
                      {t("showcase.chain.s3.expLabel", { defaultValue: "期望" })}
                    </dt>
                    <dd className="text-foreground/85">
                      {t("showcase.chain.s3.exp", {
                        defaultValue: "仍为 1，商品不被删，「−」不可点",
                      })}
                    </dd>
                  </div>
                </dl>
                <p className="mt-auto pt-3 text-[10.5px] text-muted-foreground">
                  {t("showcase.chain.s3.foot", { defaultValue: "导出带「原文引用」列" })}
                </p>
                <ArrowRight
                  aria-hidden
                  className="absolute -right-[19px] top-1/2 z-10 hidden h-3.5 w-3.5 -translate-y-1/2 text-primary/45 lg:block"
                />
              </li>

              {/* 04 — the run, and what it leaves behind */}
              <li className="flex flex-col rounded-2xl border border-border bg-card p-4">
                <div className="flex items-baseline justify-between gap-2 text-[11px]">
                  <span className="font-medium text-muted-foreground">
                    {t("showcase.chain.s4.kind", { defaultValue: "运行" })}
                  </span>
                  <span className="truncate text-[10px] text-muted-foreground/70">
                    {t("showcase.chain.s4.meta", { defaultValue: "Web · Chrome · 测试" })}
                  </span>
                </div>
                <div className="mt-3 flex items-baseline gap-2">
                  <span className="inline-flex items-center rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700">
                    {t("showcase.chain.s4.result", { defaultValue: "通过 2.1s" })}
                  </span>
                  <span className="text-[10.5px] text-muted-foreground">
                    {t("showcase.chain.s4.steps", { defaultValue: "3 步 · 3 条断言" })}
                  </span>
                </div>
                <div className="mt-3">
                  <p className="text-[10px] text-muted-foreground">
                    {t("showcase.chain.s4.traceLabel", { defaultValue: "留痕" })}
                  </p>
                  <p className="text-[11.5px] text-foreground/85">
                    {t("showcase.chain.s4.trace", { defaultValue: "截图 · 录像 · trace" })}
                  </p>
                </div>
                <p className="mt-auto pt-3 text-[10.5px] text-muted-foreground">
                  {t("showcase.chain.s4.foot", { defaultValue: "失败可交 AI 定位，改动由人确认" })}
                </p>
              </li>
            </ol>

            {/* The refusal. Dashed, muted, and deliberately not a card among
                cards: this row is the boundary of what the batch will claim. */}
            <div className="mt-4 flex flex-col gap-2 rounded-2xl border border-dashed border-border bg-card/70 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
              <span className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-md bg-muted px-2 py-1 text-[10.5px] font-medium text-muted-foreground">
                <Lock className="h-3 w-3" aria-hidden />
                {t("showcase.chain.blocked.tag", { defaultValue: "未生成" })}
              </span>
              <p className="text-[11.5px] leading-relaxed text-foreground/80">
                {t("showcase.chain.blocked.text", {
                  defaultValue: "同一批里还有一条：Q1「直接输入超过库存的数怎么处理」，原文没写。",
                })}
              </p>
              <p className="text-[10.5px] text-muted-foreground sm:ml-auto sm:shrink-0">
                {t("showcase.chain.blocked.after", { defaultValue: "登记待澄清，卡住 5 条用例" })}
              </p>
            </div>
          </div>
        </section>

        {/* ── Gates ─────────────────────────────────────────────────────
            Three mechanisms, each a small diagram: the quote check, the
            assertion scale with its publish gate, and the block that stops
            guesswork. Same height, same caption rhythm. */}
        <section id="gates" className="mx-auto w-full max-w-6xl scroll-mt-16 px-4 pt-16 lg:px-6 lg:pt-24">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <div>
              <SectionLabel>{t("showcase.gates.eyebrow", { defaultValue: "质量在哪一步被守住" })}</SectionLabel>
              <h2 className="font-serif text-2xl font-semibold tracking-tight lg:text-3xl">
                {t("showcase.gates.title", { defaultValue: "三道门，都在生成之前" })}
              </h2>
            </div>
            <span className="pb-1 text-[11px] text-muted-foreground">
              {t("showcase.gates.note", { defaultValue: "过不了门，就不往下走" })}
            </span>
          </div>

          <div className="grid items-stretch gap-6 sm:grid-cols-2 lg:grid-cols-3 lg:gap-8">
            {/* Gate 1 — the quote, checked by the server */}
            <figure className="flex flex-col">
              <div className="flex flex-1 flex-col justify-center rounded-2xl bg-muted/45 p-4">
                <div className="rounded-lg border border-border bg-card px-2.5 py-2">
                  <p className="text-[11px] leading-relaxed text-foreground/80">
                    {t("showcase.g1.quote", { defaultValue: "「数量不得低于 1。」" })}
                  </p>
                  <p className="mt-1 text-[9.5px] text-muted-foreground/70">
                    {t("showcase.g1.source", { defaultValue: "PRD 购物车 v2.3 · 4.3" })}
                  </p>
                </div>
                <p className="my-1.5 text-center text-[9.5px] text-muted-foreground/60">
                  {t("showcase.g1.cmp", { defaultValue: "↓ 服务端比对原文" })}
                </p>
                <ul className="space-y-1">
                  {QUOTE_STATES.map((state) => (
                    <li
                      key={state.key}
                      className="flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5"
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${TONE[state.tone]}`} aria-hidden />
                      <span className="text-[10.5px] text-foreground/85">
                        {t(state.key, { defaultValue: state.fb })}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <figcaption className="mt-4">
                <h3 className="text-[13.5px] font-semibold">
                  {t("showcase.g1.title", { defaultValue: "引用先过服务端" })}
                </h3>
                <p className="mt-1.5 text-[12px] leading-relaxed text-muted-foreground">
                  {t("showcase.g1.note", {
                    defaultValue: "出处可以是需求、变更单、聊天记录、知识库或 Wiki；对不上就进待处理。",
                  })}
                </p>
              </figcaption>
            </figure>

            {/* Gate 2 — the 0–4 assertion scale and where publishing starts */}
            <figure className="flex flex-col">
              <div className="flex flex-1 flex-col justify-center rounded-2xl bg-muted/45 p-4">
                <ol className="space-y-1">
                  {LEVELS.map((key, i) => (
                    <Fragment key={key}>
                      <li className="flex items-center gap-2">
                        <span className="w-2.5 text-right font-mono text-[9.5px] text-muted-foreground/60">
                          {i}
                        </span>
                        <span
                          className={`flex-1 rounded-md border px-2.5 py-1.5 text-[10.5px] ${
                            i >= 2
                              ? "border-primary/25 bg-primary/5 text-foreground/90"
                              : "border-border bg-card text-muted-foreground"
                          }`}
                        >
                          {t(key, { defaultValue: LEVEL_FB[i] })}
                        </span>
                      </li>
                      {i === 1 && (
                        <li className="flex items-center gap-2 py-0.5" aria-hidden>
                          <span className="w-2.5" />
                          <span className="h-px flex-1 border-t border-dashed border-primary/50" />
                          <span className="text-[9px] font-medium text-primary">
                            {t("showcase.g2.gate", { defaultValue: "发布门槛" })}
                          </span>
                        </li>
                      )}
                    </Fragment>
                  ))}
                </ol>
              </div>
              <figcaption className="mt-4">
                <h3 className="text-[13.5px] font-semibold">
                  {t("showcase.g2.title", { defaultValue: "断言分 0–4 级" })}
                </h3>
                <p className="mt-1.5 text-[12px] leading-relaxed text-muted-foreground">
                  {t("showcase.g2.note", {
                    defaultValue: "P0/P1 默认要过业务断言——只验了 200，不算这条用例通过。",
                  })}
                </p>
              </figcaption>
            </figure>

            {/* Gate 3 — what stays unwritten */}
            <figure className="flex flex-col">
              <div className="flex flex-1 flex-col justify-center rounded-2xl bg-muted/45 p-4">
                <ul className="space-y-1">
                  <li className="flex items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5">
                    <span className="text-[10.5px] text-amber-900">
                      {t("showcase.g3.r1", { defaultValue: "待澄清 4 条" })}
                    </span>
                    <AlertTriangle className="h-3 w-3 shrink-0 text-amber-600" aria-hidden />
                  </li>
                  <li className="flex items-center justify-between gap-2 rounded-md border border-dashed border-border bg-card px-2.5 py-1.5">
                    <span className="text-[10.5px] text-muted-foreground">
                      {t("showcase.g3.r2", { defaultValue: "卡住 13 条用例" })}
                    </span>
                    <Lock className="h-3 w-3 shrink-0 text-muted-foreground/60" aria-hidden />
                  </li>
                  <li className="flex items-center justify-between gap-2 rounded-md border border-primary/25 bg-primary/5 px-2.5 py-1.5">
                    <span className="text-[10.5px] text-foreground/85">
                      {t("showcase.g3.r3", { defaultValue: "其余 25 条照常生成" })}
                    </span>
                    <CheckCircle2 className="h-3 w-3 shrink-0 text-primary" aria-hidden />
                  </li>
                </ul>
              </div>
              <figcaption className="mt-4">
                <h3 className="text-[13.5px] font-semibold">
                  {t("showcase.g3.title", { defaultValue: "没依据，就不写" })}
                </h3>
                <p className="mt-1.5 text-[12px] leading-relaxed text-muted-foreground">
                  {t("showcase.g3.note", {
                    defaultValue: "原文没写清的登记为待澄清，挂在上面的用例一条都不生成，等产品回答。",
                  })}
                </p>
              </figcaption>
            </figure>
          </div>
        </section>

        {/* ── Automation ────────────────────────────────────────────────
            Two ends, one floor. The panels are lists of what actually happens,
            not adjectives; the strip underneath is the part both share and
            neither can skip. */}
        <section id="automation" className="mx-auto w-full max-w-6xl scroll-mt-16 px-4 pt-16 lg:px-6 lg:pt-24">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <div>
              <SectionLabel>{t("showcase.auto.eyebrow", { defaultValue: "自动化" })}</SectionLabel>
              <h2 className="font-serif text-2xl font-semibold tracking-tight lg:text-3xl">
                {t("showcase.auto.title", { defaultValue: "从用例，到真能跑起来" })}
              </h2>
            </div>
            <span className="pb-1 text-[11px] text-muted-foreground">
              {t("showcase.auto.note", { defaultValue: "Web 与接口，共用一套环境" })}
            </span>
          </div>

          <div className="grid gap-5 lg:grid-cols-2 lg:gap-6">
            <div className="rounded-2xl border border-border bg-card p-5">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Globe className="h-3.5 w-3.5" aria-hidden />
                </span>
                <h3 className="font-serif text-[15px] font-semibold tracking-tight">
                  {t("showcase.auto.web.title", { defaultValue: "Web" })}
                </h3>
                <span className="ml-auto text-[10.5px] text-muted-foreground">Playwright</span>
              </div>
              <ol className="relative mt-4 space-y-2 pl-4">
                <span aria-hidden className="absolute bottom-2 left-[3px] top-2 w-px bg-border" />
                {WEB_STEPS.map((step) => (
                  <li key={step.key} className="relative">
                    <span
                      aria-hidden
                      className="absolute -left-4 top-[10px] h-1.5 w-1.5 rounded-full bg-primary/50"
                    />
                    <span className="block rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-[12px] text-foreground/85">
                      {t(step.key, { defaultValue: step.fb })}
                    </span>
                  </li>
                ))}
              </ol>
              <p className="mt-3.5 text-[11.5px] leading-relaxed text-muted-foreground">
                {t("showcase.auto.web.note", {
                  defaultValue: "脚本按页面和流程生成；页面一变，先重跑校验，再交给 AI 修。",
                })}
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-5">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Network className="h-3.5 w-3.5" aria-hidden />
                </span>
                <h3 className="font-serif text-[15px] font-semibold tracking-tight">
                  {t("showcase.auto.api.title", { defaultValue: "接口" })}
                </h3>
                <span className="ml-auto text-[10.5px] text-muted-foreground">
                  {t("showcase.auto.api.meta", { defaultValue: "7 种文档" })}
                </span>
              </div>
              <ol className="relative mt-4 space-y-2 pl-4">
                <span aria-hidden className="absolute bottom-2 left-[3px] top-2 w-px bg-border" />
                {API_STEPS.map((step) => (
                  <li key={step.key} className="relative">
                    <span
                      aria-hidden
                      className="absolute -left-4 top-[10px] h-1.5 w-1.5 rounded-full bg-primary/50"
                    />
                    <span className="block rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-[12px] text-foreground/85">
                      {t(step.key, { defaultValue: step.fb })}
                    </span>
                  </li>
                ))}
              </ol>
              <p className="mt-3.5 text-[11.5px] leading-relaxed text-muted-foreground">
                {t("showcase.auto.api.note", {
                  defaultValue:
                    "OpenAPI、Swagger、Postman、Apifox、YApi、HAR、cURL 都能导。规则引擎先铺底，AI 只补规则铺不到的。",
                })}
              </p>
            </div>
          </div>

          <dl className="mt-5 grid gap-4 rounded-2xl bg-muted/45 px-5 py-4 sm:grid-cols-2">
            <div>
              <dt className="text-[10.5px] font-medium tracking-wide text-muted-foreground">
                {t("showcase.auto.floor.envLabel", { defaultValue: "环境" })}
              </dt>
              <dd className="mt-1 text-[12px] leading-relaxed text-foreground/85">
                {t("showcase.auto.floor.env", {
                  defaultValue: "应用 → 环境（测试 / 预发 / 生产）→ 变量、登录方式、账号，各自独立",
                })}
              </dd>
            </div>
            <div>
              <dt className="text-[10.5px] font-medium tracking-wide text-muted-foreground">
                {t("showcase.auto.floor.guardLabel", { defaultValue: "边界" })}
              </dt>
              <dd className="mt-1 text-[12px] leading-relaxed text-foreground/85">
                {t("showcase.auto.floor.guard", {
                  defaultValue: "生产默认只读，写操作需审批；出网白名单；修复只改请求，不改断言",
                })}
              </dd>
            </div>
          </dl>
        </section>

        {/* ── Impact ────────────────────────────────────────────────────
            The compounding half of the story: because points hang on quotes,
            a change note can name exactly which cases need new data. */}
        <section id="impact" className="mx-auto w-full max-w-6xl scroll-mt-16 px-4 pt-16 lg:px-6 lg:pt-24">
          <div className="mb-8">
            <SectionLabel>{t("showcase.impact.eyebrow", { defaultValue: "需求变更" })}</SectionLabel>
            <h2 className="font-serif text-2xl font-semibold tracking-tight lg:text-3xl">
              {t("showcase.impact.title", { defaultValue: "只重写牵涉那句话的用例" })}
            </h2>
          </div>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-6">
            {/* Left: the change lands on the source layer */}
            <div className="rounded-2xl border border-border bg-card p-5">
              <div className="flex items-baseline justify-between gap-2 text-[11px]">
                <span className="font-medium text-muted-foreground">
                  {t("showcase.impact.change.kind", { defaultValue: "变更单" })}
                </span>
                <span className="font-mono text-[10px] text-muted-foreground/70">CHG-20261015</span>
              </div>
              <p className="mt-2.5 text-[13px] leading-relaxed">
                {t("showcase.impact.change.text", {
                  defaultValue: "单商品数量上限：99 → 999",
                })}
              </p>

              <div className="mt-4 space-y-1">
                <div className="flex items-baseline justify-between rounded-lg border border-border bg-background px-2.5 py-2">
                  <span className="text-[11px] text-foreground/85">
                    {t("showcase.impact.layer1", { defaultValue: "测试资产" })}
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    {t("showcase.impact.layer1n", { defaultValue: "测试点 · 用例 · 脚本" })}
                  </span>
                </div>
                <div className="flex items-baseline justify-between rounded-lg border border-border bg-background px-2.5 py-2">
                  <span className="text-[11px] text-foreground/85">
                    {t("showcase.impact.layer2", { defaultValue: "知识" })}
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    {t("showcase.impact.layer2n", { defaultValue: "规则 · 场景 · 术语" })}
                  </span>
                </div>
                <div className="flex items-baseline justify-between rounded-lg border border-primary/25 bg-primary/5 px-2.5 py-2">
                  <span className="text-[11px] font-medium text-foreground">
                    {t("showcase.impact.layer3", { defaultValue: "原文" })}
                  </span>
                  <span className="text-[10px] text-primary">
                    {t("showcase.impact.change.where", { defaultValue: "变更落在这里" })}
                  </span>
                </div>
              </div>
            </div>

            {/* Right: exactly which cases are named */}
            <div className="overflow-hidden rounded-2xl border border-border bg-card">
              <div className="flex items-baseline justify-between gap-3 border-b border-border px-4 py-3">
                <h3 className="text-[11.5px] font-medium">
                  {t("showcase.impact.cases", { defaultValue: "被点名的用例" })}
                </h3>
                <span className="text-[10.5px] tabular-nums text-muted-foreground">
                  {t("showcase.impact.casesMeta", { defaultValue: "3 / 15 条" })}
                </span>
              </div>
              <ul className="divide-y divide-border">
                {IMPACT_CASES.map((item) => (
                  <li key={item.id} className="flex items-center gap-2.5 px-4 py-2">
                    <span
                      aria-hidden
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        item.touched ? "bg-primary" : "bg-border"
                      }`}
                    />
                    <span className="hidden w-[100px] shrink-0 font-mono text-[10px] text-muted-foreground sm:block">
                      {item.id}
                    </span>
                    <span
                      className={`min-w-0 flex-1 truncate text-[11.5px] ${
                        item.touched ? "text-foreground" : "text-muted-foreground"
                      }`}
                    >
                      {t(item.key, { defaultValue: item.fb })}
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[9.5px] ${
                        item.touched
                          ? "bg-primary/10 font-medium text-primary"
                          : "text-muted-foreground/70"
                      }`}
                    >
                      {item.touched
                        ? t("showcase.impact.need", { defaultValue: "重写数据" })
                        : t("showcase.impact.safe", { defaultValue: "不动" })}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="flex items-center gap-1.5 border-t border-border px-4 py-2.5 text-[10.5px] text-muted-foreground">
                <Layers className="h-3 w-3 shrink-0" aria-hidden />
                {t("showcase.impact.foot", {
                  defaultValue: "已评审过的其余用例不复核，也不重新生成。",
                })}
              </p>
            </div>
          </div>
        </section>

        {/* ── Operations ────────────────────────────────────────────────
            The unglamorous half of a test platform, and the half a buyer asks
            about. Two columns, no cards, one line each. */}
        <section id="ops" className="mx-auto w-full max-w-6xl scroll-mt-16 px-4 pt-16 lg:px-6 lg:pt-24">
          <div className="mb-7">
            <SectionLabel>{t("showcase.ops.eyebrow", { defaultValue: "长期运行" })}</SectionLabel>
            <h2 className="font-serif text-2xl font-semibold tracking-tight lg:text-3xl">
              {t("showcase.ops.title", { defaultValue: "每天跑下去，靠的是这些" })}
            </h2>
          </div>
          <div className="grid gap-8 border-t border-border pt-6 sm:grid-cols-2 lg:gap-16">
            <div>
              <h3 className="text-[10.5px] font-medium tracking-[0.14em] text-muted-foreground">
                {t("showcase.ops.gov", { defaultValue: "治理" })}
              </h3>
              <ul className="mt-3 space-y-2">
                {OPS_GOV.map((item) => (
                  <li key={item.key} className="flex gap-2.5 text-[12.5px] leading-relaxed">
                    <span aria-hidden className="mt-[8px] h-1 w-1 shrink-0 rounded-full bg-primary/50" />
                    <span className="text-foreground/85">{t(item.key, { defaultValue: item.fb })}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="text-[10.5px] font-medium tracking-[0.14em] text-muted-foreground">
                {t("showcase.ops.eng", { defaultValue: "部署" })}
              </h3>
              <ul className="mt-3 space-y-2">
                {OPS_ENG.map((item) => (
                  <li key={item.key} className="flex gap-2.5 text-[12.5px] leading-relaxed">
                    <span aria-hidden className="mt-[8px] h-1 w-1 shrink-0 rounded-full bg-primary/50" />
                    <span className="text-foreground/85">{t(item.key, { defaultValue: item.fb })}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* ── CTA ──────────────────────────────────────────────────────── */}
        <section className="mx-auto w-full max-w-6xl px-4 py-16 lg:px-6 lg:py-20">
          <div className="relative overflow-hidden rounded-3xl border border-border bg-card px-6 py-11 text-center lg:px-12 lg:py-14">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(50%_60%_at_50%_100%,var(--primary)_0%,transparent_70%)] opacity-[0.06]"
            />
            <div className="relative">
              <h2 className="mx-auto max-w-xl font-serif text-2xl font-semibold tracking-tight lg:text-3xl">
                {renderClauses(ctaTitle)}
              </h2>
              <p className="mx-auto mt-3.5 max-w-md text-sm leading-relaxed text-muted-foreground">
                {t("showcase.cta.sub", {
                  defaultValue: "生成测试点，逐条评审，导出用例，交给自动化。",
                })}
              </p>
              <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                <Link
                  href="/chat"
                  className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-sm transition-all hover:opacity-90 hover:shadow-md"
                >
                  {t("showcase.cta.button", { defaultValue: "打开工作台" })}
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
                <a
                  href="#chain"
                  className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-medium transition-colors hover:bg-muted"
                >
                  {t("showcase.cta.secondary", { defaultValue: "再看一遍证据链" })}
                </a>
              </div>
              <p className="mt-6 inline-flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
                <ShieldCheck className="h-3 w-3" aria-hidden />
                {t("showcase.cta.foot", { defaultValue: "可私有化部署 · 模型可换 · 按用户隔离" })}
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* Footer — brand and anchors only; no auth entry */}
      <footer className="border-t border-border">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-xs text-muted-foreground lg:px-6">
          <span className="inline-flex items-center gap-2">
            <img src="/logo.svg" alt="" className="h-4 w-4 select-none" draggable={false} />
            {t("brand.tagline", { defaultValue: "Potens · 智能测试平台" })}
          </span>
          <span className="inline-flex items-center gap-4">
            <a href="#chain" className="hover:text-foreground hover:underline">
              {t("showcase.nav.chain", { defaultValue: "证据链" })}
            </a>
            <a href="#automation" className="hover:text-foreground hover:underline">
              {t("showcase.nav.automation", { defaultValue: "自动化" })}
            </a>
            <Link href="/chat" className="hover:text-foreground hover:underline">
              {t("showcase.nav.cta", { defaultValue: "体验" })}
            </Link>
          </span>
        </div>
      </footer>
    </div>
  );
}
