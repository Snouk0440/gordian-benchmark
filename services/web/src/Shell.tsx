import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "./auth.tsx";

const NAV = [
  ["", "Boshqaruv paneli"],
  ["xodimlar", "Xodimlar"],
  ["invoyslar", "Invoyslar"],
  ["hisobotlar", "Hisobotlar"],
  ["sozlamalar", "Sozlamalar"],
];

export function Shell() {
  const { me, logout } = useAuth();
  const nav = useNavigate();
  const active = me?.memberships.find((m) => m.company_id === me.activeCompany);

  return (
    <div className="flex min-h-screen bg-slate-50">
      <aside className="flex w-60 flex-col border-r border-slate-200 bg-white">
        <div className="px-6 py-5 text-xl font-extrabold text-brand">daftar</div>
        <nav className="flex-1 space-y-1 px-3">
          {NAV.map(([to, label]) => (
            <NavLink
              key={to}
              to={`/app/${to}`}
              end={to === ""}
              className={({ isActive }) =>
                `block rounded-lg px-3 py-2 text-sm font-medium ${isActive ? "bg-brand-soft text-brand-dark" : "text-slate-600 hover:bg-slate-100"}`
              }
            >
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-200 p-3 text-xs text-slate-400">v0.1 · benchmark</div>
      </aside>

      <div className="flex flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-3">
          <div>
            <label className="sr-only">Ish maydoni</label>
            <select
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              value={me?.activeCompany}
              onChange={() => { /* workspace switch wired with the switch endpoint later */ }}
            >
              {me?.memberships.map((m) => (
                <option key={m.company_id} value={m.company_id}>{m.name}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-4">
            <span className="text-sm text-slate-600">
              {me?.user?.first_name} {me?.user?.last_name}
              <span className="ml-2 rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-500">{active?.role}</span>
            </span>
            <button
              onClick={() => { logout(); nav("/"); }}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:border-slate-400"
            >
              Chiqish
            </button>
          </div>
        </header>
        <main className="flex-1 p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
