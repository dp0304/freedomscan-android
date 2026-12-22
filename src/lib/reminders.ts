/**
 * Reminders (§8.15): created from date fields (passport 9 & 6 months, IDs 60 & 14 days, …),
 * scheduled as local notifications by the app. core.generateReminders / core.nextFireDate are
 * used when available; the local versions follow the same defaults from the schema.
 */
import {
  DEFAULT_REMINDER_LEAD_TIMES,
  DOCUMENT_FIELDS,
  REMINDERS_OFF_BY_DEFAULT,
  type DocumentMeta,
  type LeadTime,
  type ReminderSpec,
} from "@freedomscan/schema";
import { generateReminders, nextFireDate } from "@freedomscan/core";
import type { ReminderRecord } from "./library/types.ts";
import { withFallback } from "./safe.ts";
import { addDays, addMonths, isoDate, isoDateTimeLocal, parseIsoDate } from "./time.ts";

/** Notifications fire at 09:00 local time on the lead-time day. */
export const NOTIFY_HOUR = 9;

export function localGenerateReminders(doc: Pick<DocumentMeta, "type" | "fields">, now: Date): ReminderSpec[] {
  const defs = DOCUMENT_FIELDS[doc.type] ?? [];
  const today = isoDate(now);
  const out: ReminderSpec[] = [];
  for (const def of defs) {
    if (!def.reminder) continue;
    const field = doc.fields.find((f) => f.key === def.key);
    if (!field || typeof field.value !== "string" || !parseIsoDate(field.value)) continue;
    if (field.value < today) continue;
    out.push({
      kind: def.reminder,
      fieldKey: def.key,
      dueDate: field.value.slice(0, 10),
      leadTimes: DEFAULT_REMINDER_LEAD_TIMES[def.reminder],
      enabled: !REMINDERS_OFF_BY_DEFAULT.has(def.reminder),
    });
  }
  return out;
}

export function remindersFor(doc: Pick<DocumentMeta, "type" | "fields" | "documentDate">, now: Date): ReminderSpec[] {
  return withFallback(
    "core.generateReminders",
    () => generateReminders(doc, { now }),
    () => localGenerateReminders(doc, now),
  );
}

export function fireDateFor(dueDate: Date, lead: LeadTime): Date {
  let d = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate(), NOTIFY_HOUR, 0, 0, 0);
  if (lead.months) d = addMonths(d, -lead.months);
  if (lead.days) d = addDays(d, -lead.days);
  return d;
}

export function localNextFireDate(spec: Pick<ReminderSpec, "dueDate" | "leadTimes" | "enabled">, now: Date): Date | null {
  if (spec.enabled === false) return null;
  const due = parseIsoDate(spec.dueDate);
  if (!due) return null;
  const leads = spec.leadTimes.length > 0 ? spec.leadTimes : [{ days: 0 }];
  const candidates = leads.map((l) => fireDateFor(due, l)).filter((d) => d.getTime() > now.getTime());
  if (candidates.length === 0) return null;
  return new Date(Math.min(...candidates.map((d) => d.getTime())));
}

export function nextFire(spec: ReminderSpec, now: Date): Date | null {
  return withFallback("core.nextFireDate", () => nextFireDate(spec, now), () => localNextFireDate(spec, now));
}

/** document.json reminder specs → index rows (deterministic ids so re-saving replaces them). */
export function toReminderRecords(
  meta: Pick<DocumentMeta, "id" | "reminders">,
  opts: { now: Date; title: (spec: ReminderSpec) => string },
): ReminderRecord[] {
  return meta.reminders.map((spec, i) => {
    const fire = nextFire(spec, opts.now);
    return {
      id: `${meta.id}:${spec.kind}:${spec.fieldKey ?? i}`,
      documentId: meta.id,
      kind: spec.kind,
      title: opts.title(spec),
      fieldKey: spec.fieldKey ?? null,
      dueDate: spec.dueDate,
      leadTimes: spec.leadTimes,
      enabled: spec.enabled !== false,
      nextFireAt: fire ? isoDateTimeLocal(fire) : null,
      notificationId: null,
    };
  });
}

export interface PlannedNotification {
  reminderId: string;
  fireAt: Date;
  title: string;
  dueDate: string;
}

/** Local notifications to schedule (enabled, with a future fire date). */
export function planNotifications(reminders: ReminderRecord[], now: Date): PlannedNotification[] {
  return reminders
    .filter((r) => r.enabled)
    .map((r) => ({ r, fire: localNextFireDate({ dueDate: r.dueDate, leadTimes: r.leadTimes, enabled: r.enabled }, now) }))
    .filter((x): x is { r: ReminderRecord; fire: Date } => x.fire !== null)
    .map(({ r, fire }) => ({ reminderId: r.id, fireAt: fire, title: r.title, dueDate: r.dueDate }))
    .sort((a, b) => a.fireAt.getTime() - b.fireAt.getTime());
}
