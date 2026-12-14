import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "./auth.tsx";
import { AuthCard, Field } from "./Login.tsx";

export function Signup() {
  const { signup } = useAuth();
  const nav = useNavigate();
  const [fullName, setFullName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      await signup(email, password, companyName, fullName);
      nav("/app");
    } catch (ex: any) {
      setErr(ex?.status === 409 ? "Bu email allaqachon ro'yxatdan o'tgan." : "Ro'yxatdan o'tishda xatolik.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Bepul hisob yarating" alt={<>Hisobingiz bormi? <Link className="font-semibold text-brand" to="/kirish">Kiring</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="To'liq ism" type="text" value={fullName} onChange={setFullName} placeholder="Akmal Karimov" />
        <Field label="Kompaniya nomi" type="text" value={companyName} onChange={setCompanyName} placeholder="Oltin savdo MChJ" />
        <Field label="Email" type="email" value={email} onChange={setEmail} placeholder="siz@kompaniya.uz" />
        <Field label="Parol" type="password" value={password} onChange={setPassword} placeholder="Kamida 8 ta belgi" />
        {err && <p className="text-sm text-red-600">{err}</p>}
        <button disabled={busy} className="w-full rounded-lg bg-brand px-4 py-2.5 font-semibold text-white hover:bg-brand-dark disabled:opacity-60">
          {busy ? "Yaratilmoqda…" : "Ro'yxatdan o'tish"}
        </button>
      </form>
    </AuthCard>
  );
}
