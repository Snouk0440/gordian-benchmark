import { Link } from "react-router-dom";

function Nav() {
  return (
    <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
        <Link to="/" className="text-lg font-extrabold tracking-tight text-brand">daftar</Link>
        <nav className="hidden gap-8 text-sm font-medium text-slate-600 md:flex">
          <a href="#imkoniyatlar" className="hover:text-ink">Imkoniyatlar</a>
          <a href="#narxlar" className="hover:text-ink">Narxlar</a>
          <a href="#mijozlar" className="hover:text-ink">Mijozlar</a>
        </nav>
        <div className="flex items-center gap-3">
          <Link to="/kirish" className="text-sm font-semibold text-slate-700 hover:text-ink">Kirish</Link>
          <Link to="/royxatdan-otish" className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark">
            Bepul boshlash
          </Link>
        </div>
      </div>
    </header>
  );
}

const FEATURES = [
  ["Kadrlar boshqaruvi", "Xodimlar, lavozimlar, shartnomalar va hujjatlar — hammasi bir tizimda."],
  ["Oylik maosh", "Maoshlarni hisoblang, kartalarga to'lovlarni bir necha bosqichda tasdiqlang."],
  ["Invoyslar", "UZS va USD invoyslar, avtomatik PDF va mijozlar portali orqali to'lovlar."],
  ["Hisobotlar", "Moliyaviy va kadrlar hisobotlarini real vaqtda ko'ring va eksport qiling."],
  ["Hujjatlar", "Shartnomalar va skanerlarni xavfsiz saqlang, bir marta bosib yuklang."],
  ["Integratsiyalar", "Webhook va API orqali boshqa tizimlaringiz bilan bog'laning."],
];

const PRICING = [
  ["Boshlang'ich", "0 so'm", ["10 tagacha xodim", "Asosiy invoyslar", "Email qo'llab-quvvatlash"]],
  ["Biznes", "490 000 so'm/oy", ["100 tagacha xodim", "Oylik maosh moduli", "Hisobotlar va eksport", "Webhook integratsiya"]],
  ["Korporativ", "Kelishilgan holda", ["Cheksiz xodim", "SSO va rollar", "Maxsus SLA", "Shaxsiy menejer"]],
];

export function Landing() {
  return (
    <div className="min-h-screen bg-white">
      <Nav />

      <section className="mx-auto max-w-6xl px-6 py-20">
        <div className="grid items-center gap-10 md:grid-cols-2">
          <div>
            <p className="mb-3 inline-block rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand-dark">
              O'zbekiston bizneslari uchun
            </p>
            <h1 className="text-4xl font-extrabold leading-tight text-ink md:text-5xl">
              Kadrlar, oylik maosh va invoyslar — bitta daftарda
            </h1>
            <p className="mt-5 max-w-lg text-lg text-slate-600">
              Daftar kichik va o'rta bizneslarga xodimlar, shartnomalar, maosh va
              mijozlar hisob-kitobini bir tizimda yuritishga yordam beradi.
            </p>
            <div className="mt-8 flex gap-4">
              <Link to="/royxatdan-otish" className="rounded-lg bg-brand px-6 py-3 font-semibold text-white hover:bg-brand-dark">
                14 kun bepul sinab ko'ring
              </Link>
              <a href="#imkoniyatlar" className="rounded-lg border border-slate-300 px-6 py-3 font-semibold text-slate-700 hover:border-slate-400">
                Batafsil
              </a>
            </div>
            <p className="mt-4 text-sm text-slate-400">Karta talab qilinmaydi.</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-gradient-to-br from-brand-soft to-white p-6 shadow-sm">
            <div className="rounded-xl bg-white p-5 shadow">
              <div className="mb-4 flex items-center justify-between">
                <span className="font-semibold text-ink">Boshqaruv paneli</span>
                <span className="text-xs text-slate-400">2026-yil, noyabr</span>
              </div>
              <div className="grid grid-cols-3 gap-3 text-center">
                {[["Xodimlar", "84"], ["Invoyslar", "231"], ["To'lovlar", "51"]].map(([k, v]) => (
                  <div key={k} className="rounded-lg bg-slate-50 p-3">
                    <div className="text-2xl font-bold text-ink">{v}</div>
                    <div className="text-xs text-slate-500">{k}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="imkoniyatlar" className="border-t border-slate-100 bg-slate-50 py-20">
        <div className="mx-auto max-w-6xl px-6">
          <h2 className="text-3xl font-bold text-ink">Biznesingiz uchun barcha vositalar</h2>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {FEATURES.map(([t, d]) => (
              <div key={t} className="rounded-xl border border-slate-200 bg-white p-6">
                <h3 className="text-lg font-semibold text-ink">{t}</h3>
                <p className="mt-2 text-sm text-slate-600">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="narxlar" className="py-20">
        <div className="mx-auto max-w-6xl px-6">
          <h2 className="text-3xl font-bold text-ink">Oddiy va shaffof narxlar</h2>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {PRICING.map(([plan, price, feats], i) => (
              <div key={plan} className={`rounded-2xl border p-6 ${i === 1 ? "border-brand shadow-lg" : "border-slate-200"}`}>
                <h3 className="text-lg font-semibold text-ink">{plan}</h3>
                <p className="mt-2 text-2xl font-extrabold text-ink">{price}</p>
                <ul className="mt-4 space-y-2 text-sm text-slate-600">
                  {(feats as string[]).map((f) => (
                    <li key={f} className="flex gap-2"><span className="text-brand">✓</span>{f}</li>
                  ))}
                </ul>
                <Link to="/royxatdan-otish" className={`mt-6 block rounded-lg px-4 py-2 text-center text-sm font-semibold ${i === 1 ? "bg-brand text-white hover:bg-brand-dark" : "border border-slate-300 text-slate-700"}`}>
                  Tanlash
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="mijozlar" className="border-t border-slate-100 bg-slate-50 py-16">
        <div className="mx-auto max-w-6xl px-6 text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-slate-400">Bizga ishonadilar</p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-10 text-xl font-bold text-slate-400">
            <span>Oltin savdo</span><span>Zamin logistika</span><span>Navro'z textil</span><span>Sharq qurilish</span>
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-200 py-10">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-6 text-sm text-slate-500 md:flex-row">
          <span className="font-extrabold text-brand">daftar</span>
          <span>© 2026 Daftar. Barcha huquqlar himoyalangan.</span>
          <span>Toshkent, O'zbekiston</span>
        </div>
      </footer>
    </div>
  );
}
