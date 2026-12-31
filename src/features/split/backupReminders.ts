import type { SQLiteDatabase } from "expo-sqlite";
import { getAllScheduledNotificationsAsync, getPermissionsAsync, PermissionStatus } from "expo-notifications";

import { createId } from "../../domain";
import { resetReminderGeneration } from "../../storage/reminderGeneration";
import {
  withAppDatabaseRetry,
  withNonRetryingDatabaseTransaction,
} from "../../storage/database";
import { parseObject } from "../../storage/personIdentity";
import type { DraftRecord } from "../../storage/records";
import type { BackupData } from "./backupFormat";
import {
  cancelReminder,
  normalizeReminderState,
  scheduleReminder,
  type ReminderEntry,
} from "./reminders";
import { buildRecordRoute } from "./routes";
import { getReminderDebtorIds } from "./reminderDebtors";

type PortableReminder = Omit<ReminderEntry, "notificationId">;
type PortableReminders = BackupData["records"][number]["reminders"];
type Job =
  | { action: "cancel"; id: string }
  | {
      action: "schedule";
      id: string;
      splitId: string;
      participantId?: string;
      reminder: PortableReminder;
    };

export function portableReminderState(state: DraftRecord["reminderState"]) {
  const portable = ({
    scheduledForIso,
    createdAt,
    updatedAt,
  }: ReminderEntry) => ({ scheduledForIso, createdAt, updatedAt });
  const { splitReminder, participantDebtReminders } =
    normalizeReminderState(state);
  return {
    splitReminder: splitReminder && portable(splitReminder),
    participantDebtReminders: Object.fromEntries(
      Object.entries(participantDebtReminders).map(([id, entry]) => [
        id,
        portable(entry),
      ]),
    ),
  };
}

async function readJobs(db: SQLiteDatabase) {
  const table = await db.getFirstAsync(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'backup_reminder_jobs'",
  );
  return table
    ? db.getAllAsync<{ id: string; payload: string }>(
        "SELECT id, payload FROM backup_reminder_jobs ORDER BY rowid",
      )
    : [];
}

export async function readPendingBackupReminders(db: SQLiteDatabase, cutoff: number) {
  const reminders = new Map<string, PortableReminders>();
  for (const { payload } of await readJobs(db)) {
    const job = JSON.parse(payload) as Job;
    if (
      job.action !== "schedule" ||
      Date.parse(job.reminder.scheduledForIso) <= cutoff
    )
      continue;
    const record: PortableReminders = reminders.get(job.splitId) ?? {
      participantDebtReminders: {},
    };
    if (job.participantId)
      record.participantDebtReminders[job.participantId] = job.reminder;
    else record.splitReminder = job.reminder;
    reminders.set(job.splitId, record);
  }
  return reminders;
}

export async function queueRestoredReminders(
  db: SQLiteDatabase,
  previous: DraftRecord[],
  data: BackupData,
) {
  const cancelledIds = new Set((await readJobs(db)).map(({ id }) => id));
  for (const { reminderState } of previous) {
    if (reminderState?.splitReminder)
      cancelledIds.add(reminderState.splitReminder.notificationId);
    for (const reminder of Object.values(
      reminderState?.participantDebtReminders ?? {},
    ))
      cancelledIds.add(reminder.notificationId);
  }
  await resetReminderGeneration(db);
  const jobs: Job[] = [...cancelledIds].map((id) => ({ action: "cancel", id }));
  for (const { id: splitId, reminders } of data.records) {
    if (reminders.splitReminder)
      jobs.push({
        action: "schedule",
        id: `restore-${createId()}`,
        splitId,
        reminder: reminders.splitReminder,
      });
    for (const [participantId, reminder] of Object.entries(
      reminders.participantDebtReminders,
    )) {
      jobs.push({
        action: "schedule",
        id: `restore-${createId()}`,
        splitId,
        participantId,
        reminder,
      });
    }
  }
  await db.execAsync(`CREATE TABLE IF NOT EXISTS backup_reminder_jobs (id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL);
    DELETE FROM backup_reminder_jobs;`);
  for (const job of jobs)
    await db.runAsync("INSERT INTO backup_reminder_jobs VALUES (?, ?)", [
      job.id,
      JSON.stringify(job),
    ]);
}

