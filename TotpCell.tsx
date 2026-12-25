import { useEffect, useState } from "react";
import { Copy } from "lucide-react";
import { generateTotp } from "@contracts/fbmam";
import { copyText } from "@/lib/helpers";
import type { BatchTotpEntry } from "@/lib/types";

export function TotpCell({
  secret,
  batchEntry,
  hasTwoFa = true,
  compact = false,
}: {
  secret?: string;
  batchEntry?: BatchTotpEntry;
  hasTwoFa?: boolean;
  compact?: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  if (batchEntry) {
    if (!batchEntry.valid || !batchEntry.code) return <span className="font-mono text-xs text-slate-500" title="Kunci 2FA kosong atau tidak valid">—</span>;
    const elapsed = Math.max(0, Math.floor((now - batchEntry.receivedAt) / 1000));
    const remaining = Math.max(0, batchEntry.remainingSec - elapsed);
    const pretty = batchEntry.code.length === 6 ? `${batchEntry.code.slice(0, 3)} ${batchEntry.code.slice(3)}` : batchEntry.code;
    return (
      <button
        type="button"
        onClick={() => copyText(batchEntry.code, `Kode 2FA ${batchEntry.code} disalin`)}
        title="Klik untuk menyalin kode 2FA"
        className={`group inline-flex min-h-11 flex-col items-start justify-center rounded px-2 py-1.5 text-left transition-colors hover:bg-cyan-500/10 cursor-pointer ${compact ? "" : "min-w-[104px]"}`}
      >
        <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold tracking-wider text-cyan-300">
          {pretty}
          <Copy className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity" />
        </span>
        <span className="mt-1 h-0.5 w-full overflow-hidden rounded-full bg-slate-800">
          <span
            className={`block h-full transition-all duration-1000 ease-linear ${remaining <= 5 ? "bg-amber-400" : "bg-cyan-500/70"}`}
            style={{ width: `${Math.max(0, Math.min(100, (remaining / 30) * 100))}%` }}
          />
        </span>
      </button>
    );
  }

  if (!secret || !hasTwoFa) return <span className="font-mono text-xs text-slate-500">—</span>;

  const totp = generateTotp(secret, now);
  if (!totp.valid) return <span className="font-mono text-xs text-red-400">Kunci salah</span>;

  const pretty = `${totp.code.slice(0, 3)} ${totp.code.slice(3)}`;
  return (
    <button
      type="button"
      onClick={() => copyText(totp.code, `Kode 2FA ${totp.code} disalin`)}
      title="Klik untuk menyalin kode 2FA"
      className={`group inline-flex min-h-11 flex-col items-start justify-center rounded px-2 py-1.5 text-left transition-colors hover:bg-cyan-500/10 cursor-pointer ${compact ? "" : "min-w-[104px]"}`}
    >
      <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold tracking-wider text-cyan-300">
        {pretty}
        <Copy className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity" />
      </span>
      <span className="mt-1 h-0.5 w-full overflow-hidden rounded-full bg-slate-800">
        <span
          className={`block h-full transition-all duration-1000 ease-linear ${totp.remainingSec <= 5 ? "bg-amber-400" : "bg-cyan-500/70"}`}
          style={{ width: `${(totp.remainingSec / 30) * 100}%` }}
        />
      </span>
    </button>
  );
}
