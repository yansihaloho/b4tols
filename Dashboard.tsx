import { Link, useNavigate } from "react-router";
import {
  ArrowRight,
  CheckCircle2,
  Download,
  FolderUp,
  Globe,
  KeyRound,
  Mail,
  ShieldAlert,
  Terminal,
  Users,
} from "lucide-react";
import { trpc } from "@/providers/trpc";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/StatusPill";
import { fmtTime } from "@/lib/helpers";
import { JOB_TYPE_META } from "@contracts/fbmam";

export default function Dashboard() {
  const navigate = useNavigate();
  const { data: ov, isLoading } = trpc.fbmam.overview.useQuery(undefined, {
    refetchInterval: 5000,
  });

  const total = ov?.totalAccounts ?? 0;
  const active = ov?.statusCounts?.active ?? 0;
  const manual =
    (ov?.jobCounts?.waiting_manual ?? 0) +
    (ov?.statusCounts?.need_captcha ?? 0) +
    (ov?.statusCounts?.need_checkpoint ?? 0) +
    (ov?.statusCounts?.need_2fa ?? 0);
  const queued = (ov?.jobCounts?.queued ?? 0) + (ov?.jobCounts?.running ?? 0);

  const stats = [
    { label: "Total Akun", value: total, icon: Users, accent: "text-paper" },
    { label: "Sesi Aktif", value: active, icon: Globe, accent: "text-emerald-300" },
    { label: "Perlu Aksi Manual", value: manual, icon: KeyRound, accent: "text-amber-300" },
    { label: "Antrean & Berjalan", value: queued, icon: Terminal, accent: "text-cyan-300" },
    {
      label: "Browser Terbuka di PC",
      value: ov?.runnerOnline ? ov.runnerActiveBrowsers : 0,
      icon: FolderUp,
      accent: "text-paper",
    },
  ];

  return (
    <div className="space-y-6">
      <section className="panel-surface scanline-banner rounded-xl p-5 sm:p-7 relative overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2 font-mono text-[11px] text-cyan-300/90 uppercase tracking-widest">
              <span className="h-2 w-2 rounded-full bg-cyan-400 animate-status-pulse" />
              FBMAM CORE • KODE MILIK SENDIRI • WINDOWS 10/11
            </div>
            <h2 className="mt-3 text-2xl sm:text-3xl font-bold tracking-tight text-paper leading-tight">
              Kelola profil browser terpisah, auto-fill login, 2FA & foto profil dari satu meja kontrol.
            </h2>
            <p className="mt-3 text-sm sm:text-base text-mist leading-relaxed max-w-xl">
              Format <code className="text-cyan-300 font-mono text-xs sm:text-sm">UID|PASSWORD|2FA|EMAIL</code> diproses langsung oleh runner C# ringan di PC Anda. Password dan kunci 2FA hanya dipakai di browser profil lokal milik akun tersebut.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 shrink-0">
            <Button
              type="button"
              onClick={() => navigate("/akun?import=1")}
              className="min-h-11 bg-cyan-400 text-slate-950 hover:bg-cyan-300 font-semibold px-5"
            >
              Impor / Tambah Akun <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
            <Link to="/runner">
              <Button
                type="button"
                variant="outline"
                className="min-h-11 w-full border-hairline bg-panelAlt/80 hover:bg-panel text-paper font-medium px-5"
              >
                <Download className="mr-2 h-4 w-4 text-cyan-300" /> Installer .EXE
              </Button>
            </Link>
          </div>
        </div>
      </section>

      <section aria-label="Ringkasan statistik" className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-px rounded-xl overflow-hidden border border-hairline bg-hairline">
        {stats.map((s, idx) => (
          <div key={s.label} className={`bg-panel p-4 sm:p-5 ${idx === stats.length - 1 ? "col-span-2 md:col-span-1" : ""}`}>
            <div className="flex items-center justify-between text-slate-400">
              <span className="mono-label">{s.label}</span>
              <s.icon className="h-4 w-4 text-cyan-300/70 hidden sm:block" />
            </div>
            <p className={`mt-3 text-3xl font-bold tracking-tight tabular-nums ${s.accent}`}>
              {isLoading ? "–" : s.value}
            </p>
          </div>
        ))}
      </section>

      <div className="grid gap-6 xl:grid-cols-3">
        <section className="xl:col-span-2 panel-surface rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-hairline">
            <div>
              <h3 className="font-semibold text-paper">Aktivitas Tugas Terbaru</h3>
              <p className="text-xs text-mist mt-0.5">Diperbarui otomatis setiap 5 detik</p>
            </div>
            <Link to="/antrean" className="font-mono text-xs text-cyan-300 hover:underline inline-flex items-center gap-1 py-2">
              Lihat semua <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="divide-y divide-hairline">
            {ov?.recentJobs.length ? (
              ov.recentJobs.map((j) => (
                <div key={j.id} className="flex flex-wrap sm:flex-nowrap items-center gap-3 px-5 py-3.5">
                  <span className="font-mono text-xs text-slate-500 w-12 shrink-0">#{j.id}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-paper truncate">
                      {JOB_TYPE_META[j.type] ?? j.type}{" "}
                      <span className="font-mono text-xs text-slate-400">• UID {j.accountUid}</span>
                    </p>
                    <p className="text-xs text-mist truncate mt-0.5">{j.progress || j.result || "-"}</p>
                  </div>
                  <StatusPill status={j.status} kind="job" />
                </div>
              ))
            ) : (
              <div className="p-8 text-center">
                <p className="text-sm text-paper font-medium">Belum ada tugas dijalankan</p>
                <p className="text-xs text-mist mt-1.5 max-w-md mx-auto leading-relaxed">
                  Tambahkan akun berformat UID|PASSWORD|2FA|EMAIL, lalu pasang Runner Windows di PC Anda. Tugas akan dikerjakan langsung di browser lokal.
                </p>
              </div>
            )}
          </div>
        </section>

        <div className="space-y-6">
          <section className="panel-surface rounded-xl p-5">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-paper">Status Runner Windows</h3>
              <span className={`inline-flex items-center gap-1.5 font-mono text-[11px] ${ov?.runnerOnline ? "text-emerald-300" : "text-slate-400"}`}>
                <span className={`h-2 w-2 rounded-full ${ov?.runnerOnline ? "bg-emerald-400 animate-status-pulse" : "bg-slate-500"}`} />
                {ov?.runnerOnline ? "ONLINE" : "OFFLINE"}
              </span>
            </div>
            {ov?.runnerOnline ? (
              <div className="mt-4 space-y-2 font-mono text-xs text-mist">
                <p>Komputer: <span className="text-paper">{ov.runnerMachine || "-"}</span></p>
                <p>Versi: <span className="text-paper">{ov.runnerVersion || "-"}</span></p>
                <p>Terakhir aktif: <span className="text-paper">{fmtTime(ov.runnerLastSeenAt)}</span></p>
              </div>
            ) : (
              <p className="mt-3 text-xs text-mist leading-relaxed">
                Jalankan <code className="text-cyan-300 font-mono">FBMAM-Setup-2.0.0.exe</code> di PC Windows lalu pasangkan dengan Kode Pairing sekali pakai dari halaman{" "}
                <Link to="/runner" className="text-cyan-300 underline">Runner & Installer</Link>. Karena browser berjalan di PC Anda, folder foto lokal bisa dipakai langsung.
              </p>
            )}
            <div className="mt-4 pt-4 border-t border-hairline space-y-2.5 text-xs text-mist">
              <p className="mono-label text-slate-400">ALUR KERJA AMAN</p>
              <div className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" /> Profil Chrome/Edge terpisah per UID</div>
              <div className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" /> Auto-fill password + kode 2FA TOTP</div>
              <div className="flex items-center gap-2"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" /> {ov?.onlineDeviceCount ? `${ov.onlineDeviceCount} PC online terhubung` : "Multi-PC siap dipasangkan"}</div>
              <div className="flex items-center gap-2"><Mail className="h-3.5 w-3.5 text-amber-300 shrink-0" /> Ganti/hapus email dibuka di sesi, konfirmasi manual</div>
            </div>
          </section>

          <section className="rounded-xl border border-amber-500/25 bg-amber-500/[0.04] p-5">
            <div className="flex items-center gap-2 text-amber-300 font-semibold text-sm">
              <ShieldAlert className="h-4 w-4" /> Batasan Keselamatan Akun
            </div>
            <ul className="mt-3 space-y-2 text-xs text-amber-100/75 leading-relaxed list-disc pl-4">
              <li>CAPTCHA dan checkpoint diselesaikan manual terpandu — runner memantau hingga sesi aktif.</li>
              <li>Komentar acak massal, auto-like beranda, dan auto-tonton Reels tidak dibuat karena merupakan fitur rekayasa engagement (*seeding*) lintas akun.</li>
              <li>Aksi email tidak dikirim otomatis massal karena Facebook mewajibkan kata sandi & kode verifikasi email. Tombol membuka halaman email langsung di akun yang tepat.</li>
            </ul>
          </section>
        </div>
      </div>

      <section className="panel-surface rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-hairline flex items-center justify-between">
          <h3 className="font-semibold text-sm text-paper">Log Sistem</h3>
          <Link to="/antrean" className="font-mono text-xs text-cyan-300 hover:underline py-1">Buka log lengkap</Link>
        </div>
        <div className="p-4 font-mono text-xs space-y-2 max-h-56 overflow-y-auto bg-[#080d18]">
          {ov?.logs.length ? (
            ov.logs.map((l) => (
              <div key={l.id} className="flex items-start gap-3">
                <span className="text-slate-500 shrink-0">{fmtTime(l.createdAt).split(", ")[1] || fmtTime(l.createdAt)}</span>
                <span className={`h-1.5 w-1.5 rounded-full mt-1.5 shrink-0 ${l.level === "success" ? "bg-emerald-400" : l.level === "error" ? "bg-red-400" : l.level === "warn" ? "bg-amber-400" : "bg-cyan-400"}`} />
                <span className="text-slate-300 break-all">{l.message}</span>
              </div>
            ))
          ) : (
            <p className="text-slate-500">Belum ada aktivitas tercatat.</p>
          )}
        </div>
      </section>
    </div>
  );
}
