import {
  AlertTriangle,
  BadgeIndianRupee,
  BarChart3,
  Bot,
  FileSpreadsheet,
  HeartHandshake,
  Landmark,
  LayoutDashboard,
  Scale,
  ScrollText,
  UserCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { NavItem } from "@/types";

const ICON_MAP: Record<NavItem["iconName"], LucideIcon> = {
  LayoutDashboard,
  Landmark,
  Bot,
  Scale,
  BadgeIndianRupee,
  AlertTriangle,
  HeartHandshake,
  ScrollText,
  BarChart3,
  Users,
  UserCheck,
  FileSpreadsheet,
};

export function NavIcon({
  name,
  className,
}: {
  name: NavItem["iconName"];
  className?: string;
}) {
  const Icon = ICON_MAP[name];
  return <Icon className={className} aria-hidden="true" />;
}
