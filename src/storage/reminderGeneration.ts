import type { SQLiteDatabase } from "expo-sqlite";
import { createId } from "../domain";
import { withAppDatabaseRetry } from "./database";

// Keep this marker local to the live database. Restoring an archive must
// invalidate already delivered notifications, even across a process restart.
export async function resetReminderGeneration(db: SQLiteDatabase) {
  await db.execAsync("CREATE TABLE IF NOT EXISTS reminder_generation (id TEXT NOT NULL); DELETE FROM reminder_generation;");
  await db.runAsync("INSERT INTO reminder_generation (id) VALUES (?)", [createId()]);
}

export function readReminderGeneration() {
  return withAppDatabaseRetry(async (db) => {
    const table = await db.getFirstAsync(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'reminder_generation'",
    );
    if (!table) return null;
    const row = await db.getFirstAsync<{ id: string }>("SELECT id FROM reminder_generation");
    if (!row?.id) throw new Error("Missing reminder generation");
    return row.id;
  });
}
