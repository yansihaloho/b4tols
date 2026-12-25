import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { userSettings, auditLogs } from "@db/schema";
import type { UserSettings } from "@db/schema";
import { getDb } from "./connection";
import { ensureSchema } from "./ensure-schema";

export async function getOrCreateSettings(userId: number): Promise<UserSettings> {
  await ensureSchema();
  const db = getDb();
  const existing = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);
  if (existing[0]) return existing[0];

  const key = `fbmam_${nanoid(36)}`;
  await db
    .insert(userSettings)
    .values({ userId, runnerKey: key })
    .onDuplicateKeyUpdate({ set: { userId } });
  const rows = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);
  return rows[0];
}

export async function writeLog(
  userId: number,
  message: string,
  level: "info" | "warn" | "error" | "success" = "info",
  accountId?: number | null,
  jobId?: number | null,
) {
  const db = getDb();
  await db.insert(auditLogs).values({
    userId,
    message: message.slice(0, 2000),
    level,
    accountId: accountId ?? null,
    jobId: jobId ?? null,
  });
}
