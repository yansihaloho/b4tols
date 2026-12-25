import { Hono } from "hono";
import { and, asc, eq, inArray, like, or, sql } from "drizzle-orm";
import { accounts, auditLogs } from "@db/schema";
import { getDb } from "../queries/connection";
import { authenticateRequest } from "../kimi/auth";
import { decryptField } from "../lib/crypto-fields";
import { writeLog } from "../queries/settings";
import { ensureSchema } from "../queries/ensure-schema";
import { formatAccountLine } from "@contracts/fbmam";

export const exportRoutes = new Hono();

exportRoutes.get("/accounts/export", async (c) => {
  await ensureSchema();
  const user = await authenticateRequest(c.req.raw.headers).catch(() => null);
  if (!user) return c.json({ error: "Authentication required" }, 401);

  const userId = user.id;
  const mode = c.req.query("mode") === "full" ? "full" : "standard";
  const idsParam = c.req.query("ids");
  const search = c.req.query("search")?.trim();
  const group = c.req.query("group")?.trim();
  const status = c.req.query("status")?.trim();

  const filters = [eq(accounts.userId, userId)];
  if (idsParam) {
    const ids = idsParam
      .split(",")
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0)
      .slice(0, 50000);
    if (!ids.length) return c.json({ error: "Daftar ID tidak valid" }, 400);
    filters.push(inArray(accounts.id, ids));
  } else {
    if (group && group !== "all") filters.push(eq(accounts.groupName, group));
    if (status && status !== "all") {
      filters.push(eq(accounts.status, status as (typeof accounts.$inferSelect)["status"]));
    }
    if (search) {
      const q = `%${search}%`;
      filters.push(
        or(like(accounts.uid, q), like(accounts.email, q), like(accounts.proxy, q), like(accounts.notes, q))!,
      );
    }
  }

  const db = getDb();
  const totalRows = await db
    .select({ n: sql<number>`count(*)` })
    .from(accounts)
    .where(and(...filters));
  const total = Number(totalRows[0]?.n ?? 0);

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        controller.enqueue(encoder.encode("\uFEFF"));
        const batchSize = 500;
        for (let offset = 0; offset < total; offset += batchSize) {
          const rows = await db
            .select()
            .from(accounts)
            .where(and(...filters))
            .orderBy(asc(accounts.id))
            .limit(batchSize)
            .offset(offset);
          const text =
            rows
              .map((r) =>
                formatAccountLine(
                  {
                    uid: r.uid,
                    password: decryptField(r.password),
                    twoFaSecret: decryptField(r.twoFaSecret),
                    email: r.email,
                    proxy: r.proxy,
                    avatarFolder: r.avatarFolder,
                    coverFolder: r.coverFolder,
                  },
                  mode === "full",
                ),
              )
              .join("\r\n") + "\r\n";
          controller.enqueue(encoder.encode(text));
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });

  await writeLog(userId, `Mengekspor ${total} baris akun (mode ${mode})`, "info");
  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="fbmam-ekspor-${total}-akun.txt"`,
      "Cache-Control": "no-store",
    },
  });
});

exportRoutes.get("/logs/export.csv", async (c) => {
  await ensureSchema();
  const user = await authenticateRequest(c.req.raw.headers).catch(() => null);
  if (!user) return c.json({ error: "Authentication required" }, 401);
  const db = getDb();
  const rows = await db
    .select()
    .from(auditLogs)
    .where(eq(auditLogs.userId, user.id))
    .orderBy(asc(auditLogs.id))
    .limit(10000);
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const lines = [
    "id,waktu,level,accountId,jobId,pesan",
    ...rows.map((r) =>
      [String(r.id), r.createdAt.toISOString(), r.level, String(r.accountId ?? ""), String(r.jobId ?? ""), esc(r.message)].join(","),
    ),
  ].join("\r\n");
  return new Response("\uFEFF" + lines, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="fbmam-logs.csv"',
      "Cache-Control": "no-store",
    },
  });
});
