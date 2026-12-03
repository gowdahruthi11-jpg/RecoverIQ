"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Clock, Menu, Shield, UserCheck } from "lucide-react";
import type { SupabaseStatusSummary } from "@/types";
import { findNavItemByPath } from "@/lib/utils/navigation";
import { Badge } from "@/components/ui/badge";
import { DataModeBadge } from "./data-mode-banner";

export interface TopbarProps {
  onOpenMobileMenu: () => void;
  supabaseStatus: SupabaseStatusSummary;
}

export function Topbar({ onOpenMobileMenu, supabaseStatus }: TopbarProps) {
  const pathname = usePathname();
  const activeNav = findNavItemByPath(pathname);

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-800/80 bg-[#070B14]/90 px-4 backdrop-blur-md sm:px-6">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-800 bg-[#0C1322] text-slate-300 hover:border-slate-700 hover:text-white lg:hidden cursor-pointer"
        >
          <Menu className="h-4 w-4" />
        </button>

        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-500 hidden sm:inline">
              RecoverIQ 3.1
            </span>
            <span className="text-slate-700 hidden sm:inline">/</span>
            <span className="truncate text-sm font-semibold text-white">
              {activeNav?.label ?? "Control Plane"}
            </span>
            {activeNav?.moduleTag && (
              <Badge variant="info" className="hidden md:inline-flex">
                {activeNav.moduleTag}
              </Badge>
            )}
          </div>
          {activeNav?.description && (
            <p className="hidden truncate text-xs text-slate-400 md:block">
              {activeNav.description}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <div className="hidden xl:flex items-center gap-1.5 rounded-full border border-slate-800 bg-[#0C1322] px-3 py-1 text-xs text-slate-300">
          <Clock className="h-3.5 w-3.5 text-blue-400" />
          <span>RBI Window: 08:00–19:00 IST</span>
        </div>

        <DataModeBadge status={supabaseStatus} />

        <Link
          href="/login"
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0C1322] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-blue-500/40 hover:text-white transition-colors"
        >
          {supabaseStatus.configured ? (
            <UserCheck className="h-3.5 w-3.5 text-blue-400" />
          ) : (
            <Shield className="h-3.5 w-3.5 text-slate-400" />
          )}
          <span className="hidden sm:inline">Sign In</span>
        </Link>
      </div>
    </header>
  );
}
