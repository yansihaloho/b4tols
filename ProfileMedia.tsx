import { useState } from "react";
import { FolderSync, FolderUp, Mail, Save, UserCog } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { EditProfileJobDialog, EmailJobDialog, MediaJobDialog } from "@/components/JobDialogs";
import { DeviceTargetSelect } from "@/components/DeviceTargetSelect";
import { errMessage } from "@/lib/helpers";
import { toast } from "sonner";
import type { MaskedAccount } from "@/lib/types";

function FolderRow({ account, selected, onToggle }: { account: MaskedAccount; selected: boolean; onToggle: () => void }) {
  const [avatar, setAvatar] = useState(account.avatarFolder);
  const [cover, setCover] = useState(account.coverFolder);
  const utils = trpc.useUtils();
  const save = trpc.fbmam.updateAccount.useMutation({
    onSuccess: async () => {
      toast.success(`Folder foto disimpan untuk UID ${account.uid}`);
      await utils.fbmam.invalidate();
    },
    onError: (e) => toast.error(errMessage(e)),
  });
  const changed = avatar !== account.avatarFolder || cover !== account.coverFolder;

  return (
    <tr className={`hover:bg-panelAlt/40 transition-colors ${selected ? "bg-cyan-500/[0.05]" : ""}`}>
      <td className="py-2.5 pl-4 pr-2"><Checkbox checked={selected} onCheckedChange={onToggle} aria-label={`Pilih ${account.uid}`} /></td>
      <td className="py-2.5 px-3 font-mono text-xs text-paper">{account.uid}</td>
      <td className="py-2.5 px-2">
        <Input value={avatar} onChange={(e) => setAvatar(e.target.value)} placeholder="D:\Foto\Avatar" className="font-mono text-[11px] h-10 bg-background/70 border-input w-56" aria-label={`Folder avatar UID ${account.uid}`} />
      </td>
      <td className="py-2.5 px-2">
        <Input value={cover} onChange={(e) => setCover(e.target.value)} placeholder="D:\Foto\Sampul" className="font-mono text-[11px] h-10 bg-background/70 border-input w-56" aria-label={`Folder sampul UID ${account.uid}`} />
      </td>
      <td className="py-2.5 px-3 text-right">
        <Button
          type="button"
          size="sm"
          disabled={!changed || save.isPending}
          onClick={() => save.mutate({ id: account.id, avatarFolder: avatar.trim(), coverFolder: cover.trim() })}
          className="min-h-11 bg-cyan-400/15 text-cyan-200 hover:bg-cyan-400/25 border border-cyan-500/25 text-xs"
        >
          <Save className="h-3.5 w-3.5 mr-1.5" /> Simpan
        </Button>
      </td>
    </tr>
  );
}

