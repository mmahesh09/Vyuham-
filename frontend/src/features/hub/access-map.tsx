import { ArrowLeft, ArrowRight } from "lucide-react";

import { LogoMark } from "@/components/layout/logo";
import { cn } from "@/lib/utils";

import type { PluginDetail } from "./api";
import { PluginMark } from "./parts";

/** Which way each permission runs. Data comes towards Vyuham; connecting and starting work go out. */
const INBOUND = new Set(["metadata.read", "data.read", "messages.read"]);

function End({ icon, title, note, className }: { icon: React.ReactNode; title: string; note: string; className?: string }) {
  return (
    <div className={cn("flex items-center gap-3.5 bg-surface-2 p-5 lg:flex-col lg:items-start lg:justify-between", className)}>
      {icon}
      <div>
        <p className="text-[14px] font-medium text-text">{title}</p>
        <p className="mt-0.5 text-[12.5px] leading-snug text-muted">{note}</p>
      </div>
    </div>
  );
}

/** What a plugin may do, drawn between your system and Vyuham, with the direction each permission runs.
 * `side` puts a control or a state at the end of each one, for approving and for what was approved. */
export function AccessMap({ plugin, side }: { plugin: Pick<PluginDetail, "slug" | "name" | "permissions">; side?: (scope: string) => React.ReactNode }) {
  return (
    <div className="grid overflow-hidden rounded-2xl border border-line bg-surface lg:grid-cols-[170px_minmax(0,1fr)_170px]">
      <End
        className="border-b border-line lg:border-r lg:border-b-0"
        icon={<PluginMark slug={plugin.slug} name={plugin.name} className="size-8 shrink-0 text-[20px] text-text" />}
        title={`Your ${plugin.name}`}
        note="Stays where it is"
      />
      <ul className="divide-y divide-line">
        {plugin.permissions.map((p) => {
          const inbound = INBOUND.has(p.scope);
          const Arrow = inbound ? ArrowRight : ArrowLeft;
          return (
            <li key={p.scope} className="flex items-start gap-4 px-5 py-4">
              <span
                className={cn("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border max-lg:rotate-90", p.sensitive ? "border-primary/50 text-highlight" : "border-line-strong text-muted")}
                title={inbound ? "Comes into Vyuham" : "Goes out to your system"}
              >
                <Arrow className="size-3.5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[14px] font-medium text-text">
                  {p.label}
                  <span className="sr-only">{inbound ? "(comes into Vyuham)" : "(goes out to your system)"}</span>
                  {p.sensitive && <span className="text-[12px] font-normal text-highlight">Sensitive</span>}
                  {p.optional && <span className="text-[12px] font-normal text-faint">Optional</span>}
                  {side && <span className="ml-auto">{side(p.scope)}</span>}
                </p>
                <p className="mt-0.5 text-[13px] leading-relaxed text-muted">
                  {p.reason} {p.detail}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
      <End className="border-t border-line lg:border-t-0 lg:border-l" icon={<LogoMark className="size-8 shrink-0" />} title="Vyuham" note="Only in this workspace" />
    </div>
  );
}
