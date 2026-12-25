import { sql, type SQL } from "drizzle-orm";
import { getDb } from "./connection";
import { encryptField, isEncryptedField } from "../lib/crypto-fields";

let ready: Promise<void> | null = null;

function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) {
    if (Array.isArray(res[0])) return res[0] as Record<string, unknown>[];
    return res as Record<string, unknown>[];
  }
  return [];
}

async function runQuery(q: SQL): Promise<Record<string, unknown>[]> {
  const res = await getDb().execute(q);
  return rowsOf(res);
}

async function columnExists(table: string, col: string): Promise<boolean> {
  const rows = await runQuery(sql`SELECT COLUMN_NAME AS name, COLUMN_TYPE AS ctype
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table} AND COLUMN_NAME = ${col}`);
  return rows.length > 0;
}

async function getColumnType(table: string, col: string): Promise<string> {
  const rows = await runQuery(sql`SELECT COLUMN_TYPE AS ctype
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table} AND COLUMN_NAME = ${col}`);
  return String(rows[0]?.ctype ?? "");
}

async function ensureColumn(table: string, col: string, def: string) {
  if (!(await columnExists(table, col))) {
    await getDb().execute(sql.raw(`ALTER TABLE \`${table}\` ADD COLUMN \`${col}\` ${def}`));
  }
}

async function ensureColumnType(table: string, col: string, requiredToken: string, def: string) {
  const current = await getColumnType(table, col);
  if (!current || !current.toLowerCase().includes(requiredToken.toLowerCase())) {
    await getDb().execute(sql.raw(`ALTER TABLE \`${table}\` MODIFY COLUMN \`${col}\` ${def}`));
  }
}

async function ensureIndex(table: string, name: string, unique: boolean, cols: string[]) {
  const rows = await runQuery(sql`SELECT INDEX_NAME AS name
    FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table} AND INDEX_NAME = ${name}`);
  if (!rows.length) {
    const colList = cols.map((c) => `\`${c}\``).join(", ");
    await getDb().execute(
      sql.raw(`CREATE ${unique ? "UNIQUE " : ""}INDEX \`${name}\` ON \`${table}\` (${colList})`),
    );
  }
}

