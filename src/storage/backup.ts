import type { SQLiteDatabase } from "expo-sqlite";

import type { BackupData } from "../features/split/backupFormat";
import { readGroups, readPeople, writeGroup, writePerson } from "./directory";
import { insertRestoredRecord, readRecords } from "./records";
import { readAppSettings, replacePortableSettings } from "./settings";

export async function readBackupSource(db: SQLiteDatabase) {
  const directory = await readPeople(db);
  const participantGroups = await readGroups(db);
  const records = await readRecords(db);
  const { pdfDownloadDirectoryUri: _localBookmark, ...settings } =
    await readAppSettings(db);
  return { ...directory, participantGroups, records, settings };
}

export async function replaceBackupData(db: SQLiteDatabase, data: BackupData) {
  await db.execAsync(`DELETE FROM split_records;
    DELETE FROM participant_groups;
    DELETE FROM people;`);
  for (const person of data.people) await writePerson(db, person);
  await db.runAsync(
    "UPDATE people SET is_owner = 1, profile_setup_completed = ? WHERE id = ?",
    [Number(data.profileSetupCompleted), data.ownerPersonId],
  );
  for (const group of data.participantGroups) await writeGroup(db, group);
  for (const { reminders: _portableReminders, ...record } of data.records)
    await insertRestoredRecord(db, record);
  await replacePortableSettings(db, data.settings);
}
