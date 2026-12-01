"use client";

import Link from "next/link";
import type { ComponentType } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Boxes,
  ClipboardCheck,
  FileStack,
  GitBranch,
  Globe,
  Layers,
  ListChecks,
  Lock,
  Network,
  ScanSearch,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

/**
 * `/showcase/capabilities` — the long form.
 *
 * The showcase page argues one thing and has to stay readable; this page is
 * where a reader who wants detail goes. It is organised the way the product is
 * actually used — design, review, cases, API automation, web automation,
 * measurement, change impact, governance, deployment — and every section states
 * *what the system does when something goes wrong*, because that is the part
 * that separates a demo from a tool.
 *
 * Copy rule, same as the showcase: no self-measured percentages, no engine
 * counts dressed up as results. Numbers that appear here are sample data from
 * one batch and are labelled as such.
 */

type Section = {
  id: string;
  icon: ComponentType<{ className?: string }>;
  eyebrow: string;
  title: string;
  lede: string;
  points: string[];
  table?: { head: string[]; rows: string[][] };
  note?: string;
};

const SECTIONS: Section[] = [
  {
    id: "design",
    icon: ScanSearch,
    eyebrow: "01 · 测试设计",
    title: "从原文出发，而不是从模板出发",
    lede:
      "导入需求、PRD、接口文档或知识库页面，系统先切出「可以测的句子」，再按方法生成测试点。每个测试点都钉在一句原文上，钉不住的不生成。",
    points: [
      "分片与场景：一次分析产出若干场景，每个场景下挂测试点；跨场景的点单独归类，不摊进任一场景。",
      "引用由服务端比对：生成时写入原文片段与位置，落库前再比对一次；对不上的标「未校验」并排队，不静默通过。",
      "原文没写清的地方不猜：缺前置条件、缺边界值、两条规则冲突，都会变成「待澄清问题」，而不是一条看起来合理的用例。",
      "分类与优先级：按功能、界面、兼容、性能、安全等类别归档，P0–P3 由影响面与规则共同决定，可人工改。",
    ],
    note:
      "批量生成是异步任务：切页、关浏览器都不影响，回到列表会把进行中的任务接回来继续显示进度。",
  },
  {
    id: "review",
    icon: ClipboardCheck,
    eyebrow: "02 · 评审",
    title: "一条一条过，拒绝要写清为什么",
    lede:
      "评审是这套流程里唯一必须由人做的环节。系统把证据摆在一屏里：原文、校验状态、设计方法、关联场景，然后只等三个决定——通过、改写、拒绝。",
    points: [
      "键盘优先：J / K 上下移动，A 通过，R 拒绝，S 采纳专家建议；批量选择后一次提交。",
      "拒绝必须归因：重复、超范围、误读原文、不可测、误报。归因决定它进不进误报率，也决定下一轮生成要不要改提示词。",
      "改写保留血缘：人工改过的点仍指向原句，导出时引用与改写说明一起带走。",
      "专家建议是建议：AI 复核给出通过与拒绝的意见，但落库仍走人的操作，不自动改状态。",
    ],
  },
  {
    id: "cases",
    icon: ListChecks,
    eyebrow: "03 · 用例库",
    title: "用例是资产，不是一次性的输出",
    lede:
      "通过的测试点展开成用例，进库、可检索、可导出、可归档。每条用例都记得自己从哪句原文来，改需求时才知道该动谁。",
    points: [
      "字段完整：前置条件、步骤、预期、优先级、类别、关联场景、来源引用，缺一项在列表里就能看出来。",
      "状态分层：库内状态（草稿 / 采纳 / 归档）与质量口径里的「采纳」分开记，避免同一个词在同一页有两种意思。",
      "判重：同名或同语义的用例在生成时就被标出来，导入时跳过的也记账，不静默丢弃。",
      "导出：按批次、场景或筛选项导出，引用与断言强度随用例一起走。",
    ],
  },
  {
    id: "api",
    icon: Network,
    eyebrow: "04 · 接口自动化",
    title: "批量出单接口用例，也出场景用例",
    lede:
      "接口文档进来，先由规则引擎铺底，再让模型补规则铺不到的部分。单接口按参数组合与边界展开，场景按调用链把接口串成业务流程。",
    points: [
      "七种导入：OpenAPI / Swagger、Postman、Apifox、YApi、HAR、cURL，以及手工录入；字段缺失时明确报缺哪一项。",
      "两级生成：单接口用例覆盖必填、类型、边界、异常；场景用例覆盖依赖顺序、数据传递与状态流转。",
      "断言分 0–4 级：只看状态码是 1 级，验业务码、验字段值、跨步骤校验逐级加分；低于阈值的用例默认不可发布。",
      "执行与修复：环境变量、登录态、依赖编排统一管理；失败先重跑校验，再交给模型修请求与定位器，不动断言。",
    ],
    table: {
      head: ["断言强度", "验了什么", "默认能否发布"],
      rows: [
        ["0", "没有断言", "否"],
        ["1", "HTTP 状态码", "否"],
        ["2", "业务码 / 错误码", "视阈值"],
        ["3", "响应字段值", "是"],
        ["4", "跨步骤数据一致", "是"],
      ],
    },
  },
  {
    id: "web",
    icon: Globe,
    eyebrow: "05 · Web 自动化",
    title: "在你自己的浏览器里跑，人随时能接手",
    lede:
      "装一个扩展，连上本机浏览器。探索、录制、生成、执行都在真实页面上完成——不是无头浏览器里的截图，而是你能看见、能点、能接管的那一个标签页。",
    points: [
      "探索：按页面结构走一遍，记录页面、元素与流程，产出可读的页面模型，而不是一堆选择器。",
      "生成：按流程生成脚本，定位器优先用语义角色与可见文本，弱选择器会被标出来。",
      "执行可见：脚本跑在真实标签页里，卡住时人可以直接操作，Agent 让位，人做完它接着往下跑。",
      "失败处理：先判定是页面变了还是产品坏了；页面变了走修复，产品坏了直接起草缺陷。",
    ],
    note:
      "扩展与 CLI 分开发布：服务端内置 CLI 并做版本闸门，扩展版本不匹配时明确提示，而不是让连接莫名其妙地失败。",
  },
  {
    id: "quality",
    icon: ShieldCheck,
    eyebrow: "06 · 质量度量",
    title: "三个数，口径写死在代码里",
    lede:
      "采纳率、检出率、误报率不是页面上算出来的，而是同一个聚合查询算出来的——工作台、度量页、批次报告读的是同一份结果，不会各说一套。",
    points: [
      "采纳率 = 通过的测试点 ÷ 有效测试点（排除已失效）；分母变了，历史批次不会被重算。",
      "检出率 = 带已校验引用、且真的测到东西的测试点占比；只有引用没有断言的不计入。",
      "误报率 = 标为误报的 ÷ 有效测试点；误报必须是拒绝的子集，重新通过会清掉误报标记，不留幽灵数据。",
      "未审完显示「暂定值」：评审没收敛时三率照常显示，但明确标注，避免半成品被当结论转发。",
    ],
    table: {
      head: ["口径", "分子", "分母"],
      rows: [
        ["采纳率", "review_status = 通过的测试点", "有效测试点（排除失效）"],
        ["检出率", "引用已校验且断言有效的测试点", "有效测试点"],
        ["误报率", "review_kind = 误报", "有效测试点"],
      ],
    },
  },
  {
    id: "report",
    icon: FileStack,
    eyebrow: "07 · 报告与留档",
    title: "一次运行一份报告，一个批次一份质量报告",
    lede:
      "报告是给人看的，所以它写成 Markdown：概览、按场景、拒绝清单、误报清单，逐条带原因。存在本地，随批次留档。",
    points: [
      "自动刷新：分析完成、用例生成完成、评审收敛都会重算，不需要人记得点一下。",
      "幂等：同一批次重复生成只覆盖不追加，历史版本不会堆成一堆同名文件。",
      "可下钻：从报告里的任意一行跳回评审页对应的测试点，不用重新筛一遍。",
      "运行报告：逐条结果、耗时、失败截图与请求快照，断言分布与接口覆盖率同页可见。",
    ],
  },
  {
    id: "impact",
    icon: Layers,
    eyebrow: "08 · 需求变更",
    title: "只重写牵涉那句话的用例",
    lede:
      "变更单落到原文的那一句上，沿着引用往回找：哪几个测试点钉在这句上，哪几条用例由这些点展开。其余用例不复核、不重新生成。",
    points: [
      "引用级定位：不是按文件或章节匹配，而是按那句原文的片段匹配，改在别处不会误伤。",
      "影响面清单：被点名的用例逐条列出「需要改什么数据」，没被点名的明确标「不动」。",
      "失效传播：原文被删改后，挂在上面且未重新校验的点标为失效，从三率的分母里剔除。",
      "回归范围：影响面清单可以直接作为这一轮的回归集，导出即用。",
    ],
  },
  {
    id: "governance",
    icon: Lock,
    eyebrow: "09 · 环境与治理",
    title: "生产只读，写操作要审批",
    lede:
      "自动化最容易出事的地方是环境。应用 → 环境 → 变量与账号三层隔离，生产环境默认只读，任何写操作都要留下审批记录。",
    points: [
      "环境隔离：测试、预发、生产各自一套变量、登录方式与账号，切换环境不会串数据。",
      "出网白名单：脚本只能访问白名单内的地址，避免测试流量打到不该打的地方。",
      "修复边界：自动修复只改请求参数与定位器，断言不许动——动了断言，通过就不再说明问题。",
      "审计：谁改的、改了什么、什么时候改的，逐条留痕。",
    ],
  },
  {
    id: "deploy",
    icon: Boxes,
    eyebrow: "10 · 部署",
    title: "私有化，一个容器跑起来",
    lede:
      "前后端与数据都在你自己的机器上。模型可换，账号按用户隔离，扩展与 CLI 随镜像分发，不依赖外部服务。",
    points: [
      "单容器：镜像内置前端产物、后端服务与浏览器自动化 CLI，起来即用。",
      "模型可换：任意 OpenAI 兼容接口，按用户配置各自用量与额度。",
      "账号体系：管理员与普通用户分离，账号数量可配，登录态与接口权限同源。",
      "多用户隔离：数据目录按用户切开，报告与资产不串。",
    ],
  },
  {
    id: "roadmap",
    icon: GitBranch,
    eyebrow: "11 · 路线图 · 待推出",
    title: "代码图谱：让调用链参与设计",
    lede:
      "把代码解析成模块、路由与调用关系，变更落在哪个方法、谁在调它、牵动哪些用例——设计阶段就能看见，而不是等回归失败才发现。",
    points: [
      "调用链：任选一个符号，向上看谁调它，向下看它调谁，跨文件跨层。",
      "变更影响面：一次提交改了哪些符号 → 命中哪些接口 → 命中哪些业务流程。",
      "覆盖率与热点：高入度、低覆盖的符号优先补用例。",
      "反哺设计：受影响符号直接进测试点草稿，人只做取舍。",
    ],
    note:
      "技术路线：tree-sitter 做多语言 AST，出符号与调用边；增量索引只重算改动的文件；图存本地 SQLite，不联网。思路参考 codebase-memory-mcp。",
  },
];

