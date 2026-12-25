import { useState } from "react";
import { Check, Download, RotateCcw, Trash2, X } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/StatusPill";
import { JOB_TYPE_META } from "@contracts/fbmam";
import { downloadFromUrl, fmtTime } from "@/lib/helpers";
import { toast } from "sonner";
import { errMessage } from "@/lib/helpers";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const FILTERS = [
  { key: "all", label: "Semua" },
  { key: "queued", label: "Antrean" },
  { key: "running", label: "Berjalan" },
  { key: "waiting_manual", label: "Perlu Aksi Manual" },
  { key: "completed", label: "Selesai" },
  { key: "failed", label: "Gagal" },
];

export default function Jobs() {
  const [filter, setFilter] = useState("all");
  const [confirmClear, setConfirmClear] = useState(false);
  const utils = trpc.useUtils();

  const jobsQ = trpc.fbmam.listJobs.useQuery({ status: filter, limit: 200 }, { refetchInterval: 3000 });
  const logsQ = trpc.fbmam.listLogs.useQuery({ limit: 200 }, { refetchInterval: 5000 });
  const devicesQ = trpc.fbmam.listDevices.useQuery(undefined, { refetchInterval: 15000 });
  const devMap = new Map((devicesQ.data ?? []).map((d) => [d.id, d]));

  const invalidate = async () => { await utils.fbmam.invalidate(); };

  const cancel = trpc.fbmam.cancelJob.useMutation({ onSuccess: invalidate, onError: (e) => toast.error(errMessage(e)) });
  const resumeManual = trpc.fbmam.resumeManualJob.useMutation({
    onSuccess: () => {
      toast.success("Instruksi lanjut dikirim. Runner sedang memverifikasi hasil sebelum melanjutkan — status berubah menjadi Berjalan.");
      invalidate();
    },
    onError: (e) => toast.error(errMessage(e)),
  });
  const retry = trpc.fbmam.retryJob.useMutation({ onSuccess: invalidate, onError: (e) => toast.error(errMessage(e)) });
  const clearDone = trpc.fbmam.clearFinishedJobs.useMutation({
    onSuccess: () => { toast.success("Riwayat tugas selesai/gagal dibersihkan."); setConfirmClear(false); invalidate(); },
  });

  return (
    <div className="space-y-6">
      <section className="panel-surface rounded-xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-hairline flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-paper">Antrean Tugas Runner</h2>
            <p className="text-xs text-mist mt-0.5 leading-relaxed">
              Refresh tiap 3 detik • Tugas kuning menunggu Anda menyelesaikan CAPTCHA/checkpoint/login/email di browser. Klik <strong>"Sudah Saya Selesaikan → Lanjutkan"</strong> setelah selesai — runner memverifikasi dulu, bukan langsung menganggap sukses.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 self-start">
            <Button type="button" variant="outline" onClick={() => downloadFromUrl("/api/logs/export.csv", "fbmam-logs.csv").then(() => toast.success("Log CSV diunduh.")).catch((e) => toast.error(errMessage(e)))} className="min-h-11 border-hairline bg-panelAlt text-xs text-cyan-200">
              <Download className="mr-2 h-3.5 w-3.5" /> Ekspor Log CSV
            </Button>
            <Button type="button" variant="outline" onClick={() => setConfirmClear(true)} className="min-h-11 border-hairline bg-transparent text-mist hover:text-paper text-xs">
              <Trash2 className="mr-2 h-3.5 w-3.5" /> Bersihkan Riwayat Lama
            </Button>
          </div>
        </div>

        <div className="flex gap-2 overflow-x-auto px-4 sm:px-5 py-3 border-b border-hairline bg-panelAlt/30">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`rounded-lg px-3.5 min-h-11 font-mono text-xs whitespace-nowrap transition-colors cursor-pointer ${
                filter === f.key ? "bg-cyan-400 text-slate-950 font-bold" : "bg-panelAlt text-mist hover:text-paper"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="divide-y divide-hairline">
          {(jobsQ.data ?? []).map((j) => {
            const isManual = j.status === "waiting_manual";
            const isActive = ["queued", "running", "waiting_manual"].includes(j.status);
            const targetDev = j.targetDeviceId ? devMap.get(j.targetDeviceId) : undefined;
            const claimedByDevId = j.claimedBy && Number.isFinite(Number(j.claimedBy)) ? devMap.get(Number(j.claimedBy)) : undefined;
            return (
              <div key={j.id} className={`p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center gap-4 ${isManual ? "bg-amber-500/[0.05]" : ""}`}>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-slate-500">#{j.id}</span>
                    <span className="text-sm font-semibold text-paper">{JOB_TYPE_META[j.type] ?? j.type}</span>
                    <span className="font-mono text-xs text-cyan-300/90">UID {j.accountUid}</span>
                    <StatusPill status={j.status} kind="job" />
                  </div>
                  <p className={`text-xs leading-relaxed ${isManual ? "text-amber-200" : "text-mist"}`}>{j.progress || j.result || "-"}</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10px] text-slate-500">
                    <span>Dibuat: {fmtTime(j.createdAt)}</span>
                    {j.targetDeviceId && <span>Target PC: #{j.targetDeviceId}{targetDev ? ` (${targetDev.name})` : ""}</span>}
                    {claimedByDevId && <span>Runner: PC #{claimedByDevId.id} ({claimedByDevId.name})</span>}
                    <span>Percobaan: {j.attemptCount}</span>
                    {j.resumeCount > 0 && <span>Resume: {j.resumeCount}x</span>}
                    {j.leaseExpiresAt && isActive && <span>Lease s/d: {fmtTime(j.leaseExpiresAt)}</span>}
                    {j.finishedAt && <span>Selesai: {fmtTime(j.finishedAt)}</span>}
                  </div>
                  {j.result && j.status !== "running" && j.result !== j.progress && (
                    <p className={`font-mono text-[11px] break-all ${j.status === "completed" ? "text-emerald-300/85" : "text-slate-400"}`}>Hasil: {j.result}</p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2 shrink-0">
                  {isManual && (
                    <Button type="button" size="sm" disabled={resumeManual.isPending} onClick={() => resumeManual.mutate({ id: j.id })} className="min-h-11 bg-emerald-400 text-slate-950 hover:bg-emerald-300 font-semibold text-xs">
                      <Check className="mr-1.5 h-3.5 w-3.5" /> Sudah Saya Selesaikan → Lanjutkan
                    </Button>
                  )}
                  {isActive && (
                    <Button type="button" size="sm" variant="outline" onClick={() => cancel.mutate({ id: j.id })} className="min-h-11 border-red-500/30 bg-red-500/10 text-red-200 hover:bg-red-500/20 text-xs">
                      <X className="mr-1.5 h-3.5 w-3.5" /> Batalkan
                    </Button>
                  )}
                  {!isActive && (
                    <Button type="button" size="sm" variant="outline" onClick={() => retry.mutate({ id: j.id })} className="min-h-11 border-hairline bg-panelAlt text-paper text-xs">
                      <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Ulangi Tugas
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
          {!jobsQ.data?.length && (
            <div className="p-12 text-center text-sm text-mist">{jobsQ.isLoading ? "Memuat antrean…" : "Tidak ada tugas pada status ini."}</div>
          )}
        </div>
      </section>

      <section className="panel-surface rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-hairline">
          <h3 className="font-semibold text-sm text-paper">Log Aktivitas Lengkap</h3>
        </div>
        <div className="max-h-96 overflow-y-auto bg-[#080d18] p-4 font-mono text-xs space-y-2">
          {(logsQ.data ?? []).map((l) => (
            <div key={l.id} className="flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-3 border-b border-hairline/40 pb-2 last:border-0">
              <span className="text-slate-500 shrink-0">{fmtTime(l.createdAt)}</span>
              <span className={`uppercase text-[10px] font-bold shrink-0 w-16 ${l.level === "success" ? "text-emerald-400" : l.level === "error" ? "text-red-400" : l.level === "warn" ? "text-amber-300" : "text-cyan-300"}`}>
                [{l.level}]
              </span>
              <span className="text-slate-200 break-words">{l.message}</span>
            </div>
          ))}
          {!logsQ.data?.length && <p className="text-slate-500">Belum ada log.</p>}
        </div>
      </section>

      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent className="bg-panel border-hairline text-paper">
          <AlertDialogHeader>
            <AlertDialogTitle>Bersihkan riwayat tugas selesai/gagal?</AlertDialogTitle>
            <AlertDialogDescription className="text-mist">Hanya tugas yang sudah berstatus Selesai, Gagal, atau Dibatalkan yang dihapus. Tugas antrean tetap aman.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 bg-panelAlt border-hairline text-paper">Batal</AlertDialogCancel>
            <AlertDialogAction onClick={() => clearDone.mutate()} className="min-h-11 bg-red-500 text-white hover:bg-red-600">Bersihkan</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
