import Link from "next/link";
import { ArrowUpRight, Layers } from "lucide-react";
import type { PlatformModuleStatus } from "@/types";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export function ModuleStatusGrid({
  modules,
}: {
  modules: PlatformModuleStatus[];
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-blue-400" />
            <CardTitle>Modular Monolith Architecture</CardTitle>
          </div>
          <CardDescription>
            Domain modules isolated under <code className="text-blue-300">src/features/*</code> with independent UI workspaces and routes.
          </CardDescription>
        </div>
        <Badge variant="info">{modules.length} Domains</Badge>
      </CardHeader>

      <CardContent>
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          {modules.map((mod) => (
            <Link
              key={mod.id}
              href={mod.route}
              className="group flex flex-col justify-between rounded-xl border border-slate-800/90 bg-[#080E1A]/90 p-4 transition-colors duration-150 hover:border-blue-500/40 hover:bg-[#0D1628]"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold text-blue-400">
                    {mod.code}
                  </span>
                  <Badge variant="default">{mod.phase}</Badge>
                </div>
                <div>
                  <h4 className="flex items-center gap-1.5 text-sm font-semibold text-white group-hover:text-blue-200">
                    <span>{mod.name}</span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-slate-500 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-blue-400" />
                  </h4>
                  <p className="text-xs font-medium text-blue-300/80">
                    {mod.subtitle}
                  </p>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  {mod.description}
                </p>
              </div>
              <div className="mt-3 pt-3 border-t border-slate-800/70 flex items-center justify-between text-[11px] text-slate-500">
                <span>Route: {mod.route}</span>
                <span className="text-blue-400 group-hover:underline">
                  Open workspace
                </span>
              </div>
            </Link>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
