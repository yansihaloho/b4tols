import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Eye, EyeOff, FileUp, Sparkles } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { parseAccountLines, formatAccountLine } from "@contracts/fbmam";
import { trpc } from "@/providers/trpc";
import { toast } from "sonner";
import { downloadText, errMessage } from "@/lib/helpers";
import { TotpCell } from "@/components/TotpCell";
import type { MaskedAccount } from "@/lib/types";
import { DeviceTargetSelect } from "@/components/DeviceTargetSelect";

export function AccountFormDialog({
  open,
  onOpenChange,
  editing,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  editing: MaskedAccount | null;
  onSaved?: () => void;
}) {
  const [pipeInput, setPipeInput] = useState("");
  const [uid, setUid] = useState("");
  const [password, setPassword] = useState("");
  const [twoFaSecret, setTwoFaSecret] = useState("");
  const [email, setEmail] = useState("");
  const [proxy, setProxy] = useState("");
  const [browser, setBrowser] = useState<"chrome" | "edge">("chrome");
  const [groupName, setGroupName] = useState("Default");
  const [avatarFolder, setAvatarFolder] = useState("");
  const [coverFolder, setCoverFolder] = useState("");
  const [preferredDeviceId, setPreferredDeviceId] = useState<number | null>(null);
  const [bio, setBio] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [notes, setNotes] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [credsLoaded, setCredsLoaded] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPipeInput("");
    setShowPass(false);
    setCredsLoaded(!editing);
    setPassword("");
    setTwoFaSecret("");
    if (editing) {
      setUid(editing.uid);
      setEmail(editing.email);
      setProxy(editing.proxy);
      setBrowser(editing.browser);
      setGroupName(editing.groupName);
      setAvatarFolder(editing.avatarFolder);
      setCoverFolder(editing.coverFolder);
      setPreferredDeviceId(editing.preferredDeviceId ?? null);
      setBio(editing.bio ?? "");
      setFirstName(editing.profileFields?.firstName ?? "");
      setLastName(editing.profileFields?.lastName ?? "");
      setNotes(editing.notes ?? "");
    } else {
      setUid(""); setPassword(""); setTwoFaSecret(""); setEmail(""); setProxy("");
      setBrowser("chrome"); setGroupName("Default"); setAvatarFolder(""); setCoverFolder("");
      setPreferredDeviceId(null);
      setBio(""); setFirstName(""); setLastName(""); setNotes("");
    }
  }, [open, editing]);

  const utils = trpc.useUtils();
  const create = trpc.fbmam.createAccount.useMutation({
    onError: (e) => toast.error(errMessage(e)),
  });
  const update = trpc.fbmam.updateAccount.useMutation({
    onError: (e) => toast.error(errMessage(e)),
  });

  // Load decrypted credentials for editing (server logs this access in audit log)
  useEffect(() => {
    if (!open || !editing) return;
    let cancelled = false;
    utils.fbmam.getAccountCredentials
      .fetch({ id: editing.id, field: "both" })
      .then((c) => {
        if (cancelled) return;
        setPassword(c.password ?? "");
        setTwoFaSecret(c.twoFaSecret ?? "");
        setCredsLoaded(true);
      })
      .catch((e) => {
        if (!cancelled) toast.error("Gagal memuat kredensial akun: " + errMessage(e));
      });
    return () => { cancelled = true; };
  }, [open, editing, utils]);

  function applyPipe() {
    const parsed = parseAccountLines(pipeInput);
    if (!parsed.rows.length) {
      toast.error(parsed.errors[0]?.reason ?? "Format tidak dikenali — gunakan UID|PASSWORD|2FA|EMAIL");
      return;
    }
    const r = parsed.rows[0];
    setUid(r.uid);
    setPassword(r.password);
    setTwoFaSecret(r.twoFaSecret);
    setEmail(r.email);
    if (r.proxy) setProxy(r.proxy);
    if (r.avatarFolder) setAvatarFolder(r.avatarFolder);
    if (r.coverFolder) setCoverFolder(r.coverFolder);
    toast.success("Semua kolom form terisi dari baris format.");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!uid.trim() || (!editing && !password)) {
      toast.error("UID dan Password wajib diisi.");
      return;
    }
    const basePayload = {
      uid: uid.trim(),
      email: email.trim(),
      proxy: proxy.trim(),
      browser,
      groupName: groupName.trim() || "Default",
      avatarFolder: avatarFolder.trim(),
      coverFolder: coverFolder.trim(),
      preferredDeviceId,
      bio: bio.trim() || null,
      profileFields: { firstName: firstName.trim(), lastName: lastName.trim() },
      notes: notes.trim() || null,
    };
    try {
      if (editing) {
        await update.mutateAsync({
          id: editing.id,
          ...basePayload,
          ...(password ? { password } : {}),
          ...(credsLoaded || twoFaSecret ? { twoFaSecret: twoFaSecret.trim() } : {}),
        });
        toast.success(`Data akun UID ${uid} diperbarui.`);
      } else {
        await create.mutateAsync({ ...basePayload, password, twoFaSecret: twoFaSecret.trim() });
        toast.success(`Akun UID ${uid} ditambahkan.`);
      }
      await utils.fbmam.invalidate();
      onOpenChange(false);
      onSaved?.();
    } catch {
      // toast handled in mutation
    }
  }

  const inputCls = "bg-panelAlt border-input h-11 text-sm";
  const busy = create.isPending || update.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-panel border-hairline text-paper sm:max-w-2xl max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-lg">{editing ? `Edit Akun UID ${editing.uid}` : "Tambah Akun Baru"}</DialogTitle>
          <DialogDescription className="text-mist text-sm">
            Lengkapi form sesuai struktur <code className="font-mono text-cyan-300">UID|PASSWORD|2FA|EMAIL</code>, ditambah proxy, browser, dan folder foto.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/[0.04] p-3.5 space-y-2">
            <Label htmlFor="pipePaste" className="text-xs text-cyan-200 font-medium flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5" /> Isi otomatis dari 1 baris format pipe
            </Label>
            <div className="flex flex-col sm:flex-row gap-2">
              <Input
                id="pipePaste"
                value={pipeInput}
                onChange={(e) => setPipeInput(e.target.value)}
                placeholder="100012345678|PassRahasia|JBSWY3DPEHPK3PXP|email@domain.com"
                className="font-mono text-xs bg-background/80 border-input h-11 flex-1"
              />
              <Button type="button" onClick={applyPipe} variant="secondary" className="min-h-11 bg-cyan-400/15 text-cyan-200 hover:bg-cyan-400/25 border border-cyan-500/30">
                Isi Form
              </Button>
            </div>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="accUid" className="text-mist">UID Facebook *</Label>
              <Input id="accUid" required value={uid} onChange={(e) => setUid(e.target.value)} placeholder="10001234567890" className={`${inputCls} font-mono`} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="accEmail" className="text-mist">Email Akun</Label>
              <Input id="accEmail" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email@domain.com" className={`${inputCls} font-mono text-xs`} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="accPass" className="text-mist">Password {editing ? "(kosongkan bila tidak diubah)" : "*"}</Label>
              <div className="relative">
                <Input
                  id="accPass"
                  required={!editing}
                  type={showPass ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`${inputCls} font-mono pr-11`}
                />
                <button
                  type="button"
                  onClick={() => setShowPass(!showPass)}
                  aria-label={showPass ? "Sembunyikan password" : "Tampilkan password"}
                  className="absolute right-0 top-0 h-11 w-11 flex items-center justify-center text-mist hover:text-paper cursor-pointer"
                >
                  {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="acc2fa" className="text-mist">Kunci 2FA (Base32 secret key)</Label>
                <TotpCell secret={twoFaSecret} compact />
              </div>
              <Input id="acc2fa" value={twoFaSecret} onChange={(e) => setTwoFaSecret(e.target.value)} placeholder="JBSWY3DPEHPK3PXP" className={`${inputCls} font-mono text-xs uppercase`} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="accProxy" className="text-mist">Proxy per akun (opsional)</Label>
              <Input id="accProxy" value={proxy} onChange={(e) => setProxy(e.target.value)} placeholder="http://user:pass@ip:port atau host:port:user:pass" className={`${inputCls} font-mono text-xs`} />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1.5">
                <Label className="text-mist">Browser</Label>
                <Select value={browser} onValueChange={(v) => setBrowser(v as "chrome" | "edge")}>
                  <SelectTrigger className="h-11 bg-panelAlt border-input"><SelectValue /></SelectTrigger>
                  <SelectContent className="bg-panelAlt border-hairline text-paper">
                    <SelectItem value="chrome">Chrome</SelectItem>
                    <SelectItem value="edge">Edge</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="accGroup" className="text-mist">Grup</Label>
                <Input id="accGroup" value={groupName} onChange={(e) => setGroupName(e.target.value)} className={inputCls} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="accAvatar" className="text-mist">Folder foto profil di PC Windows</Label>
              <Input id="accAvatar" value={avatarFolder} onChange={(e) => setAvatarFolder(e.target.value)} placeholder="D:\Foto\Avatar" className={`${inputCls} font-mono text-xs`} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="accCover" className="text-mist">Folder foto sampul di PC Windows</Label>
              <Input id="accCover" value={coverFolder} onChange={(e) => setCoverFolder(e.target.value)} placeholder="D:\Foto\Sampul" className={`${inputCls} font-mono text-xs`} />
            </div>
            <div className="sm:col-span-2 rounded-lg border border-hairline bg-background/40 p-3">
              <DeviceTargetSelect
                value={preferredDeviceId}
                onChange={setPreferredDeviceId}
                label="PC Favorit Akun (opsional — akun dijalankan di PC favoritnya bila tidak pilih PC target)"
                anyLabel="Tanpa preferensi PC tertentu"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="accBio" className="text-mist">Bio profil default (opsional)</Label>
              <Textarea id="accBio" value={bio} onChange={(e) => setBio(e.target.value)} rows={2} className="bg-panelAlt border-input text-sm" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="accFirst" className="text-mist">Nama depan default</Label>
              <Input id="accFirst" value={firstName} onChange={(e) => setFirstName(e.target.value)} className={inputCls} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="accLast" className="text-mist">Nama belakang default</Label>
              <Input id="accLast" value={lastName} onChange={(e) => setLastName(e.target.value)} className={inputCls} />
            </div>
          </div>

          <DialogFooter className="gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} className="min-h-11 border-hairline bg-transparent hover:bg-panelAlt">
              Batal
            </Button>
            <Button type="submit" disabled={busy} className="min-h-11 bg-cyan-400 text-slate-950 hover:bg-cyan-300 font-semibold">
              {busy ? "Menyimpan…" : editing ? "Simpan Perubahan" : "Tambah Akun"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const SAMPLE_LINES = [
  "100012345678901|PasswordUtama1|JBSWY3DPEHPK3PXP|akun1@mail.com",
  "100023456789012|PasswordKedua2|KRSXG5CTMVRXEZLU|akun2@mail.com|http://user:pass@192.0.2.10:8080|D:\\Foto\\Avatar|D:\\Foto\\Sampul",
].join("\n");

export function ImportDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const [text, setText] = useState("");
  const [groupName, setGroupName] = useState("Default");
  const [browser, setBrowser] = useState<"chrome" | "edge">("chrome");
  const [mode, setMode] = useState<"update" | "skip">("update");
  const [result, setResult] = useState<{ imported: number; updated: number; skipped: number; errors: { line: number; raw: string; reason: string }[] } | null>(null);

  const parsed = useMemo(() => (text.trim() ? parseAccountLines(text) : null), [text]);
  const utils = trpc.useUtils();

  const importMut = trpc.fbmam.importAccounts.useMutation({
    onError: (e) => toast.error(errMessage(e)),
  });

  useEffect(() => {
    if (!open) setResult(null);
  }, [open]);

  function pickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    file.text().then((t) => {
      setText(t);
      setResult(null);
    });
    e.target.value = "";
  }

  async function runImport() {
    try {
      const r = await importMut.mutateAsync({ text, groupName, browser, mode });
      setResult(r);
      await utils.fbmam.invalidate();
      toast.success(`Impor selesai: ${r.imported} baru, ${r.updated} diperbarui.`);
    } catch {
      // handled
    }
  }

  const previewLine = parsed?.rows[0] ? formatAccountLine(parsed.rows[0]) : "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-panel border-hairline text-paper sm:max-w-3xl max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-lg">Impor Massal Akun</DialogTitle>
          <DialogDescription className="text-mist text-sm">
            Tempel baris per akun dengan format <code className="font-mono text-cyan-300">UID|PASSWORD|2FA|EMAIL</code>. Opsional tambahan: <code className="font-mono text-cyan-200/80">|PROXY|FOLDER_FOTO|FOLDER_SAMPUL</code>. Baris diawali <code className="font-mono">#</code> diabaikan.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Textarea
            value={text}
            onChange={(e) => { setText(e.target.value); setResult(null); }}
            rows={7}
            placeholder={SAMPLE_LINES}
            className="font-mono text-xs bg-background/80 border-input leading-relaxed"
          />

          <div className="flex flex-wrap items-center gap-2">
            <label className="cursor-pointer">
              <input type="file" accept=".txt,text/plain" className="hidden" onChange={pickFile} />
              <span className="inline-flex items-center gap-2 rounded-lg border border-hairline bg-panelAlt px-3.5 min-h-11 text-xs font-medium text-cyan-200 hover:bg-panel transition-colors">
                <FileUp className="h-4 w-4" /> Pilih File .TXT
              </span>
            </label>
            <Button type="button" variant="ghost" onClick={() => { setText(SAMPLE_LINES); setResult(null); }} className="min-h-11 text-xs text-mist hover:text-paper">
              Isi Contoh Format
            </Button>
            <Button type="button" variant="ghost" onClick={() => downloadText("contoh-akun.txt", SAMPLE_LINES + "\n")} className="min-h-11 text-xs text-mist hover:text-paper">
              Unduh Template .txt
            </Button>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="impGroup" className="text-mist text-xs">Grup untuk baris baru</Label>
              <Input id="impGroup" value={groupName} onChange={(e) => setGroupName(e.target.value)} className="h-11 bg-panelAlt border-input" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-mist text-xs">Browser default</Label>
              <Select value={browser} onValueChange={(v) => setBrowser(v as "chrome" | "edge")}>
                <SelectTrigger className="h-11 bg-panelAlt border-input"><SelectValue /></SelectTrigger>
                <SelectContent className="bg-panelAlt border-hairline text-paper">
                  <SelectItem value="chrome">Google Chrome</SelectItem>
                  <SelectItem value="edge">Microsoft Edge</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-mist text-xs">Jika UID sudah ada</Label>
              <Select value={mode} onValueChange={(v) => setMode(v as "update" | "skip")}>
                <SelectTrigger className="h-11 bg-panelAlt border-input"><SelectValue /></SelectTrigger>
                <SelectContent className="bg-panelAlt border-hairline text-paper">
                  <SelectItem value="update">Perbarui password, 2FA, email</SelectItem>
                  <SelectItem value="skip">Lewati (jangan ubah)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {parsed && (
            <div className="rounded-lg border border-hairline bg-background/60 p-3.5 space-y-2.5">
              <div className="flex flex-wrap gap-4 font-mono text-xs">
                <span className="text-emerald-300">Valid: {parsed.rows.length}</span>
                <span className={parsed.errors.length ? "text-red-300" : "text-slate-400"}>Baris salah: {parsed.errors.length}</span>
                <span className="text-slate-400">Kosong/komentar: {parsed.skippedLines}</span>
              </div>
              {previewLine && (
                <p className="font-mono text-[11px] text-slate-400 truncate">Contoh terbaca: {previewLine}</p>
              )}
              {parsed.errors.length > 0 && (
                <div className="max-h-32 overflow-y-auto space-y-1 text-[11px] font-mono text-red-300/90 border-t border-hairline pt-2">
                  {parsed.errors.slice(0, 10).map((er, i) => (
                    <p key={i}>Baris {er.line}: {er.reason} <span className="text-slate-500">({er.raw})</span></p>
                  ))}
                  {parsed.errors.length > 10 && <p className="text-slate-400">…dan {parsed.errors.length - 10} baris lainnya.</p>}
                </div>
              )}
            </div>
          )}

          {result && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/[0.06] p-4 space-y-2">
              <p className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" /> Hasil Impor
              </p>
              <p className="text-xs text-mist">
                Baru ditambahkan: <strong className="text-paper">{result.imported}</strong> • Diperbarui: <strong className="text-paper">{result.updated}</strong> • Dilewati: <strong className="text-paper">{result.skipped}</strong>
              </p>
              {result.errors.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => downloadText("laporan-error-impor.txt", result.errors.map((e) => `Baris ${e.line}: ${e.reason} | ${e.raw}`).join("\n"))}
                  className="min-h-11 text-xs border-hairline bg-transparent text-mist"
                >
                  Unduh {result.errors.length} Laporan Baris Bermasalah
                </Button>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} className="min-h-11 border-hairline bg-transparent hover:bg-panelAlt">
            Tutup
          </Button>
          <Button
            type="button"
            disabled={!parsed?.rows.length || importMut.isPending}
            onClick={runImport}
            className="min-h-11 bg-cyan-400 text-slate-950 hover:bg-cyan-300 font-semibold"
          >
            {importMut.isPending ? "Mengimpor…" : `Impor ${parsed?.rows.length ?? 0} Akun Valid`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
