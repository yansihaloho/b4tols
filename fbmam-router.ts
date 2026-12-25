import { and, desc, eq, inArray, like, or, sql, asc } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { nanoid } from "nanoid";
import { z } from "zod";
import {
  accounts,
  jobs,
  auditLogs,
  userSettings,
  runnerDevices,
  mediaFolders,
} from "@db/schema";
import type { JobType } from "@db/schema";
import { createRouter, authedQuery } from "./middleware";
import { getDb } from "./queries/connection";
import { getOrCreateSettings, writeLog } from "./queries/settings";
import { ensureSchema } from "./queries/ensure-schema";
import { decryptField, encryptField } from "./lib/crypto-fields";
import { recoverExpiredLeases, runRetentionForUser } from "./queries/leases";
import { createPairingCode } from "./queries/devices";
import { isValidBase32, extractTotpSecret, cleanBase32, parseAccountLines, generateTotp } from "@contracts/fbmam";

const fbQuery = authedQuery.use(async ({ next }) => {
  await ensureSchema();
  return next();
});

const profileFieldsSchema = z
  .object({
    firstName: z.string().max(120).optional(),
    lastName: z.string().max(120).optional(),
    hometown: z.string().max(120).optional(),
    city: z.string().max(120).optional(),
    work: z.string().max(250).optional(),
    website: z.string().max(500).optional(),
  })
  .optional();

const accountInputSchema = z.object({
  uid: z.string().trim().min(1).max(128),
  password: z.string().min(1).max(500),
  twoFaSecret: z.string().max(600).default(""),
  email: z.string().max(320).default(""),
  proxy: z.string().max(512).default(""),
  browser: z.enum(["chrome", "edge"]).default("chrome"),
  groupName: z.string().trim().min(1).max(128).default("Default"),
  avatarFolder: z.string().max(1024).default(""),
  coverFolder: z.string().max(1024).default(""),
  preferredDeviceId: z.number().int().positive().nullable().optional(),
  bio: z.string().max(5000).optional().nullable(),
  profileFields: profileFieldsSchema.nullable(),
  notes: z.string().max(2000).optional().nullable(),
});

const jobTypeSchema = z.enum([
  "login",
  "open_browser",
  "upload_media",
  "edit_profile",
  "open_email_settings",
  "check_session",
  "close_browser",
  "check_proxy",
  "sync_folders",
]);

function maskAccount<T extends { password: string; twoFaSecret: string }>(a: T) {
  const plainSecret = cleanBase32(decryptField(a.twoFaSecret));
  const { password: _pw, twoFaSecret: _tf, ...rest } = a;
  return {
    ...rest,
    hasPassword: Boolean(decryptField(a.password)),
    hasTwoFa: Boolean(plainSecret),
    twoFaLast4: plainSecret ? plainSecret.slice(-4) : "",
    passwordMasked: "••••••••",
  };
}

function shuffleInPlace<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function pickUniqueFiles(files: string[], count: number): { picked: string[]; cycled: boolean } {
  const clean = [...new Set(files)];
  if (!clean.length) return { picked: [], cycled: false };
  const out: string[] = [];
  let cycled = false;
  while (out.length < count) {
    const round = shuffleInPlace([...clean]);
    out.push(...round);
    if (out.length > count || round.length < count - (out.length - round.length)) cycled = cycled || out.length > clean.length;
  }
  cycled = count > clean.length;
  return { picked: out.slice(0, count), cycled };
}

