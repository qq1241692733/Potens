"use client";

/**
 * Sibling-module switcher.
 *
 * Several surfaces that used to be separate sidebar entries are really two
 * tabs of one job — subagents vs. expert teams, web vs. API automation,
 * documents vs. wiki. Each keeps its own route (deep links, task indicators and
 * bookmarks all keep working), but every one of them renders this switcher in
 * its header so the pair reads as one module instead of two products.
 *
 * Links, not buttons: each tab is a real URL, so middle-click and
 * open-in-new-tab behave the way a navigation control should.
 */

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslation } from "react-i18next";

export interface ModuleSwitcherOption {
  href: string;
  /** i18n key, translated here so server pages can render the switcher. */
  label: string;
}

interface ModuleSwitcherProps {
  options: ModuleSwitcherOption[];
  /** i18n key naming the group, e.g. "Agents". */
  ariaLabel: string;
  className?: string;
}

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function ModuleSwitcher({
  options,
  ariaLabel,
  className = "",
}: ModuleSwitcherProps) {
  const pathname = usePathname() || "";
  const { t } = useTranslation();
  return (
    <div
      role="tablist"
      aria-label={t(ariaLabel)}
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-[var(--border)] p-0.5 ${className}`}
    >
      {options.map((option) => {
        const active = isActive(pathname, option.href);
        return (
          <Link
            key={option.href}
            href={option.href}
            role="tab"
            aria-selected={active}
            className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[12px] transition-colors ${
              active
                ? "bg-primary/10 font-medium text-primary"
                : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            }`}
          >
            {t(option.label)}
          </Link>
        );
      })}
    </div>
  );
}
