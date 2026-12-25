export const ACCOUNT_STATUS_META: Record<
  string,
  { label: string; tone: "muted" | "cyan" | "green" | "amber" | "red" }
> = {
  idle: { label: "Siap / Offline", tone: "muted" },
  launching: { label: "Membuka Browser", tone: "cyan" },
  logging_in: { label: "Auto-Fill Login", tone: "cyan" },
  need_2fa: { label: "Input 2FA", tone: "amber" },
  need_captcha: { label: "Captcha Manual", tone: "amber" },
  need_checkpoint: { label: "Checkpoint FB", tone: "amber" },
  active: { label: "Sesi Aktif", tone: "green" },
  error: { label: "Bermasalah", tone: "red" },
};

export const JOB_TYPE_META: Record<string, string> = {
  login: "Login + Auto-Fill + 2FA",
  open_browser: "Buka Profil Browser",
  upload_media: "Upload Foto & Sampul",
  edit_profile: "Edit Info Profil",
  open_email_settings: "Buka Pengaturan Email",
  check_session: "Cek Sesi Login",
  close_browser: "Tutup Browser",
  check_proxy: "Cek Proxy & IP Keluar",
  sync_folders: "Sinkronkan Perpustakaan Folder",
};

export const JOB_STATUS_META: Record<
  string,
  { label: string; tone: "muted" | "cyan" | "green" | "amber" | "red" }
> = {
  queued: { label: "Antrean", tone: "muted" },
  running: { label: "Berjalan", tone: "cyan" },
  waiting_manual: { label: "Perlu Aksi Manual", tone: "amber" },
  completed: { label: "Selesai", tone: "green" },
  failed: { label: "Gagal", tone: "red" },
  cancelled: { label: "Dibatalkan", tone: "muted" },
};

export type ParsedAccountRow = {
  uid: string;
  password: string;
  twoFaSecret: string;
  email: string;
  proxy: string;
  avatarFolder: string;
  coverFolder: string;
};

export type ParseError = { line: number; raw: string; reason: string };

export function cleanBase32(input: string): string {
  return input.replace(/[\s-]/g, "").toUpperCase().replace(/=+$/g, "");
}

export function isValidBase32(input: string): boolean {
  const cleaned = cleanBase32(input);
  return cleaned.length >= 8 && /^[A-Z2-7]+$/.test(cleaned);
}

export function extractTotpSecret(input: string): string {
  const trimmed = input.trim();
  if (/^otpauth:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      const sec = u.searchParams.get("secret");
      if (sec) return cleanBase32(sec);
    } catch {
      const m = trimmed.match(/[?&]secret=([A-Za-z2-7=\s-]+)/i);
      if (m) return cleanBase32(m[1]);
    }
  }
  // Also support plain key=value strings like "Secret: JBSWY3DPEHPK3PXP"
  const labeled = trimmed.match(/(?:secret|key|kunci)\s*[:=]\s*([A-Za-z2-7=\s-]{16,})/i);
  if (labeled) return cleanBase32(labeled[1]);
  return cleanBase32(trimmed);
}

const EMAIL_RE = /^[^\s@|]+@[^\s@|]+\.[^\s@|]{2,}$/;