export const fbmamRouter = createRouter({
  overview: fbQuery.query(async ({ ctx }) => {
    const db = getDb();
    const userId = ctx.user.id;
    const settings = await getOrCreateSettings(userId);
    await runRetentionForUser(userId, settings.retentionDays);
    await recoverExpiredLeases();

    const statusRows = await db
      .select({ status: accounts.status, n: sql<number>`count(*)` })
      .from(accounts)
      .where(eq(accounts.userId, userId))
      .groupBy(accounts.status);
    const statusCounts: Record<string, number> = {};
    let totalAccounts = 0;
    for (const s of statusRows) {
      statusCounts[s.status] = Number(s.n);
      totalAccounts += Number(s.n);
    }

    const jobRows = await db
      .select({ status: jobs.status, n: sql<number>`count(*)` })
      .from(jobs)
      .where(and(eq(jobs.userId, userId), inArray(jobs.status, ["queued", "running", "waiting_manual"])))
      .groupBy(jobs.status);
    const jobCounts: Record<string, number> = {};
    for (const j of jobRows) jobCounts[j.status] = Number(j.n);

    const devices = await db.select().from(runnerDevices).where(eq(runnerDevices.userId, userId)).orderBy(desc(runnerDevices.lastSeenAt));
    const onlineDevices = devices.filter((d) => !d.revoked && d.lastSeenAt && Date.now() - new Date(d.lastSeenAt).getTime() < 75_000);
    const runnerOnline = onlineDevices.length > 0;
    const runnerActiveBrowsers = onlineDevices.reduce((sum, d) => sum + d.activeBrowsers, 0);

    const recentJobs = await db.select().from(jobs).where(eq(jobs.userId, userId)).orderBy(desc(jobs.createdAt), desc(jobs.id)).limit(8);
    const accIds = [...new Set(recentJobs.map((j) => j.accountId).filter((x): x is number => typeof x === "number"))];
    const accRows = accIds.length
      ? await db.select({ id: accounts.id, uid: accounts.uid, email: accounts.email }).from(accounts).where(inArray(accounts.id, accIds))
      : [];
    const accMap = new Map(accRows.map((a) => [a.id, a]));

    const logs = await db.select().from(auditLogs).where(eq(auditLogs.userId, userId)).orderBy(desc(auditLogs.createdAt), desc(auditLogs.id)).limit(10);

    return {
      totalAccounts,
      statusCounts,
      jobCounts,
      runnerOnline,
      onlineDeviceCount: onlineDevices.length,
      runnerLastSeenAt: onlineDevices[0]?.lastSeenAt ?? settings.runnerLastSeenAt,
      runnerMachine: onlineDevices.length === 1 ? onlineDevices[0].name : `${onlineDevices.length} komputer online`,
      runnerVersion: onlineDevices[0]?.version ?? "2.0.0",
      runnerActiveBrowsers,
      maxConcurrent: settings.maxConcurrent,
      recentJobs: recentJobs.map((j) => ({
        ...j,
        accountUid: j.accountId ? accMap.get(j.accountId)?.uid ?? "-" : "-",
        accountEmail: j.accountId ? accMap.get(j.accountId)?.email ?? "" : "",
      })),
      logs,
    };
  }),

  listAccounts: fbQuery
    .input(
      z
        .object({
          search: z.string().max(200).optional(),
          group: z.string().max(128).optional(),
          status: z.string().max(40).optional(),
          page: z.number().int().min(1).default(1),
          pageSize: z.number().int().min(10).max(200).default(50),
        })
        .optional(),
    )
    .query(async ({ ctx, input }) => {
      const db = getDb();
      const page = input?.page ?? 1;
      const pageSize = input?.pageSize ?? 50;
      const filters = [eq(accounts.userId, ctx.user.id)];
      if (input?.group) filters.push(eq(accounts.groupName, input.group));
      if (input?.status) filters.push(eq(accounts.status, input.status as (typeof accounts.$inferSelect)["status"]));
      if (input?.search?.trim()) {
        const q = `%${input.search.trim()}%`;
        filters.push(or(like(accounts.uid, q), like(accounts.email, q), like(accounts.proxy, q), like(accounts.notes, q))!);
      }
      const where = and(...filters);
      const countRows = await db.select({ n: sql<number>`count(*)` }).from(accounts).where(where);
      const total = Number(countRows[0]?.n ?? 0);
      const rows = await db
        .select()
        .from(accounts)
        .where(where)
        .orderBy(desc(accounts.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize);

      const groups = await db.selectDistinct({ groupName: accounts.groupName }).from(accounts).where(eq(accounts.userId, ctx.user.id));
      return {
        rows: rows.map(maskAccount),
        total,
        page,
        pageSize,
        groups: groups.map((g) => g.groupName).sort(),
      };
    }),

  resolveAccountIds: fbQuery
    .input(z.object({ search: z.string().max(200).optional(), group: z.string().max(128).optional(), status: z.string().max(40).optional() }))
    .query(async ({ ctx, input }) => {
      const db = getDb();
      const filters = [eq(accounts.userId, ctx.user.id)];
      if (input.group) filters.push(eq(accounts.groupName, input.group));
      if (input.status) filters.push(eq(accounts.status, input.status as (typeof accounts.$inferSelect)["status"]));
      if (input.search?.trim()) {
        const q = `%${input.search.trim()}%`;
        filters.push(or(like(accounts.uid, q), like(accounts.email, q), like(accounts.proxy, q), like(accounts.notes, q))!);
      }
      const rows = await db.select({ id: accounts.id }).from(accounts).where(and(...filters)).orderBy(desc(accounts.id)).limit(10000);
      return { ids: rows.map((r) => r.id) };
    }),

  totpBatch: fbQuery.input(z.object({ ids: z.array(z.number().int().positive()).max(200) })).query(async ({ ctx, input }) => {
    if (!input.ids.length) return { codes: {}, serverTimeMs: Date.now() };
    const db = getDb();
    const rows = await db
      .select({ id: accounts.id, twoFaSecret: accounts.twoFaSecret })
      .from(accounts)
      .where(and(eq(accounts.userId, ctx.user.id), inArray(accounts.id, input.ids)));
    const now = Date.now();
    const codes: Record<number, { code: string; remainingSec: number; valid: boolean }> = {};
    for (const r of rows) {
      const secret = decryptField(r.twoFaSecret);
      if (!secret) continue;
      const t = generateTotp(secret, now);
      codes[r.id] = { code: t.code, remainingSec: t.remainingSec, valid: t.valid };
    }
    return { codes, serverTimeMs: now };
  }),

  getAccountCredentials: fbQuery
    .input(z.object({ id: z.number().int().positive(), field: z.enum(["both", "password", "twoFaSecret"]).default("both") }))
    .query(async ({ ctx, input }) => {
      const db = getDb();
      const rows = await db.select().from(accounts).where(and(eq(accounts.id, input.id), eq(accounts.userId, ctx.user.id))).limit(1);
      const acc = rows[0];
      if (!acc) throw new TRPCError({ code: "NOT_FOUND", message: "Akun tidak ditemukan." });
      await writeLog(ctx.user.id, `Melihat ${input.field === "twoFaSecret" ? "kunci 2FA" : "kredensial"} akun UID ${acc.uid}`, "info", acc.id);
      return {
        password: input.field === "twoFaSecret" ? "" : decryptField(acc.password),
        twoFaSecret: input.field === "password" ? "" : cleanBase32(decryptField(acc.twoFaSecret)),
      };
    }),

  createAccount: fbQuery.input(accountInputSchema).mutation(async ({ ctx, input }) => {
    const db = getDb();
    const secret = extractTotpSecret(input.twoFaSecret);
    if (secret && !isValidBase32(secret)) throw new TRPCError({ code: "BAD_REQUEST", message: "Kunci 2FA tidak valid — gunakan secret key Base32 (bukan kode 6 digit)." });
    try {
      const [{ id }] = await db
        .insert(accounts)
        .values({
          ...input,
          password: encryptField(input.password),
          twoFaSecret: secret ? encryptField(secret) : "",
          profileFields: input.profileFields ?? null,
          userId: ctx.user.id,
        })
        .$returningId();
      await writeLog(ctx.user.id, `Menambahkan akun UID ${input.uid} (kredensial terenkripsi)`, "info", id);
      return { id };
    } catch (err: unknown) {
      if (JSON.stringify(err).includes("Duplicate entry")) throw new TRPCError({ code: "CONFLICT", message: `UID ${input.uid} sudah ada di daftar.` });
      throw err;
    }
  }),

  updateAccount: fbQuery
    .input(accountInputSchema.partial().extend({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const db = getDb();
      const { id, password, twoFaSecret, profileFields, ...rest } = input;
      const clean: Record<string, unknown> = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
      if (password !== undefined && password !== "") clean.password = encryptField(password);
      if (twoFaSecret !== undefined) {
        const secret = extractTotpSecret(twoFaSecret);
        if (secret && !isValidBase32(secret)) throw new TRPCError({ code: "BAD_REQUEST", message: "Kunci 2FA tidak valid (gunakan Base32 secret key)." });
        clean.twoFaSecret = secret ? encryptField(secret) : "";
      }
      if (profileFields !== undefined) clean.profileFields = profileFields ?? null;
      if (Object.keys(clean).length) {
        await db.update(accounts).set(clean).where(and(eq(accounts.id, id), eq(accounts.userId, ctx.user.id)));
      }
      await writeLog(ctx.user.id, `Memperbarui data akun #${id}`, "info", id);
      return { ok: true };
    }),

  importAccounts: fbQuery
    .input(
      z.object({
        text: z.string().min(1).max(8_000_000),
        groupName: z.string().max(128).default("Default"),
        browser: z.enum(["chrome", "edge"]).default("chrome"),
        mode: z.enum(["skip", "update"]).default("update"),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const parsed = parseAccountLines(input.text);
      const db = getDb();
      let imported = 0, updated = 0, skipped = 0;

      for (const row of parsed.rows) {
        const existing = await db
          .select({ id: accounts.id })
          .from(accounts)
          .where(and(eq(accounts.userId, ctx.user.id), eq(accounts.uid, row.uid)))
          .limit(1);
        if (existing[0]) {
          if (input.mode === "skip") { skipped++; continue; }
          await db
            .update(accounts)
            .set({
              password: encryptField(row.password),
              twoFaSecret: row.twoFaSecret ? encryptField(row.twoFaSecret) : "",
              email: row.email,
              ...(row.proxy ? { proxy: row.proxy } : {}),
              ...(row.avatarFolder ? { avatarFolder: row.avatarFolder } : {}),
              ...(row.coverFolder ? { coverFolder: row.coverFolder } : {}),
            })
            .where(eq(accounts.id, existing[0].id));
          updated++;
        } else {
          await db.insert(accounts).values({
            ...row,
            password: encryptField(row.password),
            twoFaSecret: row.twoFaSecret ? encryptField(row.twoFaSecret) : "",
            browser: input.browser,
            groupName: input.groupName.trim() || "Default",
            userId: ctx.user.id,
          });
          imported++;
        }
      }
      await writeLog(ctx.user.id, `Impor akun: ${imported} baru, ${updated} diperbarui, ${skipped} dilewati, ${parsed.errors.length} baris bermasalah.`, parsed.errors.length ? "warn" : "success");
      return { imported, updated, skipped, errors: parsed.errors };
    }),

  deleteAccounts: fbQuery.input(z.object({ ids: z.array(z.number().int().positive()).min(1).max(5000) })).mutation(async ({ ctx, input }) => {
    const db = getDb();
    for (let i = 0; i < input.ids.length; i += 500) {
      await db.delete(accounts).where(and(eq(accounts.userId, ctx.user.id), inArray(accounts.id, input.ids.slice(i, i + 500))));
    }
    await writeLog(ctx.user.id, `Menghapus ${input.ids.length} akun dari daftar`, "warn");
    return { ok: true };
  }),

  bulkAssign: fbQuery
    .input(
      z.object({
        ids: z.array(z.number().int().positive()).min(1).max(10000),
        avatarFolder: z.string().max(1024).optional(),
        coverFolder: z.string().max(1024).optional(),
        groupName: z.string().max(128).optional(),
        proxy: z.string().max(512).optional(),
        bio: z.string().max(5000).optional(),
        preferredDeviceId: z.number().int().positive().nullable().optional(),
        profileFields: profileFieldsSchema.nullable().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = getDb();
      const clean: Record<string, unknown> = {};
      for (const k of ["avatarFolder", "coverFolder", "groupName", "proxy", "bio", "preferredDeviceId", "profileFields"] as const) {
        if (input[k] !== undefined) clean[k] = input[k];
      }
      if (clean.groupName === "") delete clean.groupName;
      if (Object.keys(clean).length) {
        for (let i = 0; i < input.ids.length; i += 1000) {
          await db.update(accounts).set(clean).where(and(eq(accounts.userId, ctx.user.id), inArray(accounts.id, input.ids.slice(i, i + 1000))));
        }
      }
      await writeLog(ctx.user.id, `Memperbarui info/folder/PC untuk ${input.ids.length} akun`, "info");
      return { ok: true };
    }),

  previewMediaAssignments: fbQuery
    .input(
      z.object({
        accountIds: z.array(z.number().int().positive()).min(1).max(2000),
        targetDeviceId: z.number().int().positive().nullable().optional(),
        avatarPresetId: z.number().int().positive().nullable().optional(),
        coverPresetId: z.number().int().positive().nullable().optional(),
        avatarFolder: z.string().max(1024).optional(),
        coverFolder: z.string().max(1024).optional(),
        uploadAvatar: z.boolean().default(true),
        uploadCover: z.boolean().default(true),
        mode: z.enum(["unique", "random"]).default("unique"),
      }),
    )
    .query(async ({ ctx, input }) => {
      const db = getDb();
      const rows = await db
        .select({ id: accounts.id, uid: accounts.uid, avatarFolder: accounts.avatarFolder, coverFolder: accounts.coverFolder })
        .from(accounts)
        .where(and(eq(accounts.userId, ctx.user.id), inArray(accounts.id, input.accountIds)));
      rows.sort((a, b) => input.accountIds.indexOf(a.id) - input.accountIds.indexOf(b.id));

      const presetFolders = await db.select().from(mediaFolders).where(eq(mediaFolders.userId, ctx.user.id));
      const findPreset = (id?: number | null) => {
        if (!id) return null;
        return presetFolders.find((f) => f.id === id) ?? null;
      };

      const avPreset = findPreset(input.avatarPresetId);
      const cvPreset = findPreset(input.coverPresetId);
      const avatarFolderResolved = avPreset ? avPreset.folderPath : (input.avatarFolder ?? "");
      const coverFolderResolved = cvPreset ? cvPreset.folderPath : (input.coverFolder ?? "");

      const kindHintMatch = (kind: string, want: "avatar" | "cover") => kind === want || kind === "both";

      const avatarPoolRow =
        avPreset ??
        presetFolders.find(
          (f) =>
            kindHintMatch(f.kind, "avatar") &&
            (!input.targetDeviceId || f.deviceId === input.targetDeviceId) &&
            f.folderPath === avatarFolderResolved &&
            (avatarFolderResolved !== ""),
        );
      const coverPoolRow =
        cvPreset ??
        presetFolders.find(
          (f) =>
            kindHintMatch(f.kind, "cover") &&
            (!input.targetDeviceId || f.deviceId === input.targetDeviceId) &&
            f.folderPath === coverFolderResolved &&
            (coverFolderResolved !== ""),
        );

      const warnings: string[] = [];
      const avatarPool = avatarPoolRow?.imageFiles?.length ? [...avatarPoolRow.imageFiles] : [];
      const coverPool = coverPoolRow?.imageFiles?.length ? [...coverPoolRow.imageFiles] : [];
      const count = rows.length;

      let avAssigned: string[] = [];
      let cvAssigned: string[] = [];

      if (input.mode === "unique") {
        if (avatarPool.length) {
          const r = pickUniqueFiles(avatarPool, count);
          avAssigned = r.picked;
          if (r.cycled) warnings.push(`Folder foto profil hanya berisi ${avatarPool.length} gambar untuk ${count} akun — foto mulai berulang setelah semua foto terpakai.`);
        }
        if (coverPool.length) {
          const r = pickUniqueFiles(coverPool, count);
          cvAssigned = r.picked;
          if (r.cycled) warnings.push(`Folder sampul hanya berisi ${coverPool.length} gambar untuk ${count} akun — sampul mulai berulang.`);
        }
        if (input.uploadAvatar && avatarFolderResolved && !avatarPool.length) {
          warnings.push("Daftar nama file folder foto belum tersedia di server — runner akan memilih unik dari PC target saat berjalan (pastikan Perpustakaan Folder sudah disinkronkan untuk melihat pratinjau nama file).");
        }
        if (input.uploadCover && coverFolderResolved && !coverPool.length) {
          warnings.push("Daftar nama file folder sampul belum tersedia di server — runner akan memilih unik dari PC target saat berjalan.");
        }
      }

      const assignments: Record<number, { avatarFile?: string; coverFile?: string }> = {};
      const previewRows = rows.map((a, idx) => {
        const avatarFile = input.uploadAvatar ? avAssigned[idx] : undefined;
        const coverFile = input.uploadCover ? cvAssigned[idx] : undefined;
        assignments[a.id] = { avatarFile, coverFile };
        return {
          accountId: a.id,
          uid: a.uid,
          avatarFile: avatarFile ?? (input.uploadAvatar ? "(runner pilih unik di PC)" : "—"),
          coverFile: coverFile ?? (input.uploadCover ? "(runner pilih unik di PC)" : "—"),
        };
      });

      return {
        assignments,
        previewRows,
        warnings,
        resolved: {
          avatarFolder: avatarFolderResolved,
          coverFolder: coverFolderResolved,
          avatarPoolSize: avatarPool.length,
          coverPoolSize: coverPool.length,
        },
      };
    }),

  enqueueJobs: fbQuery
    .input(
      z.object({
        accountIds: z.array(z.number().int().positive()).min(1).max(5000),
        type: jobTypeSchema,
        targetDeviceId: z.number().int().positive().nullable().optional(),
        options: z
          .object({
            uploadAvatar: z.boolean().optional(),
            uploadCover: z.boolean().optional(),
            avatarFolder: z.string().max(1024).optional(),
            coverFolder: z.string().max(1024).optional(),
            avatarPresetId: z.number().int().positive().optional(),
            coverPresetId: z.number().int().positive().optional(),
            autoClickSave: z.boolean().optional(),
            preflightProxy: z.boolean().optional(),
            bio: z.string().max(5000).optional(),
            profileFields: profileFieldsSchema.nullable().optional(),
            closeAfter: z.boolean().optional(),
            loginWith: z.string().max(200).optional(),
            targetEmail: z.string().max(320).optional(),
            assignments: z.record(z.string(), z.object({ avatarFile: z.string().optional(), coverFile: z.string().optional() })).optional(),
          })
          .optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = getDb();
      const targetDeviceId = input.targetDeviceId ?? null;
      if (targetDeviceId) {
        const d = await db.select({ id: runnerDevices.id }).from(runnerDevices).where(and(eq(runnerDevices.id, targetDeviceId), eq(runnerDevices.userId, ctx.user.id), eq(runnerDevices.revoked, false))).limit(1);
        if (!d[0]) throw new TRPCError({ code: "BAD_REQUEST", message: "PC tujuan tidak valid atau sudah dicabut aksesnya." });
      }

      let avFolder = input.options?.avatarFolder ?? "";
      let cvFolder = input.options?.coverFolder ?? "";
      if (input.options?.avatarPresetId || input.options?.coverPresetId) {
        const ids = [input.options?.avatarPresetId, input.options?.coverPresetId].filter((x): x is number => Boolean(x));
        const presets = await db.select().from(mediaFolders).where(and(eq(mediaFolders.userId, ctx.user.id), inArray(mediaFolders.id, ids)));
        const avP = presets.find((p) => p.id === input.options?.avatarPresetId);
        const cvP = presets.find((p) => p.id === input.options?.coverPresetId);
        if (avP) avFolder = avP.folderPath;
        if (cvP) cvFolder = cvP.folderPath;
      }

      const targetAccounts = await db
        .select()
        .from(accounts)
        .where(and(eq(accounts.userId, ctx.user.id), inArray(accounts.id, input.accountIds.slice(0, 5000))));
      if (!targetAccounts.length) throw new TRPCError({ code: "BAD_REQUEST", message: "Tidak ada akun valid yang dipilih." });

      if (input.type === "upload_media") {
        const bad = targetAccounts.filter((a) => {
          const av = avFolder || a.avatarFolder;
          const cv = cvFolder || a.coverFolder;
          const wantAv = input.options?.uploadAvatar ?? Boolean(av);
          const wantCv = input.options?.uploadCover ?? Boolean(cv);
          return !(wantAv && av) && !(wantCv && cv);
        });
        if (bad.length) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `${bad.length} akun belum punya folder foto/sampul (contoh UID ${bad[0].uid}). Pilih preset folder atau isi path folder terlebih dahulu.`,
          });
        }
      }

      const batchId = nanoid(16);
      const values = targetAccounts.map((a) => {
        const ass = input.options?.assignments?.[String(a.id)];
        const av = avFolder || a.avatarFolder;
        const cv = cvFolder || a.coverFolder;
        return {
          userId: ctx.user.id,
          accountId: a.id,
          targetDeviceId,
          batchId,
          type: input.type as JobType,
          payload: {
            ...input.options,
            assignments: undefined,
            avatarFolder: av,
            coverFolder: cv,
            assignedAvatarFile: ass?.avatarFile,
            assignedCoverFile: ass?.coverFile,
            uploadAvatar: input.options?.uploadAvatar ?? Boolean(av),
            uploadCover: input.options?.uploadCover ?? Boolean(cv),
            preflightProxy: input.options?.preflightProxy ?? true,
            bio: input.options?.bio ?? a.bio ?? undefined,
            profileFields: input.options?.profileFields ?? a.profileFields ?? undefined,
          },
          progress: targetDeviceId ? "Menunggu PC target mengambil tugas…" : "Menunggu PC online mana pun mengambil tugas…",
        };
      });

      for (let i = 0; i < values.length; i += 500) {
        await db.insert(jobs).values(values.slice(i, i + 500));
      }
      await writeLog(ctx.user.id, `Membuat ${values.length} tugas baru (${input.type})${targetDeviceId ? ` khusus PC #${targetDeviceId}` : ""}`, "info");
      return { count: values.length, batchId };
    }),

  enqueueFolderSync: fbQuery
    .input(z.object({ deviceIds: z.array(z.number().int().positive()).max(50).optional() }).optional())
    .mutation(async ({ ctx, input }) => {
      const db = getDb();
      let deviceIds = input?.deviceIds;
      if (!deviceIds || !deviceIds.length) {
        const devs = await db.select({ id: runnerDevices.id }).from(runnerDevices).where(and(eq(runnerDevices.userId, ctx.user.id), eq(runnerDevices.revoked, false)));
        deviceIds = devs.map((d) => d.id);
      }
      if (!deviceIds.length) throw new TRPCError({ code: "BAD_REQUEST", message: "Belum ada komputer yang dipasangkan." });
      await db.insert(jobs).values(
        deviceIds.map((id) => ({
          userId: ctx.user.id,
          targetDeviceId: id,
          type: "sync_folders" as JobType,
          progress: "Menunggu aplikasi Runner di PC target menyegarkan daftar folder…",
        })),
      );
      return { count: deviceIds.length };
    }),

  listJobs: fbQuery
    .input(z.object({ status: z.string().optional(), limit: z.number().int().min(1).max(500).default(120) }).optional())
    .query(async ({ ctx, input }) => {
      const db = getDb();
      const where = input?.status && input.status !== "all"
        ? and(eq(jobs.userId, ctx.user.id), eq(jobs.status, input.status as (typeof jobs.$inferSelect)["status"]))
        : eq(jobs.userId, ctx.user.id);
      const rows = await db.select().from(jobs).where(where).orderBy(desc(jobs.createdAt), desc(jobs.id)).limit(input?.limit ?? 120);
      const accIds = [...new Set(rows.map((j) => j.accountId).filter((x): x is number => typeof x === "number"))];
      const accs = accIds.length
        ? await db.select({ id: accounts.id, uid: accounts.uid, email: accounts.email }).from(accounts).where(inArray(accounts.id, accIds))
        : [];
      const map = new Map(accs.map((a) => [a.id, a]));
      return rows.map((j) => ({
        ...j,
        accountUid: j.accountId ? map.get(j.accountId)?.uid ?? "(akun dihapus)" : "—",
        accountEmail: j.accountId ? map.get(j.accountId)?.email ?? "" : "",
      }));
    }),

  cancelJob: fbQuery.input(z.object({ id: z.number().int().positive() })).mutation(async ({ ctx, input }) => {
    const db = getDb();
    await db
      .update(jobs)
      .set({ status: "cancelled", finishedAt: new Date(), progress: "Dibatalkan oleh pengguna — menunggu konfirmasi runner" })
      .where(and(eq(jobs.id, input.id), eq(jobs.userId, ctx.user.id), inArray(jobs.status, ["queued", "running", "waiting_manual"])));
    return { ok: true };
  }),

  resumeManualJob: fbQuery.input(z.object({ id: z.number().int().positive() })).mutation(async ({ ctx, input }) => {
    const db = getDb();
    const rows = await db.select().from(jobs).where(and(eq(jobs.id, input.id), eq(jobs.userId, ctx.user.id))).limit(1);
    const j = rows[0];
    if (!j || j.status !== "waiting_manual") {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Tugas ini tidak sedang menunggu aksi manual." });
    }
    await db
      .update(jobs)
      .set({
        status: "running",
        resumeCount: j.resumeCount + 1,
        leaseExpiresAt: new Date(Date.now() + 3 * 60 * 1000),
        progress: "Instruksi lanjut diterima — runner sedang memverifikasi & melanjutkan langkah berikutnya…",
      })
      .where(eq(jobs.id, j.id));
    await writeLog(ctx.user.id, `Instruksi lanjut dikirim untuk job #${j.id}`, "info", j.accountId, j.id);
    return { ok: true };
  }),

  retryJob: fbQuery.input(z.object({ id: z.number().int().positive() })).mutation(async ({ ctx, input }) => {
    const db = getDb();
    await db
      .update(jobs)
      .set({ status: "queued", claimedBy: null, claimedAt: null, leaseExpiresAt: null, startedAt: null, finishedAt: null, result: null, progress: "Dijadwalkan ulang", attemptCount: 0 })
      .where(and(eq(jobs.id, input.id), eq(jobs.userId, ctx.user.id), inArray(jobs.status, ["failed", "cancelled", "completed"])));
    return { ok: true };
  }),

  clearFinishedJobs: fbQuery.mutation(async ({ ctx }) => {
    const db = getDb();
    await db.delete(jobs).where(and(eq(jobs.userId, ctx.user.id), inArray(jobs.status, ["completed", "failed", "cancelled"])));
    return { ok: true };
  }),

  // ----- Multi-PC devices, pairing & folder library -----
  listDevices: fbQuery.query(async ({ ctx }) => {
    const db = getDb();
    const devs = await db.select().from(runnerDevices).where(eq(runnerDevices.userId, ctx.user.id)).orderBy(asc(runnerDevices.revoked), desc(runnerDevices.lastSeenAt));
    return devs.map((d) => ({
      ...d,
      online: !d.revoked && Boolean(d.lastSeenAt && Date.now() - new Date(d.lastSeenAt).getTime() < 75_000),
      deviceTokenHash: undefined,
    }));
  }),

  createPairingCode: fbQuery.input(z.object({ label: z.string().max(128).optional() }).optional()).mutation(async ({ ctx, input }) => {
    return createPairingCode(ctx.user.id, input?.label ?? "");
  }),

  revokeDevice: fbQuery.input(z.object({ id: z.number().int().positive() })).mutation(async ({ ctx, input }) => {
    const db = getDb();
    await db.update(runnerDevices).set({ revoked: true, lastSeenAt: null }).where(and(eq(runnerDevices.id, input.id), eq(runnerDevices.userId, ctx.user.id)));
    await writeLog(ctx.user.id, `Akses perangkat #${input.id} dicabut`, "warn");
    return { ok: true };
  }),

  updateDevice: fbQuery
    .input(z.object({ id: z.number().int().positive(), name: z.string().min(1).max(128).optional(), maxConcurrent: z.number().int().min(1).max(10).optional() }))
    .mutation(async ({ ctx, input }) => {
      const db = getDb();
      await db
        .update(runnerDevices)
        .set({
          ...(input.name ? { name: input.name } : {}),
          ...(input.maxConcurrent ? { maxConcurrent: input.maxConcurrent } : {}),
        })
        .where(and(eq(runnerDevices.id, input.id), eq(runnerDevices.userId, ctx.user.id)));
      return { ok: true };
    }),

  listMediaFolders: fbQuery.input(z.object({ deviceId: z.number().int().positive().optional() }).optional()).query(async ({ ctx, input }) => {
    const db = getDb();
    const filters = [eq(mediaFolders.userId, ctx.user.id)];
    if (input?.deviceId) filters.push(eq(mediaFolders.deviceId, input.deviceId));
    const rows = await db.select().from(mediaFolders).where(and(...filters)).orderBy(asc(mediaFolders.kind), asc(mediaFolders.label));
    return rows.map((r) => ({ ...r, imageFiles: undefined, fileCount: Array.isArray(r.imageFiles) ? r.imageFiles.length : r.imageCount }));
  }),

  getSettings: fbQuery.query(async ({ ctx }) => {
    return getOrCreateSettings(ctx.user.id);
  }),

  updateSettings: fbQuery
    .input(
      z.object({
        maxConcurrent: z.number().int().min(1).max(10).optional(),
        humanDelayMinSec: z.number().int().min(1).max(120).optional(),
        humanDelayMaxSec: z.number().int().min(1).max(300).optional(),
        manualTimeoutMin: z.number().int().min(3).max(120).optional(),
        retentionDays: z.number().int().min(1).max(365).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await getOrCreateSettings(ctx.user.id);
      const db = getDb();
      const clean = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
      if (Object.keys(clean).length) await db.update(userSettings).set(clean).where(eq(userSettings.userId, ctx.user.id));
      return getOrCreateSettings(ctx.user.id);
    }),

  listLogs: fbQuery.input(z.object({ limit: z.number().int().min(1).max(500).default(200) }).optional()).query(async ({ ctx, input }) => {
    const db = getDb();
    return db.select().from(auditLogs).where(eq(auditLogs.userId, ctx.user.id)).orderBy(desc(auditLogs.createdAt), desc(auditLogs.id)).limit(input?.limit ?? 200);
  }),
});
