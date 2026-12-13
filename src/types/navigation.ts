import type { LucideIcon } from "lucide-react";

export type NavSectionKey =
  | "command"
  | "operations"
  | "governance";

export interface NavItem {
  id: string;
  label: string;
  href: string;
  section: NavSectionKey;
  description: string;
  moduleTag?: string;
  iconName:
    | "LayoutDashboard"
    | "Landmark"
    | "Bot"
    | "Scale"
    | "BadgeIndianRupee"
    | "AlertTriangle"
    | "HeartHandshake"
    | "ScrollText"
    | "BarChart3"
    | "Users"
    | "UserCheck"
    | "FileSpreadsheet"
    | "Briefcase";
}

export interface NavGroup {
  key: NavSectionKey;
  title: string;
  items: NavItem[];
}

export interface ResolvedNavItem extends NavItem {
  icon: LucideIcon;
}
