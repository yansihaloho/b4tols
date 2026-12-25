# FBMAM Control Center v2 & Runner Windows 2.0

Sistem manajemen profil browser terisolasi per akun Facebook milik pengguna (format `UID|PASSWORD|2FA|EMAIL`), lengkap dengan runner desktop C# WinForms (.NET 8) dan installer NSIS `.exe` untuk Windows 10/11 x64.

## Arsitektur v2

- **Dashboard Web** (`src/`): React 19 + TypeScript + Tailwind + shadcn/ui, tRPC 11 (superjson), Drizzle ORM MySQL. Halaman:
  - **Pusat Kontrol** (`/`): ringkasan akun, status PC online, tugas terbaru, log sistem.
  - **Data Akun** (`/akun`): pencarian debounce + filter grup/status sisi server, **paginasi** (25/50/100/200 per halaman), pilih seluruh hasil filter lintas halaman (`resolveAccountIds`), TOTP live batch (`totpBatch` — kunci Base32 tidak dikirim ke browser), lihat/salin password per baris melalui prosedur audit-logged (`getAccountCredentials`), ekspor **streaming** (`GET /api/accounts/export`) untuk skala ribuan akun, target PC per batch, impor parser kanan-ke-kiri (mendukung `|` di password & URL `otpauth://`).
  - **Profil Browser** (`/sesi`): buka/login, cek sesi terverifikasi beranda, **Cek Proxy & IP** (`check_proxy`), tutup browser, pilih PC target.
  - **Foto & Info Profil** (`/profil`): preset Perpustakaan Folder PC, mode **Unik per Batch** vs **Acak** + **Pratinjau Pasangan** (`previewMediaAssignments`) yang nama file-nya dikunci ke payload tugas (`assignedAvatarFile` / `assignedCoverFile`), dialog pengaturan email dengan opsional **prefill email target tanpa submit akhir**, edit info profil dengan pencocokan label ketat.
  - **Antrean & Log** (`/antrean`): tombol **"Sudah Saya Selesaikan → Lanjutkan"** (`resumeManualJob` menaikkan `resumeCount` dan mengubah status ke `running` — runner yang memverifikasi & menutup status, tanpa logika `skip` palsu), info lease/attempt/PC target, ekspor CSV log (`GET /api/logs/export.csv`).
  - **Runner & Installer** (`/runner`): unduh Setup `.exe`, Portable ZIP, Source ZIP beserta SHA-256; generator **kode pairing sekali pakai** (`XXXXX-XXXXX`, berlaku 10 menit) + Pairing JSON + file `.json`; tabel manajemen perangkat (online/offline, rename, batas konkurensi per PC, cabut akses); daftar Perpustakaan Folder; pengaturan global (`maxConcurrent`, jeda, `manualTimeoutMin`, `retentionDays`).

## Keamanan & Multi-PC

- **Enkripsi kredensial at rest**: `password` & `twoFaSecret` dienkripsi AES-256-GCM (`enc:v2:...`, kunci turunan `SHA256(APP_SECRET + ":fbmam-credential-v2")`). Migrasi otomatis dan terverifikasi dilakukan oleh `api/queries/ensure-schema.ts` (mengenkripsi baris plaintext lama tanpa menggandakan enkripsi). `listAccounts` tidak pernah mengirim password/secret ke klien (`maskAccount`).
- **Perangkat & Pairing**: setiap PC memiliki `deviceKey` persisten dan `deviceToken` rahasia (`dt_...`, di server hanya disimpan hash SHA-256 di tabel `runnerDevices`). Di Windows, token disimpan terenkripsi **DPAPI CurrentUser** (`CryptProtectData` P/Invoke tanpa NuGet). Header autentikasi: `x-device-id` dan `x-device-token`. Revoke perangkat langsung menolak token tersebut.
- **Lease & Kunci Akun**: lease 3 menit diperbarui oleh runner tiap ~25 detik. Tugas yatim (lease habis >2,5 menit tanpa refresh) dikembalikan ke antrean bila `attemptCount < 3`, selebihnya gagal jujur. Maksimal 1 tugas non-`close_browser` aktif per `accountId`. Slot konkurensi hanya dihitung dari status `running` (`waiting_manual` membebaskan slot).

## Runner C# (`desktop/FBMAM.Runner` + `desktop/FBMAM.Core`)

