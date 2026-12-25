import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import {
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  FolderUp,
  KeyRound,
  ListChecks,
  LogIn,
  Mail,
  Network,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  UserCog,
  type LucideIcon,
} from "lucide-react";
import { trpc } from "@/providers/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
import { StatusPill } from "@/components/StatusPill";
import { TotpCell } from "@/components/TotpCell";
import { AccountFormDialog, ImportDialog } from "@/components/AccountDialogs";
import { EditProfileJobDialog, EmailJobDialog, MediaJobDialog } from "@/components/JobDialogs";
import { DeviceTargetSelect } from "@/components/DeviceTargetSelect";
import { ACCOUNT_STATUS_META, JOB_TYPE_META, formatAccountLine } from "@contracts/fbmam";
import type { JobType } from "@contracts/types";
import { copyText, downloadFromUrl, errMessage } from "@/lib/helpers";
import { toast } from "sonner";
import type { MaskedAccount } from "@/lib/types";

export default function Accounts() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [group, setGroup] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [targetDeviceId, setTargetDeviceId] = useState<number | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<MaskedAccount | null>(null);
  const [importOpen, setImportOpen] = useState(searchParams.get("import") === "1");
  const [mediaFor, setMediaFor] = useState<number[] | null>(null);
  const [editProfFor, setEditProfFor] = useState<MaskedAccount[] | null>(null);
  const [emailFor, setEmailFor] = useState<number[] | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [revealedPw, setRevealedPw] = useState<Record<number, string>>({});
  const [selectingFiltered, setSelectingFiltered] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => { setPage(1); }, [debouncedSearch, group, status, pageSize]);

  useEffect(() => {
    if (searchParams.get("import") === "1") {
      setImportOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete("import");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const listQuery = trpc.fbmam.listAccounts.useQuery(
    { search: debouncedSearch || undefined, group: group || undefined, status: status || undefined, page, pageSize },
    { refetchInterval: 20000 },
  );
  const rows = useMemo(() => listQuery.data?.rows ?? [], [listQuery.data?.rows]);
  const total = listQuery.data?.total ?? 0;
  const groups = listQuery.data?.groups ?? [];
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const utils = trpc.useUtils();
  const totpIds = useMemo(() => rows.filter((r) => r.hasTwoFa).map((r) => r.id), [rows]);
  const totpQ = trpc.fbmam.totpBatch.useQuery(
    { ids: totpIds },
    { enabled: totpIds.length > 0, refetchInterval: 15000 },
  );
  const totpMap = useMemo(() => {
    const out: Record<number, { code: string; remainingSec: number; valid: boolean; receivedAt: number }> = {};
    const now = Date.now();
    for (const [k, v] of Object.entries(totpQ.data?.codes ?? {})) {
      out[Number(k)] = { code: v.code, remainingSec: v.remainingSec, valid: v.valid, receivedAt: now };
    }
    return out;
  }, [totpQ.data, totpQ.dataUpdatedAt]);

  const enqueue = trpc.fbmam.enqueueJobs.useMutation({
    onSuccess: async (r, vars) => {
      toast.success(`${r.count} tugas "${JOB_TYPE_META[vars.type] ?? vars.type}" diantrekan${vars.targetDeviceId ? ` ke PC #${vars.targetDeviceId}` : ""}.`);
      await utils.fbmam.invalidate();
    },
    onError: (e) => toast.error(errMessage(e)),
  });

  const del = trpc.fbmam.deleteAccounts.useMutation({
    onSuccess: async () => {
      toast.success("Akun terpilih dihapus.");
      setDeleteOpen(false);
      setSelected(new Set());
      await utils.fbmam.invalidate();
    },
    onError: (e) => toast.error(errMessage(e)),
  });

  const bulkAssign = trpc.fbmam.bulkAssign.useMutation({
    onSuccess: async () => {
      toast.success("PC favorit diterapkan ke akun terpilih.");
      await utils.fbmam.invalidate();
    },
    onError: (e) => toast.error(errMessage(e)),
  });

  const selectedIds = useMemo(() => Array.from(selected), [selected]);
  const selectedAccounts = useMemo(() => rows.filter((r) => selected.has(r.id)), [rows, selected]);
  const allPageSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));

  function toggleOne(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function togglePage() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allPageSelected) rows.forEach((r) => next.delete(r.id));
      else rows.forEach((r) => next.add(r.id));
      return next;
    });
  }

  async function selectAllFiltered() {
    setSelectingFiltered(true);
    try {
      const res = await utils.fbmam.resolveAccountIds.fetch({
        search: debouncedSearch || undefined,
        group: group || undefined,
        status: status || undefined,
      });
      setSelected(new Set(res.ids));
      toast.success(`${res.ids.length} akun dari seluruh halaman hasil filter dipilih.`);
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setSelectingFiltered(false);
    }
  }

  async function runJob(ids: number[], type: JobType, options?: Record<string, unknown>) {
    if (!ids.length) return toast.error("Pilih minimal satu akun terlebih dahulu.");
    try {
      await enqueue.mutateAsync({ accountIds: ids, type, targetDeviceId, options });
    } catch {
      // handled in onError
    }
  }

  async function toggleReveal(a: MaskedAccount) {
    if (revealedPw[a.id]) {
      setRevealedPw((prev) => {
        const n = { ...prev };
        delete n[a.id];
        return n;
      });
      return;
    }
    try {
      const c = await utils.fbmam.getAccountCredentials.fetch({ id: a.id, field: "password" });
      setRevealedPw((prev) => ({ ...prev, [a.id]: c.password }));
      setTimeout(() => {
        setRevealedPw((prev) => {
          const n = { ...prev };
          delete n[a.id];
          return n;
        });
      }, 25_000);
    } catch (e) {
      toast.error(errMessage(e));
    }
  }

  async function copyRow(a: MaskedAccount) {
    try {
      const c = await utils.fbmam.getAccountCredentials.fetch({ id: a.id, field: "both" });
      const line = formatAccountLine({ ...a, password: c.password, twoFaSecret: c.twoFaSecret });
      await copyText(line, `Baris UID ${a.uid} disalin (tercatat di audit log)`);
    } catch (e) {
      toast.error(errMessage(e));
    }
  }

  async function doExport(mode: "standard" | "full") {
    setExporting(true);
    try {
      const params = new URLSearchParams({ mode });
      if (selectedIds.length > 0 && selectedIds.length <= 300) {
        params.set("ids", selectedIds.join(","));
      } else {
        if (selectedIds.length > 300) toast.info("Memilih filter aktif untuk ekspor massal (>300 akun terpilih agar URL tidak terlalu panjang).");
        if (debouncedSearch) params.set("search", debouncedSearch);
        if (group) params.set("group", group);
        if (status) params.set("status", status);
      }
      await downloadFromUrl(`/api/accounts/export?${params.toString()}`, `fbmam-ekspor.txt`);
      toast.success("File ekspor berhasil diunduh (format streaming UID|PASSWORD|2FA|EMAIL).");
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setExporting(false);
    }
  }

  const pageNumbers = useMemo(() => {
    const nums: number[] = [];
    const start = Math.max(1, Math.min(page - 2, totalPages - 4));
    for (let i = start; i <= Math.min(totalPages, start + 4); i++) nums.push(i);
    return nums;
  }, [page, totalPages]);

  const inputCls = "bg-panelAlt border-input h-11 text-sm";

  return (
    <div className="space-y-5">
      {/* Header & Filters */}
      <section className="panel-surface rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-paper">Data Akun</h2>
            <p className="text-xs text-mist mt-1">
              Kredensial disimpan terenkripsi AES-256-GCM di server dan disembunyikan dari daftar — setiap pengambilan/copy password tercatat di audit log.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => { setEditing(null); setFormOpen(true); }} className="min-h-11 bg-cyan-400 text-slate-950 hover:bg-cyan-300 font-semibold text-xs">
              <Plus className="mr-1.5 h-4 w-4" /> Tambah Akun
            </Button>
            <Button type="button" variant="outline" onClick={() => setImportOpen(true)} className="min-h-11 border-cyan-500/30 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20 text-xs">
              <Upload className="mr-1.5 h-4 w-4" /> Impor Massal
            </Button>
            <Button type="button" variant="outline" disabled={exporting} onClick={() => doExport("standard")} className="min-h-11 border-hairline bg-panelAlt text-paper text-xs">
              <Download className="mr-1.5 h-3.5 w-3.5 text-emerald-300" /> Ekspor .txt
            </Button>
            <Button type="button" variant="outline" disabled={exporting} onClick={() => doExport("full")} className="min-h-11 border-hairline bg-panelAlt text-paper text-xs" title="Menyertakan kolom proxy & folder di akhir baris">
              <Download className="mr-1.5 h-3.5 w-3.5 text-cyan-300" /> Ekspor Lengkap
            </Button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari UID, email, proxy, catatan…" className={`${inputCls} font-mono text-xs`} aria-label="Cari akun" />
          <Select value={group || "all"} onValueChange={(v) => setGroup(v === "all" ? "" : v)}>
            <SelectTrigger className={inputCls} aria-label="Filter grup"><SelectValue placeholder="Semua Grup" /></SelectTrigger>
            <SelectContent className="bg-panelAlt border-hairline text-paper">
              <SelectItem value="all">Semua Grup</SelectItem>
              {groups.map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={status || "all"} onValueChange={(v) => setStatus(v === "all" ? "" : v)}>
            <SelectTrigger className={inputCls} aria-label="Filter status"><SelectValue placeholder="Semua Status" /></SelectTrigger>
            <SelectContent className="bg-panelAlt border-hairline text-paper">
              <SelectItem value="all">Semua Status</SelectItem>
              {Object.entries(ACCOUNT_STATUS_META).map(([k, m]) => <SelectItem key={k} value={k}>{m.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <div className="flex items-center gap-2">
            <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
              <SelectTrigger className={inputCls} aria-label="Baris per halaman"><SelectValue /></SelectTrigger>
              <SelectContent className="bg-panelAlt border-hairline text-paper">
                {[25, 50, 100, 200].map((n) => <SelectItem key={n} value={String(n)}>{n} / halaman</SelectItem>)}
              </SelectContent>
            </Select>
            {(search || group || status) && (
              <Button type="button" variant="ghost" onClick={() => { setSearch(""); setGroup(""); setStatus(""); }} className="min-h-11 text-xs text-cyan-300 shrink-0 px-2">
                Reset
              </Button>
            )}
          </div>
        </div>
      </section>

      {/* Bulk Actions */}
      <section className="panel-surface rounded-xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col xl:flex-row xl:items-end gap-3.5">
          <div className="w-full xl:w-96 shrink-0">
            <DeviceTargetSelect value={targetDeviceId} onChange={setTargetDeviceId} label="Target PC untuk Aksi Massal" />
          </div>
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <Button type="button" variant="outline" disabled={selectingFiltered} onClick={selectAllFiltered} className="min-h-11 border-emerald-500/30 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20 text-xs">
              <CheckSquare className="mr-1.5 h-3.5 w-3.5" /> {selectingFiltered ? "Memilih…" : `Pilih Semua Hasil Filter (${total})`}
            </Button>
            <Button type="button" variant="outline" disabled={!rows.length} onClick={() => setSelected(new Set(rows.map((r) => r.id)))} className="min-h-11 border-hairline bg-panelAlt text-mist text-xs">
              Pilih Halaman Ini ({rows.length})
            </Button>
            {selected.size > 0 && (
              <>
                <span className="rounded-md bg-cyan-400/15 border border-cyan-400/30 px-2.5 py-1.5 font-mono text-xs text-cyan-200 font-semibold">{selected.size} terpilih</span>
                <button type="button" onClick={() => setSelected(new Set())} className="min-h-11 px-2 text-xs text-mist hover:text-paper cursor-pointer">Batal pilih</button>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2 pt-1 border-t border-hairline">
          <BulkBtn icon={LogIn} label="Login + 2FA" disabled={!selectedIds.length || enqueue.isPending} onClick={() => runJob(selectedIds, "login")} />
          <BulkBtn icon={RefreshCw} label="Cek Sesi" disabled={!selectedIds.length || enqueue.isPending} onClick={() => runJob(selectedIds, "check_session")} />
          <BulkBtn icon={Network} label="Cek Proxy & IP" disabled={!selectedIds.length || enqueue.isPending} onClick={() => runJob(selectedIds, "check_proxy")} />
          <BulkBtn icon={FolderUp} label="Upload Foto & Sampul" disabled={!selectedIds.length} onClick={() => setMediaFor(selectedIds)} />
          <BulkBtn icon={UserCog} label="Edit Info Profil" disabled={!selectedIds.length} onClick={() => setEditProfFor(selectedAccounts)} />
          <BulkBtn icon={Mail} label="Ganti / Buka Email" disabled={!selectedIds.length} onClick={() => setEmailFor(selectedIds)} />
          <BulkBtn icon={Power} label="Tutup Browser" disabled={!selectedIds.length || enqueue.isPending} onClick={() => runJob(selectedIds, "close_browser")} />
          <BulkBtn icon={ListChecks} label="PC Favorit" disabled={!selectedIds.length || targetDeviceId === null} onClick={() => bulkAssign.mutate({ ids: selectedIds, preferredDeviceId: targetDeviceId })} />
          <BulkBtn icon={Trash2} label="Hapus" danger disabled={!selectedIds.length} onClick={() => setDeleteOpen(true)} />
        </div>
        {targetDeviceId !== null && selectedIds.length > 0 && (
          <p className="font-mono text-[11px] text-cyan-300/80">Tip: "PC Favorit" menyetel PC #{targetDeviceId} sebagai preferensi akun terpilih agar tugas tanpa target selalu dijalankan di PC tersebut.</p>
        )}
      </section>

      {/* Desktop Table */}
      <section className="hidden lg:block panel-surface rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-panelAlt/70 mono-label text-slate-400 border-b border-hairline">
              <tr>
                <th className="py-3 pl-4 pr-2 w-10">
                  <Checkbox checked={allPageSelected} onCheckedChange={togglePage} aria-label="Pilih semua di halaman ini" />
                </th>
                <th className="py-3 px-3">UID / Email</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3">Kode 2FA</th>
                <th className="py-3 px-3">Password</th>
                <th className="py-3 px-3">Browser / Proxy</th>
                <th className="py-3 px-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {rows.map((a) => (
                <tr key={a.id} className={`hover:bg-panelAlt/40 transition-colors ${selected.has(a.id) ? "bg-cyan-500/[0.06]" : ""}`}>
                  <td className="py-3 pl-4 pr-2">
                    <Checkbox checked={selected.has(a.id)} onCheckedChange={() => toggleOne(a.id)} aria-label={`Pilih UID ${a.uid}`} />
                  </td>
                  <td className="py-3 px-3">
                    <p className="font-mono text-xs font-semibold text-paper">{a.uid}</p>
                    <p className="font-mono text-[11px] text-slate-400 max-w-[220px] truncate">{a.email || "—"}</p>
                    <p className="text-[10px] text-slate-500 mt-0.5">{a.groupName}{a.preferredDeviceId ? ` • PC favorit #${a.preferredDeviceId}` : ""}</p>
                  </td>
                  <td className="py-3 px-3">
                    <StatusPill status={a.status} />
                    {a.statusMessage && <p className="text-[10px] text-mist max-w-[170px] truncate mt-1" title={a.statusMessage}>{a.statusMessage}</p>}
                  </td>
                  <td className="py-3 px-3">
                    {a.hasTwoFa ? <TotpCell batchEntry={totpMap[a.id]} hasTwoFa /> : <span className="font-mono text-xs text-slate-500">—</span>}
                    {a.hasTwoFa && <p className="font-mono text-[9px] text-slate-500 mt-0.5">…{a.twoFaLast4} (terenkripsi)</p>}
                  </td>
                  <td className="py-3 px-3">
                    <div className="flex items-center gap-1">
                      <span className="font-mono text-xs text-slate-300 max-w-[120px] truncate">{revealedPw[a.id] ?? "••••••••"}</span>
                      <button type="button" onClick={() => toggleReveal(a)} title="Lihat password (dicatat di audit log)" aria-label={`Lihat password UID ${a.uid}`} className="h-11 w-9 flex items-center justify-center text-mist hover:text-cyan-300 cursor-pointer">
                        {revealedPw[a.id] ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                      <button type="button" onClick={() => copyRow(a)} title="Salin baris UID|PASSWORD|2FA|EMAIL" aria-label={`Salin baris UID ${a.uid}`} className="h-11 w-9 flex items-center justify-center text-mist hover:text-emerald-300 cursor-pointer">
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                  <td className="py-3 px-3">
                    <p className="font-mono text-[11px] text-cyan-200 uppercase">{a.browser}</p>
                    <p className="font-mono text-[10px] text-slate-400 max-w-[170px] truncate" title={a.proxy}>{a.proxy || "IP lokal"}</p>
                  </td>
                  <td className="py-3 px-3">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <button type="button" onClick={() => runJob([a.id], "login")} className="min-h-11 px-2.5 rounded-md bg-cyan-400 text-slate-950 text-xs font-semibold cursor-pointer hover:bg-cyan-300">Login</button>
                      <button type="button" onClick={() => setMediaFor([a.id])} className="min-h-11 px-2.5 rounded-md bg-panelAlt text-emerald-300 text-xs cursor-pointer hover:bg-hairline">Foto</button>
                      <button type="button" onClick={() => setEditProfFor([a])} className="min-h-11 px-2.5 rounded-md bg-panelAlt text-cyan-200 text-xs cursor-pointer hover:bg-hairline">Profil</button>
                      <button type="button" onClick={() => setEmailFor([a.id])} className="min-h-11 px-2.5 rounded-md bg-panelAlt text-amber-200 text-xs cursor-pointer hover:bg-hairline">Email</button>
                      <button type="button" onClick={() => { setEditing(a); setFormOpen(true); }} aria-label={`Edit akun ${a.uid}`} className="min-h-11 min-w-11 rounded-md bg-panelAlt text-mist hover:text-paper inline-flex items-center justify-center cursor-pointer"><Pencil className="h-3.5 w-3.5" /></button>
                    </div>
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={7} className="py-16 text-center">
                    <KeyRound className="h-8 w-8 text-cyan-300/40 mx-auto mb-3" />
                    <p className="font-medium text-paper">{listQuery.isLoading ? "Memuat data akun…" : "Belum ada akun pada filter ini"}</p>
                    <p className="text-xs text-mist mt-1.5">Klik "Impor Massal" dan tempel daftar UID|PASSWORD|2FA|EMAIL Anda.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-3 border-t border-hairline flex items-center justify-between font-mono text-[11px] text-slate-500">
          <span>Menampilkan {rows.length} dari {total} akun</span>
          <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> Kredensial terenkripsi saat disimpan & hanya dikirim ke runner PC ber-token sah</span>
        </div>
      </section>

      {/* Mobile / Tablet Cards */}
      <section className="lg:hidden space-y-3">
        <div className="flex items-center justify-between px-1">
          <label className="flex items-center gap-2 text-xs text-mist cursor-pointer min-h-11">
            <Checkbox checked={allPageSelected} onCheckedChange={togglePage} /> Pilih halaman ini ({rows.length})
          </label>
          <span className="font-mono text-[11px] text-slate-500">Total {total}</span>
        </div>
        {rows.map((a) => (
          <div key={a.id} className={`panel-surface rounded-xl p-4 space-y-3 ${selected.has(a.id) ? "border-cyan-500/50" : ""}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <Checkbox checked={selected.has(a.id)} onCheckedChange={() => toggleOne(a.id)} aria-label={`Pilih UID ${a.uid}`} />
                <div className="min-w-0">
                  <p className="font-mono text-sm font-semibold text-paper">{a.uid}</p>
                  <p className="font-mono text-[11px] text-slate-400 truncate max-w-[170px]">{a.email || a.groupName}</p>
                </div>
              </div>
              <StatusPill status={a.status} />
            </div>

            <div className="flex items-center justify-between rounded-lg bg-background/70 border border-hairline px-3 py-2 gap-2">
              <div>
                <p className="mono-label text-slate-500">Kode 2FA</p>
                {a.hasTwoFa ? <TotpCell batchEntry={totpMap[a.id]} hasTwoFa /> : <span className="font-mono text-xs text-slate-500">—</span>}
              </div>
              <div className="flex items-center gap-1 min-w-0">
                <span className="font-mono text-xs text-mist truncate max-w-[90px]">{revealedPw[a.id] || "••••••••"}</span>
                <button type="button" onClick={() => toggleReveal(a)} aria-label={`Tampilkan password ${a.uid}`} className="h-11 w-11 flex items-center justify-center text-mist hover:text-cyan-300 cursor-pointer">
                  {revealedPw[a.id] ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Button type="button" onClick={() => runJob([a.id], "login")} className="min-h-11 bg-cyan-400 text-slate-950 hover:bg-cyan-300 font-semibold text-xs">
                <LogIn className="mr-1.5 h-4 w-4" /> Login + 2FA
              </Button>
              <Button type="button" variant="outline" onClick={() => setMediaFor([a.id])} className="min-h-11 border-hairline bg-panelAlt text-paper text-xs">
                <FolderUp className="mr-1.5 h-4 w-4 text-emerald-300" /> Foto / Sampul
              </Button>
              <Button type="button" variant="outline" onClick={() => setEditProfFor([a])} className="min-h-11 border-hairline bg-transparent text-paper text-xs">
                <UserCog className="mr-1.5 h-4 w-4 text-cyan-300" /> Edit Profil
              </Button>
              <Button type="button" variant="outline" onClick={() => setEmailFor([a.id])} className="min-h-11 border-hairline bg-transparent text-paper text-xs">
                <Mail className="mr-1.5 h-4 w-4 text-amber-300" /> Email FB
              </Button>
            </div>
            <button type="button" onClick={() => { setEditing(a); setFormOpen(true); }} className="w-full min-h-11 text-xs text-cyan-300 hover:underline inline-flex items-center justify-center gap-1.5 cursor-pointer">
              <Pencil className="h-3.5 w-3.5" /> Edit folder, proxy, PC favorit & kredensial
            </button>
          </div>
        ))}
        {!rows.length && (
          <div className="panel-surface rounded-xl p-8 text-center text-sm text-mist">
            {listQuery.isLoading ? "Memuat data…" : "Belum ada akun. Klik Impor Massal untuk menempel daftar."}
          </div>
        )}
      </section>

      {/* Pagination */}
      <section className="panel-surface rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <p className="font-mono text-xs text-mist">
          Halaman <strong className="text-paper">{page}</strong> dari {totalPages} • Total {total} akun
        </p>
        <div className="flex items-center gap-1.5 flex-wrap">
          <Button type="button" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="min-h-11 border-hairline bg-panelAlt text-xs px-3">
            <ChevronLeft className="h-4 w-4 mr-1" /> Prev
          </Button>
          {pageNumbers.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setPage(n)}
              className={`min-h-11 min-w-11 rounded-lg font-mono text-xs cursor-pointer ${n === page ? "bg-cyan-400 text-slate-950 font-bold" : "bg-panelAlt text-mist hover:text-paper"}`}
            >
              {n}
            </button>
          ))}
          <Button type="button" variant="outline" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} className="min-h-11 border-hairline bg-panelAlt text-xs px-3">
            Next <ChevronRight className="h-4 w-4 ml-1" />
          </Button>
        </div>
      </section>

      <AccountFormDialog open={formOpen} onOpenChange={setFormOpen} editing={editing} />
      <ImportDialog open={importOpen} onOpenChange={setImportOpen} />
      <MediaJobDialog
        open={Boolean(mediaFor)}
        onOpenChange={(v) => { if (!v) setMediaFor(null); }}
        accountIds={mediaFor ?? []}
        defaultAvatarFolder={mediaFor?.length === 1 ? (rows.find((r) => r.id === mediaFor[0])?.avatarFolder ?? "") : ""}
        defaultCoverFolder={mediaFor?.length === 1 ? (rows.find((r) => r.id === mediaFor[0])?.coverFolder ?? "") : ""}
        initialTargetDeviceId={targetDeviceId}
      />
      <EditProfileJobDialog
        open={Boolean(editProfFor)}
        onOpenChange={(v) => { if (!v) setEditProfFor(null); }}
        accountIds={(editProfFor ?? []).map((a) => a.id)}
        defaultBio={editProfFor?.length === 1 ? editProfFor[0].bio ?? "" : ""}
        defaultFields={editProfFor?.length === 1 ? editProfFor[0].profileFields ?? {} : {}}
        initialTargetDeviceId={targetDeviceId}
      />
      <EmailJobDialog
        open={Boolean(emailFor)}
        onOpenChange={(v) => { if (!v) setEmailFor(null); }}
        accountIds={emailFor ?? []}
        initialTargetDeviceId={targetDeviceId}
      />

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent className="bg-panel border-hairline text-paper">
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus {selectedIds.length} akun terpilih?</AlertDialogTitle>
            <AlertDialogDescription className="text-mist">
              Data akun dihapus dari dashboard ini. Folder profil browser dan cookies yang sudah ada di PC Windows tidak dihapus.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 bg-panelAlt border-hairline text-paper hover:bg-hairline">Batal</AlertDialogCancel>
            <AlertDialogAction onClick={() => del.mutate({ ids: selectedIds })} className="min-h-11 bg-red-500 text-white hover:bg-red-600">
              Ya, Hapus Akun
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function BulkBtn({ icon: Icon, label, onClick, danger = false, disabled = false }: { icon: LucideIcon; label: string; onClick: () => void; danger?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center gap-1.5 rounded-lg px-3 min-h-11 text-xs font-semibold transition-colors cursor-pointer border disabled:opacity-40 disabled:cursor-not-allowed ${
        danger
          ? "border-red-500/30 bg-red-500/10 text-red-300 hover:bg-red-500/20"
          : "border-cyan-500/25 bg-panelAlt text-paper hover:bg-cyan-500/15 hover:text-cyan-200"
      }`}
    >
      <Icon className={`h-3.5 w-3.5 ${danger ? "text-red-400" : "text-cyan-300"}`} />
      {label}
    </button>
  );
}
