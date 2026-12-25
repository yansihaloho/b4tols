import { useState } from "react";
import { Globe, Monitor, Network, Play, Power, RefreshCw, Search, Shield } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { StatusPill } from "@/components/StatusPill";
import { DeviceTargetSelect } from "@/components/DeviceTargetSelect";
import { toast } from "sonner";
import { errMessage } from "@/lib/helpers";
import type { JobType } from "@contracts/types";

export default function Sessions() {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [targetDeviceId, setTargetDeviceId] = useState<number | null>(null);
  const { data } = trpc.fbmam.listAccounts.useQuery({ pageSize: 200 }, { refetchInterval: 8000 });
  const rows = (data?.rows ?? []).filter(
    (r) => !search || r.uid.includes(search) || r.email.toLowerCase().includes(search.toLowerCase()) || r.proxy.toLowerCase().includes(search.toLowerCase()),
  );

  const utils = trpc.useUtils();
  const enqueue = trpc.fbmam.enqueueJobs.useMutation({
    onSuccess: async (r) => {
      toast.success(`${r.count} tugas dikirim ke runner. Maksimum browser berjalan bersamaan mengikuti pengaturan runner.`);
      await utils.fbmam.invalidate();
    },
    onError: (e) => toast.error(errMessage(e)),
  });

  const run = (ids: number[], type: JobType) => {
    if (!ids.length) return toast.error("Pilih minimal satu akun dulu.");
    enqueue.mutate({ accountIds: ids, type, targetDeviceId });
  };

  const selectedIds = Array.from(selected);
  const targetIds = selectedIds.length ? selectedIds : rows.map((r) => r.id);

  return (
    <div className="space-y-5">
      <section className="panel-surface rounded-xl p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="text-lg font-semibold text-paper">Profil Browser Terisolasi per Akun</h2>
            <p className="text-xs sm:text-sm text-mist mt-1 leading-relaxed">
              Setiap UID mendapat folder profil Chrome/Edge tersendiri di Windows: <code className="font-mono text-xs text-cyan-300">%LOCALAPPDATA%\FBMAM\Profiles\&lt;UID&gt;</code> dengan proxy masing-masing. Cookies & sesi tersimpan permanen di PC Anda.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => run(targetIds, "login")}
              disabled={!targetIds.length || enqueue.isPending}
              className="min-h-11 bg-cyan-400 text-slate-950 hover:bg-cyan-300 font-semibold"
            >
              <Play className="mr-2 h-4 w-4" /> {selectedIds.length ? `Login ${selectedIds.length} Terpilih` : `Login Semua (${targetIds.length})`}
            </Button>
          </div>
        </div>

        <div className="mt-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter UID, email, proxy…" className="pl-9 h-11 bg-background/60 border-input" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => run(targetIds, "check_session")} className="min-h-11 border-hairline bg-panelAlt text-paper text-xs">
              <RefreshCw className="mr-1.5 h-3.5 w-3.5 text-cyan-300" /> Cek Sesi
            </Button>
            <Button type="button" variant="outline" onClick={() => run(selectedIds, "check_proxy")} disabled={!selectedIds.length} className="min-h-11 border-hairline bg-panelAlt text-paper text-xs">
              <Network className="mr-1.5 h-3.5 w-3.5 text-emerald-300" /> Cek Proxy & IP
            </Button>
            <Button type="button" variant="outline" onClick={() => run(selectedIds, "close_browser")} disabled={!selectedIds.length} className="min-h-11 border-hairline bg-panelAlt text-paper text-xs">
              <Power className="mr-1.5 h-3.5 w-3.5 text-amber-300" /> Tutup Browser Terpilih
            </Button>
            <label className="inline-flex items-center gap-2 text-xs text-mist px-2 min-h-11 cursor-pointer">
              <Checkbox checked={rows.length > 0 && selected.size === rows.length} onCheckedChange={(v) => setSelected(v ? new Set(rows.map((r) => r.id)) : new Set())} />
              Pilih semua
            </label>
          </div>
        </div>
        <div className="mt-4 max-w-md">
          <DeviceTargetSelect value={targetDeviceId} onChange={setTargetDeviceId} />
        </div>
      </section>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {rows.map((a) => (
          <article key={a.id} className={`panel-surface rounded-xl p-4 flex flex-col gap-3 ${selected.has(a.id) ? "ring-1 ring-cyan-400/50 border-cyan-500/40" : ""}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <Checkbox className="mt-1" checked={selected.has(a.id)} onCheckedChange={() => {
                  const next = new Set(selected);
                  if (next.has(a.id)) next.delete(a.id); else next.add(a.id);
                  setSelected(next);
                }} aria-label={`Pilih profil ${a.uid}`} />
                <div className="min-w-0">
                  <p className="font-mono text-sm font-semibold text-paper truncate">{a.uid}</p>
                  <p className="font-mono text-xs text-mist truncate">{a.email || "-"}</p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded border border-hairline bg-panelAlt px-2 py-1 font-mono text-[10px] text-cyan-200 shrink-0">
                <Monitor className="h-3 w-3" /> {a.browser.toUpperCase()}
              </span>
            </div>

            <div className="rounded-lg bg-background/60 border border-hairline p-3 space-y-2 font-mono text-[11px]">
              <p className="flex items-center gap-2 text-slate-400">
                <Globe className="h-3.5 w-3.5 text-cyan-300 shrink-0" />
                <span className="truncate" title={a.proxy || "IP lokal tanpa proxy"}>{a.proxy || "IP lokal (tanpa proxy)"}</span>
              </p>
              <p className="flex items-center gap-2 text-slate-400">
                <Shield className="h-3.5 w-3.5 text-emerald-300 shrink-0" />
                <span className="truncate">Profiles\{'\u200b'}{a.uid}</span>
              </p>
            </div>

            <div className="flex items-center justify-between gap-2">
              <StatusPill status={a.status} />
              {a.lastLoginAt && <span className="font-mono text-[10px] text-slate-500">Login: {new Date(a.lastLoginAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}</span>}
            </div>
            {a.statusMessage && <p className="text-xs text-mist line-clamp-2 leading-relaxed">{a.statusMessage}</p>}

            <div className="grid grid-cols-3 gap-2 pt-1 mt-auto">
              <Button type="button" onClick={() => run([a.id], "login")} className="min-h-11 bg-cyan-400/15 text-cyan-200 hover:bg-cyan-400/25 border border-cyan-500/25 text-xs font-semibold px-2">
                Buka / Login
              </Button>
              <Button type="button" variant="outline" onClick={() => run([a.id], "check_session")} className="min-h-11 border-hairline bg-transparent text-xs px-2">
                Cek Sesi
              </Button>
              <Button type="button" variant="outline" onClick={() => run([a.id], "close_browser")} className="min-h-11 border-hairline bg-transparent text-xs text-amber-200 px-2">
                Tutup
              </Button>
            </div>
          </article>
        ))}
      </div>

      {!rows.length && (
        <div className="panel-surface rounded-xl p-12 text-center text-sm text-mist">
          {rows.length === 0 && (data?.rows.length ? "Tidak ada profil yang cocok dengan pencarian." : "Belum ada akun terdaftar. Tambahkan akun terlebih dahulu di menu Data Akun.")}
        </div>
      )}
    </div>
  );
}
