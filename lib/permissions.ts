"use client";

import { useSyncExternalStore } from "react";

export const ROLES = ["owner", "admin", "editor", "viewer"] as const;
export type BuiltInRole = (typeof ROLES)[number];

export const ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  editor: "Editor",
  viewer: "Viewer",
};

export const PERMISSIONS = [
  "team:manage",
  "billing:manage",
  "content:edit",
  "content:publish",
  "analytics:view",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_GROUPS: { label: string; permissions: Permission[] }[] = [
  { label: "Team", permissions: ["team:manage"] },
  { label: "Billing", permissions: ["billing:manage"] },
  { label: "Content", permissions: ["content:edit", "content:publish"] },
  { label: "Analytics", permissions: ["analytics:view"] },
];

export const PERMISSION_LABELS: Record<Permission, string> = {
  "team:manage": "Manage team members",
  "billing:manage": "Manage billing",
  "content:edit": "Edit content",
  "content:publish": "Publish content",
  "analytics:view": "View analytics",
};

const BUILT_IN_PERMISSIONS: Record<BuiltInRole, Permission[]> = {
  owner: [...PERMISSIONS],
  admin: ["team:manage", "content:edit", "content:publish", "analytics:view"],
  editor: ["content:edit", "content:publish", "analytics:view"],
  viewer: ["analytics:view"],
};

export type CustomRole = {
  id: string;
  name: string;
  permissions: Permission[];
};

export type Role = BuiltInRole | string;

export function isBuiltInRole(role: string): role is BuiltInRole {
  return (ROLES as readonly string[]).includes(role);
}

let customRoles: CustomRole[] = [];
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot() {
  return customRoles;
}

function getServerSnapshot() {
  return customRoles;
}

export function useCustomRoles(): CustomRole[] {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export const roleActions = {
  create(name: string, permissions: Permission[]): CustomRole {
    const role: CustomRole = {
      id: `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim(),
      permissions: [...permissions],
    };
    customRoles = [...customRoles, role];
    emit();
    return role;
  },
  update(id: string, name: string, permissions: Permission[]) {
    customRoles = customRoles.map((r) =>
      r.id === id ? { ...r, name: name.trim(), permissions: [...permissions] } : r,
    );
    emit();
  },
  remove(id: string) {
    customRoles = customRoles.filter((r) => r.id !== id);
    emit();
  },
};

export function getRoleLabel(role: string, custom: CustomRole[] = customRoles): string {
  if (isBuiltInRole(role)) return ROLE_LABELS[role];
  return custom.find((r) => r.id === role)?.name ?? role;
}

export function getRolePermissions(role: string, custom: CustomRole[] = customRoles): Permission[] {
  if (isBuiltInRole(role)) return BUILT_IN_PERMISSIONS[role];
  return custom.find((r) => r.id === role)?.permissions ?? [];
}

export function roleHasPermission(role: string, permission: Permission, custom: CustomRole[] = customRoles): boolean {
  return getRolePermissions(role, custom).includes(permission);
}