const TABLE_DDLS: string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
    unionId varchar(255) NOT NULL,
    name varchar(255) NULL,
    email varchar(320) NULL,
    avatar text NULL,
    role enum('user','admin') NOT NULL DEFAULT 'user',
    createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updatedAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    lastSignInAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS accounts (
    id bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
    userId bigint unsigned NOT NULL,
    uid varchar(128) NOT NULL,
    password text NOT NULL,
    twoFaSecret varchar(512) NOT NULL DEFAULT '',
    email varchar(320) NOT NULL DEFAULT '',
    proxy varchar(512) NOT NULL DEFAULT '',
    browser enum('chrome','edge') NOT NULL DEFAULT 'chrome',
    groupName varchar(128) NOT NULL DEFAULT 'Default',
    avatarFolder varchar(1024) NOT NULL DEFAULT '',
    coverFolder varchar(1024) NOT NULL DEFAULT '',
    preferredDeviceId bigint unsigned NULL,
    bio text NULL,
    profileFields json NULL,
    notes text NULL,
    status enum('idle','launching','logging_in','need_2fa','need_captcha','need_checkpoint','active','error') NOT NULL DEFAULT 'idle',
    browserOpen tinyint(1) NOT NULL DEFAULT 0,
    sessionVerifiedAt timestamp NULL DEFAULT NULL,
    statusMessage text NULL,
    lastLoginAt timestamp NULL DEFAULT NULL,
    createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updatedAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS jobs (
    id bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
    userId bigint unsigned NOT NULL,
    accountId bigint unsigned NULL,
    targetDeviceId bigint unsigned NULL,
    batchId varchar(64) NOT NULL DEFAULT '',
    type enum('login','open_browser','upload_media','edit_profile','open_email_settings','check_session','close_browser','check_proxy','sync_folders') NOT NULL,
    status enum('queued','running','waiting_manual','completed','failed','cancelled') NOT NULL DEFAULT 'queued',
    payload json NULL,
    progress varchar(512) NULL,
    result text NULL,
    claimedBy varchar(128) NULL,
    claimedAt timestamp NULL DEFAULT NULL,
    leaseExpiresAt timestamp NULL DEFAULT NULL,
    lastHeartbeatAt timestamp NULL DEFAULT NULL,
    resumeCount int NOT NULL DEFAULT 0,
    attemptCount int NOT NULL DEFAULT 0,
    startedAt timestamp NULL DEFAULT NULL,
    finishedAt timestamp NULL DEFAULT NULL,
    createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updatedAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS userSettings (
    userId bigint unsigned NOT NULL PRIMARY KEY,
    runnerKey varchar(80) NOT NULL,
    maxConcurrent int NOT NULL DEFAULT 2,
    humanDelayMinSec int NOT NULL DEFAULT 3,
    humanDelayMaxSec int NOT NULL DEFAULT 8,
    manualTimeoutMin int NOT NULL DEFAULT 15,
    retentionDays int NOT NULL DEFAULT 30,
    runnerLastSeenAt timestamp NULL DEFAULT NULL,
    runnerMachine varchar(255) NULL DEFAULT NULL,
    runnerVersion varchar(32) NULL DEFAULT NULL,
    runnerActiveBrowsers int NOT NULL DEFAULT 0,
    updatedAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS runnerDevices (
    id bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
    userId bigint unsigned NOT NULL,
    deviceKey varchar(64) NOT NULL,
    deviceTokenHash varchar(128) NOT NULL,
    name varchar(255) NOT NULL DEFAULT 'Komputer Windows',
    machineName varchar(255) NOT NULL DEFAULT '',
    version varchar(32) NOT NULL DEFAULT '2.0.0',
    lastSeenAt timestamp NULL DEFAULT NULL,
    lastIp varchar(64) NOT NULL DEFAULT '',
    activeBrowsers int NOT NULL DEFAULT 0,
    maxConcurrent int NOT NULL DEFAULT 2,
    revoked tinyint(1) NOT NULL DEFAULT 0,
    createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updatedAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS pairingCodes (
    id bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
    userId bigint unsigned NOT NULL,
    codeHash varchar(128) NOT NULL,
    codePrefix varchar(12) NOT NULL,
    label varchar(128) NOT NULL DEFAULT '',
    expiresAt timestamp NOT NULL,
    usedAt timestamp NULL DEFAULT NULL,
    createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS mediaFolders (
    id bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
    userId bigint unsigned NOT NULL,
    deviceId bigint unsigned NOT NULL,
    label varchar(128) NOT NULL,
    kind enum('avatar','cover','both') NOT NULL DEFAULT 'avatar',
    folderPath varchar(1024) NOT NULL,
    pathHash varchar(64) NOT NULL,
    imageCount int NOT NULL DEFAULT 0,
    imageFiles json NULL,
    lastSyncedAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS auditLogs (
    id bigint unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY,
    userId bigint unsigned NOT NULL,
    accountId bigint unsigned NULL,
    jobId bigint unsigned NULL,
    level enum('info','warn','error','success') NOT NULL DEFAULT 'info',
    message text NOT NULL,
    createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

async function applyAll() {
  const db = getDb();
  for (const ddl of TABLE_DDLS) {
    await db.execute(sql.raw(ddl));
  }

  // Column additions for databases that existed in v1
  await ensureColumn("accounts", "twoFaSecret", "varchar(512) NOT NULL DEFAULT ''");
  await ensureColumnType("accounts", "twoFaSecret", "512", "varchar(512) NOT NULL DEFAULT ''");
  await ensureColumn("accounts", "avatarFolder", "varchar(1024) NOT NULL DEFAULT ''");
  await ensureColumnType("accounts", "avatarFolder", "1024", "varchar(1024) NOT NULL DEFAULT ''");
  await ensureColumn("accounts", "coverFolder", "varchar(1024) NOT NULL DEFAULT ''");
  await ensureColumnType("accounts", "coverFolder", "1024", "varchar(1024) NOT NULL DEFAULT ''");
  await ensureColumnType(
    "accounts",
    "status",
    "need_checkpoint",
    "enum('idle','launching','logging_in','need_2fa','need_captcha','need_checkpoint','active','error') NOT NULL DEFAULT 'idle'",
  );
  await ensureColumn("accounts", "browserOpen", "boolean NOT NULL DEFAULT false");
  await ensureColumn("accounts", "sessionVerifiedAt", "timestamp NULL DEFAULT NULL");
  await ensureColumn("accounts", "preferredDeviceId", "bigint unsigned NULL");

  await ensureColumnType(
    "jobs",
    "type",
    "check_proxy",
    "enum('login','open_browser','upload_media','edit_profile','open_email_settings','check_session','close_browser','check_proxy','sync_folders') NOT NULL",
  );
  await ensureColumn("jobs", "targetDeviceId", "bigint unsigned NULL");
  await ensureColumn("jobs", "batchId", "varchar(64) NOT NULL DEFAULT ''");
  await ensureColumn("jobs", "leaseExpiresAt", "timestamp NULL DEFAULT NULL");
  await ensureColumn("jobs", "lastHeartbeatAt", "timestamp NULL DEFAULT NULL");
  await ensureColumn("jobs", "resumeCount", "int NOT NULL DEFAULT 0");
  await ensureColumn("jobs", "attemptCount", "int NOT NULL DEFAULT 0");

  await ensureColumn("userSettings", "manualTimeoutMin", "int NOT NULL DEFAULT 15");
  await ensureColumn("userSettings", "retentionDays", "int NOT NULL DEFAULT 30");

  // Index verification (only creates when genuinely absent; errors propagate)
  const idxDefs: [string, string, boolean, string[]][] = [
    ["users", "users_unionId_unique", true, ["unionId"]],
    ["accounts", "accounts_user_uid_unique", true, ["userId", "uid"]],
    ["accounts", "accounts_user_idx", false, ["userId"]],
    ["jobs", "jobs_user_status_idx", false, ["userId", "status"]],
    ["jobs", "jobs_claimed_idx", false, ["claimedBy", "status"]],
    ["jobs", "jobs_target_device_idx", false, ["targetDeviceId", "status"]],
    ["jobs", "jobs_lease_idx", false, ["status", "leaseExpiresAt"]],
    ["userSettings", "userSettings_runnerKey_unique", true, ["runnerKey"]],
    ["runnerDevices", "runnerDevices_tokenHash_unique", true, ["deviceTokenHash"]],
    ["runnerDevices", "runnerDevices_user_deviceKey_unique", true, ["userId", "deviceKey"]],
    ["runnerDevices", "runnerDevices_user_idx", false, ["userId"]],
    ["pairingCodes", "pairingCodes_codeHash_unique", true, ["codeHash"]],
    ["mediaFolders", "mediaFolders_device_path_unique", true, ["deviceId", "kind", "pathHash"]],
    ["mediaFolders", "mediaFolders_user_device_idx", false, ["userId", "deviceId"]],
    ["auditLogs", "audit_user_created_idx", false, ["userId", "createdAt"]],
  ];
  for (const [t, n, u, c] of idxDefs) {
    await ensureIndex(t, n, u, c);
  }

  // Post-migration assertion: fail loudly if anything critical is missing
  const requiredCols: Record<string, string[]> = {
    accounts: ["password", "twoFaSecret", "browserOpen", "preferredDeviceId"],
    jobs: ["targetDeviceId", "leaseExpiresAt", "resumeCount", "attemptCount"],
    runnerDevices: ["deviceTokenHash", "revoked"],
    pairingCodes: ["codeHash", "expiresAt", "usedAt"],
    mediaFolders: ["pathHash", "imageFiles"],
  };
  for (const [table, cols] of Object.entries(requiredCols)) {
    for (const col of cols) {
      if (!(await columnExists(table, col))) {
        throw new Error(`Migrasi skema gagal: kolom ${table}.${col} tidak ditemukan setelah migrasi.`);
      }
    }
  }

  // Re-encrypt legacy plaintext credentials at rest
  for (;;) {
    const legacy = await runQuery(sql`SELECT id, password, twoFaSecret FROM accounts
      WHERE (password NOT LIKE 'enc:v2:%') OR (twoFaSecret <> '' AND twoFaSecret NOT LIKE 'enc:v2:%')
      LIMIT 500`);
    if (!legacy.length) break;
    for (const row of legacy) {
      const id = Number(row.id);
      const pw = String(row.password ?? "");
      const twofa = String(row.twoFaSecret ?? "");
      const encPw = isEncryptedField(pw) ? pw : encryptField(pw);
      const encTwoFa = !twofa || isEncryptedField(twofa) ? twofa : encryptField(twofa);
      await db.execute(sql`UPDATE accounts SET password = ${encPw}, twoFaSecret = ${encTwoFa} WHERE id = ${id}`);
    }
  }
}

export function ensureSchema(): Promise<void> {
  if (!ready) {
    ready = applyAll().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}
