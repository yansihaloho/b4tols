import { Hono } from "hono";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { accounts, jobs, runnerDevices, mediaFolders as mediaFolderTable } from "@db/schema";
import { getDb } from "../queries/connection";
import { writeLog, getOrCreateSettings } from "../queries/settings";
import { authenticateDevice, redeemPairingCode } from "../queries/devices";
import { recoverExpiredLeases } from "../queries/leases";
import { decryptField } from "../lib/crypto-fields";
import { sha256Hex } from "../lib/crypto-fields";
import { ensureSchema } from "../queries/ensure-schema";
import { cleanBase32 } from "@contracts/fbmam";

export const runnerRoutes = new Hono();

const LEASE_MS = 3 * 60 * 1000;

function clientIp(c: { req: { header: (n: string) => string | undefined } }) {
  return (c.req.header("x-forwarded-for") || "").split(",")[0].trim().slice(0, 64);
}

async function deviceLimits(userId: number, deviceMax: number) {
  const s = await getOrCreateSettings(userId);
  return {
    maxConcurrent: Math.max(1, Math.min(10, deviceMax || s.maxConcurrent)),
    humanDelayMinSec: s.humanDelayMinSec,
    humanDelayMaxSec: s.humanDelayMaxSec,
    manualTimeoutMin: s.manualTimeoutMin,
  };
}

runnerRoutes.post("/pair", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    code?: string;
    deviceKey?: string;
    machineName?: string;
    name?: string;
    version?: string;
  };
  const result = await redeemPairingCode({
    code: String(body.code ?? ""),
    deviceKey: String(body.deviceKey ?? ""),
    machineName: String(body.machineName || "Windows"),
    name: body.name ? String(body.name) : undefined,
    version: body.version ? String(body.version) : "2.0.0",
    ip: clientIp(c),
  });
  if (!result.ok) return c.json({ error: result.error }, result.status as 400);
  const lim = await deviceLimits(result.userId, 2);
  await writeLog(result.userId, `Komputer baru dipasangkan: ${result.deviceName}`, "success");
  return c.json({
    ok: true,
    deviceId: result.deviceId,
    deviceToken: result.deviceToken,
    deviceName: result.deviceName,
    ...lim,
  });
});

runnerRoutes.post("/heartbeat", async (c) => {
  const device = await authenticateDevice(c.req.raw.headers);
  if (!device) return c.json({ error: "Device token tidak valid atau dicabut — pairing ulang komputer ini" }, 401);
  const body = (await c.req.json().catch(() => ({}))) as {
    machineName?: string;
    version?: string;
    activeBrowsers?: number;
  };
  const db = getDb();
  await db
    .update(runnerDevices)
    .set({
      lastSeenAt: new Date(),
      machineName: String(body.machineName || device.machineName).slice(0, 250),
      version: String(body.version || device.version).slice(0, 30),
      activeBrowsers: Math.max(0, Math.min(100, Number(body.activeBrowsers ?? 0))),
      lastIp: clientIp(c),
    })
    .where(eq(runnerDevices.id, device.id));
  const lim = await deviceLimits(device.userId, device.maxConcurrent);
  return c.json({
    ok: true,
    ...lim,
    serverTime: new Date().toISOString(),
    serverTimeMs: Date.now(),
  });
});