export function parseAccountLines(text: string): {
  rows: ParsedAccountRow[];
  errors: ParseError[];
  skippedLines: number;
} {
  const rows: ParsedAccountRow[] = [];
  const errors: ParseError[] = [];
  let skippedLines = 0;
  const seen = new Map<string, number>();

  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      skippedLines++;
      return;
    }
    const parts = line.split("|").map((p) => p.trim());
    if (parts.length < 4) {
      errors.push({
        line: idx + 1,
        raw: line.length > 90 ? `${line.slice(0, 90)}…` : line,
        reason: `Format minimal UID|PASSWORD|2FA|EMAIL (terbaca ${parts.length} kolom)`,
      });
      return;
    }
    const uid = parts[0];
    if (!uid) {
      errors.push({ line: idx + 1, raw: line.slice(0, 60), reason: "UID kosong" });
      return;
    }
    if (uid.includes("@")) {
      errors.push({
        line: idx + 1,
        raw: uid,
        reason: "Kolom pertama berisi email — urutan harus UID|PASSWORD|2FA|EMAIL (UID di paling depan)",
      });
      return;
    }

    // Right-to-left scan for EMAIL so password itself may contain '|'.
    // Layout: [uid, ...passwordParts, twoFa, email, proxy?, avatarFolder?, coverFolder?]
    let chosenIdx = -1;
    let chosenEmailValid = false;
    let chosenTail = 0;
    for (let i = parts.length - 1; i >= 3; i--) {
      const tail = parts.length - 1 - i;
      if (tail > 3) break;
      const candidateEmail = parts[i];
      const candidateTwofa = parts[i - 1];
      const emailLooksValid = EMAIL_RE.test(candidateEmail);
      // 2FA must look like a secret/otpauth/empty/6-digit or we require email to be valid
      const twofaPlausible =
        !candidateTwofa ||
        /^otpauth:/i.test(candidateTwofa) ||
        isValidBase32(extractTotpSecret(candidateTwofa)) ||
        /^\d{6,8}$/.test(candidateTwofa);
      if (!emailLooksValid && !(candidateEmail === "" && twofaPlausible)) continue;
      if (!twofaPlausible && !emailLooksValid) continue;
      chosenIdx = i;
      chosenEmailValid = emailLooksValid;
      chosenTail = tail;
      if (emailLooksValid && twofaPlausible) break; // strongest match
    }

    if (chosenIdx < 0) {
      // Fallback: assume no pipe in password (first 4 cols), then report precise field error below
      chosenIdx = 3;
      chosenTail = 0;
    }

    const email = parts[chosenIdx] ?? "";
    const twoFaRaw = parts[chosenIdx - 1] ?? "";
    const password = parts.slice(1, chosenIdx - 1).join("|").trim();
    const extras = parts.slice(chosenIdx + 1, chosenIdx + 1 + chosenTail);
    const proxy = extras[0] ?? "";
    const avatarFolder = extras[1] ?? "";
    const coverFolder = extras[2] ?? "";

    if (chosenTail > 3) {
      errors.push({
        line: idx + 1,
        raw: line.slice(0, 80) + "…",
        reason: "Kolom tambahan terlalu banyak — maksimal PROXY|FOLDER_FOTO|FOLDER_SAMPUL setelah EMAIL",
      });
      return;
    }

    if (!password) {
      errors.push({ line: idx + 1, raw: uid, reason: "Password kosong" });
      return;
    }
    if (email && !chosenEmailValid) {
      errors.push({
        line: idx + 1,
        raw: uid,
        reason: `Kolom email "${email.slice(0, 40)}" bukan alamat email valid — periksa posisi EMAIL di format UID|PASSWORD|2FA|EMAIL`,
      });
      return;
    }
    if (proxy && proxy.includes("@") && proxy.includes(":") && proxy.startsWith("smtp")) {
      errors.push({ line: idx + 1, raw: uid, reason: "Proxy tidak valid" });
      return;
    }

    const twoFaSecret = extractTotpSecret(twoFaRaw);
    if (twoFaRaw && !isValidBase32(twoFaSecret)) {
      const reason = /^\d{6,8}$/.test(twoFaRaw.trim())
        ? "Kolom 2FA berisi kode angka (6–8 digit) — yang dibutuhkan adalah SECRET KEY Base32 (16+ huruf A–Z/angka 2–7) dari pengaturan 2FA"
        : "Kunci 2FA bukan Base32 valid (gunakan secret key A–Z & 2–7, atau URL otpauth://…?secret=…)";
      errors.push({ line: idx + 1, raw: uid, reason });
      return;
    }

    const prevLine = seen.get(uid);
    if (prevLine !== undefined) {
      errors.push({
        line: idx + 1,
        raw: uid,
        reason: `UID duplikat di baris ${prevLine} pada teks impor (baris pertama dipakai)`,
      });
      return;
    }
    seen.set(uid, idx + 1);
    rows.push({ uid, password, twoFaSecret, email, proxy, avatarFolder, coverFolder });
  });

  return { rows, errors, skippedLines };
}

