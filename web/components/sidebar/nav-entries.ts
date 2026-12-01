import {
  Activity,
  BarChart3,
  BookOpenText,
  BookText,
  ClipboardCheck,
  FlaskConical,
  Globe,
  LayoutDashboard,
  LayoutGrid,
  LifeBuoy,
  ListChecks,
  MessageSquare,
  Network,
  PenLine,
  Settings,
  Sparkles,
  type LucideIcon,
} from 'lucide-react'

import { READING_HOME } from '@/lib/learning-routes'
import type { Capability } from '@/lib/capability-routes'

/**
 * Top-level navigation section. Sections are presentation-only: they render a
 * small heading whenever the group of the row below differs from the row
 * above, so a learner's own arrangement (``lib/sidebar-layout.ts``) simply
 * re-labels where it reorders — sections never block dragging.
 */
export type NavSection = 'testing' | 'knowledge' | 'agents'

export interface NavEntry {
  href: string
  /**
   * Canonical product name, doubling as the i18n key (English source = key).
   * The locales files map it to the *same* name in English and to its one
   * approved translation — see docs/design/terminology.md. Never rename a
   * label without updating both locale files in the same commit.
   */
  label: string
  icon: LucideIcon
  tooltipKey?: string
  section: NavSection
  defaultCollapsed?: boolean
  /**
   * Match the pathname exactly instead of by prefix. Set this on a hub entry
   * when one of its children also has a top-level entry, so the two never
   * highlight at once.
   */
  exact?: boolean
  /**
   * Extra routes that should light this row up. Used by a hub entry whose
   * children are reachable only through it — the Resource Center stays lit
   * while you are inside subagents or expert teams.
   */
  alsoActive?: string[]
  /** Model capability this feature needs; locked when the user lacks it. */
  requires?: Capability
}

/** Section headings, keyed for i18n; rendered in nav order. */
export const NAV_SECTION_LABELS: Record<NavSection, string> = {
  testing: 'Testing',
  knowledge: 'Knowledge Assets',
  agents: 'Agents',
}

/**
 * The workspace features, in the order they ship in.
 *
 * This is the *default* arrangement, not the rendered one — a learner can
 * reorder these and fold the ones they don't use into "More"
 * (``lib/sidebar-layout.ts``). Adding an entry here places it for everyone,
 * including people who have already arranged their sidebar: it arrives next to
 * the neighbour it follows below rather than at the bottom of their list.
 *
 * Two groups, because there are two kinds of work: producing and running test
 * assets, and holding the source material they are derived from. Subagents and
 * expert teams are not rows here — they are entries inside the Resource Center
 * (``/space``), which is where the people and knowledge they use also live.
 */