const NAV = SECTIONS.map((s) => ({ id: s.id, title: s.title, eyebrow: s.eyebrow }));

export default function CapabilitiesPage() {
  const { t } = useTranslation();

  return (
    <div className="min-h-full bg-[var(--background)]">
      <header className="sticky top-0 z-20 border-b border-border bg-[var(--background)]/92 backdrop-blur">
        <div className="mx-auto flex w-full max-w-5xl items-center gap-3 px-4 py-3 lg:px-6">
          <Link
            href="/showcase"
            className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
            {t("cap.back", { defaultValue: "返回产品介绍" })}
          </Link>
          <span aria-hidden className="h-3.5 w-px bg-border" />
          <span className="font-serif text-[13px] font-semibold tracking-tight">
            {t("cap.title", { defaultValue: "能力详解" })}
          </span>
          <Link
            href="/chat"
            className="ml-auto rounded-lg bg-primary px-3 py-1.5 text-[12.5px] font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            {t("cap.cta", { defaultValue: "打开工作台" })}
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-4 pb-20 lg:px-6">
        {/* Intro */}
        <section className="border-b border-border py-10 lg:py-14">
          <p className="text-[11px] font-medium tracking-[0.16em] text-primary/80">
            {t("cap.eyebrow", { defaultValue: "平台能力" })}
          </p>
          <h1 className="mt-3 max-w-2xl font-serif text-[1.9rem] font-semibold leading-[1.36] tracking-tight lg:text-[2.4rem]">
            {t("cap.headline", { defaultValue: "每一份产物，都能追回到那句话" })}
          </h1>
          <p className="mt-5 max-w-2xl text-[14px] leading-8 text-muted-foreground">
            {t("cap.intro", {
              defaultValue:
                "下面十一节，按使用顺序排：设计、评审、用例、接口自动化、Web 自动化、度量、报告、需求变更、治理、部署，最后是尚未推出的代码图谱。每节只写系统在出问题时做什么——因为那才是它和别人不一样的地方。",
            })}
          </p>
        </section>

        {/* Contents */}
        <nav className="border-b border-border py-6">
          <p className="text-[10.5px] font-medium tracking-[0.14em] text-muted-foreground">
            {t("cap.toc", { defaultValue: "目录" })}
          </p>
          <ol className="mt-3 grid gap-x-6 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-none lg:grid-flow-col lg:grid-rows-4">
            {NAV.map((item) => (
              <li key={item.id}>
                <a
                  href={`#${item.id}`}
                  className="group flex items-baseline gap-2 text-[12px] text-muted-foreground transition-colors hover:text-foreground"
                >
                  <span className="font-mono text-[10px] text-muted-foreground/60">
                    {item.eyebrow.split(" · ")[0]}
                  </span>
                  <span className="truncate group-hover:underline">{item.title}</span>
                </a>
              </li>
            ))}
            <li>
              <a
                href="#roadmap"
                className="group flex items-baseline gap-2 text-[12px] text-muted-foreground transition-colors hover:text-foreground"
              >
                <Sparkles className="h-3 w-3 shrink-0 text-primary/70" aria-hidden />
                <span className="truncate group-hover:underline">
                  {t("cap.toc.roadmap", { defaultValue: "路线图" })}
                </span>
              </a>
            </li>
          </ol>
        </nav>

        {/* Sections */}
        <div className="divide-y divide-border">
          {SECTIONS.map((section) => {
            const Icon = section.icon;
            const isRoadmap = section.id === "roadmap";
            return (
              <section
                key={section.id}
                id={section.id}
                className="scroll-mt-16 py-10 lg:py-12"
              >
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Icon className="h-3.5 w-3.5" aria-hidden />
                  </span>
                  <span className="text-[10.5px] font-medium tracking-[0.14em] text-muted-foreground">
                    {section.eyebrow}
                  </span>
                  {isRoadmap && (
                    <span className="ml-1 inline-flex items-center gap-1 rounded-full border border-dashed border-primary/40 bg-primary/[0.04] px-2 py-0.5 text-[9.5px] font-medium text-primary">
                      {t("cap.comingSoon", { defaultValue: "待推出" })}
                    </span>
                  )}
                </div>

                <h2 className="mt-3 font-serif text-xl font-semibold tracking-tight lg:text-2xl">
                  {section.title}
                </h2>
                <p className="mt-3 max-w-3xl text-[13.5px] leading-7 text-muted-foreground">
                  {section.lede}
                </p>

                <ul className="mt-5 space-y-2.5">
                  {section.points.map((point) => (
                    <li key={point} className="flex gap-2.5 text-[12.5px] leading-6">
                      <span
                        aria-hidden
                        className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-primary/50"
                      />
                      <span className="text-foreground/85">{point}</span>
                    </li>
                  ))}
                </ul>

                {section.table && (
                  <div className="mt-5 overflow-hidden rounded-xl border border-border">
                    <table className="w-full text-[11.5px]">
                      <thead>
                        <tr className="border-b border-border bg-muted/40 text-[10px] text-muted-foreground">
                          {section.table.head.map((h) => (
                            <th key={h} className="px-3 py-2 text-left font-medium">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {section.table.rows.map((row) => (
                          <tr key={row.join("|")}>
                            {row.map((cell, i) => (
                              <td
                                key={i}
                                className={
                                  i === 0
                                    ? "px-3 py-2 font-mono text-[11px] text-foreground"
                                    : "px-3 py-2 text-muted-foreground"
                                }
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {section.note && (
                  <p className="mt-4 flex gap-2 rounded-xl bg-muted/45 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-muted-foreground">
                    <span
                      aria-hidden
                      className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-primary/40"
                    />
                    <span>{section.note}</span>
                  </p>
                )}
              </section>
            );
          })}
        </div>

        {/* CTA */}
        <section id="roadmap-link" className="scroll-mt-16 pt-10">
          <div className="relative overflow-hidden rounded-2xl border border-border bg-card px-6 py-9 text-center">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(50%_60%_at_50%_100%,var(--primary)_0%,transparent_70%)] opacity-[0.05]"
            />
            <div className="relative">
              <h2 className="mx-auto max-w-lg font-serif text-xl font-semibold tracking-tight lg:text-2xl">
                {t("cap.ctaTitle", { defaultValue: "看它跑一遍，比读十节说明快" })}
              </h2>
              <p className="mx-auto mt-2.5 max-w-md text-[12.5px] leading-relaxed text-muted-foreground">
                {t("cap.ctaSub", {
                  defaultValue: "一条需求进来，测试点、评审、用例、脚本，一步一步走完。",
                })}
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <Link
                  href="/chat"
                  className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-[13px] font-medium text-primary-foreground transition-opacity hover:opacity-90"
                >
                  {t("cap.cta", { defaultValue: "打开工作台" })}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </Link>
                <Link
                  href="/showcase"
                  className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-[13px] font-medium transition-colors hover:bg-muted"
                >
                  {t("cap.ctaBack", { defaultValue: "回到产品介绍" })}
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                </Link>
              </div>
              <p className="mt-5 inline-flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
                <ShieldCheck className="h-3 w-3" aria-hidden />
                {t("cap.ctaFoot", { defaultValue: "可私有化部署 · 模型可换 · 按用户隔离" })}
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-[11.5px] text-muted-foreground lg:px-6">
          <span className="inline-flex items-center gap-2">
            <img src="/logo.svg" alt="" className="h-4 w-4 select-none" draggable={false} />
            {t("brand.tagline", { defaultValue: "Potens · 智能测试平台" })}
          </span>
          <Link href="/showcase" className="hover:text-foreground hover:underline">
            {t("cap.back", { defaultValue: "返回产品介绍" })}
          </Link>
        </div>
      </footer>
    </div>
  );
}
