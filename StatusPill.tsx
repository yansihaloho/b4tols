import { ACCOUNT_STATUS_META, JOB_STATUS_META } from "@contracts/fbmam";

const toneClasses: Record<string, string> = {
  muted: "bg-slate-800/60 text-slate-300 border-slate-700",
  cyan: "bg-cyan-500/10 text-cyan-300 border-cyan-500/30",
  green: "bg-emerald-500/10 text-emerald-300 border-emerald-500/30",
  amber: "bg-amber-500/10 text-amber-300 border-amber-500/30",
  red: "bg-red-500/10 text-red-300 border-red-500/30",
};

const dotClasses: Record<string, string> = {
  muted: "bg-slate-400",
  cyan: "bg-cyan-400",
  green: "bg-emerald-400",
  amber: "bg-amber-400",
  red: "bg-red-400",
};

export function StatusPill({
  status,
  kind = "account",
}: {
  status: string;
  kind?: "account" | "job";
}) {
  const meta =
    kind === "account"
      ? ACCOUNT_STATUS_META[status] ?? { label: status, tone: "muted" as const }
      : JOB_STATUS_META[status] ?? { label: status, tone: "muted" as const };
  const pulse = ["launching", "logging_in", "running", "need_captcha", "need_2fa", "need_checkpoint", "waiting_manual"].includes(status);

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[11px] leading-none whitespace-nowrap ${toneClasses[meta.tone]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotClasses[meta.tone]} ${pulse ? "animate-status-pulse" : ""}`} />
      {meta.label}
    </span>
  );
}