runnerRoutes.post("/poll", async (c) => {
  const device = await authenticateDevice(c.req.raw.headers);
  if (!device) return c.json({ error: "Device token tidak valid atau dicabut" }, 401);

  const body = (await c.req.json().catch(() => ({}))) as { availableSlots?: number };
  await recoverExpiredLeases();
  const db = getDb();
  await db.update(runnerDevices).set({ lastSeenAt: new Date() }).where(eq(runnerDevices.id, device.id));

  const claimedKey = String(device.id);
  const ownedActive = await db
    .select({ id: jobs.id, status: jobs.status, resumeCount: jobs.resumeCount })
    .from(jobs)
    .where(
      and(
        eq(jobs.userId, device.userId),
        eq(jobs.claimedBy, claimedKey),
        inArray(jobs.status, ["running", "waiting_manual", "cancelled", "completed"]),
      ),
    )
    .limit(200);

  const cancelledJobIds = ownedActive.filter((r) => r.status === "cancelled").map((r) => r.id);
  const stoppedJobIds = ownedActive
    .filter((r) => r.status === "completed")
    .map((r) => r.id);
  const resumeMap: Record<number, number> = {};
  for (const r of ownedActive) {
    if (r.status === "running" || r.status === "waiting_manual") resumeMap[r.id] = r.resumeCount;
  }

  // Occupied slots exclude waiting_manual so manual CAPTCHA never starves the batch queue
  const occupiedCount = ownedActive.filter((r) => r.status === "running").length;
  const lim = await deviceLimits(device.userId, device.maxConcurrent);
  const freeByDevice = Math.max(0, lim.maxConcurrent - occupiedCount);
  const runnerAvail = Math.max(0, Math.min(10, Number(body.availableSlots ?? freeByDevice)));
  let slots = Math.min(freeByDevice, runnerAvail);

  // Per-account single active lock: accounts already having running/waiting_manual jobs cannot start another
  const busyRows = await db
    .select({ accountId: jobs.accountId })
    .from(jobs)
    .where(
      and(
        eq(jobs.userId, device.userId),
        inArray(jobs.status, ["running", "waiting_manual"]),
        sql`${jobs.accountId} IS NOT NULL`,
      ),
    );
  const busyAccounts = new Set<number>(busyRows.map((r) => r.accountId as number));

  const candidates = slots > 0
    ? await db
        .select()
        .from(jobs)
        .where(
          and(
            eq(jobs.userId, device.userId),
            eq(jobs.status, "queued"),
            or(isNull(jobs.targetDeviceId), eq(jobs.targetDeviceId, device.id)),
          ),
        )
        .orderBy(asc(jobs.createdAt), asc(jobs.id))
        .limit(80)
    : [];

  const claimedIds: number[] = [];
  if (slots > 0 && candidates.length) {
    const accIds = [...new Set(candidates.map((j) => j.accountId).filter((x): x is number => typeof x === "number"))];
    const accRows = accIds.length
      ? await db.select().from(accounts).where(and(eq(accounts.userId, device.userId), inArray(accounts.id, accIds)))
      : [];
    const accPrefMap = new Map(accRows.map((a) => [a.id, a.preferredDeviceId]));

    for (const cand of candidates) {
      if (slots <= 0) break;
      if (cand.accountId) {
        const pref = accPrefMap.get(cand.accountId);
        if (!cand.targetDeviceId && pref && pref !== device.id) continue;
        if (cand.type !== "close_browser" && busyAccounts.has(cand.accountId)) continue;
      }
      const leaseUntil = new Date(Date.now() + LEASE_MS);
      const res = await db
        .update(jobs)
        .set({
          status: "running",
          claimedBy: claimedKey,
          claimedAt: new Date(),
          startedAt: new Date(),
          lastHeartbeatAt: new Date(),
          leaseExpiresAt: leaseUntil,
          attemptCount: cand.attemptCount + 1,
        })
        .where(and(eq(jobs.id, cand.id), eq(jobs.status, "queued")));
      const affected = Array.isArray(res) ? (res[0] as { affectedRows?: number })?.affectedRows : 0;
      if (affected) {
        claimedIds.push(cand.id);
        slots--;
        if (cand.accountId && cand.type !== "close_browser") busyAccounts.add(cand.accountId);
      }
    }
  }

  const outJobs: unknown[] = [];
  if (claimedIds.length) {
    const claimedRows = await db.select().from(jobs).where(inArray(jobs.id, claimedIds));
    const accountIds = claimedRows.map((j) => j.accountId).filter((x): x is number => typeof x === "number");
    const accRows = accountIds.length
      ? await db
          .select()
          .from(accounts)
          .where(and(eq(accounts.userId, device.userId), inArray(accounts.id, accountIds)))
      : [];
    const accMap = new Map(accRows.map((a) => [a.id, a]));
    claimedRows.sort((a, b) => a.id - b.id);

    for (const j of claimedRows) {
      const acc = j.accountId ? accMap.get(j.accountId) : undefined;
      outJobs.push({
        id: j.id,
        type: j.type,
        batchId: j.batchId,
        resumeCount: j.resumeCount,
        payload: j.payload ?? {},
        humanDelayMinSec: lim.humanDelayMinSec,
        humanDelayMaxSec: lim.humanDelayMaxSec,
        manualTimeoutMin: lim.manualTimeoutMin,
        account: acc
          ? {
              id: acc.id,
              uid: acc.uid,
              password: decryptField(acc.password),
              twoFaSecret: cleanBase32(decryptField(acc.twoFaSecret)),
              email: acc.email,
              proxy: acc.proxy,
              browser: acc.browser,
              avatarFolder: acc.avatarFolder,
              coverFolder: acc.coverFolder,
              bio: acc.bio ?? "",
              profileFields: acc.profileFields ?? {},
              loginWith: acc.email || acc.uid,
            }
          : null,
      });
    }
  }

  return c.json({
    ok: true,
    cancelledJobIds,
    stoppedJobIds,
    resumeMap,
    jobs: outJobs,
    ...lim,
    serverTimeMs: Date.now(),
  });
});

