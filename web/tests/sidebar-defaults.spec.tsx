import { beforeEach, expect, it } from "vitest";
import {
  readNavLayout,
  writeNavLayout,
  resolveNavLayout,
} from "@/lib/sidebar-layout";
import {
  PRIMARY_NAV_HREFS,
  DEFAULT_COLLAPSED_NAV,
  HOME_NAV_ENTRY,
  SECONDARY_NAV,
  isNavActive,
} from "@/components/sidebar/nav-entries";

beforeEach(() => localStorage.clear());

it("ships the full testing and knowledge IA and folds nothing away by default", () => {
  expect(readNavLayout()).toBeNull();
  const resolved = resolveNavLayout(
    PRIMARY_NAV_HREFS,
    readNavLayout(),
    DEFAULT_COLLAPSED_NAV
  );
  expect(resolved.visible).toEqual([
    "/dashboard",
    "/test-design",
    "/test-points",
    "/cases",
    "/automation",
    "/api-automation",
    "/co-writer",
    "/learning/reading",
    "/wiki",
    "/space",
  ]);
  expect(resolved.collapsed).toEqual([]);
  expect(resolved.customized).toBe(false);
  // Home is the conversation surface; the dashboard is a row under Testing.
  expect(HOME_NAV_ENTRY.href).toBe("/chat");
  expect(SECONDARY_NAV.map(item => item.href)).toEqual([
    "/help",
    "/showcase",
    "/settings",
  ]);
});

it("a module's route never lights up its neighbour's row", () => {
  // Web and API automation are separate rows with sibling routes, not parent
  // and child, so neither highlight should leak into the other.
  expect(isNavActive("/automation", "/automation")).toBe(true);
  expect(isNavActive("/automation/runs", "/automation")).toBe(true);
  expect(isNavActive("/api-automation", "/api-automation")).toBe(true);
  expect(isNavActive("/api-automation", "/automation")).toBe(false);
  // Test docs and expert teams are no longer merged into another row.
  expect(isNavActive("/co-writer", "/cases")).toBe(false);
  expect(isNavActive("/partners", "/agents")).toBe(false);
  // Subagents and expert teams are reached from the Resource Center, so the
  // hub stays lit while you are inside either of them.
  expect(isNavActive("/agents", "/space")).toBe(true);
  expect(isNavActive("/partners", "/space")).toBe(true);
  expect(isNavActive("/agents/sub-1", "/space")).toBe(true);
  expect(isNavActive("/test-points", "/space")).toBe(false);
});

it("storage round trips an intentionally expanded layout without reapplying defaults", () => {
  writeNavLayout({ order: PRIMARY_NAV_HREFS, collapsed: [] });
  expect(readNavLayout()).toEqual({ order: PRIMARY_NAV_HREFS, collapsed: [] });
  expect(
    resolveNavLayout(PRIMARY_NAV_HREFS, readNavLayout(), DEFAULT_COLLAPSED_NAV)
      .collapsed
  ).toEqual([]);
});
