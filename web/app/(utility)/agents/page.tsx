import AgentsHub from "@/components/agents/AgentsHub";
import { ModuleSwitcher } from "@/components/common/ModuleSwitcher";

export default function AgentsPage() {
  return (
    <div className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <div className="mx-auto max-w-6xl px-6 py-10 pb-16 md:px-10">
        {/* Subagents and expert teams are two tabs of the same job; each keeps
            its own route so deep links and the partner editor still work. */}
        <div className="mb-7 flex justify-end">
          <ModuleSwitcher
            ariaLabel="Agents"
            options={[
              { href: "/agents", label: "Subagents" },
              { href: "/partners", label: "Partners" },
            ]}
          />
        </div>
        <AgentsHub />
      </div>
    </div>
  );
}
