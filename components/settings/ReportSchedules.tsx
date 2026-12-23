"use client";

import { useState } from "react";
import {
  AlertCircle,
  CalendarClock,
  Lock,
  Mail,
  Plus,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { usePermission } from "@/components/auth/Can";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/components/ui/utils";
import {
  REPORT_SECTIONS,
  REPORT_SECTION_LIST,
  generateReportPreview,
  type ReportFrequency,
  type ReportPreviewData,
  type ReportSection,
} from "@/lib/data-export";
import {
  REPORT_WEEKDAYS,
  addReportSchedule,
  deleteReportSchedule,
  isValidReportEmail,
  recordReportPreviewSent,
  toggleReportSchedule,
  updateReportSchedule,
  useReportSchedules,
  type ReportSchedule,
} from "@/lib/notifications";
import { useTeam } from "@/lib/team";

const inputClass =
  "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:border-[#20a7ee] focus:outline-none focus:ring-2 focus:ring-[#20a7ee]/30";

function formatCadence(schedule: ReportSchedule): string {
  if (schedule.frequency === "daily") {
    return `Daily at ${schedule.timeUtc} UTC`;
  }
  if (schedule.frequency === "weekly") {
    const day = REPORT_WEEKDAYS[schedule.dayOfWeek ?? 1] ?? "Monday";
    return `Weekly on ${day}s at ${schedule.timeUtc} UTC`;
  }
  return `Monthly on day ${schedule.dayOfMonth ?? 1} at ${schedule.timeUtc} UTC`;
}

function formatDateTime(value: string | null): string {
  if (!value) return "Never";
  return value.slice(0, 16).replace("T", " ") + " UTC";
}

function formatCurrency(amount: number, currency = "USDC"): string {
  return `${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}

export default function ReportSchedules() {
  const canManage = usePermission("team:manage");
  const schedules = useReportSchedules();
  const { members } = useTeam();
  const toast = useToast();

  const teamEmails = members
    .map((m) => m.email?.trim())
    .filter((e): e is string => Boolean(e));
  const teamEmailSet = new Set(teamEmails.map((e) => e.toLowerCase()));

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ReportSchedule | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    scheduleId: string;
    scheduleName: string;
    recipients: string[];
    data: ReportPreviewData;
  } | null>(null);

  const closeForm = () => {
    setFormOpen(false);
    setEditing(null);
  };

  const openCreate = () => {
    if (!canManage) return;
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (schedule: ReportSchedule) => {
    if (!canManage) return;
    setEditing(schedule);
    setFormOpen(true);
  };

  const handleSave = (input: Parameters<typeof addReportSchedule>[0]) => {
    if (!canManage) return;
    if (editing) {
      updateReportSchedule(editing.id, input);
      toast("Report schedule updated", "success");
    } else {
      addReportSchedule(input);
      toast("Report schedule created", "success");
    }
    closeForm();
  };

  const handleDelete = (schedule: ReportSchedule) => {
    if (!canManage) return;
    if (!confirm(`Delete the report schedule "${schedule.name}"?`)) return;
    deleteReportSchedule(schedule.id);
    if (preview?.scheduleId === schedule.id) setPreview(null);
    toast("Report schedule deleted", "info");
  };

  const handleSendPreview = async (schedule: ReportSchedule) => {
    if (!canManage) return;
    setSendingId(schedule.id);
    try {
      const data = generateReportPreview(schedule.frequency, schedule.sections);
      recordReportPreviewSent(schedule.id, data.generatedAt);
      setPreview({
        scheduleId: schedule.id,
        scheduleName: schedule.name,
        recipients: schedule.recipients,
        data,
      });
      toast(
        `Preview sent to ${schedule.recipients.length} recipient${schedule.recipients.length === 1 ? "" : "s"}`,
        "success",
      );
    } finally {
      setSendingId(null);
    }
  };

  return (
    <section
      aria-labelledby="report-schedules-heading"
      className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6"
    >
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-[#0077B6]" aria-hidden="true" />
            <h2 id="report-schedules-heading" className="text-base font-semibold text-zinc-900">
              Scheduled summary reports
            </h2>
          </div>
          <p className="mt-0.5 text-sm text-zinc-500">
            Email a daily, weekly, or monthly summary of revenue, refunds, payouts, and top customers.
          </p>
        </div>

        {canManage && !formOpen && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 self-start rounded-md bg-[#000F24] px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#20a7ee]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add schedule
          </button>
        )}
      </header>

      {!canManage && (
        <div
          role="note"
          className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <p>
            Only owners and admins with the <span className="font-semibold">Manage team &amp; settings</span>{" "}
            permission can create, edit, pause, or send report schedules.
          </p>
        </div>
      )}

      {canManage && formOpen && (
        <ReportScheduleForm
          key={editing?.id ?? "new"}
          initial={editing}
          teamMembers={members.filter((m): m is typeof m & { email: string } => Boolean(m.email))}
          onCancel={closeForm}
          onSave={handleSave}
        />
      )}

      {schedules.length === 0 && !formOpen && (
        <div className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50/60 p-6 text-center">
          <p className="text-sm font-medium text-zinc-700">No report schedules configured</p>
          <p className="mt-1 text-xs text-zinc-500">
            Create a schedule to receive revenue, refund, payout, and top customer summaries by email.
          </p>
        </div>
      )}

      {schedules.length > 0 && (
        <ul className="space-y-3" aria-label="Configured report schedules">
          {schedules.map((schedule) => (
            <li key={schedule.id} className="rounded-lg border border-zinc-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-semibold text-zinc-900">
                      {schedule.name}
                    </span>
                    <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold capitalize text-sky-700">
                      {schedule.frequency}
                    </span>
                    {!schedule.enabled && (
                      <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600">
                        Paused
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-500">{formatCadence(schedule)}</p>
                </div>

                {canManage && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSendPreview(schedule)}
                      disabled={sendingId === schedule.id}
                      className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#20a7ee] disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      Send preview now
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(schedule)}
                      className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#20a7ee]"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(schedule)}
                      aria-label={`Delete ${schedule.name}`}
                      className="inline-flex items-center rounded-md border border-zinc-300 p-1.5 text-zinc-500 hover:bg-zinc-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#20a7ee]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                {schedule.sections.map((section) => (
                  <span
                    key={section}
                    className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-700"
                  >
                    {REPORT_SECTIONS[section].label}
                  </span>
                ))}

                {canManage && (
                  <label className="ml-auto inline-flex items-center gap-1.5 text-xs text-zinc-600">
                    <input
                      type="checkbox"
                      checked={schedule.enabled}
                      onChange={() => toggleReportSchedule(schedule.id)}
                      className="h-4 w-4 accent-[#20a7ee]"
                    />
                    {schedule.enabled ? "Active" : "Paused"}
                  </label>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <Mail className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
                {schedule.recipients.map((email) => {
                  const isTeam = teamEmailSet.has(email.toLowerCase());
                  return (
                    <span
                      key={email}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]",
                        isTeam
                          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                          : "border-zinc-200 bg-zinc-50 text-zinc-700",
                      )}
                    >
                      <span>{email}</span>
                      <span className="text-[10px] opacity-75">
                        {isTeam ? "Team" : "External"}
                      </span>
                    </span>
                  );
                })}
              </div>

              <p className="mt-2 text-[11px] text-zinc-500">
                Next send: {formatDateTime(schedule.nextSendAt)} · Last sent:{" "}
                {formatDateTime(schedule.lastSentAt)}
              </p>

              {preview?.scheduleId === schedule.id && (
                <div
                  role="status"
                  aria-live="polite"
                  className="mt-3 space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/60 p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-emerald-900">
                        Preview generated for “{preview.scheduleName}” ({preview.data.periodLabel})
                      </p>
                      <p className="text-[11px] text-emerald-800/80">
                        Simulated email dispatch to {preview.recipients.join(", ")}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreview(null)}
                      aria-label="Dismiss report preview"
                      className="rounded p-0.5 text-emerald-800 hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#20a7ee]"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    {preview.data.revenue && (
                      <div className="rounded-md border border-emerald-200/80 bg-white p-3">
                        <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">
                          Revenue
                        </p>
                        <p className="mt-1 text-sm font-bold text-zinc-900 tabular-nums">
                          {formatCurrency(preview.data.revenue.totalVolume, preview.data.revenue.currency)}
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          {preview.data.revenue.transactionCount} settled · Net{" "}
                          {formatCurrency(preview.data.revenue.netVolume, preview.data.revenue.currency)}
                        </p>
                      </div>
                    )}

                    {preview.data.refunds && (
                      <div className="rounded-md border border-emerald-200/80 bg-white p-3">
                        <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">
                          Refunds
                        </p>
                        <p className="mt-1 text-sm font-bold text-zinc-900 tabular-nums">
                          {formatCurrency(preview.data.refunds.totalAmount, preview.data.refunds.currency)}
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          {preview.data.refunds.refundCount} total · {preview.data.refunds.pendingCount} pending
                        </p>
                      </div>
                    )}

                    {preview.data.payouts && (
                      <div className="rounded-md border border-emerald-200/80 bg-white p-3">
                        <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">
                          Payouts
                        </p>
                        <p className="mt-1 text-sm font-bold text-zinc-900 tabular-nums">
                          {formatCurrency(preview.data.payouts.totalAmount, preview.data.payouts.currency)}
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          {preview.data.payouts.payoutCount} total · {preview.data.payouts.processingCount} processing
                        </p>
                      </div>
                    )}
                  </div>

                  {preview.data.topCustomers && preview.data.topCustomers.length > 0 && (
                    <div className="rounded-md border border-emerald-200/80 bg-white p-3">
                      <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-zinc-500">
                        Top customers
                      </p>
                      <ul className="space-y-1 text-xs">
                        {preview.data.topCustomers.map((customer) => (
                          <li key={customer.identifier} className="flex items-center justify-between gap-2">
                            <span className="truncate font-medium text-zinc-800">
                              {customer.email ?? customer.identifier}
                            </span>
                            <span className="shrink-0 tabular-nums text-zinc-600">
                              {formatCurrency(customer.total)} ({customer.paymentCount})
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

interface TeamRecipientOption {
  id: string;
  name: string;
  email: string;
  role: string;
}

function ReportScheduleForm({
  initial,
  teamMembers,
  onCancel,
  onSave,
}: {
  initial: ReportSchedule | null;
  teamMembers: TeamRecipientOption[];
  onCancel: () => void;
  onSave: (input: Parameters<typeof addReportSchedule>[0]) => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [frequency, setFrequency] = useState<ReportFrequency>(initial?.frequency ?? "weekly");
  const [dayOfWeek, setDayOfWeek] = useState<number>(initial?.dayOfWeek ?? 1);
  const [dayOfMonth, setDayOfMonth] = useState<number>(initial?.dayOfMonth ?? 1);
  const [timeUtc, setTimeUtc] = useState(initial?.timeUtc ?? "08:00");
  const [sections, setSections] = useState<ReportSection[]>(
    initial && initial.sections.length > 0
      ? initial.sections
      : ["revenue", "refunds", "payouts"],
  );
  const [recipients, setRecipients] = useState<string[]>(initial?.recipients ?? []);
  const [externalEmail, setExternalEmail] = useState("");
  const [enabled, setEnabled] = useState(initial?.enabled ?? true);
  const [error, setError] = useState<string | null>(null);

  const teamEmailSet = new Set(teamMembers.map((m) => m.email.toLowerCase()));

  const toggleSection = (section: ReportSection) => {
    setSections((prev) =>
      prev.includes(section) ? prev.filter((s) => s !== section) : [...prev, section],
    );
    if (error) setError(null);
  };

  const toggleTeamRecipient = (email: string) => {
    const key = email.toLowerCase();
    setRecipients((prev) =>
      prev.some((r) => r.toLowerCase() === key)
        ? prev.filter((r) => r.toLowerCase() !== key)
        : [...prev, email],
    );
    if (error) setError(null);
  };

  const addExternalRecipient = () => {
    const trimmed = externalEmail.trim();
    if (!trimmed) return;
    if (!isValidReportEmail(trimmed)) {
      setError(`"${trimmed}" is not a valid email address.`);
      return;
    }
    if (!recipients.some((r) => r.toLowerCase() === trimmed.toLowerCase())) {
      setRecipients((prev) => [...prev, trimmed]);
    }
    setExternalEmail("");
    if (error) setError(null);
  };

  const removeRecipient = (email: string) => {
    setRecipients((prev) => prev.filter((r) => r !== email));
  };

  const handleSubmit = () => {
    if (!name.trim()) {
      setError("Enter a name for this report schedule.");
      return;
    }
    if (sections.length === 0) {
      setError("Select at least one section to include.");
      return;
    }
    // Include pending external email input if valid
    const finalRecipients = [...recipients];
    if (externalEmail.trim()) {
      if (!isValidReportEmail(externalEmail)) {
        setError(`"${externalEmail.trim()}" is not a valid email address.`);
        return;
      }
      if (!finalRecipients.some((r) => r.toLowerCase() === externalEmail.trim().toLowerCase())) {
        finalRecipients.push(externalEmail.trim());
      }
    }
    if (finalRecipients.length === 0) {
      setError("Add at least one team member or external email recipient.");
      return;
    }

    onSave({
      name: name.trim(),
      frequency,
      dayOfWeek: frequency === "weekly" ? dayOfWeek : undefined,
      dayOfMonth: frequency === "monthly" ? dayOfMonth : undefined,
      timeUtc: timeUtc || "08:00",
      sections,
      recipients: finalRecipients,
      enabled,
    });
  };

  return (
    <div className="space-y-4 rounded-lg border border-zinc-200 bg-zinc-50/60 p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-zinc-700">Schedule name</span>
          <input
            className={inputClass}
            value={name}
            placeholder="e.g. Weekly finance digest"
            onChange={(e) => {
              setName(e.target.value);
              if (error) setError(null);
            }}
          />
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-zinc-700">Frequency</span>
          <select
            className={inputClass}
            value={frequency}
            onChange={(e) => setFrequency(e.target.value as ReportFrequency)}
          >
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
          </select>
        </label>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {frequency === "weekly" && (
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-zinc-700">Day of week</span>
            <select
              className={inputClass}
              value={dayOfWeek}
              onChange={(e) => setDayOfWeek(Number(e.target.value))}
            >
              {REPORT_WEEKDAYS.map((day, idx) => (
                <option key={day} value={idx}>
                  {day}
                </option>
              ))}
            </select>
          </label>
        )}

        {frequency === "monthly" && (
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-zinc-700">Day of month (1–28)</span>
            <input
              type="number"
              min={1}
              max={28}
              className={inputClass}
              value={dayOfMonth}
              onChange={(e) =>
                setDayOfMonth(Math.min(28, Math.max(1, Number(e.target.value) || 1)))
              }
            />
          </label>
        )}

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-zinc-700">Delivery time (UTC)</span>
          <input
            type="time"
            className={inputClass}
            value={timeUtc}
            onChange={(e) => setTimeUtc(e.target.value)}
          />
        </label>
      </div>

      <fieldset>
        <legend className="mb-2 text-sm font-medium text-zinc-700">Sections to include</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {REPORT_SECTION_LIST.map((section) => {
            const checked = sections.includes(section);
            return (
              <label
                key={section}
                className={cn(
                  "flex cursor-pointer flex-col gap-0.5 rounded-md border px-3 py-2 text-sm",
                  checked
                    ? "border-[#20a7ee] bg-sky-50"
                    : "border-zinc-200 bg-white hover:bg-zinc-50",
                )}
              >
                <span className="flex items-center gap-2 font-medium text-zinc-800">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSection(section)}
                    className="h-4 w-4 accent-[#20a7ee]"
                  />
                  {REPORT_SECTIONS[section].label}
                </span>
                <span className="pl-6 text-xs text-zinc-500">
                  {REPORT_SECTIONS[section].description}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-medium text-zinc-700">Recipients</legend>

        {teamMembers.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-zinc-500">Team members</p>
            <div className="flex flex-wrap gap-2">
              {teamMembers.map((member) => {
                const selected = recipients.some(
                  (r) => r.toLowerCase() === member.email.toLowerCase(),
                );
                return (
                  <label
                    key={member.id}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                      selected
                        ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                        : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => toggleTeamRecipient(member.email)}
                      className="h-3.5 w-3.5 accent-[#20a7ee]"
                    />
                    <span>{member.name || member.email}</span>
                    <span className="text-[10px] opacity-70 capitalize">({member.role})</span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="report-external-email" className="block text-xs font-medium text-zinc-500">
            Add external email
          </label>
          <div className="flex gap-2">
            <input
              id="report-external-email"
              type="email"
              value={externalEmail}
              placeholder="cfo@company.com"
              onChange={(e) => {
                setExternalEmail(e.target.value);
                if (error) setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addExternalRecipient();
                }
              }}
              className={inputClass}
            />
            <button
              type="button"
              onClick={addExternalRecipient}
              className="shrink-0 rounded-md border border-zinc-300 bg-white px-3.5 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#20a7ee]"
            >
              Add
            </button>
          </div>
        </div>

        {recipients.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {recipients.map((email) => {
              const isTeam = teamEmailSet.has(email.toLowerCase());
              return (
                <span
                  key={email}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs",
                    isTeam
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-zinc-200 bg-white text-zinc-700",
                  )}
                >
                  <span>{email}</span>
                  <span className="text-[10px] opacity-70">
                    {isTeam ? "Team" : "External"}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeRecipient(email)}
                    aria-label={`Remove recipient ${email}`}
                    className="ml-0.5 rounded-full p-0.5 hover:bg-black/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#20a7ee]"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </span>
              );
            })}
          </div>
        )}
      </fieldset>

      <label className="flex items-center gap-2 text-sm text-zinc-700">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
          className="h-4 w-4 accent-[#20a7ee]"
        />
        Enable this schedule immediately
      </label>

      {error && (
        <p role="alert" className="flex items-center gap-1.5 text-xs text-red-600">
          <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
          {error}
        </p>
      )}

      <div className="flex items-center justify-end gap-2 border-t border-zinc-200 pt-4">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#20a7ee]"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleSubmit}
          className="rounded-md bg-[#000F24] px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#20a7ee]"
        >
          {initial ? "Save changes" : "Save schedule"}
        </button>
      </div>
    </div>
  );
}
