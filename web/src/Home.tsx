import React, { useEffect, useState } from "react";

/* Page d'accueil / : deux grosses cartes, deux pages vraiment séparées. */
export default function Home() {
  const [info, setInfo] = useState<{ name: string; dateLabel: string; start: string } | null>(null);
  useEffect(() => {
    fetch("/api/state?role=operateur", { cache: "no-store" }).then((r) => r.json()).then((s) => setInfo(s.show)).catch(() => {});
  }, []);
  return (
    <main className="mx-auto max-w-[900px] px-4 py-8 sm:py-12 min-h-screen">
      <p className="text-xs font-black tracking-widest text-[var(--muted)]">SHOWSYNC</p>
      <h1 className="text-[clamp(28px,5vw,44px)] font-black leading-tight mt-2">Choisis ta page</h1>
      <p className="text-sm text-[var(--muted)] mt-2 [overflow-wrap:anywhere]">{info ? `${info.name} · ${info.dateLabel} · Début prévu ${info.start}:00` : "Connexion au serveur…"}</p>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <a href="/chef" className="block bg-[#111827] text-white rounded-3xl p-6 sm:p-7 hover:opacity-95 focus:outline-none focus:ring-4 focus:ring-red-300">
          <p className="text-4xl" aria-hidden="true">🎛️</p>
          <h2 className="text-2xl font-black mt-4">ENTRER COMME CHEF</h2>
          <p className="text-sm text-white/70 mt-2 leading-relaxed">Pupitre, programme, standby et lancement des tops.</p>
          <span className="inline-block mt-5 px-4 py-2.5 rounded-full bg-[var(--accent)] text-white text-sm font-black">/chef →</span>
        </a>
        <a href="/operateur" className="block bg-[#0b2f3a] text-white rounded-3xl p-6 sm:p-7 hover:opacity-95 focus:outline-none focus:ring-4 focus:ring-cyan-300">
          <p className="text-4xl" aria-hidden="true">🎧</p>
          <h2 className="text-2xl font-black mt-4">ENTRER COMME OPÉRATEUR</h2>
          <p className="text-sm text-white/70 mt-2 leading-relaxed">Ton poste, ton GO TOP et tes tops à venir.</p>
          <span className="inline-block mt-5 px-4 py-2.5 rounded-full bg-cyan-500 text-white text-sm font-black">/operateur →</span>
        </a>
      </div>
      <p className="text-xs text-[var(--muted)] mt-6">L'heure vient du serveur, jamais du téléphone.</p>
    </main>
  );
}
