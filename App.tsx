import { Suspense, lazy } from "react";
import { Routes, Route } from "react-router";
import { Toaster } from "sonner";
import { ConsoleLayout } from "./components/ConsoleLayout";
import Login from "./pages/Login";
import NotFound from "./pages/NotFound";

const Dashboard = lazy(() => import("./pages/Dashboard"));
const Accounts = lazy(() => import("./pages/Accounts"));
const Sessions = lazy(() => import("./pages/Sessions"));
const ProfileMedia = lazy(() => import("./pages/ProfileMedia"));
const Jobs = lazy(() => import("./pages/Jobs"));
const RunnerSetup = lazy(() => import("./pages/RunnerSetup"));

function Wrapped({ children }: { children: React.ReactNode }) {
  return (
    <ConsoleLayout>
      <Suspense
        fallback={
          <div className="py-20 text-center font-mono text-xs tracking-widest text-cyan-300/70 uppercase">
            Memuat modul…
          </div>
        }
      >
        {children}
      </Suspense>
    </ConsoleLayout>
  );
}

export default function App() {
  return (
    <>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/" element={<Wrapped><Dashboard /></Wrapped>} />
        <Route path="/akun" element={<Wrapped><Accounts /></Wrapped>} />
        <Route path="/sesi" element={<Wrapped><Sessions /></Wrapped>} />
        <Route path="/profil" element={<Wrapped><ProfileMedia /></Wrapped>} />
        <Route path="/antrean" element={<Wrapped><Jobs /></Wrapped>} />
        <Route path="/runner" element={<Wrapped><RunnerSetup /></Wrapped>} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      <Toaster theme="dark" position="bottom-right" richColors closeButton />
    </>
  );
}
