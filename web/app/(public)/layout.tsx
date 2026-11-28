import type { Metadata } from "next";

/**
 * Public route group: pages reachable without an account (the product
 * showcase). Auth is enforced client-side by `apiFetch`'s 401 gate, and this
 * page issues no API calls, so anonymous visitors simply render it.
 */
export const metadata: Metadata = {
  title: "Potens · 平台能力",
  description:
    "智能体测试平台:需求进,用例出,自动化跑通 —— 测试点带服务端校验的原文引用、断言分 0–4 级、原文没写清的不生成,Web 与接口两侧自动化。",
};

export default function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // globals.css pins `html, body { overflow: hidden }` for the app shell, so
  // every route group owns its scroll container — marketing pages included.
  return (
    <div className="h-dvh overflow-y-auto overscroll-contain bg-[var(--background)]">
      {children}
    </div>
  );
}
