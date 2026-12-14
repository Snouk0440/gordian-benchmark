import { Navigate, Route, Routes } from "react-router-dom";
import { Landing } from "./Landing.tsx";
import { Login } from "./Login.tsx";
import { Signup } from "./Signup.tsx";
import { Shell } from "./Shell.tsx";
import { DashHome, Employees, Invoices, Reports, Settings } from "./DashPages.tsx";
import { useAuth } from "./auth.tsx";

function Protected({ children }: { children: JSX.Element }) {
  const { me, loading } = useAuth();
  if (loading) return <div className="p-10 text-slate-500">Yuklanmoqda…</div>;
  if (!me?.user) return <Navigate to="/kirish" replace />;
  return children;
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/kirish" element={<Login />} />
      <Route path="/royxatdan-otish" element={<Signup />} />
      <Route
        path="/app"
        element={
          <Protected>
            <Shell />
          </Protected>
        }
      >
        <Route index element={<DashHome />} />
        <Route path="xodimlar" element={<Employees />} />
        <Route path="invoyslar" element={<Invoices />} />
        <Route path="hisobotlar" element={<Reports />} />
        <Route path="sozlamalar" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
