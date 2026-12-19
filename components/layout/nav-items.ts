import {
  BarChart3,
  ArrowLeftRight,
  Code2,
  CreditCard,
  Inbox,
  LayoutDashboard,
  Lock,
  Package,
  RotateCcw,
  Settings,
  Tag,
  Webhook,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** When true, show a live pending-count badge in the sidebar. */
  badge?: "unmatched_count";
}

export const DASHBOARD_NAV_ITEMS: NavItem[] = [
  { label: "overview", href: "/overview", icon: LayoutDashboard },
  { label: "payments", href: "/payments", icon: CreditCard },
  { label: "products", href: "/products", icon: Package },
  { label: "refunds", href: "/refunds", icon: RotateCcw },
  { label: "escrow", href: "/escrow", icon: Lock },
  { label: "coupons", href: "/coupons", icon: Tag },
  { label: "analytics", href: "/analytics", icon: BarChart3 },
  { label: "webhooks", href: "/webhooks", icon: Webhook },
  { label: "developers", href: "/developers", icon: Code2 },
  { label: "settings", href: "/settings", icon: Settings },
];

/**
 * Issue #54: Consolidated routes under single URL per feature
 * - Webhooks: use /webhooks (not /settings/webhooks)
 * - API Keys: use /developers/api-keys (not /settings/api-keys)
 */

/** True when `pathname` is the nav item's route or one of its children. */
export function isNavItemActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