runnerRoutes.post("/leases", async (c) => {
  const device = await authenticateDevice(c.req.raw.headers);
  if (!device) return c.json({ error: "Device token tidak valid" }, 401);
  const body = (await c.req.json().catch(() => ({}))) as { jobIds?: number[]; activeBrowsers?: number };
  const ids = (body.jobIds ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 200);
  const db = getDb();
  await db.update(runnerDevices).set({ lastSeenAt: new Date(), activeBrowsers: Math.max(0, Number(body.activeBrowsers ?? 0)) }).where(eq(runnerDevices.id, device.id));

  if (ids.length) {
    await db
      .update(jobs)
      .set({ lastHeartbeatAt: new Date(), leaseExpiresAt: new Date(Date.now() + LEASE_MS) })
      .where(and(eq(jobs.userId, device.userId), eq(jobs.claimedBy, String(device.id)), inArray(jobs.id, ids)));
  }
  const owned = await db
    .select({ id: jobs.id, status: jobs.status, resumeCount: jobs.resumeCount })
    .from(jobs)
    .where(and(eq(jobs.userId, device.userId), eq(jobs.claimedBy, String(device.id)), inArray(jobs.status, ["running", "waiting_manual", "cancelled", "completed"])))
    .limit(300);

  const cancelledJobIds = owned.filter((o) => o.status === "cancelled").map((o) => o.id);
  const stoppedJobIds = owned.filter((o) => o.status === "completed").map((o) => o.id);
  const resumeMap: Record<number, number> = {};
  for (const o of owned) resumeMap[o.id] = o.resumeCount;
  return c.json({ ok: true, cancelledJobIds, stoppedJobIds, resumeMap, serverTimeMs: Date.now() });
});

