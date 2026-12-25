import { and, eq, sql } from "drizzle-orm";
import crypto from "node:crypto";
import { nanoid } from "nanoid";
import { runnerDevices, pairingCodes, type RunnerDevice } from "@db/schema";
import { getDb } from "./connection";
import { sha256Hex } from "../lib/crypto-fields";
import { ensureSchema } from "./ensure-schema";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export async function createPairingCode(userId: number, label = "") {
  await ensureSchema();
  const db = getDb();
  const bytes = crypto.randomBytes(10);
  let code = "";
  for (let i = 0; i < 10; i++) code += ALPHABET[bytes[i] % ALPHABET.length];
  const formatted = `${code.slice(0, 5)}-${code.slice(5)}`;
  await db.insert(pairingCodes).values({
    userId,
    codeHash: sha256Hex(code),
    codePrefix: formatted,
    label: label.slice(0, 128),
    expiresAt: new Date(Date.now() + 10 * 60 * 1000),
  });
  // Clean expired codes older than 1 day
  await db.execute(sql`DELETE FROM pairingCodes WHERE expiresAt < NOW() - INTERVAL 1 DAY`);
  return { code: formatted, expiresAt: new Date(Date.now() + 10 * 60 * 1000) };
}

export async function redeemPairingCode(opts: {
  code: string;
  deviceKey: string;
  machineName: string;
  name?: string;
  version?: string;
  ip?: string;
}) {
  await ensureSchema();
  const normalized = opts.code.replace(/[\s-]/g, "").toUpperCase();
  if (!normalized || normalized.length < 8) {
    return { ok: false as const, status: 400, error: "Format kode pairing tidak valid." };
  }
  const db = getDb();
  const codeHash = sha256Hex(normalized);
  const found = await db.select().from(pairingCodes).where(eq(pairingCodes.codeHash, codeHash)).limit(1);
  const row = found[0];
  if (!row) return { ok: false as const, status: 404, error: "Kode pairing tidak ditemukan. Buat kode baru di dashboard." };
  if (row.usedAt) return { ok: false as const, status: 410, error: "Kode pairing sudah pernah dipakai. Buat kode baru di dashboard." };
  if (new Date(row.expiresAt).getTime() < Date.now()) {
    return { ok: false as const, status: 410, error: "Kode pairing sudah kedaluwarsa (berlaku 10 menit). Buat kode baru." };
  }

  // Atomic single-use claim
  const claimRes = await db.execute(
    sql`UPDATE pairingCodes SET usedAt = NOW() WHERE id = ${row.id} AND usedAt IS NULL`,
  );
  const affected = Array.isArray(claimRes) ? (claimRes[0] as { affectedRows?: number })?.affectedRows : undefined;
  if (!affected) return { ok: false as const, status: 409, error: "Kode pairing baru saja dipakai. Buat kode baru." };

  const token = `dt_${nanoid(48)}`;
  const tokenHash = sha256Hex(token);
  const dKey = (opts.deviceKey || nanoid(16)).slice(0, 64);

  const existing = await db
    .select()
    .from(runnerDevices)
    .where(and(eq(runnerDevices.userId, row.userId), eq(runnerDevices.deviceKey, dKey)))
    .limit(1);

  let deviceId: number;
  let deviceName = (opts.name || opts.machineName || "Komputer Windows").slice(0, 255);

  if (existing[0]) {
    deviceId = existing[0].id;
    if (opts.name) deviceName = deviceName;
    else deviceName = existing[0].name;
    await db
      .update(runnerDevices)
      .set({
        deviceTokenHash: tokenHash,
        revoked: false,
        machineName: opts.machineName.slice(0, 255),
        name: deviceName,
        version: (opts.version || "2.0.0").slice(0, 32),
        lastSeenAt: new Date(),
        lastIp: (opts.ip || "").slice(0, 64),
      })
      .where(eq(runnerDevices.id, deviceId));
  } else {
    const [{ id }] = await db
      .insert(runnerDevices)
      .values({
        userId: row.userId,
        deviceKey: dKey,
        deviceTokenHash: tokenHash,
        name: deviceName,
        machineName: opts.machineName.slice(0, 255),
        version: (opts.version || "2.0.0").slice(0, 32),
        lastSeenAt: new Date(),
        lastIp: (opts.ip || "").slice(0, 64),
      })
      .$returningId();
    deviceId = id;
  }

  return {
    ok: true as const,
    deviceId,
    deviceToken: token,
    deviceName,
    userId: row.userId,
  };
}

export async function authenticateDevice(headers: Headers): Promise<RunnerDevice | null> {
  await ensureSchema();
  const deviceIdHeader = headers.get("x-device-id");
  const token = headers.get("x-device-token");
  if (!deviceIdHeader || !token) return null;
  const deviceId = Number(deviceIdHeader);
  if (!Number.isInteger(deviceId) || deviceId <= 0) return null;
  const db = getDb();
  const rows = await db
    .select()
    .from(runnerDevices)
    .where(and(eq(runnerDevices.id, deviceId), eq(runnerDevices.deviceTokenHash, sha256Hex(token))))
    .limit(1);
  const d = rows[0];
  if (!d || d.revoked) return null;
  return d;
}
