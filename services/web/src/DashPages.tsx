import { useEffect, useState } from "react";
import { api } from "./api.ts";

function Panel({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <section>
      <h1 className="mb-5 text-2xl font-bold text-ink">{title}</h1>
      {children}
    </section>
  );
}

export function DashHome() {
  const [health, setHealth] = useState<number | null>(null);
  useEffect(() => {
    api<{ users: number }>("/health").then((h) => setHealth(h.users)).catch(() => {});
  }, []);
  const tiles = [
    ["Xodimlar", health ?? "—"],
    ["Ochiq invoyslar", "37"],
    ["Bu oy to'lovlar", "12"],
    ["Kutilayotgan maosh", "1"],
  ];
  return (
    <Panel title="Boshqaruv paneli">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {tiles.map(([k, v]) => (
          <div key={k as string} className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="text-3xl font-bold text-ink">{v}</div>
            <div className="mt-1 text-sm text-slate-500">{k}</div>
          </div>
        ))}
      </div>
      <p className="mt-6 text-sm text-slate-500">
        Xush kelibsiz! Chap menyudan kerakli bo'limni tanlang. Modullar keyingi
        bosqichlarda to'ldiriladi.
      </p>
    </Panel>
  );
}

export function Employees() {
  return <Panel title="Xodimlar"><Placeholder note="Xodimlar ro'yxati va shartnomalar moduli (Part 4)." /></Panel>;
}
export function Invoices() {
  return <Panel title="Invoyslar"><Placeholder note="Invoyslar va PDF moduli (Part 4)." /></Panel>;
}
export function Reports() {
  return <Panel title="Hisobotlar"><Placeholder note="Hisobot quruvchi moduli (Part 4)." /></Panel>;
}
export function Settings() {
  return <Panel title="Sozlamalar"><Placeholder note="Kompaniya sozlamalari, integratsiyalar (Part 4)." /></Panel>;
}

function Placeholder({ note }: { note: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-400">
      {note}
    </div>
  );
}
