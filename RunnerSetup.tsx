import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Copy,
  Download,
  FileJson,
  FolderSync,
  KeyRound,
  Monitor,
  MonitorDown,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import { trpc } from "@/providers/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { copyText, downloadText, errMessage, fmtTime } from "@/lib/helpers";
import { toast } from "sonner";

const SETUP_SHA256 = "b3bfcedcae3acb262c93aceafd6592e85b755349d8c07706ff69e8a68ec38e19";
const PORTABLE_SHA256 = "30bef396a9ebe3b935609228d02350c76bd004a5397fcb28478b3c524010330e";

function downloadFileFromUrl(url: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = "";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export default function RunnerSetup() {
  const utils = trpc.useUtils();
  const { data: settings } = trpc.fbmam.getSettings.useQuery();
  const { data: ov } = trpc.fbmam.overview.useQuery(undefined, { refetchInterval: 8000 });
  const { data: devices } = trpc.fbmam.listDevices.useQuery(undefined, { refetchInterval: 10000 });
  const { data: folders } = trpc.fbmam.listMediaFolders.useQuery(undefined, { refetchInterval: 20000 });

  const [maxConcurrent, setMaxConcurrent] = useState(2);
  const [delayMin, setDelayMin] = useState(3);
  const [delayMax, setDelayMax] = useState(8);
  const [manualTimeoutMin, setManualTimeoutMin] = useState(15);
  const [retentionDays, setRetentionDays] = useState(30);

  const [pairLabel, setPairLabel] = useState("");
  const [pairing, setPairing] = useState<{ code: string; expiresAt: Date | string } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [devEdits, setDevEdits] = useState<Record<number, { name: string; maxConcurrent: number }>>({});

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (settings) {
      setMaxConcurrent(settings.maxConcurrent);
      setDelayMin(settings.humanDelayMinSec);
      setDelayMax(settings.humanDelayMaxSec);
      setManualTimeoutMin(settings.manualTimeoutMin);
      setRetentionDays(settings.retentionDays);
    }
  }, [settings]);

  useEffect(() => {
    if (!devices) return;
    setDevEdits((prev) => {
      const next = { ...prev };
      for (const d of devices) {
        if (!next[d.id]) next[d.id] = { name: d.name, maxConcurrent: d.maxConcurrent };
      }
      return next;
    });
  }, [devices]);

  const createCode = trpc.fbmam.createPairingCode.useMutation({
    onSuccess: (res) => {
      setPairing({ code: res.code, expiresAt: res.expiresAt });
      toast.success("Kode pairing dibuat — berlaku 10 menit dan hanya bisa dipakai 1 kali.");
    },
    onError: (e) => toast.error(errMessage(e)),
  });

  const revokeDev = trpc.fbmam.revokeDevice.useMutation({
    onSuccess: async () => { toast.success("Akses perangkat dicabut."); await utils.fbmam.invalidate(); },
    onError: (e) => toast.error(errMessage(e)),
  });

  const updateDev = trpc.fbmam.updateDevice.useMutation({
    onSuccess: async () => { toast.success("Detail perangkat diperbarui."); await utils.fbmam.invalidate(); },
    onError: (e) => toast.error(errMessage(e)),
  });

  const syncFolders = trpc.fbmam.enqueueFolderSync.useMutation({
    onSuccess: (r) => toast.success(`Permintaan sinkronisasi folder dikirim ke ${r.count} PC.`),
    onError: (e) => toast.error(errMessage(e)),
  });

  const saveSettings = trpc.fbmam.updateSettings.useMutation({
    onSuccess: async () => {
      toast.success("Pengaturan disimpan.");
      await utils.fbmam.invalidate();
    },
    onError: (e) => toast.error(errMessage(e)),
  });

  const serverUrl = window.location.origin;
  const pairJson = pairing ? JSON.stringify({ serverUrl, code: pairing.code }, null, 2) : "";
  const remainSec = pairing ? Math.max(0, Math.floor((new Date(pairing.expiresAt).getTime() - nowMs) / 1000)) : 0;
  const activeDevices = (devices ?? []).filter((d) => !d.revoked);
  const folderDeviceNames = new Map((devices ?? []).map((d) => [d.id, d.name || d.machineName]));

  return (
    <div className="space-y-6">
      {/* Installer hero */}
      <section className="panel-surface scanline-banner rounded-xl p-5 sm:p-7">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-6">
          <div className="max-w-2xl space-y-3">
            <span className="inline-flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-mono text-[11px] text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" /> v2.0.0 • DEVICE TOKEN DPAPI • KODE PAIRING SEKALI PAKAI
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-paper">FBMAM Runner 2.0 — Windows Installer (.exe)</h2>
            <p className="text-sm text-mist leading-relaxed">
              C# WinForms .NET 8 self-contained (tanpa instal .NET manual). Installer NSIS Bahasa Indonesia memasang per-pengguna ke{" "}
              <code className="font-mono text-xs text-cyan-300">%LOCALAPPDATA%\Programs\FBMAM</code> tanpa hak Admin, menutup runner lama saat upgrade, dan uninstall opsional tidak menghapus cookie sesi kecuali checkbox-nya Anda centang.
            </p>
            <div className="rounded-lg border border-amber-500/25 bg-amber-500/[0.05] p-3 text-xs text-amber-200/90 leading-relaxed flex gap-2.5">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                <strong>Catatan SmartScreen:</strong> build ini tidak ditandatangani sertifikat publik. Saat Windows menampilkan peringatan, klik <strong>More info → Run anyway</strong>. Bila Anda punya sertifikat <code className="font-mono">.pfx</code>, jalankan <code className="font-mono">installer/build-windows.ps1</code> dengan env <code className="font-mono">FBMAM_PFX_PATH</code> atau workflow GitHub Actions (sudah disediakan di Source ZIP & repo) untuk menandatangani otomatis.
              </span>
            </div>
          </div>
          <div className="flex flex-col gap-2.5 shrink-0 w-full xl:w-80">
            <Button type="button" onClick={() => downloadFileFromUrl("/installer/FBMAM-Setup-2.0.0.exe")} className="min-h-12 bg-cyan-400 text-slate-950 hover:bg-cyan-300 font-bold px-5">
              <MonitorDown className="mr-2 h-5 w-5" /> Unduh Installer Setup (.exe)
            </Button>
            <Button type="button" variant="outline" onClick={() => downloadFileFromUrl("/installer/FBMAM-Runner-Portable-2.0.0.zip")} className="min-h-11 border-hairline bg-panelAlt hover:bg-panel text-paper text-xs">
              <Download className="mr-2 h-4 w-4 text-emerald-300" /> Versi Portable (.zip tanpa instal)
            </Button>
            <Button type="button" variant="outline" onClick={() => downloadFileFromUrl("/installer/FBMAM-Runner-Source.zip")} className="min-h-11 border-hairline bg-panelAlt hover:bg-panel text-mist text-xs">
              <Download className="mr-2 h-4 w-4 text-cyan-300" /> Source C# Lengkap + CI + Script Build
            </Button>
            <p className="font-mono text-[10px] text-slate-400 break-all">SHA-256 Setup: {SETUP_SHA256}</p>
            <p className="font-mono text-[10px] text-slate-500 break-all">SHA-256 Portable: {PORTABLE_SHA256}</p>
          </div>
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-5">
        {/* Pairing code generator */}
        <section className="xl:col-span-3 panel-surface rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h3 className="font-semibold text-paper flex items-center gap-2"><KeyRound className="h-4 w-4 text-cyan-300" /> Hubungkan PC Baru (Kode Pairing Sekali Pakai)</h3>
              <p className="text-xs text-mist mt-1">Berlaku 10 menit, 1 kali pakai. Aman dibagikan ke admin PC — tidak ada kunci statis yang dipakai semua PC.</p>
            </div>
            <Button type="button" onClick={() => createCode.mutate({ label: pairLabel.trim() || undefined })} disabled={createCode.isPending} className="min-h-11 bg-cyan-400 text-slate-950 hover:bg-cyan-300 font-semibold text-xs">
              <Plus className="mr-1.5 h-4 w-4" /> Buat Kode Pairing
            </Button>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pairLabel" className="text-xs text-mist">Label komputer (opsional, contoh: PC Kantor Lantai 2)</Label>
            <Input id="pairLabel" value={pairLabel} onChange={(e) => setPairLabel(e.target.value)} placeholder="Otomatis memakai nama komputer bila kosong" className="h-11 bg-panelAlt border-input text-xs" />
          </div>

          {pairing ? (
            <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/[0.04] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="font-mono text-2xl sm:text-3xl font-bold tracking-widest text-cyan-200 select-all">{pairing.code}</p>
                <span className={`font-mono text-xs ${remainSec > 0 ? "text-amber-300" : "text-red-400"}`}>
                  {remainSec > 0 ? `Sisa ${Math.floor(remainSec / 60)}:${String(remainSec % 60).padStart(2, "0")}` : "Kedaluwarsa — buat kode baru"}
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Button type="button" variant="outline" onClick={() => copyText(pairing.code, "Kode pairing disalin")} className="min-h-11 border-hairline bg-panelAlt text-xs">
                  <Copy className="mr-1.5 h-3.5 w-3.5" /> Salin Kode
                </Button>
                <Button type="button" onClick={() => copyText(pairJson, "Pairing JSON disalin — Tempel di tab Koneksi Runner")} className="min-h-11 bg-cyan-400/15 border border-cyan-500/30 text-cyan-200 hover:bg-cyan-400/25 text-xs">
                  <Copy className="mr-1.5 h-3.5 w-3.5" /> Salin Pairing JSON
                </Button>
                <Button type="button" variant="outline" onClick={() => downloadText("fbmam-pairing.json", pairJson, "application/json")} className="min-h-11 border-hairline bg-panelAlt text-xs sm:col-span-2">
                  <FileJson className="mr-1.5 h-3.5 w-3.5" /> Unduh File Pairing (.json)
                </Button>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-hairline bg-background/40 p-5 text-center text-xs text-mist">
              Klik <strong>Buat Kode Pairing</strong> di atas untuk menghasilkan kode <code className="font-mono text-cyan-300">XXXXX-XXXXX</code> baru.
            </div>
          )}

          <ol className="text-xs text-mist space-y-1.5 list-decimal pl-4 leading-relaxed">
            <li>Di dashboard ini klik <strong>Buat Kode Pairing</strong>. URL Server yang otomatis dipakai: <code className="font-mono text-cyan-300 break-all">{serverUrl}</code>.</li>
            <li>Di aplikasi Runner Windows tab <strong>Koneksi & PC Ini</strong>: ketik Kode Pairing (atau klik <strong>Tempel Pairing JSON</strong> / <strong>Impor File .json</strong>).</li>
            <li>Klik <strong>Hubungkan / Pairing PC Ini</strong>. Token perangkat akan disimpan terenkripsi DPAPI di Windows dan langsung muncul di daftar perangkat.</li>
          </ol>
          <p className="text-xs text-amber-200/80 bg-amber-500/[0.06] border border-amber-500/20 rounded-lg p-3 leading-relaxed">
            <strong>Catatan upgrade dari v1.0:</strong> Runner v1 tidak lagi kompatibel dengan endpoint token perangkat. Instal Setup 2.0 di atas runner lama (otomatis menutup & meng-upgrade) lalu pairing sekali dengan kode baru. Cookie browser akun tidak hilang.
          </p>
        </section>

        {/* Settings */}
        <section className="xl:col-span-2 panel-surface rounded-xl p-5 space-y-4">
          <div className="rounded-lg border border-hairline bg-background/60 p-3.5 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-paper">Status Runner Windows</p>
              <p className="font-mono text-[11px] text-mist mt-1">
                {ov?.runnerOnline ? `${ov.onlineDeviceCount} PC online — ${ov.runnerMachine}` : "Belum ada runner online"}
              </p>
            </div>
            <span className={`inline-flex items-center gap-1.5 font-mono text-[11px] ${ov?.runnerOnline ? "text-emerald-300" : "text-slate-400"}`}>
              <span className={`h-2 w-2 rounded-full ${ov?.runnerOnline ? "bg-emerald-400 animate-status-pulse" : "bg-slate-500"}`} />
              {ov?.runnerOnline ? "ONLINE" : "OFFLINE"}
            </span>
          </div>
          <h3 className="text-base font-semibold text-paper">Pengaturan Global Runner & Retensi</h3>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5 col-span-2">
              <Label htmlFor="maxCon" className="text-xs text-mist">Default maks. tugas non-manual bersamaan (1–10)</Label>
              <Input id="maxCon" type="number" min={1} max={10} value={maxConcurrent} onChange={(e) => setMaxConcurrent(Number(e.target.value))} className="h-11 bg-panelAlt border-input font-mono" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dMin" className="text-xs text-mist">Jeda min (detik)</Label>
              <Input id="dMin" type="number" min={1} max={120} value={delayMin} onChange={(e) => setDelayMin(Number(e.target.value))} className="h-11 bg-panelAlt border-input font-mono" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dMax" className="text-xs text-mist">Jeda maks (detik)</Label>
              <Input id="dMax" type="number" min={1} max={300} value={delayMax} onChange={(e) => setDelayMax(Number(e.target.value))} className="h-11 bg-panelAlt border-input font-mono" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mTime" className="text-xs text-mist">Batas tunggu manual (menit)</Label>
              <Input id="mTime" type="number" min={3} max={120} value={manualTimeoutMin} onChange={(e) => setManualTimeoutMin(Number(e.target.value))} className="h-11 bg-panelAlt border-input font-mono" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="retDays" className="text-xs text-mist">Retensi log & tugas lama (hari)</Label>
              <Input id="retDays" type="number" min={1} max={365} value={retentionDays} onChange={(e) => setRetentionDays(Number(e.target.value))} className="h-11 bg-panelAlt border-input font-mono" />
            </div>
          </div>
          <Button
            type="button"
            disabled={saveSettings.isPending}
            onClick={() => saveSettings.mutate({ maxConcurrent, humanDelayMinSec: delayMin, humanDelayMaxSec: delayMax, manualTimeoutMin, retentionDays })}
            className="min-h-11 w-full bg-panelAlt hover:bg-hairline text-cyan-200 border border-cyan-500/30 text-xs"
          >
            Simpan Pengaturan
          </Button>
          <p className="text-[11px] text-slate-400 leading-relaxed">Tugas berstatus "Menunggu Aksi Manual" tidak dihitung dalam slot browser aktif — tugas lain di PC yang sama tetap bisa berjalan.</p>
        </section>
      </div>

      {/* Devices */}
      <section className="panel-surface rounded-xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-hairline flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold text-paper flex items-center gap-2"><Monitor className="h-4 w-4 text-cyan-300" /> Perangkat Komputer Terpasangkan ({activeDevices.length})</h3>
            <p className="text-xs text-mist mt-0.5">Online bila heartbeat terakhir kurang dari 75 detik. Mencabut perangkat langsung mematikan token perangkat tersebut di server.</p>
          </div>
          <Button type="button" variant="outline" onClick={() => utils.fbmam.listDevices.invalidate()} className="min-h-11 border-hairline bg-panelAlt text-xs">
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Refresh
          </Button>
        </div>
        <div className="divide-y divide-hairline">
          {activeDevices.map((d) => {
            const edit = devEdits[d.id] ?? { name: d.name, maxConcurrent: d.maxConcurrent };
            return (
              <div key={d.id} className="p-4 sm:px-5 flex flex-col xl:flex-row xl:items-center gap-4">
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  <span className={`mt-2 h-2.5 w-2.5 rounded-full shrink-0 ${d.revoked ? "bg-red-500" : d.online ? "bg-emerald-400 animate-status-pulse" : "bg-slate-500"}`} />
                  <div className="min-w-0 space-y-1">
                    <p className="font-semibold text-paper text-sm">
                      PC #{d.id} — {d.name || d.machineName}{" "}
                      <span className={`font-mono text-[10px] ml-1 ${d.revoked ? "text-red-400" : d.online ? "text-emerald-300" : "text-slate-400"}`}>
                        {d.revoked ? "DICABUT" : d.online ? "ONLINE" : "OFFLINE"}
                      </span>
                    </p>
                    <p className="font-mono text-[11px] text-slate-400">Mesin: {d.machineName} • v{d.version} • Browser aktif: {d.activeBrowsers} • Terakhir terlihat: {fmtTime(d.lastSeenAt)}</p>
                    <p className="font-mono text-[10px] text-slate-500">IP terakhir: {d.lastIp || "—"} • Terdaftar: {fmtTime(d.createdAt)}</p>
                  </div>
                </div>
                {!d.revoked && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      aria-label={`Nama PC ${d.id}`}
                      value={edit.name}
                      onChange={(e) => setDevEdits((prev) => ({ ...prev, [d.id]: { ...edit, name: e.target.value } }))}
                      className="h-11 w-40 bg-panelAlt border-input text-xs"
                    />
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-mono text-slate-400">Slot:</span>
                      <Input
                        aria-label={`Maksimum tugas PC ${d.id}`}
                        type="number" min={1} max={10}
                        value={edit.maxConcurrent}
                        onChange={(e) => setDevEdits((prev) => ({ ...prev, [d.id]: { ...edit, maxConcurrent: Number(e.target.value) } }))}
                        className="h-11 w-16 bg-panelAlt border-input font-mono text-xs"
                      />
                    </div>
                    <Button type="button" size="sm" onClick={() => updateDev.mutate({ id: d.id, name: edit.name.trim() || d.name, maxConcurrent: Math.max(1, Math.min(10, edit.maxConcurrent)) })} className="min-h-11 bg-cyan-400/15 border border-cyan-500/30 text-cyan-200 text-xs">
                      Simpan
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => { if (confirm(`Cabut akses PC "${d.name}"? Runner di PC itu tidak akan bisa mengambil tugas lagi sampai di-pairing ulang.`)) revokeDev.mutate({ id: d.id }); }} className="min-h-11 border-red-500/30 bg-red-500/10 text-red-200 text-xs">
                      <Trash2 className="mr-1 h-3.5 w-3.5" /> Cabut
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
          {!activeDevices.length && <div className="p-8 text-center text-sm text-mist">Belum ada perangkat dipasangkan. Buat kode pairing di atas.</div>}
        </div>
      </section>

      {/* Media folder library */}
      <section className="panel-surface rounded-xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-hairline flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold text-paper">Perpustakaan Folder dari PC (Preset Foto & Sampul)</h3>
            <p className="text-xs text-mist mt-0.5">Daftar folder beserta jumlah dan nama file yang dikirim oleh Runner v2. File gambar tetap tersimpan di PC Anda — tidak diupload ke server.</p>
          </div>
          <Button type="button" variant="outline" disabled={syncFolders.isPending || !activeDevices.length} onClick={() => syncFolders.mutate({})} className="min-h-11 border-emerald-500/30 bg-emerald-500/10 text-emerald-200 text-xs">
            <FolderSync className="mr-1.5 h-3.5 w-3.5" /> Minta Semua PC Sinkronkan Folder
          </Button>
        </div>
        <div className="divide-y divide-hairline">
          {(folders ?? []).map((f) => (
            <div key={f.id} className="px-4 sm:px-5 py-3 flex flex-wrap items-center gap-3 text-xs">
              <span className={`rounded border px-2 py-1 font-mono text-[10px] ${f.kind === "avatar" ? "border-emerald-500/30 text-emerald-300" : f.kind === "cover" ? "border-cyan-500/30 text-cyan-300" : "border-purple-500/30 text-purple-300"}`}>
                {f.kind.toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-paper">{f.label}</p>
                <p className="font-mono text-[11px] text-slate-400 break-all">{f.folderPath}</p>
              </div>
              <div className="font-mono text-[11px] text-mist text-right">
                <p>{f.fileCount} file • PC #{f.deviceId} ({folderDeviceNames.get(f.deviceId) ?? "-"})</p>
                <p className="text-[10px] text-slate-500">Disinkron: {fmtTime(f.lastSyncedAt)}</p>
              </div>
            </div>
          ))}
          {!folders?.length && (
            <p className="p-6 text-center text-xs text-mist">Belum ada preset folder tersinkron. Tambahkan di Runner tab "Perpustakaan Folder" lalu klik Sinkronkan.</p>
          )}
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <div className="panel-surface rounded-xl p-5">
          <h3 className="font-semibold text-emerald-300 flex items-center gap-2 text-sm"><CheckCircle2 className="h-4 w-4" /> Dijalankan oleh Runner v2</h3>
          <ul className="mt-4 space-y-2.5 text-xs text-mist leading-relaxed list-disc pl-4">
            <li>Login browser dengan profil Chrome/Edge terpisah per UID, proxy & autentikasi proxy per akun.</li>
            <li>Preflight proxy (cek IP keluar sebelum password dikirim), cepat gagal untuk <code className="font-mono">PASSWORD_SALAH</code> / <code className="font-mono">PROXY_MATI</code>.</li>
            <li>TOTP 2FA dengan sinkronisasi jam server (maksimal percobaan terbatas, lalu beralih ke manual dengan Tab Pendamping).</li>
            <li>Upload foto & sampul unik per batch dengan pratinjau pasangan terkunci, verifikasi dialog tertutup.</li>
            <li>Deteksi browser ditutup manual, lease 3 menit dengan heartbeat, pengembalian tugas yatim ke antrean (maks 3 percobaan).</li>
            <li>Konfirmasi resume via <code className="font-mono">resumeCount</code> yang diverifikasi runner — tanpa tebakan timer 12 detik.</li>
          </ul>
        </div>
        <div className="panel-surface rounded-xl p-5 border-amber-500/25">
          <h3 className="font-semibold text-amber-300 flex items-center gap-2 text-sm"><XCircle className="h-4 w-4" /> Sengaja Dibatasi / Konfirmasi Manual</h3>
          <ul className="mt-4 space-y-2.5 text-xs text-mist leading-relaxed list-disc pl-4">
            <li><strong>CAPTCHA & checkpoint</strong>: diselesaikan manual terpandu (Tab Pendamping + suara + fokus jendela). Tidak ada solver atau bypass otomatis.</li>
            <li><strong>Ganti / hapus email</strong>: email target diisi ke form tanpa submit akhir; kata sandi FB & konfirmasi akhir tetap manual oleh Anda.</li>
            <li><strong>Auto komen acak, auto-like beranda, auto-tonton Reels</strong>: tidak disertakan karena merupakan rekayasa engagement lintas akun (*seeding*).</li>
          </ul>
        </div>
      </section>
    </div>
  );
}
