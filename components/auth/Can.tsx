"use client";

import type { ReactNode } from "react";
import { roleHasPermission, useCustomRoles, type Permission } from "@/lib/permissions";
import { useTeam } from "@/lib/team";

export function usePermission(permission: Permission): boolean {
  const { members, currentUserId } = useTeam();
  const customRoles = useCustomRoles();
  const me = members.find((m) => m.id === currentUserId);
  if (!me) return false;
  return roleHasPermission(me.role, permission, customRoles);
}

export function Can({
  permission,
  mode = "hide",
  children,
}: {
  permission: Permission;
  mode?: "hide" | "disable";
  children: ReactNode;
}) {
  const allowed = usePermission(permission);
  if (allowed) return <>{children}</>;
  if (mode === "disable") {
    return <span className="pointer-events-none opacity-40" aria-disabled="true">{children}</span>;
  }
  return null;
}

export function RouteGuard({
  permission,
  children,
  fallback = null,
}: {
  permission: Permission;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const allowed = usePermission(permission);
  return <>{allowed ? children : fallback}</>;
}
