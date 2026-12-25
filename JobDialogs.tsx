import { useEffect, useState } from "react";
import { Dices, FolderSync, Images, Mail, Shuffle } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { trpc } from "@/providers/trpc";
import { toast } from "sonner";
import { errMessage } from "@/lib/helpers";
import type { RouterOutputs } from "@/lib/types";
import { DeviceTargetSelect } from "@/components/DeviceTargetSelect";

type ProfileFields = {
  firstName?: string;
  lastName?: string;
  hometown?: string;
  city?: string;
  work?: string;
  website?: string;
};

type PreviewResult = RouterOutputs["fbmam"]["previewMediaAssignments"];

export function MediaJobDialog({
  open,
  onOpenChange,
  accountIds,
  defaultAvatarFolder = "",
  defaultCoverFolder = "",
  initialTargetDeviceId = null,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  accountIds: number[];
  defaultAvatarFolder?: string;
  defaultCoverFolder?: string;
  initialTargetDeviceId?: number | null;
  onDone?: () => void;
}) {
  const [uploadAvatar, setUploadAvatar] = useState(true);
  const [uploadCover, setUploadCover] = useState(true);
  const [avatarFolder, setAvatarFolder] = useState(defaultAvatarFolder);
  const [coverFolder, setCoverFolder] = useState(defaultCoverFolder);
  const [avatarPresetId, setAvatarPresetId] = useState<number | null>(null);
  const [coverPresetId, setCoverPresetId] = useState<number | null>(null);
  const [mode, setMode] = useState<"unique" | "random">("unique");
  const [autoClickSave, setAutoClickSave] = useState(false);
  const [preflightProxy, setPreflightProxy] = useState(true);
  const [targetDeviceId, setTargetDeviceId] = useState<number | null>(initialTargetDeviceId);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const utils = trpc.useUtils();
  const foldersQ = trpc.fbmam.listMediaFolders.useQuery(undefined, { enabled: open, refetchInterval: 20000 });

  useEffect(() => {
    if (open) {
      setAvatarFolder(defaultAvatarFolder);
      setCoverFolder(defaultCoverFolder);
      setTargetDeviceId(initialTargetDeviceId);
      setPreview(null);
    }
  }, [open, defaultAvatarFolder, defaultCoverFolder, initialTargetDeviceId]);

  const allFolders = foldersQ.data ?? [];
  const avPresets = allFolders.filter((f) => (f.kind === "avatar" || f.kind === "both") && (!targetDeviceId || f.deviceId === targetDeviceId));
  const cvPresets = allFolders.filter((f) => (f.kind === "cover" || f.kind === "both") && (!targetDeviceId || f.deviceId === targetDeviceId));

  const enqueue = trpc.fbmam.enqueueJobs.useMutation({
    onSuccess: async (r) => {
      toast.success(`${r.count} tugas upload foto/sampul masuk antrean${targetDeviceId ? ` untuk PC #${targetDeviceId}` : ""}.`);
      onOpenChange(false);
      await utils.fbmam.invalidate();
      onDone?.();
    },
    onError: (e) => toast.error(errMessage(e)),
  });

  const syncFolders = trpc.fbmam.enqueueFolderSync.useMutation({
    onSuccess: (r) => toast.success(`Instruksi sinkronisasi folder dikirim ke ${r.count} PC. Tunggu beberapa detik lalu tutup & buka ulang dialog ini.`),
    onError: (e) => toast.error(errMessage(e)),
  });

  async function runPreview() {
    if (!accountIds.length) return toast.error("Pilih minimal satu akun.");
    setPreviewLoading(true);
    try {
      const res = await utils.fbmam.previewMediaAssignments.fetch({
        accountIds: accountIds.slice(0, 2000),
        targetDeviceId,
        avatarPresetId: uploadAvatar ? avatarPresetId : null,
        coverPresetId: uploadCover ? coverPresetId : null,
        avatarFolder: uploadAvatar && !avatarPresetId ? avatarFolder.trim() : "",
        coverFolder: uploadCover && !coverPresetId ? coverFolder.trim() : "",
        uploadAvatar,
        uploadCover,
        mode,
      });
      setPreview(res);
      if (res.previewRows.length) toast.success(`Pratinjau pasangan dibuat untuk ${res.previewRows.length} akun.`);
      else toast.info("Pratinjau dibuat — jalankan sinkronisasi folder dari Runner agar daftar nama file tampil.");
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setPreviewLoading(false);
    }
  }

  async function submit() {
    try {
      await enqueue.mutateAsync({
        accountIds,
        type: "upload_media",
        targetDeviceId,
        options: {
          uploadAvatar,
          uploadCover,
          avatarPresetId: avatarPresetId ?? undefined,
          coverPresetId: coverPresetId ?? undefined,
          avatarFolder: avatarFolder.trim() || undefined,
          coverFolder: coverFolder.trim() || undefined,
          autoClickSave,
          preflightProxy,
          assignments: preview?.assignments,
        },
      });
    } catch {
      // toast handled by mutation
    }
  }

  const inputCls = "bg-panelAlt border-input h-11 text-xs font-mono";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-panel border-hairline text-paper sm:max-w-2xl max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-lg">Upload Foto Profil & Sampul — {accountIds.length} Akun</DialogTitle>
          <DialogDescription className="text-mist text-sm">
            Pilih preset folder yang sudah disinkronkan dari PC target, atau ketik path folder manual. Mode <strong>Unik</strong> mencegah file yang sama dipakai dua akun dalam satu batch.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <DeviceTargetSelect
            value={targetDeviceId}
            onChange={(v) => { setTargetDeviceId(v); setPreview(null); }}
            label="PC Target (folder dibaca langsung dari PC ini)"
            anyLabel="PC mana pun yang online (preset difilter dari PC tujuan)"
          />

          {allFolders.length === 0 ? (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.05] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-amber-200/90 leading-relaxed">
                Belum ada Perpustakaan Folder yang tersinkron. Di Runner v2 buka tab <strong>Perpustakaan Folder</strong>, tambahkan folder foto/sampul lalu klik Sinkronkan — atau ketik path manual di bawah.
              </p>
              <Button type="button" variant="outline" disabled={syncFolders.isPending} onClick={() => syncFolders.mutate({ deviceIds: targetDeviceId ? [targetDeviceId] : undefined })} className="min-h-11 shrink-0 border-amber-500/30 bg-transparent text-amber-200 text-xs">
                <FolderSync className="mr-1.5 h-3.5 w-3.5" /> Minta Sinkron Folder
              </Button>
            </div>
          ) : (
            <p className="font-mono text-[11px] text-slate-400">{allFolders.length} preset folder terdaftar dari PC Anda ({avPresets.length} tersedia untuk foto pada pilihan PC ini).</p>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-center gap-3 rounded-lg border border-hairline bg-background/50 p-3 cursor-pointer min-h-[52px]">
              <Checkbox checked={uploadAvatar} onCheckedChange={(v) => { setUploadAvatar(Boolean(v)); setPreview(null); }} />
              <span className="text-sm font-medium">Upload foto profil (avatar)</span>
            </label>
            <label className="flex items-center gap-3 rounded-lg border border-hairline bg-background/50 p-3 cursor-pointer min-h-[52px]">
              <Checkbox checked={uploadCover} onCheckedChange={(v) => { setUploadCover(Boolean(v)); setPreview(null); }} />
              <span className="text-sm font-medium">Upload foto sampul (cover)</span>
            </label>
          </div>

          {uploadAvatar && (
            <div className="space-y-2 rounded-lg border border-hairline bg-background/40 p-3.5">
              <Label className="text-xs text-emerald-300">Preset Folder Foto Profil</Label>
              <Select value={avatarPresetId ? String(avatarPresetId) : "manual"} onValueChange={(v) => { setAvatarPresetId(v === "manual" ? null : Number(v)); setPreview(null); }}>
                <SelectTrigger className="min-h-11 bg-panelAlt border-input text-xs"><SelectValue /></SelectTrigger>
                <SelectContent className="bg-panelAlt border-hairline text-paper">
                  <SelectItem value="manual">Ketik path folder manual / default akun</SelectItem>
                  {avPresets.map((p) => (
                    <SelectItem key={p.id} value={String(p.id)}>#{p.id} {p.label} — {p.fileCount} gambar (PC #{p.deviceId})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!avatarPresetId && (
                <Input value={avatarFolder} onChange={(e) => { setAvatarFolder(e.target.value); setPreview(null); }} placeholder="Kosongkan bila akun sudah punya folder (mis. D:\Foto\Avatar)" className={inputCls} />
              )}
              {avatarPresetId && <p className="font-mono text-[11px] text-slate-400 break-all">{avPresets.find((p) => p.id === avatarPresetId)?.folderPath}</p>}
            </div>
          )}

          {uploadCover && (
            <div className="space-y-2 rounded-lg border border-hairline bg-background/40 p-3.5">
              <Label className="text-xs text-cyan-300">Preset Folder Sampul</Label>
              <Select value={coverPresetId ? String(coverPresetId) : "manual"} onValueChange={(v) => { setCoverPresetId(v === "manual" ? null : Number(v)); setPreview(null); }}>
                <SelectTrigger className="min-h-11 bg-panelAlt border-input text-xs"><SelectValue /></SelectTrigger>
                <SelectContent className="bg-panelAlt border-hairline text-paper">
                  <SelectItem value="manual">Ketik path folder manual / default akun</SelectItem>
                  {cvPresets.map((p) => (
                    <SelectItem key={p.id} value={String(p.id)}>#{p.id} {p.label} — {p.fileCount} gambar (PC #{p.deviceId})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!coverPresetId && (
                <Input value={coverFolder} onChange={(e) => { setCoverFolder(e.target.value); setPreview(null); }} placeholder="Kosongkan bila akun sudah punya folder (mis. D:\Foto\Sampul)" className={inputCls} />
              )}
              {coverPresetId && <p className="font-mono text-[11px] text-slate-400 break-all">{cvPresets.find((p) => p.id === coverPresetId)?.folderPath}</p>}
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-xs text-mist">Mode Pemilihan File</Label>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => { setMode("unique"); setPreview(null); }} className={`min-h-11 rounded-lg border px-3 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer ${mode === "unique" ? "border-cyan-400 bg-cyan-400/15 text-cyan-200" : "border-hairline bg-panelAlt text-mist"}`}>
                <Shuffle className="h-3.5 w-3.5" /> Unik per Akun (Batch)
              </button>
              <button type="button" onClick={() => { setMode("random"); setPreview(null); }} className={`min-h-11 rounded-lg border px-3 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer ${mode === "random" ? "border-cyan-400 bg-cyan-400/15 text-cyan-200" : "border-hairline bg-panelAlt text-mist"}`}>
                <Dices className="h-3.5 w-3.5" /> Acak Bebas
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/[0.03] p-3.5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-mist">Kunci pasangan file sebelum antre tugas (disimpan ke payload setiap tugas):</p>
              <Button type="button" variant="outline" onClick={runPreview} disabled={previewLoading} className="min-h-11 shrink-0 border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20 text-xs">
                <Images className="mr-1.5 h-3.5 w-3.5" /> {previewLoading ? "Mengacak…" : preview ? "Acak Ulang Pratinjau" : "Acak & Lihat Pratinjau Pasangan"}
              </Button>
            </div>

            {preview && (
              <div className="space-y-2.5 pt-1">
                <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-slate-400">
                  <span>Kandidat foto: {preview.resolved.avatarPoolSize}</span>
                  <span>Kandidat sampul: {preview.resolved.coverPoolSize}</span>
                  <span>Baris: {preview.previewRows.length}</span>
                </div>
                {preview.warnings.map((w, i) => (
                  <p key={i} className="text-xs text-amber-300 leading-relaxed">⚠ {w}</p>
                ))}
                <div className="max-h-56 overflow-y-auto rounded border border-hairline">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-panelAlt mono-label text-slate-400">
                      <tr>
                        <th className="px-2.5 py-2">UID</th>
                        <th className="px-2.5 py-2">File Foto</th>
                        <th className="px-2.5 py-2">File Sampul</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline font-mono text-[11px]">
                      {preview.previewRows.slice(0, 200).map((r) => (
                        <tr key={r.accountId}>
                          <td className="px-2.5 py-1.5 text-paper">{r.uid}</td>
                          <td className="px-2.5 py-1.5 text-emerald-300 break-all">{r.avatarFile || "—"}</td>
                          <td className="px-2.5 py-1.5 text-cyan-200 break-all">{r.coverFile || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {preview.previewRows.length > 200 && <p className="text-[11px] font-mono text-slate-500">Menampilkan 200 dari {preview.previewRows.length} pasangan (semua ikut terkunci).</p>}
              </div>
            )}
          </div>

          <div className="flex items-start justify-between gap-4 rounded-lg border border-hairline bg-panelAlt p-3.5">
            <div>
              <Label htmlFor="autoSaveMedia" className="text-sm font-medium text-paper">Klik tombol "Simpan" otomatis</Label>
              <p className="text-xs text-mist mt-1">Jika dimatikan, dialog ditahan di browser dan runner menunggu konfirmasi Lanjutkan setelah modal tertutup. Jika gagal memastikan foto profil, sampul tidak dilanjutkan.</p>
            </div>
            <Switch id="autoSaveMedia" checked={autoClickSave} onCheckedChange={setAutoClickSave} />
          </div>

          <div className="flex items-start justify-between gap-4 rounded-lg border border-hairline bg-panelAlt p-3.5">
            <div>
              <Label htmlFor="preflightProxyMedia" className="text-sm font-medium text-paper">Preflight proxy sebelum login</Label>
              <p className="text-xs text-mist mt-1">Cek IP keluar (api.ipify.org, batas 14 detik) dulu — proxy mati langsung gagal PROXY_MATI tanpa mengirim password.</p>
            </div>
            <Switch id="preflightProxyMedia" checked={preflightProxy} onCheckedChange={setPreflightProxy} />
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} className="min-h-11 border-hairline bg-transparent hover:bg-panelAlt">
            Batal
          </Button>
          <Button type="button" disabled={!accountIds.length || enqueue.isPending} onClick={submit} className="min-h-11 bg-cyan-400 text-slate-950 hover:bg-cyan-300 font-semibold">
            {enqueue.isPending ? "Mengantrekan…" : `Antrekan Upload Foto (${accountIds.length})`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EditProfileJobDialog({
  open,
  onOpenChange,
  accountIds,
  defaultBio = "",
  defaultFields = {},
  initialTargetDeviceId = null,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  accountIds: number[];
  defaultBio?: string;
  defaultFields?: ProfileFields;
  initialTargetDeviceId?: number | null;
  onDone?: () => void;
}) {
  const [bio, setBio] = useState(defaultBio);
  const [firstName, setFirstName] = useState(defaultFields.firstName ?? "");
  const [lastName, setLastName] = useState(defaultFields.lastName ?? "");
  const [hometown, setHometown] = useState(defaultFields.hometown ?? "");
  const [city, setCity] = useState(defaultFields.city ?? "");
  const [work, setWork] = useState(defaultFields.work ?? "");
  const [website, setWebsite] = useState(defaultFields.website ?? "");
  const [autoClickSave, setAutoClickSave] = useState(false);
  const [saveDefaults, setSaveDefaults] = useState(true);
  const [targetDeviceId, setTargetDeviceId] = useState<number | null>(initialTargetDeviceId);

  useEffect(() => {
    if (open) {
      setBio(defaultBio);
      setFirstName(defaultFields.firstName ?? "");
      setLastName(defaultFields.lastName ?? "");
      setHometown(defaultFields.hometown ?? "");
      setCity(defaultFields.city ?? "");
      setWork(defaultFields.work ?? "");
      setWebsite(defaultFields.website ?? "");
      setTargetDeviceId(initialTargetDeviceId);
    }
  }, [open, defaultBio, defaultFields, initialTargetDeviceId]);

  const utils = trpc.useUtils();
  const enqueue = trpc.fbmam.enqueueJobs.useMutation({ onError: (e) => toast.error(errMessage(e)) });
  const assign = trpc.fbmam.bulkAssign.useMutation({ onError: (e) => toast.error(errMessage(e)) });
  const busy = enqueue.isPending || assign.isPending;

  async function submit() {
    const profileFields: ProfileFields = { firstName, lastName, hometown, city, work, website };
    try {
      if (saveDefaults) {
        await assign.mutateAsync({ ids: accountIds, bio, profileFields });
      }
      const r = await enqueue.mutateAsync({
        accountIds,
        type: "edit_profile",
        targetDeviceId,
        options: { bio, profileFields, autoClickSave },
      });
      toast.success(`${r.count} tugas edit info profil diantrekan.`);
      onOpenChange(false);
      await utils.fbmam.invalidate();
      onDone?.();
    } catch {
      // handled by mutation onError
    }
  }

  const inputCls = "bg-panelAlt border-input h-11 text-sm";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-panel border-hairline text-paper sm:max-w-2xl max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-lg">Edit Info Profil Facebook</DialogTitle>
          <DialogDescription className="text-mist text-sm">
            Mengisi form pada sesi browser akun yang dipilih ({accountIds.length} akun). Kosongkan field yang tidak ingin diubah. Runner mencocokkan label field secara ketat dan melaporkan pesan penolakan Facebook apa adanya.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <DeviceTargetSelect value={targetDeviceId} onChange={setTargetDeviceId} />
          <div className="space-y-1.5">
            <Label htmlFor="editBio" className="text-mist">Bio / Tentang Singkat</Label>
            <Textarea id="editBio" value={bio} onChange={(e) => setBio(e.target.value)} rows={3} placeholder="Tulis bio profil baru…" className="bg-panelAlt border-input text-sm" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pfFirst" className="text-mist">Nama depan</Label>
              <Input id="pfFirst" value={firstName} onChange={(e) => setFirstName(e.target.value)} className={inputCls} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pfLast" className="text-mist">Nama belakang</Label>
              <Input id="pfLast" value={lastName} onChange={(e) => setLastName(e.target.value)} className={inputCls} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pfCity" className="text-mist">Kota tempat tinggal</Label>
              <Input id="pfCity" value={city} onChange={(e) => setCity(e.target.value)} className={inputCls} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pfHome" className="text-mist">Kota asal</Label>
              <Input id="pfHome" value={hometown} onChange={(e) => setHometown(e.target.value)} className={inputCls} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pfWork" className="text-mist">Pekerjaan</Label>
              <Input id="pfWork" value={work} onChange={(e) => setWork(e.target.value)} className={inputCls} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pfWeb" className="text-mist">Situs web</Label>
              <Input id="pfWeb" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://…" className={`${inputCls} font-mono text-xs`} />
            </div>
          </div>

          <div className="flex items-start justify-between gap-4 rounded-lg border border-hairline bg-panelAlt p-3.5">
            <div>
              <Label htmlFor="autoSaveProfile" className="text-sm font-medium text-paper">Klik tombol "Simpan" otomatis</Label>
              <p className="text-xs text-mist mt-1">Jika dimatikan atau ada field yang tidak ditemukan, tugas masuk status Perlu Aksi Manual sampai Anda klik Lanjutkan — tidak ditandai selesai semu.</p>
            </div>
            <Switch id="autoSaveProfile" checked={autoClickSave} onCheckedChange={setAutoClickSave} />
          </div>

          <label className="flex items-center gap-3 cursor-pointer text-sm text-mist min-h-[44px]">
            <Checkbox checked={saveDefaults} onCheckedChange={(v) => setSaveDefaults(Boolean(v))} />
            Simpan nilai ini juga sebagai data default pada akun yang dipilih
          </label>
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} className="min-h-11 border-hairline bg-transparent hover:bg-panelAlt">Batal</Button>
          <Button type="button" disabled={!accountIds.length || busy} onClick={submit} className="min-h-11 bg-cyan-400 text-slate-950 hover:bg-cyan-300 font-semibold">
            {busy ? "Mengantrekan…" : "Antrekan Edit Profil"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EmailJobDialog({
  open,
  onOpenChange,
  accountIds,
  initialTargetDeviceId = null,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  accountIds: number[];
  initialTargetDeviceId?: number | null;
}) {
  const [targetEmail, setTargetEmail] = useState("");
  const [targetDeviceId, setTargetDeviceId] = useState<number | null>(initialTargetDeviceId);

  useEffect(() => {
    if (open) setTargetDeviceId(initialTargetDeviceId);
  }, [open, initialTargetDeviceId]);

  const utils = trpc.useUtils();
  const enqueue = trpc.fbmam.enqueueJobs.useMutation({
    onSuccess: async (r) => {
      toast.success(`${r.count} tugas pengaturan email diantrekan. Runner membuka halaman email di sesi browser masing-masing akun.`);
      onOpenChange(false);
      await utils.fbmam.invalidate();
    },
    onError: (e) => toast.error(errMessage(e)),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-panel border-hairline text-paper sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-lg flex items-center gap-2"><Mail className="h-5 w-5 text-amber-300" /> Ganti / Tambah / Hapus Email FB</DialogTitle>
          <DialogDescription className="text-mist text-sm leading-relaxed">
            Runner membuka halaman Pengaturan Email Facebook pada sesi browser akun. Bila diisi, alamat email target diisi otomatis ke kolom email <strong>tanpa mengklik Simpan akhir</strong>. Kata sandi Facebook & kode verifikasi tetap Anda masukkan secara manual.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <DeviceTargetSelect value={targetDeviceId} onChange={setTargetDeviceId} />
          <div className="space-y-1.5">
            <Label htmlFor="targetEmailInput" className="text-xs text-mist">Email target baru (opsional — isi hanya jika ingin diisi otomatis ke form)</Label>
            <Input id="targetEmailInput" type="email" value={targetEmail} onChange={(e) => setTargetEmail(e.target.value)} placeholder="alamatbaru@domain.com" className="h-11 bg-panelAlt border-input font-mono text-xs" />
          </div>
          <div className="rounded-lg border border-hairline bg-background/50 p-3.5 text-xs text-mist space-y-1.5 leading-relaxed">
            <p>1. Isi kata sandi FB & kode verifikasi di jendela browser (atau kirim kode ke form lewat Tab Pendamping di PC).</p>
            <p>2. Klik tombol Simpan/Konfirmasi <strong>sendiri</strong> di browser Facebook.</p>
            <p>3. Klik <strong>"Sudah Saya Selesaikan → Lanjutkan"</strong> di menu Antrean atau Tab Pendamping agar tugas ditutup runner.</p>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} className="min-h-11 border-hairline bg-transparent">Batal</Button>
          <Button
            type="button"
            disabled={!accountIds.length || enqueue.isPending}
            onClick={() => enqueue.mutate({ accountIds, type: "open_email_settings", targetDeviceId, options: { targetEmail: targetEmail.trim() || undefined } })}
            className="min-h-11 bg-amber-400 text-slate-950 hover:bg-amber-300 font-semibold"
          >
            {enqueue.isPending ? "Mengantrekan…" : `Buka Pengaturan Email (${accountIds.length})`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