export const PRIMARY_NAV: NavEntry[] = [
  {
    href: '/dashboard',
    label: 'Dashboard',
    icon: LayoutDashboard,
    tooltipKey: 'Testing assets, review queue and running tasks.',
    section: 'testing',
  },
  {
    href: '/test-design',
    label: 'Test Design',
    icon: FlaskConical,
    tooltipKey: 'Generate test cases from requirements with AI.',
    section: 'testing',
    requires: 'llm',
  },
  {
    href: '/test-points',
    label: 'Test Point Review',
    icon: ClipboardCheck,
    tooltipKey: 'Approve, edit or reject each generated test point before it becomes a case.',
    section: 'testing',
  },
  {
    href: '/cases',
    label: 'Case Library',
    icon: ListChecks,
    tooltipKey: 'Browse, edit and export every generated test case.',
    section: 'testing',
  },
  {
    // Sits right after the library: the numbers describe the same assets,
    // and the page's whole job is to answer "can I trust what was generated".
    href: '/insights',
    label: 'Quality Metrics',
    icon: BarChart3,
    tooltipKey:
      'Adoption, detection and false-positive rates for generated test points, with per-scenario breakdown and archived reports.',
    section: 'testing',
  },
  {
    href: '/automation',
    label: 'Web Automation',
    icon: Globe,
    tooltipKey: 'Manage apps, environments and scripts; run suites and review reports. AI explores and repairs.',
    section: 'testing',
    // No `requires: 'llm'`: managing and running scripts needs no model; the
    // Explore page tells users without one that AI generation is unavailable.
  },
  {
    // Kept beside web automation rather than merged into it: the two share a
    // shell but not an asset model, and each is entered on its own.
    href: '/api-automation',
    label: 'API Automation',
    icon: Network,
    tooltipKey: 'Import API docs, generate and validate cases with rules + AI, run them and keep the suite healthy.',
    section: 'testing',
  },
  {
    href: '/co-writer',
    label: 'Test Docs',
    icon: PenLine,
    tooltipKey: 'Write the test plan and final report, with AI editing grounded in a knowledge base.',
    section: 'testing',
    requires: 'llm',
  },
  {
    href: READING_HOME,
    label: 'Document Study',
    icon: BookText,
    tooltipKey: 'Read, parse and chat with source documents; feed them into test design.',
    section: 'knowledge',
  },
  {
    href: '/wiki',
    label: 'Knowledge Wiki',
    icon: BookOpenText,
    tooltipKey: 'Digest requirement documents into a structured wiki for test design.',
    section: 'knowledge',
  },
  {
    href: '/space',
    label: 'Resource Center',
    icon: LayoutGrid,
    tooltipKey: 'Conversations, notebooks, knowledge bases, and subagents and expert teams.',
    section: 'knowledge',
    // Subagents and expert teams are entered from this hub, so the hub keeps
    // the highlight while you are inside either of them.
    alsoActive: ['/agents', '/partners'],
  },
]

export const SECONDARY_NAV: NavEntry[] = [
  {
    href: '/help',
    label: 'Help Center',
    icon: LifeBuoy,
    tooltipKey: 'Beginner guide: setup steps (models, browser extension), first workflow and FAQ.',
    section: 'knowledge',
  },
  {
    href: '/showcase',
    label: 'Platform Highlights',
    icon: Sparkles,
    tooltipKey: 'Core features and engineering highlights of the platform.',
    section: 'knowledge',
  },
  {
    href: '/observability',
    label: 'Observability',
    icon: Activity,
    tooltipKey: 'Per-account LLM call traces: latency, tokens and the full call detail.',
    section: 'knowledge',
  },
  { href: '/settings', label: 'Settings', icon: Settings, section: 'knowledge' },
]

/**
 * Home is rendered by ``SidebarHome`` above the feature list, not inside it.
 *
 * It is the conversation surface: this is a workspace you enter by asking a
 * question. The dashboard is the *second* row, under Testing, where the state
 * of the assets lives.
 */
export const HOME_NAV_ENTRY: NavEntry = {
  href: '/chat',
  label: 'Home',
  icon: MessageSquare,
  tooltipKey: 'Start or resume a conversation.',
  section: 'testing',
  requires: 'llm',
}

export const DEFAULT_COLLAPSED_NAV = PRIMARY_NAV.filter(entry => entry.defaultCollapsed).map(
  entry => entry.href
)

export const PRIMARY_NAV_HREFS = PRIMARY_NAV.map(entry => entry.href)

export const NAV_BY_HREF = new Map(
  [HOME_NAV_ENTRY, ...PRIMARY_NAV, ...SECONDARY_NAV].map(entry => [entry.href, entry])
)

export function isNavActive(pathname: string, href: string) {
  const entry = NAV_BY_HREF.get(href)
  if (entry?.exact) return pathname === href
  if (
    entry?.alsoActive?.some(
      extra => pathname === extra || pathname.startsWith(`${extra}/`)
    )
  ) {
    return true
  }
  return pathname === href || pathname.startsWith(`${href}/`)
}