runnerRoutes.post("/jobs/:id/status", async (c) => {
  const device = await authenticateDevice(c.req.raw.headers);
  if (!device) return c.json({ error: "Device token tidak valid" }, 401);

  const jobId = Number(c.req.param("id"));
  if (!Number.isFinite(jobId)) return c.json({ error: "ID job tidak valid" }, 400);

  const body = (await c.req.json().catch(() => ({}))) as {
    status?: string;
    progress?: string;
    result?: string;
    accountStatus?: string;
    accountStatusMessage?: string;
    browserOpen?: boolean;
    sessionVerified?: boolean;
    logMessage?: string;
    logLevel?: "info" | "warn" | "error" | "success";
  };

  const allowed = ["running", "waiting_manual", "completed", "failed", "cancelled"] as const;
  type Val = (typeof allowed)[number];
  const db = getDb();
  const found = await db.select().from(jobs).where(and(eq(jobs.id, jobId), eq(jobs.userId, device.userId))).limit(1);
  const job = found[0];
  if (!job) return c.json({ error: "Job tidak ditemukan" }, 404);

  if (job.status === "cancelled") return c.json({ ok: false, cancelled: true });
  const status = allowed.includes(body.status as Val) ? (body.status as Val) : "running";
  if ((job.status === "completed" || job.status === "failed") && !["completed", "failed"].includes(status)) {
    return c.json({ ok: true, skip: true, resumeCount: job.resumeCount });
  }
  if (job.claimedBy && job.claimedBy !== String(device.id) && status !== "failed") {
    return c.json({ error: "Job ini sedang dipegang perangkat lain" }, 409);
  }

  const isTerminal = status === "completed" || status === "failed" || status === "cancelled";
  await db
    .update(jobs)
    .set({
      status,
      claimedBy: claimedByOr(device.id, job.claimedBy, isTerminal),
      leaseExpiresAt: isTerminal ? null : new Date(Date.now() + LEASE_MS),
      lastHeartbeatAt: new Date(),
      progress: body.progress ? String(body.progress).slice(0, 500) : job.progress,
      result: body.result !== undefined ? String(body.result).slice(0, 4000) : job.result,
      finishedAt: isTerminal ? new Date() : null,
    })
    .where(eq(jobs.id, jobId));

  if (job.accountId) {
    const validAccStatuses = ["idle", "launching", "logging_in", "need_2fa", "need_captcha", "need_checkpoint", "active", "error"];
    const accStatus = validAccStatuses.includes(body.accountStatus ?? "") ? body.accountStatus : null;
    await db
      .update(accounts)
      .set({
        ...(accStatus ? { status: accStatus as (typeof accounts.$inferSelect)["status"] } : {}),
        ...(accStatus === "active" && body.sessionVerified !== false
          ? { lastLoginAt: new Date(), sessionVerifiedAt: new Date() }
          : {}),
        ...(typeof body.browserOpen === "boolean" ? { browserOpen: body.browserOpen } : {}),
        ...(body.accountStatusMessage !== undefined
          ? { statusMessage: String(body.accountStatusMessage).slice(0, 1000) }
          : body.progress
            ? { statusMessage: String(body.progress).slice(0, 1000) }
            : {}),
      })
      .where(and(eq(accounts.id, job.accountId), eq(accounts.userId, device.userId)));
  }

  if (body.logMessage) {
    await writeLog(device.userId, body.logMessage, body.logLevel ?? "info", job.accountId, jobId);
  }

  const fresh = await db.select({ resumeCount: jobs.resumeCount }).from(jobs).where(eq(jobs.id, jobId)).limit(1);
  return c.json({ ok: true, resumeCount: fresh[0]?.resumeCount ?? job.resumeCount });
});

runnerRoutes.post("/folders/sync", async (c) => {
  const device = await authenticateDevice(c.req.raw.headers);
  if (!device) return c.json({ error: "Device token tidak valid" }, 401);
  await ensureSchema();
  const body = (await c.req.json().catch(() => ({}))) as {
    folders?: { label?: string; kind?: string; folderPath?: string; imageCount?: number; imageFiles?: string[] }[];
  };
  const folders = (body.folders ?? []).slice(0, 200);
  const db = getDb();
  await db.delete(mediaFolderTable).where(eq(mediaFolderTable.deviceId, device.id));
  let count = 0;
  for (const f of folders) {
    const folderPath = String(f.folderPath ?? "").trim();
    if (!folderPath) continue;
    const kind = ["avatar", "cover", "both"].includes(String(f.kind)) ? (String(f.kind) as "avatar" | "cover" | "both") : "avatar";
    const files = Array.isArray(f.imageFiles)
      ? f.imageFiles.map(String).filter((s) => s.length < 300 && !s.includes("\\") && !s.includes("/")).slice(0, 15000)
      : [];
    await db.insert(mediaFolderTable).values({
      userId: device.userId,
      deviceId: device.id,
      label: String(f.label || folderPath).slice(0, 128),
      kind,
      folderPath: folderPath.slice(0, 1000),
      pathHash: sha256Hex(folderPath.trim().replace(/\\/g, "/").toLowerCase()),
      imageCount: Math.max(0, Number(f.imageCount ?? files.length)),
      imageFiles: files,
      lastSyncedAt: new Date(),
    });
    count++;
  }
  return c.json({ ok: true, count });
});


function claimedByOr(deviceId: number, current: string | null, isTerminal: boolean) {
  if (isTerminal) return current ?? String(deviceId);
  return String(deviceId);
}
