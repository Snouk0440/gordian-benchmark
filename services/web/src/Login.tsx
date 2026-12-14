import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "./auth.tsx";

export function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      await login(email, password);
      nav("/app");
    } catch {
      setErr("Email yoki parol noto'g'ri.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Hisobingizga kiring" alt={<>Hisobingiz yo'qmi? <Link className="font-semibold text-brand" to="/royxatdan-otish">Ro'yxatdan o'ting</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email" type="email" value={email} onChange={setEmail} placeholder="siz@kompaniya.uz" />
        <Field label="Parol" type="password" value={password} onChange={setPassword} placeholder="••••••••" />
        {err && <p className="text-sm text-red-600">{err}</p>}
        <button disabled={busy} className="w-full rounded-lg bg-brand px-4 py-2.5 font-semibold text-white hover:bg-brand-dark disabled:opacity-60">
          {busy ? "Kirilmoqda…" : "Kirish"}
        </button>
      </form>
    </AuthCard>
  );
}

export function AuthCard({ title, children, alt }: { title: string; children: React.ReactNode; alt: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
      <div className="w-full max-w-md">
        <Link to="/" className="mb-6 block text-center text-2xl font-extrabold text-brand">daftar</Link>
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <h1 className="mb-6 text-xl font-bold text-ink">{title}</h1>
          {children}
        </div>
        <p className="mt-4 text-center text-sm text-slate-500">{alt}</p>
      </div>
    </div>
  );
}

export function Field({ label, type, value, onChange, placeholder }: {
  label: string; type: string; value: string; onChange: (v: string) => void; placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-brand focus:ring-2 focus:ring-brand-soft"
        required
      />
    </label>
  );
}
