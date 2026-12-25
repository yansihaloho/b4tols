import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { jobs } from "@db/schema";
import { getDb } from "./connection";
import { writeLog } from "./settings";

let lastLeaseSweep = 0;
const lastRetentionRun = new Map<number, number>();

export async function recoverExpiredLeases() {
  const now = Date.now();
  if (now - lastLeaseSweep < 15_000) return;
  lastLeaseSweep = now;

  const db = getDb();
  const staleCutoff = new Date(now - 150_000); // 2.5 min grace without lease refresh
  const stale = await db
    .select()
    .from(jobs)
    .where(
      and(
        inArray(jobs.status, ["running", "waiting_manual"]),
        sql`${jobs.leaseExpiresAt} IS NOT NULL`,
        lt(jobs.leaseExpiresAt, staleCutoff),
      ),
    )
    .limit(100);

  for (const j of stale) {
    if (j.attemptCount < 3) {
      await db
        .update(jobs)
        .set({
          status: "queued",
          claimedBy: null,
          leaseExpiresAt: null,
          progress: `Runner terputus — dikembalikan ke antrean (percobaan ke-${j.attemptCount + 1})`,
        })
        .where(and(eq(jobs.id, j.id), eq(jobs.status, j.status)));
      await writeLog(j.userId, `Job #${j.id} dikembalikan ke antrean karena lease runner habis`, "warn", j.accountId, j.id);
    } else {
      await db
        .update(jobs)
        .set({
          status: "failed",
          finishedAt: new Date(),
          progress: "Runner terputus berulang kali (3x lease habis) — tugas dihentikan",
        })
        .where(and(eq(jobs.id, j.id), eq(jobs.status, j.status)));
      await writeLog(j.userId, `Job #${j.id} gagal karena runner tidak merespons setelah 3 kali percobaan`, "error", j.accountId, j.id);
    }
  }
}

export async function runRetentionForUser(userId: number, retentionDays: number) {
  const now = Date.now();
  const last = lastRetentionRun.get(userId) ?? 0;
  if (now - last < 3600_000) return; // max once per hour per user
  lastRetentionRun.set(userId, now);
  const days = Math.max(1, Math.min(365, retentionDays || 30));
  const cutoff = new Date(now - days * 86_400_000);
  const db = getDb();
  await db.execute(
    sql`DELETE FROM auditLogs WHERE userId = ${userId} AND createdAt < ${cutoff}`,
  );
  await db.execute(
    sql`DELETE FROM jobs WHERE userId = ${userId} AND status IN ('completed','failed','cancelled') AND finishedAt < ${cutoff}`,
  );
}

