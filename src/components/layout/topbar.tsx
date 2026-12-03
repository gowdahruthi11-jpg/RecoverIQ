"use client";

import { usePathname } from "next/navigation";
import { Building2, Clock, Menu, UserCheck } from "lucide-react";
import type { AuthUserContext, SupabaseStatusSummary } from "@/types";
import { ROLE_LABELS } from "@/lib/auth/rbac";
import { findNavItemByPath } from "@/lib/utils/navigation";
import { Badge } from "@/components/ui/badge";
import { DataModeBadge } from "./data-mode-banner";
import { LogoutButton } from "./logout-button";

export interface TopbarProps {
  onOpenMobileMenu: () => void;
  supabaseStatus: SupabaseStatusSummary;
  authContext: AuthUserContext;
}

export function Topbar({
  onOpenMobileMenu,
  supabaseStatus,
  authContext,
}: TopbarProps) {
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
        {authContext.institutionName && (
          <div className="hidden 2xl:flex items-center gap-1.5 rounded-full border border-slate-800 bg-[#0C1322] px-3 py-1 text-xs text-slate-300">
            <Building2 className="h-3.5 w-3.5 text-blue-400" />
            <span>{authContext.institutionName}</span>
          </div>
        )}

        <div className="hidden xl:flex items-center gap-1.5 rounded-full border border-slate-800 bg-[#0C1322] px-3 py-1 text-xs text-slate-300">
          <Clock className="h-3.5 w-3.5 text-blue-400" />
          <span>RBI Window: 08:00–19:00 IST</span>
        </div>

        <DataModeBadge status={supabaseStatus} />

        {authContext.role && (
          <Badge variant="info" className="hidden sm:inline-flex">
            <UserCheck className="h-3 w-3" />
            <span>{ROLE_LABELS[authContext.role]}</span>
          </Badge>
        )}

        <LogoutButton variant="outline" size="sm" label="Sign Out" />
      </div>
    </header>
  );
}
