"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronLeft, ChevronRight, ShieldCheck } from "lucide-react";
import type { AuthUserContext } from "@/types";
import { canAccessRoute, ROLE_LABELS } from "@/lib/auth/rbac";
import { cn } from "@/lib/utils/cn";
import { PLATFORM_NAV_GROUPS } from "@/lib/utils/navigation";
import { LogoutButton } from "./logout-button";
import { NavIcon } from "./nav-icon";

export interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  onNavigate?: () => void;
  authContext: AuthUserContext;
}

export function Sidebar({
  collapsed,
  onToggleCollapse,
  onNavigate,
  authContext,
}: SidebarProps) {
  const pathname = usePathname();

  return (
    <aside
      aria-label="Primary navigation"
      className={cn(
        "flex h-full flex-col border-r border-slate-800/80 bg-[#080E1A] transition-all duration-200",
        collapsed ? "w-[74px]" : "w-68"
      )}
    >
      {/* Brand header */}
      <div className="flex h-16 items-center justify-between border-b border-slate-800/80 px-4">
        <Link
          href="/dashboard"
          onClick={onNavigate}
          className="flex items-center gap-3 overflow-hidden"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-blue-700 text-white shadow-md shadow-blue-950/60">
            <ShieldCheck className="h-5 w-5" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-semibold tracking-tight text-white">
                  RecoverIQ
                </span>
                <span className="rounded bg-blue-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-blue-300">
                  3.1
                </span>
              </div>
              <p className="truncate text-[11px] text-slate-400">
                {authContext.institutionName ?? "Resolution Control"}
              </p>
            </div>
          )}
        </Link>

        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="hidden lg:inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-800 text-slate-400 hover:bg-slate-800/70 hover:text-white transition-colors cursor-pointer"
        >
          {collapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <ChevronLeft className="h-4 w-4" />
          )}
        </button>
      </div>

      {/* Navigation groups filtered by verified server role */}
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {PLATFORM_NAV_GROUPS.map((group) => {
          const visibleItems = group.items.filter((item) =>
            canAccessRoute(authContext.role, item.href)
          );
          if (visibleItems.length === 0) return null;

          return (
            <div key={group.key} className="space-y-1">
              {!collapsed && (
                <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                  {group.title}
                </p>
              )}
              <ul className="space-y-1">
                {visibleItems.map((item) => {
                  const isActive =
                    pathname === item.href ||
                    pathname.startsWith(`${item.href}/`);

                  return (
                    <li key={item.id}>
                      <Link
                        href={item.href}
                        onClick={onNavigate}
                        title={collapsed ? item.label : undefined}
                        className={cn(
                          "group flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors duration-150",
                          isActive
                            ? "bg-blue-600/15 text-blue-200 border border-blue-500/30 shadow-sm"
                            : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-100 border border-transparent"
                        )}
                      >
                        <NavIcon
                          name={item.iconName}
                          className={cn(
                            "h-4 w-4 shrink-0 transition-colors",
                            isActive
                              ? "text-blue-400"
                              : "text-slate-400 group-hover:text-slate-200"
                          )}
                        />
                        {!collapsed && (
                          <span className="flex-1 truncate">{item.label}</span>
                        )}
                        {!collapsed && item.moduleTag && (
                          <span
                            className={cn(
                              "rounded px-1.5 py-0.5 text-[10px] font-medium",
                              isActive
                                ? "bg-blue-500/20 text-blue-300"
                                : "bg-slate-800/80 text-slate-500 group-hover:text-slate-300"
                            )}
                          >
                            {item.moduleTag}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      {/* Authenticated operator profile + sign out */}
      <div className="border-t border-slate-800/80 p-3 space-y-2.5">
        {!collapsed && (
          <div className="rounded-lg border border-slate-800/90 bg-[#0C1322] px-3 py-2">
            <p className="truncate text-xs font-medium text-white">
              {authContext.fullName}
            </p>
            <p className="truncate text-[11px] text-blue-300">
              {authContext.role ? ROLE_LABELS[authContext.role] : "Unassigned"}
            </p>
          </div>
        )}
        <LogoutButton
          variant="ghost"
          size="sm"
          label={collapsed ? "" : "Sign Out"}
          className="w-full justify-start border border-slate-800/90 bg-[#0C1322] text-slate-300 hover:text-white"
        />
      </div>
    </aside>
  );
}
