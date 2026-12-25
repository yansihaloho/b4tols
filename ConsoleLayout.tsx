import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import {
  Activity,
  Download,
  Globe,
  Image as ImageIcon,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { LOGIN_PATH } from "@/const";
import { trpc } from "@/providers/trpc";
import { Button } from "@/components/ui/button";

const NAV = [
  { path: "/", label: "Pusat Kontrol", icon: LayoutDashboard },
  { path: "/akun", label: "Data Akun", sub: "UID|PASSWORD|2FA|EMAIL", icon: Users },
  { path: "/sesi", label: "Profil Browser", sub: "Sesi & Proxy", icon: Globe },
  { path: "/profil", label: "Foto & Info Profil", sub: "Folder & Email", icon: ImageIcon },
  { path: "/antrean", label: "Antrean & Log", sub: "Monitor Runner", icon: Activity },
  { path: "/runner", label: "Runner & Installer", sub: "Unduh .EXE", icon: Download },
];

function RadarSigil() {
  return (
    <svg viewBox="0 0 40 40" className="h-9 w-9 shrink-0" aria-hidden="true">
      <rect x="1" y="1" width="38" height="38" rx="9" fill="#0c1220" stroke="#1a2540" strokeWidth="1.5" />
      <circle cx="20" cy="20" r="11" fill="none" stroke="#22d3ee" strokeOpacity="0.35" strokeWidth="1.2" />
      <circle cx="20" cy="20" r="6.5" fill="none" stroke="#22d3ee" strokeOpacity="0.6" strokeWidth="1.2" />
      <line x1="20" y1="20" x2="29" y2="11" stroke="#22d3ee" strokeWidth="1.5" />
      <circle cx="20" cy="20" r="2.5" fill="#22d3ee" />
      <circle cx="26" cy="25" r="1.8" fill="#34d399" />
    </svg>
  );
}

export function ConsoleLayout({ children }: { children: ReactNode }) {
  const { user, isLoading, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { data: ov } = trpc.fbmam.overview.useQuery(undefined, {
    enabled: Boolean(user),
    refetchInterval: 15000,
  });

  useEffect(() => {
    if (!isLoading && !user) navigate(LOGIN_PATH);
  }, [isLoading, user, navigate]);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (isLoading) {
    return (
      <div className="min-h-dvh bg-background flex flex-col items-center justify-center gap-4">
        <RadarSigil />
        <p className="font-mono text-xs tracking-widest text-cyan-300/80 uppercase">Memuat FBMAM Control Center…</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-dvh bg-background flex flex-col items-center justify-center gap-4 px-6 text-center">
        <RadarSigil />
        <h1 className="text-xl font-semibold text-paper">Masuk untuk membuka FBMAM Control Center</h1>
        <p className="text-sm text-mist max-w-sm">Data akun, kunci 2FA, dan runner Windows dilindungi dengan akun Kimi Anda.</p>
        <Button onClick={() => navigate(LOGIN_PATH)} className="min-h-11 bg-cyan-400 text-slate-950 hover:bg-cyan-300 font-semibold px-6">
          Lanjut ke Halaman Login
        </Button>
      </div>
    );
  }

  const activeItem = NAV.find((n) => n.path === location.pathname) ?? NAV[0];
  const activeCount = (ov?.jobCounts?.running ?? 0) + (ov?.jobCounts?.waiting_manual ?? 0);

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#080d18] border-r border-hairline">
      <div className="flex items-center gap-3 px-5 py-5 border-b border-hairline">
        <RadarSigil />
        <div className="min-w-0">
          <p className="font-bold text-lg tracking-tight text-paper leading-none">FBMAM</p>
          <p className="mono-label text-cyan-300/80 mt-1.5">CONTROL CENTER</p>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="ml-auto lg:hidden h-11 w-11 flex items-center justify-center rounded-md text-mist hover:text-paper hover:bg-panelAlt"
          aria-label="Tutup menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="px-5 py-3 border-b border-hairline flex items-center justify-between font-mono text-[11px]">
        <span className="text-mist">STATUS RUNNER</span>
        <span className={`inline-flex items-center gap-1.5 ${ov?.runnerOnline ? "text-emerald-300" : "text-slate-400"}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${ov?.runnerOnline ? "bg-emerald-400 animate-status-pulse" : "bg-slate-500"}`} />
          {ov?.runnerOnline ? "ONLINE" : "OFFLINE"}
        </span>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Navigasi utama">
        {NAV.map((item) => {
          const active = location.pathname === item.path;
          return (
            <Link
              key={item.path}
              to={item.path}
              aria-current={active ? "page" : undefined}
              className={`group flex items-center gap-3 rounded-lg px-3 py-3 min-h-[48px] transition-colors ${
                active
                  ? "bg-cyan-500/10 text-cyan-300 ring-1 ring-cyan-500/30"
                  : "text-mist hover:bg-panelAlt hover:text-paper"
              }`}
            >
              <item.icon className={`h-4.5 w-4.5 shrink-0 ${active ? "text-cyan-300" : "text-slate-400 group-hover:text-cyan-300"}`} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium leading-tight">{item.label}</span>
                {item.sub && <span className="block font-mono text-[10px] text-slate-500 mt-0.5 truncate">{item.sub}</span>}
              </span>
              {item.path === "/antrean" && activeCount > 0 && (
                <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">{activeCount}</span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="p-4 border-t border-hairline space-y-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <div className="flex items-start gap-2 text-[11px] text-slate-400 leading-relaxed">
          <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
          <span>CAPTCHA manual terpandu, 2FA TOTP otomatis, tanpa modifikasi antivirus.</span>
        </div>
        <div className="flex items-center gap-2.5 rounded-lg bg-panel px-3 py-2 border border-hairline">
          <div className="h-8 w-8 rounded-full bg-cyan-500/15 text-cyan-300 flex items-center justify-center font-bold text-xs shrink-0">
            {(user.name || "U").slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-paper truncate">{user.name || "Pengguna"}</p>
            <p className="font-mono text-[10px] text-slate-500 truncate">{user.email || "akun Kimi"}</p>
          </div>
          <button
            type="button"
            onClick={() => logout()}
            title="Keluar"
            aria-label="Keluar dari akun"
            className="h-11 w-11 -mr-2 flex items-center justify-center rounded text-mist hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh bg-background text-paper">
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:flex lg:w-[248px] lg:z-30">{sidebarContent}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="relative h-full w-[290px] max-w-[85vw]">{sidebarContent}</aside>
        </div>
      )}

      <div className="lg:pl-[248px] flex min-h-dvh flex-col">
        <header className="sticky top-0 z-20 border-b border-hairline bg-background/90 backdrop-blur-md">
          <div className="flex items-center gap-3 px-4 sm:px-6 h-16">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden h-11 w-11 -ml-2 flex items-center justify-center rounded-lg text-paper hover:bg-panelAlt cursor-pointer"
              aria-label="Buka menu navigasi"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="text-base sm:text-lg font-semibold tracking-tight text-paper truncate">{activeItem.label}</h1>
              <p className="hidden sm:block font-mono text-[10px] text-slate-500 truncate">
                {activeItem.sub || "FBMAM AUTOMATION WORKSPACE"} • TERHUBUNG SEBAGAI {(user.name || "USER").toUpperCase()}
              </p>
            </div>
            <div className="hidden md:flex items-center gap-3 font-mono text-[11px]">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-panel px-2.5 py-1.5 text-mist">
                <KeyRound className="h-3.5 w-3.5 text-cyan-300" />
                Antrean: <strong className="text-paper">{ov?.jobCounts?.queued ?? 0}</strong>
              </span>
              <span className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 ${ov?.runnerOnline ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-hairline bg-panel text-mist"}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${ov?.runnerOnline ? "bg-emerald-400 animate-status-pulse" : "bg-slate-500"}`} />
                Runner {ov?.runnerOnline ? "Online" : "Offline"}
              </span>
            </div>
          </div>
        </header>
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
