"use client";

import { useState, type FormEvent } from "react";
import { Can, usePermission } from "@/components/auth/Can";
import {
  PERMISSIONS,
  PERMISSION_GROUPS,
  PERMISSION_LABELS,
  ROLES,
  ROLE_LABELS,
  getRoleLabel,
  isBuiltInRole,
  roleActions,
  useCustomRoles,
  type CustomRole,
  type Permission,
  type Role,
} from "@/lib/permissions";
import { teamActions, useTeam } from "@/lib/team";
import { useFormat } from "@/lib/i18n/use-format";

const INVITABLE = ROLES.filter((r) => r !== "owner");

export default function TeamPage() {
  const f = useFormat();
  const fmt = (iso?: string) => f.dateTime(iso);
  const { members, currentUserId } = useTeam();
  const customRoles = useCustomRoles();
  const canManage = usePermission("team:manage");
  const [tab, setTab] = useState<"members" | "roles">("members");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  const [lastLink, setLastLink] = useState<string | null>(null);
  const [editing, setEditing] = useState<CustomRole | null>(null);
  const [roleName, setRoleName] = useState("");
  const [rolePerms, setRolePerms] = useState<Permission[]>([]);
  const [roleError, setRoleError] = useState<string | null>(null);

  const assignableRoles: Role[] = [...INVITABLE, ...customRoles.map((r) => r.id)];
  const label = (r: Role) => getRoleLabel(r, customRoles);

  const onInvite = (e: FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email)) return;
    const m = teamActions.invite(email, role);
    setLastLink(`${window.location.origin}/invite/${m.inviteToken}`);
    setEmail("");
  };

  const startCreate = () => {
    setEditing(null);
    setRoleName("");
    setRolePerms([]);
    setRoleError(null);
  };

  const startEdit = (r: CustomRole) => {
    setEditing(r);
    setRoleName(r.name);
    setRolePerms([...r.permissions]);
    setRoleError(null);
  };

  const togglePerm = (p: Permission) => {
    setRolePerms((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  };

  const onSaveRole = (e: FormEvent) => {
    e.preventDefault();
    const name = roleName.trim();
    if (!name) {
      setRoleError("Role name is required.");
      return;
    }
    const duplicate = customRoles.some(
      (r) => r.id !== editing?.id && r.name.toLowerCase() === name.toLowerCase(),
    );
    if (duplicate || (ROLES as readonly string[]).some((r) => ROLE_LABELS[r].toLowerCase() === name.toLowerCase())) {
      setRoleError("A role with that name already exists.");
      return;
    }
    if (editing) roleActions.update(editing.id, name, rolePerms);
    else roleActions.create(name, rolePerms);
    startCreate();
  };

  const onDeleteRole = (r: CustomRole) => {
    const inUse = members.some((m) => m.role === r.id);
    if (inUse) {
      setRoleError(`Reassign members using "${r.name}" before deleting it.`);
      return;
    }
    roleActions.remove(r.id);
    if (editing?.id === r.id) startCreate();
  };

  return (
    <div className="space-y-6">
      <div className="flex gap-2 border-b border-zinc-200">
        <button type="button" onClick={() => setTab("members")} className={tab === "members" ? "border-b-2 border-[#000F24] px-3 py-2 text-sm font-medium text-zinc-900" : "px-3 py-2 text-sm text-zinc-500"}>Members</button>
        <button type="button" onClick={() => setTab("roles")} className={tab === "roles" ? "border-b-2 border-[#000F24] px-3 py-2 text-sm font-medium text-zinc-900" : "px-3 py-2 text-sm text-zinc-500"}>Roles</button>
      </div>

      {tab === "members" && (
        <>
          <Can permission="team:manage">
            <form onSubmit={onInvite} className="flex flex-wrap items-end gap-3 rounded-xl border border-zinc-200 bg-white p-4">
              <label className="flex min-w-56 flex-1 flex-col gap-1 text-sm">
                <span className="font-medium text-zinc-700">Invite by email</span>
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="teammate@company.com" className="rounded-md border border-zinc-300 px-3 py-2" />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium text-zinc-700">Role</span>
                <select value={role} onChange={(e) => setRole(e.target.value as Role)} className="rounded-md border border-zinc-300 px-3 py-2">
                  {assignableRoles.map((r) => <option key={r} value={r}>{label(r)}</option>)}
                </select>
              </label>
              <button type="submit" className="rounded-md bg-[#000F24] px-4 py-2 text-sm font-medium text-white">Send invite</button>
              {lastLink && <p className="w-full break-all text-xs text-zinc-500">Invite link (mock email): <a className="text-[#20a7ee] underline" href={lastLink}>{lastLink}</a></p>}
            </form>
          </Can>

          <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase text-zinc-500">
                <tr><th className="px-4 py-3">Member</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Last active</th><th className="px-4 py-3 text-right">Actions</th></tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.id} className="border-b border-zinc-100 last:border-0">
                    <td className="px-4 py-3">
                      <p className="font-medium text-zinc-900">{m.name || m.email}{m.id === currentUserId && <span className="ml-2 text-xs text-zinc-400">(you)</span>}</p>
                      <p className="max-w-64 truncate text-xs text-zinc-500">{m.email ?? m.wallet}</p>
                    </td>
                    <td className="px-4 py-3">
                      {canManage && m.role !== "owner" ? (
                        <select aria-label={`Role for ${m.email ?? m.name}`} value={m.role} onChange={(e) => teamActions.changeRole(m.id, e.target.value as Role)} className="rounded-md border border-zinc-300 px-2 py-1">
                          {assignableRoles.map((r) => <option key={r} value={r}>{label(r)}</option>)}
                        </select>
                      ) : label(m.role)}
                    </td>
                    <td className="px-4 py-3">
                      <span className={m.status === "active" ? "rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700" : "rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-700"}>{m.status}</span>
                    </td>
                    <td className="px-4 py-3 text-zinc-500">{m.status === "invited" ? `Invited ${fmt(m.invitedAt)}` : fmt(m.lastActive)}</td>
                    <td className="space-x-2 whitespace-nowrap px-4 py-3 text-right">
                      {m.status === "invited" && (
                        <Can permission="team:manage" mode="disable">
                          <button type="button" onClick={() => teamActions.resend(m.id)} className="text-[#20a7ee] disabled:opacity-40">Resend</button>
                        </Can>
                      )}
                      {m.role !== "owner" && (
                        <Can permission="team:manage" mode="disable">
                          <button type="button" onClick={() => teamActions.remove(m.id)} className="text-red-600 disabled:opacity-40">{m.status === "invited" ? "Cancel" : "Remove"}</button>
                        </Can>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <label className="flex items-center gap-2 text-xs text-zinc-500">
            Preview as (demo):
            <select value={currentUserId} onChange={(e) => teamActions.switchUser(e.target.value)} className="rounded border border-zinc-300 px-2 py-1">
              {members.filter((m) => m.status === "active").map((m) => <option key={m.id} value={m.id}>{m.name} — {label(m.role)}</option>)}
            </select>
          </label>
        </>
      )}

      {tab === "roles" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase text-zinc-500">
                <tr><th className="px-4 py-3">Role</th><th className="px-4 py-3">Permissions</th><th className="px-4 py-3 text-right">Actions</th></tr>
              </thead>
              <tbody>
                {ROLES.map((r) => (
                  <tr key={r} className="border-b border-zinc-100 last:border-0">
                    <td className="px-4 py-3 font-medium text-zinc-900">{ROLE_LABELS[r]}<span className="ml-2 text-xs text-zinc-400">Built-in</span></td>
                    <td className="px-4 py-3 text-xs text-zinc-500">{PERMISSIONS.filter((p) => roleHasPermission(r, p, customRoles)).map((p) => PERMISSION_LABELS[p]).join(", ") || "—"}</td>
                    <td className="px-4 py-3 text-right text-xs text-zinc-400">Locked</td>
                  </tr>
                ))}
                {customRoles.map((r) => {
                  const inUse = members.some((m) => m.role === r.id);
                  return (
                    <tr key={r.id} className="border-b border-zinc-100 last:border-0">
                      <td className="px-4 py-3 font-medium text-zinc-900">{r.name}<span className="ml-2 text-xs text-zinc-400">Custom</span></td>
                      <td className="px-4 py-3 text-xs text-zinc-500">{r.permissions.map((p) => PERMISSION_LABELS[p]).join(", ") || "—"}</td>
                      <td className="space-x-2 whitespace-nowrap px-4 py-3 text-right">
                        <Can permission="team:manage" mode="disable">
                          <button type="button" onClick={() => startEdit(r)} className="text-[#20a7ee] disabled:opacity-40">Edit</button>
                        </Can>
                        <Can permission="team:manage" mode="disable">
                          <button type="button" onClick={() => onDeleteRole(r)} disabled={inUse} title={inUse ? "Reassign members before deleting" : undefined} className="text-red-600 disabled:opacity-40">Delete</button>
                        </Can>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <Can permission="team:manage">
            <form onSubmit={onSaveRole} className="space-y-4 rounded-xl border border-zinc-200 bg-white p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-zinc-900">{editing ? `Edit ${editing.name}` : "Create custom role"}</h2>
                {editing && <button type="button" onClick={startCreate} className="text-xs text-zinc-500 underline">Cancel</button>}
              </div>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium text-zinc-700">Role name</span>
                <input value={roleName} onChange={(e) => setRoleName(e.target.value)} placeholder="e.g. Content reviewer" className="rounded-md border border-zinc-300 px-3 py-2" />
              </label>
              <div className="space-y-3">
                {PERMISSION_GROUPS.map((group) => (
                  <fieldset key={group.label} className="rounded-lg border border-zinc-200 p-3">
                    <legend className="px-1 text-xs font-semibold uppercase text-zinc-500">{group.label}</legend>
                    <div className="space-y-1">
                      {group.permissions.map((p) => (
                        <label key={p} className="flex items-center gap-2 text-sm text-zinc-700">
                          <input type="checkbox" checked={rolePerms.includes(p)} onChange={() => togglePerm(p)} />
                          {PERMISSION_LABELS[p]}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ))}
              </div>
              {roleError && <p className="text-xs text-red-600">{roleError}</p>}
              <button type="submit" className="rounded-md bg-[#000F24] px-4 py-2 text-sm font-medium text-white">{editing ? "Save role" : "Create role"}</button>
            </form>
          </Can>
        </div>
      )}
    </div>
  );
}