export function formatAccountLine(
  acc: {
    uid: string;
    password: string;
    twoFaSecret: string;
    email: string;
    proxy?: string;
    avatarFolder?: string;
    coverFolder?: string;
  },
  withExtras = false,
): string {
  const base = `${acc.uid}|${acc.password}|${acc.twoFaSecret}|${acc.email}`;
  if (!withExtras) return base;
  return `${base}|${acc.proxy ?? ""}|${acc.avatarFolder ?? ""}|${acc.coverFolder ?? ""}`;
}

// Pure TypeScript SHA-1 + HMAC-SHA1 + RFC 6238 TOTP (sync, runs in browser & Node).
function sha1Bytes(msg: Uint8Array): Uint8Array {
  const ml = msg.length * 8;
  const withOne = new Uint8Array((((msg.length + 8) >> 6) + 1) * 64);
  withOne.set(msg);
  withOne[msg.length] = 0x80;
  const dv = new DataView(withOne.buffer);
  dv.setUint32(withOne.length - 8, Math.floor(ml / 0x100000000), false);
  dv.setUint32(withOne.length - 4, ml >>> 0, false);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  const rotl = (n: number, s: number) => (n << s) | (n >>> (32 - s));

  for (let i = 0; i < withOne.length; i += 64) {
    for (let j = 0; j < 16; j++) w[j] = dv.getUint32(i + j * 4, false);
    for (let j = 16; j < 80; j++) w[j] = rotl(w[j - 3] ^ w[j - 8] ^ w[j - 14] ^ w[j - 16], 1);
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let j = 0; j < 80; j++) {
      let f: number, k: number;
      if (j < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (j < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (j < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = (rotl(a, 5) + f + e + k + w[j]) >>> 0;
      e = d;
      d = c;
      c = rotl(b, 30) >>> 0;
      b = a;
      a = temp;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }
  const out = new Uint8Array(20);
  const odv = new DataView(out.buffer);
  [h0, h1, h2, h3, h4].forEach((v, i) => odv.setUint32(i * 4, v, false));
  return out;
}

function hmacSha1(key: Uint8Array, message: Uint8Array): Uint8Array {
  let k = key;
  if (k.length > 64) k = sha1Bytes(k);
  const pad = new Uint8Array(64);
  pad.set(k);
  const ipad = new Uint8Array(64);
  const opad = new Uint8Array(64);
  for (let i = 0; i < 64; i++) {
    ipad[i] = pad[i] ^ 0x36;
    opad[i] = pad[i] ^ 0x5c;
  }
  const inner = new Uint8Array(64 + message.length);
  inner.set(ipad, 0);
  inner.set(message, 64);
  const innerHash = sha1Bytes(inner);
  const outer = new Uint8Array(64 + 20);
  outer.set(opad, 0);
  outer.set(innerHash, 64);
  return sha1Bytes(outer);
}

function base32Decode(secret: string): Uint8Array {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = cleanBase32(secret);
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of clean) {
    const val = alphabet.indexOf(ch);
    if (val < 0) continue;
    buffer = (buffer << 5) | val;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >>> bits) & 0xff);
    }
  }
  return new Uint8Array(out);
}

export function generateTotp(secret: string, timestampMs = Date.now()): {
  code: string;
  remainingSec: number;
  valid: boolean;
} {
  const key = base32Decode(secret);
  const remainingSec = 30 - (Math.floor(timestampMs / 1000) % 30);
  if (key.length === 0) return { code: "------", remainingSec, valid: false };
  const counter = Math.floor(timestampMs / 1000 / 30);
  const msg = new Uint8Array(8);
  const dv = new DataView(msg.buffer);
  dv.setUint32(0, Math.floor(counter / 0x100000000), false);
  dv.setUint32(4, counter >>> 0, false);
  const h = hmacSha1(key, msg);
  const offset = h[h.length - 1] & 0x0f;
  const bin =
    ((h[offset] & 0x7f) << 24) |
    ((h[offset + 1] & 0xff) << 16) |
    ((h[offset + 2] & 0xff) << 8) |
    (h[offset + 3] & 0xff);
  const code = (bin % 1_000_000).toString().padStart(6, "0");
  return { code, remainingSec, valid: true };
}