- Tanpa NuGet pihak ketiga; Chrome DevTools Protocol lewat `ClientWebSocket`, proxy HTTP auth via `Fetch.continueWithAuth`, `BrowserManager` dengan kunci per-akun `SemaphoreSlim` yang selalu dilepas lewat `using`/`finally` (`AccountLease`), penutupan browser otomatis terdeteksi (`BrowserClosedException`).
- Mesin login satu loop luar (`JobExecutor.cs`): preflight proxy (IP keluar via `api.ipify.org` di dalam browser ber-proxy, timeout 14 detik) sebelum password dikirim; deteksi `PASSWORD_SALAH` (gagal cepat, tidak retry), `PROXY_MATI`, akun dinonaktifkan; TOTP dengan offset jam server (`serverTimeMs`) maksimal percobaan terbatas lalu mode manual.
- **CAPTCHA / Checkpoint / 2FA manual terpandu** (bukan solver/bypass): memutar suara, membawa jendela browser ke depan, menandai judul `[BUTUH MANUAL - UID …]`, dan membuka **Tab Pendamping PC** (`CompanionSession.cs`) yang berkomunikasi lewat CDP `Runtime.addBinding` + `Runtime.evaluate` (tanpa server HTTP lokal): menampilkan status & TOTP live, tombol **Lanjutkan**, tombol **Batalkan**, serta kolom **Isi Kode Verifikasi ke Form** (mengisi kode tanpa submit akhir). Batas waktu manual sesuai `manualTimeoutMin`; bila habis tanpa sesi terverifikasi di beranda, tugas berstatus `failed` jujur.
- Media upload: reservasi unik per `batchId|folder` + riwayat `_lastMedia` persisten, set file ke input di modal teratas (`DOM.setFileInputFiles`), verifikasi modal tertutup, konfirmasi manual hanya lewat Resume bila modal sudah tertutup; bila foto profil gagal, sampul tidak dilanjutkan secara semu.
- WinForms: 4 tab (Koneksi & PC Ini, Perpustakaan Folder dengan `FolderBrowserDialog` & sinkronisasi ke server, Tugas Aktif dengan Lanjutkan/Isi Kode/Batalkan, Log), NotifyIcon System Tray, opsi jalankan saat Windows startup (`HKCU\...\CurrentVersion\Run`), single-instance mutex, konfirmasi keluar saat ada tugas aktif.

## Batasan Keselamatan (Tetap Berlaku)

- Tidak ada auto-comment acak, auto-like, atau auto-watch Reels (seeding engagement lintas akun).
- Tidak ada bypass/solver CAPTCHA atau checkpoint otomatis (selalu manual terpandu).
- Tidak ada submit otomatis massal penggantian/penghapusan email (verifikasi kata sandi & kode email tetap manual; runner hanya membuka halaman & boleh mengisi alamat email target tanpa submit).
- Tidak ada crack lisensi, perintah pengecualian antivirus, atau hack kebijakan registry Chrome.

## Build Windows & CI

- Lokal (Windows PowerShell): `pwsh installer/build-windows.ps1` — menjalankan test `FBMAM.Core` (`TOTP RFC vectors`, cross-check HMAC, parser pipe, parser proxy), `dotnet publish` win-x64 self-contained single-file, `makensis` dengan `/DAPP_DIR` & `/DOUT_FILE`, dan membuat Portable ZIP.
- Tanda tangan Authenticode opsional: set `FBMAM_PFX_PATH` (dan `FBMAM_PFX_PASSWORD` bila ada) — script memakai `signtool` SHA-256 + timestamp server pada runner maupun installer.
- CI GitHub Actions: `.github/workflows/build-windows.yml` (`windows-latest`, `setup-dotnet@v4`, test Core, publish, NSIS via choco, upload artifact; input `sign_authenticode` menggunakan secret `FBMAM_PFX_BASE64` & `FBMAM_PFX_PASSWORD`).
- Build di Linux untuk cross-compile:
  - `dotnet publish desktop/FBMAM.Runner/FBMAM.Runner.csproj -c Release -r win-x64 --self-contained true -o /tmp/fbmam-publish` (`EnableWindowsTargeting=true`)
  - NSIS 3.08: `NSISDIR=/usr/share/nsis makensis -INPUTCHARSET UTF8 -DAPP_DIR=... -DOUT_FILE=... installer/fbmam-setup.nsi`
