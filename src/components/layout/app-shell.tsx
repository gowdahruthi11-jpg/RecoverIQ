"use client";

import * as React from "react";
import type { AuthUserContext, SupabaseStatusSummary } from "@/types";
import { MobileDrawer } from "./mobile-drawer";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";

export interface AppShellProps {
  children: React.ReactNode;
  supabaseStatus: SupabaseStatusSummary;
  authContext: AuthUserContext;
}

export function AppShell({
  children,
  supabaseStatus,
  authContext,
}: AppShellProps) {
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);

  return (
    <div className="flex min-h-screen bg-[#070B14] text-slate-100">
      {/* Desktop sidebar */}
      <div className="hidden lg:block shrink-0 sticky top-0 h-screen">
        <Sidebar
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
          authContext={authContext}
        />
      </div>

      {/* Mobile slide-over drawer */}
      <MobileDrawer
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        authContext={authContext}
      />

      {/* Main content area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          supabaseStatus={supabaseStatus}
          authContext={authContext}
        />

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto w-full max-w-7xl space-y-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
