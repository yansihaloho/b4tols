import {
  mysqlTable,
  mysqlEnum,
  boolean,
  serial,
  bigint,
  int,
  varchar,
  text,
  timestamp,
  json,
  uniqueIndex,
  index,
} from "drizzle-orm/mysql-core";

export const users = mysqlTable("users", {
  id: serial("id").primaryKey(),
  unionId: varchar("unionId", { length: 255 }).notNull().unique(),
  name: varchar("name", { length: 255 }),
  email: varchar("email", { length: 320 }),
  avatar: text("avatar"),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt")
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
  lastSignInAt: timestamp("lastSignInAt").defaultNow().notNull(),
});

export const accounts = mysqlTable(
  "accounts",
  {
    id: serial("id").primaryKey(),
    userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
    uid: varchar("uid", { length: 128 }).notNull(),
    password: text("password").notNull(),
    twoFaSecret: varchar("twoFaSecret", { length: 512 }).notNull().default(""),
    email: varchar("email", { length: 320 }).notNull().default(""),
    proxy: varchar("proxy", { length: 512 }).notNull().default(""),
    browser: mysqlEnum("browser", ["chrome", "edge"]).notNull().default("chrome"),
    groupName: varchar("groupName", { length: 128 }).notNull().default("Default"),
    avatarFolder: varchar("avatarFolder", { length: 1024 }).notNull().default(""),
    coverFolder: varchar("coverFolder", { length: 1024 }).notNull().default(""),
    preferredDeviceId: bigint("preferredDeviceId", { mode: "number", unsigned: true }),
    bio: text("bio"),
    profileFields: json("profileFields").$type<{
      firstName?: string;
      lastName?: string;
      hometown?: string;
      city?: string;
      work?: string;
      website?: string;
    }>(),
    notes: text("notes"),
    status: mysqlEnum("status", [
      "idle",
      "launching",
      "logging_in",
      "need_2fa",
      "need_captcha",
      "need_checkpoint",
      "active",
      "error",
    ])
      .notNull()
      .default("idle"),
    browserOpen: boolean("browserOpen").notNull().default(false),
    sessionVerifiedAt: timestamp("sessionVerifiedAt"),
    statusMessage: text("statusMessage"),
    lastLoginAt: timestamp("lastLoginAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("accounts_user_uid_unique").on(t.userId, t.uid),
    index("accounts_user_idx").on(t.userId),
  ],
);

export const jobs = mysqlTable(
  "jobs",
  {
    id: serial("id").primaryKey(),
    userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
    accountId: bigint("accountId", { mode: "number", unsigned: true }),
    targetDeviceId: bigint("targetDeviceId", { mode: "number", unsigned: true }),
    batchId: varchar("batchId", { length: 64 }).notNull().default(""),
    type: mysqlEnum("type", [
      "login",
      "open_browser",
      "upload_media",
      "edit_profile",
      "open_email_settings",
      "check_session",
      "close_browser",
      "check_proxy",
      "sync_folders",
    ]).notNull(),
    status: mysqlEnum("status", [
      "queued",
      "running",
      "waiting_manual",
      "completed",
      "failed",
      "cancelled",
    ])
      .notNull()
      .default("queued"),
    payload: json("payload").$type<{
      uploadAvatar?: boolean;
      uploadCover?: boolean;
      avatarFolder?: string;
      coverFolder?: string;
      avatarPresetId?: number;
      coverPresetId?: number;
      autoClickSave?: boolean;
      preflightProxy?: boolean;
      bio?: string;
      profileFields?: {
        firstName?: string;
        lastName?: string;
        hometown?: string;
        city?: string;
        work?: string;
        website?: string;
      };
      closeAfter?: boolean;
      loginWith?: string;
      targetEmail?: string;
      assignedAvatarFile?: string;
      assignedCoverFile?: string;
    }>(),
    progress: varchar("progress", { length: 512 }),
    result: text("result"),
    claimedBy: varchar("claimedBy", { length: 128 }),
    claimedAt: timestamp("claimedAt"),
    leaseExpiresAt: timestamp("leaseExpiresAt"),
    lastHeartbeatAt: timestamp("lastHeartbeatAt"),
    resumeCount: int("resumeCount").notNull().default(0),
    attemptCount: int("attemptCount").notNull().default(0),
    startedAt: timestamp("startedAt"),
    finishedAt: timestamp("finishedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("jobs_user_status_idx").on(t.userId, t.status),
    index("jobs_claimed_idx").on(t.claimedBy, t.status),
    index("jobs_target_device_idx").on(t.targetDeviceId, t.status),
    index("jobs_lease_idx").on(t.status, t.leaseExpiresAt),
  ],
);

export const runnerDevices = mysqlTable(
  "runnerDevices",
  {
    id: serial("id").primaryKey(),
    userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
    deviceKey: varchar("deviceKey", { length: 64 }).notNull(),
    deviceTokenHash: varchar("deviceTokenHash", { length: 128 }).notNull(),
    name: varchar("name", { length: 255 }).notNull().default("Komputer Windows"),
    machineName: varchar("machineName", { length: 255 }).notNull().default(""),
    version: varchar("version", { length: 32 }).notNull().default("2.0.0"),
    lastSeenAt: timestamp("lastSeenAt"),
    lastIp: varchar("lastIp", { length: 64 }).notNull().default(""),
    activeBrowsers: int("activeBrowsers").notNull().default(0),
    maxConcurrent: int("maxConcurrent").notNull().default(2),
    revoked: boolean("revoked").notNull().default(false),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("runnerDevices_tokenHash_unique").on(t.deviceTokenHash),
    uniqueIndex("runnerDevices_user_deviceKey_unique").on(t.userId, t.deviceKey),
    index("runnerDevices_user_idx").on(t.userId),
  ],
);

export const pairingCodes = mysqlTable(
  "pairingCodes",
  {
    id: serial("id").primaryKey(),
    userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
    codeHash: varchar("codeHash", { length: 128 }).notNull(),
    codePrefix: varchar("codePrefix", { length: 12 }).notNull(),
    label: varchar("label", { length: 128 }).notNull().default(""),
    expiresAt: timestamp("expiresAt").notNull(),
    usedAt: timestamp("usedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("pairingCodes_codeHash_unique").on(t.codeHash)],
);

export const mediaFolders = mysqlTable(
  "mediaFolders",
  {
    id: serial("id").primaryKey(),
    userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
    deviceId: bigint("deviceId", { mode: "number", unsigned: true }).notNull(),
    label: varchar("label", { length: 128 }).notNull(),
    kind: mysqlEnum("kind", ["avatar", "cover", "both"]).notNull().default("avatar"),
    folderPath: varchar("folderPath", { length: 1024 }).notNull(),
    pathHash: varchar("pathHash", { length: 64 }).notNull(),
    imageCount: int("imageCount").notNull().default(0),
    imageFiles: json("imageFiles").$type<string[]>(),
    lastSyncedAt: timestamp("lastSyncedAt").defaultNow().notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("mediaFolders_device_path_unique").on(t.deviceId, t.kind, t.pathHash),
    index("mediaFolders_user_device_idx").on(t.userId, t.deviceId),
  ],
);

export const userSettings = mysqlTable("userSettings", {
  userId: bigint("userId", { mode: "number", unsigned: true }).primaryKey(),
  runnerKey: varchar("runnerKey", { length: 80 }).notNull().unique(),
  maxConcurrent: int("maxConcurrent").notNull().default(2),
  humanDelayMinSec: int("humanDelayMinSec").notNull().default(3),
  humanDelayMaxSec: int("humanDelayMaxSec").notNull().default(8),
  manualTimeoutMin: int("manualTimeoutMin").notNull().default(15),
  retentionDays: int("retentionDays").notNull().default(30),
  runnerLastSeenAt: timestamp("runnerLastSeenAt"),
  runnerMachine: varchar("runnerMachine", { length: 255 }),
  runnerVersion: varchar("runnerVersion", { length: 32 }),
  runnerActiveBrowsers: int("runnerActiveBrowsers").notNull().default(0),
  updatedAt: timestamp("updatedAt")
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

export const auditLogs = mysqlTable(
  "auditLogs",
  {
    id: serial("id").primaryKey(),
    userId: bigint("userId", { mode: "number", unsigned: true }).notNull(),
    accountId: bigint("accountId", { mode: "number", unsigned: true }),
    jobId: bigint("jobId", { mode: "number", unsigned: true }),
    level: mysqlEnum("level", ["info", "warn", "error", "success"])
      .notNull()
      .default("info"),
    message: text("message").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (t) => [index("audit_user_created_idx").on(t.userId, t.createdAt)],
);

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type Account = typeof accounts.$inferSelect;
export type InsertAccount = typeof accounts.$inferInsert;
export type Job = typeof jobs.$inferSelect;
export type JobType = Job["type"];
export type JobStatus = Job["status"];
export type AccountStatus = Account["status"];
export type UserSettings = typeof userSettings.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
export type RunnerDevice = typeof runnerDevices.$inferSelect;
export type MediaFolder = typeof mediaFolders.$inferSelect;
