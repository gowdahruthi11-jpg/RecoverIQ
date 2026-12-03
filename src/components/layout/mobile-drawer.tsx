"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import type { AuthUserContext } from "@/types";
import { Sidebar } from "./sidebar";

export interface MobileDrawerProps {
  open: boolean;
  onClose: () => void;
  authContext: AuthUserContext;
}

export function MobileDrawer({
  open,
  onClose,
  authContext,
}: MobileDrawerProps) {
  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex lg:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Mobile navigation"
    >
      <button
        type="button"
        aria-label="Close navigation overlay"
        onClick={onClose}
        className="fixed inset-0 bg-black/70 backdrop-blur-xs"
      />
      <div className="relative z-10 flex h-full">
        <Sidebar
          collapsed={false}
          onToggleCollapse={() => {}}
          onNavigate={onClose}
          authContext={authContext}
        />
        <button
          type="button"
          onClick={onClose}
          aria-label="Close navigation menu"
          className="m-3 flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-[#0C1322] text-slate-300 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