async function runJob(
  db: SQLiteDatabase,
  job: Job,
  language: BackupData["settings"]["language"],
) {
  if (job.action === "cancel") {
    await cancelReminder(job.id);
    return true;
  }
  const row = await db.getFirstAsync<
    Pick<DraftRecord, "status" | "step" | "createdAt" | "updatedAt"> & {
      payload: string;
    }
  >(
    "SELECT payload, status, step, created_at AS createdAt, updated_at AS updatedAt FROM split_records WHERE id = ?",
    [job.splitId],
  );
  if (!row || Date.parse(job.reminder.scheduledForIso) <= Date.now()) {
    await cancelReminder(job.id);
    return true;
  }
  const payload = parseObject(row.payload, "split");
  const values = payload.values as DraftRecord["values"];
  const state = normalizeReminderState(payload.reminderState);
  const participant = values.participants.find(
    ({ id }) => id === job.participantId,
  );
  const existing = job.participantId
    ? state.participantDebtReminders[job.participantId]
    : state.splitReminder;
  const settled = (payload.settlementState as DraftRecord["settlementState"] | undefined)?.settledParticipantIds ?? [];
  const invalidDebt = job.participantId && (!participant || settled.includes(job.participantId) || !getReminderDebtorIds(values).includes(job.participantId));
  if (invalidDebt || existing) {
    if (existing?.notificationId !== job.id) await cancelReminder(job.id);
    return true;
  }
  const permission = await getPermissionsAsync();
  if (!permission.granted && permission.status !== PermissionStatus.GRANTED)
    return false;
  const routeRecord: DraftRecord = {
    ...row,
    id: job.splitId,
    values,
    settlementState: payload.settlementState as DraftRecord["settlementState"],
  };
  // Reusing the identifier replaces a notification created by an interrupted attempt.
  const { notificationId } = await scheduleReminder({
    identifier: job.id,
    target: job.participantId ? "participantDebt" : "split",
    draftId: job.splitId,
    participantId: job.participantId,
    participantName: participant?.name,
    splitName: values.splitName,
    translation: { language },
    url: job.participantId
      ? `/split/${job.splitId}/results`
      : buildRecordRoute(routeRecord),
    scheduledForIso: job.reminder.scheduledForIso,
  });
  const scheduled = await getAllScheduledNotificationsAsync();
  if (!scheduled.some((notification) => notification.identifier === notificationId)) return false;
  const entry = { ...job.reminder, notificationId };
  if (job.participantId)
    state.participantDebtReminders[job.participantId] = entry;
  else state.splitReminder = entry;
  await db.runAsync("UPDATE split_records SET payload = ? WHERE id = ?", [
    JSON.stringify({ ...payload, reminderState: state }),
    job.splitId,
  ]);
  return true;
}

export async function reconcileBackupReminders(
  language: BackupData["settings"]["language"],
) {
  if (!(await withAppDatabaseRetry(readJobs)).length)
    return { pending: false, changed: false };
  return withNonRetryingDatabaseTransaction(async (db) => {
    let pending = false;
    let changed = false;
    for (const { id, payload } of await readJobs(db)) {
      const job = JSON.parse(payload) as Job;
      try {
        if (await runJob(db, job, language)) {
          changed ||= job.action === "schedule";
          await db.runAsync("DELETE FROM backup_reminder_jobs WHERE id = ?", [
            id,
          ]);
        } else pending = true;
      } catch {
        pending = true;
      }
    }
    return { pending, changed };
  });
}