export default function ProfileMedia() {
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulkAvatar, setBulkAvatar] = useState("");
  const [bulkCover, setBulkCover] = useState("");
  const [mediaOpen, setMediaOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const [targetDeviceId, setTargetDeviceId] = useState<number | null>(null);

  const { data } = trpc.fbmam.listAccounts.useQuery({ pageSize: 200 }, { refetchInterval: 8000 });
  const { data: presets } = trpc.fbmam.listMediaFolders.useQuery(undefined, { refetchInterval: 15000 });
  const rows = data?.rows ?? [];
  const selectedIds = Array.from(selected);
  const effectiveIds = selectedIds.length ? selectedIds : rows.map((r) => r.id);
  const selectedAccounts = rows.filter((r) => effectiveIds.includes(r.id));

  const utils = trpc.useUtils();
  const assign = trpc.fbmam.bulkAssign.useMutation({
    onSuccess: async () => {
      toast.success("Folder massal diterapkan ke akun terpilih.");
      setBulkAvatar(""); setBulkCover("");
      await utils.fbmam.invalidate();
    },
    onError: (e) => toast.error(errMessage(e)),
  });

  return (
    <div className="space-y-6">
      <section className="panel-surface rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="text-lg font-semibold text-paper">Pengaturan Folder Foto & Sampul dari PC</h2>
            <p className="text-xs sm:text-sm text-mist mt-1 leading-relaxed">
              Runner membaca folder langsung di PC Windows target. Gunakan <strong>Preset Folder dari Perpustakaan Runner</strong> di dialog Upload untuk memilih file unik per akun dalam satu batch dan melihat pratinjau pasangannya terlebih dahulu.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <Button type="button" onClick={() => setMediaOpen(true)} disabled={!effectiveIds.length} className="min-h-11 bg-cyan-400 text-slate-950 hover:bg-cyan-300 font-semibold text-xs">
              <FolderUp className="mr-2 h-4 w-4" /> Antrekan Upload Foto ({effectiveIds.length})
            </Button>
            <Button type="button" variant="outline" onClick={() => setEditOpen(true)} disabled={!effectiveIds.length} className="min-h-11 border-hairline bg-panelAlt text-paper text-xs">
              <UserCog className="mr-2 h-4 w-4 text-cyan-300" /> Edit Info Profil
            </Button>
          </div>
        </div>

        <div className="max-w-md">
          <DeviceTargetSelect value={targetDeviceId} onChange={setTargetDeviceId} label="PC Target untuk Upload / Edit Profil / Email" />
        </div>

        {presets && presets.length > 0 && (
          <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/[0.04] p-3.5 text-xs">
            <p className="font-semibold text-emerald-300 mb-2">{presets.length} preset folder tersedia dari PC Anda:</p>
            <div className="flex flex-wrap gap-2">
              {presets.map((p) => (
                <span key={p.id} className="rounded border border-hairline bg-panelAlt px-2.5 py-1 font-mono text-[11px] text-mist">
                  #{p.id} {p.label} ({p.fileCount} gambar • PC #{p.deviceId})
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="rounded-lg border border-hairline bg-background/50 p-4 grid gap-3 md:grid-cols-3 items-end">
          <div className="space-y-1.5">
            <Label htmlFor="bulkAv" className="text-xs text-mist">Terapkan path folder foto profil massal</Label>
            <Input id="bulkAv" value={bulkAvatar} onChange={(e) => setBulkAvatar(e.target.value)} placeholder="D:\Foto\Avatar" className="font-mono text-xs h-11 bg-panelAlt border-input" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bulkCv" className="text-xs text-mist">Terapkan path folder foto sampul massal</Label>
            <Input id="bulkCv" value={bulkCover} onChange={(e) => setBulkCover(e.target.value)} placeholder="D:\Foto\Sampul" className="font-mono text-xs h-11 bg-panelAlt border-input" />
          </div>
          <Button
            type="button"
            variant="secondary"
            disabled={assign.isPending || (!bulkAvatar && !bulkCover) || !effectiveIds.length}
            onClick={() => assign.mutate({ ids: effectiveIds, ...(bulkAvatar ? { avatarFolder: bulkAvatar } : {}), ...(bulkCover ? { coverFolder: bulkCover } : {}) })}
            className="min-h-11 bg-panelAlt hover:bg-hairline text-cyan-200 border border-cyan-500/25 text-xs"
          >
            <FolderSync className="mr-2 h-4 w-4" /> Terapkan ke {effectiveIds.length} Akun
          </Button>
        </div>

        <div className="rounded-lg border border-hairline overflow-hidden overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-panelAlt/60 mono-label text-slate-400 border-b border-hairline">
              <tr>
                <th className="py-3 pl-4 pr-2 w-10">
                  <Checkbox checked={rows.length > 0 && selected.size === rows.length} onCheckedChange={(v) => setSelected(v ? new Set(rows.map((r) => r.id)) : new Set())} aria-label="Pilih semua" />
                </th>
                <th className="py-3 px-3">UID</th>
                <th className="py-3 px-2">Folder Avatar (di Windows)</th>
                <th className="py-3 px-2">Folder Sampul (di Windows)</th>
                <th className="py-3 px-3 text-right">Simpan Baris</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {rows.map((a) => (
                <FolderRow key={`${a.id}-${a.updatedAt}`} account={a} selected={selected.has(a.id)} onToggle={() => {
                  const next = new Set(selected);
                  if (next.has(a.id)) next.delete(a.id); else next.add(a.id);
                  setSelected(next);
                }} />
              ))}
              {!rows.length && <tr><td colSpan={5} className="p-8 text-center text-sm text-mist">Belum ada akun terdaftar (maksimal 200 akun pertama ditampilkan).</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl border border-amber-500/25 bg-amber-500/[0.03] p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="max-w-3xl space-y-2">
            <h3 className="text-base font-semibold text-paper flex items-center gap-2">
              <Mail className="h-4 w-4 text-amber-300" /> Ganti / Hapus / Tambah Email Facebook
            </h3>
            <p className="text-xs sm:text-sm text-mist leading-relaxed">
              Anda bisa mengisi <strong>alamat email target</strong> ke form tanpa submit akhir. Kata sandi Facebook dan kode verifikasi tetap Anda masukkan dan klik Simpan sendiri secara manual. Kode verifikasi juga bisa dikirim ke kolom form lewat Tab Pendamping di PC.
            </p>
            <ol className="text-xs text-mist/90 list-decimal pl-4 space-y-1 leading-relaxed">
              <li>Klik tombol di samping (opsional isi email target) → runner membuka <code className="font-mono text-cyan-300">facebook.com/settings/email</code> di sesi browser akun.</li>
              <li>Lengkapi verifikasi di browser lalu klik tombol konfirmasi Facebook sendiri.</li>
              <li>Klik <strong>"Sudah Saya Selesaikan → Lanjutkan"</strong> di menu Antrean & Log atau Tab Pendamping.</li>
            </ol>
          </div>
          <Button
            type="button"
            disabled={!effectiveIds.length}
            onClick={() => setEmailOpen(true)}
            className="min-h-11 bg-amber-400 text-slate-950 hover:bg-amber-300 font-semibold shrink-0 px-5 text-xs"
          >
            <Mail className="mr-2 h-4 w-4" /> Buka / Isi Email FB ({effectiveIds.length} Akun)
          </Button>
        </div>
      </section>

      <MediaJobDialog open={mediaOpen} onOpenChange={setMediaOpen} accountIds={effectiveIds} initialTargetDeviceId={targetDeviceId} />
      <EditProfileJobDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        accountIds={effectiveIds}
        defaultBio={selectedAccounts.length === 1 ? selectedAccounts[0].bio ?? "" : ""}
        defaultFields={selectedAccounts.length === 1 ? selectedAccounts[0].profileFields ?? {} : {}}
        initialTargetDeviceId={targetDeviceId}
      />
      <EmailJobDialog open={emailOpen} onOpenChange={setEmailOpen} accountIds={effectiveIds} initialTargetDeviceId={targetDeviceId} />
    </div>
  );
}
