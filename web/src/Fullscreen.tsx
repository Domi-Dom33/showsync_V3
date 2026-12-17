import React, { useEffect, useState } from "react";

/* Plein écran : ordinateur, Android et iPad. Sur iPhone, Safari ne le permet pas à un site :
   on explique l'ajout à l'écran d'accueil, qui ouvre la page sans les barres de Safari. */
export function FullscreenButton() {
  const doc = document as any, root = document.documentElement as any;
  const [on, setOn] = useState(!!(doc.fullscreenElement || doc.webkitFullscreenElement));
  const [help, setHelp] = useState(false);
  useEffect(() => {
    const f = () => setOn(!!(doc.fullscreenElement || doc.webkitFullscreenElement));
    document.addEventListener("fullscreenchange", f); document.addEventListener("webkitfullscreenchange", f);
    return () => { document.removeEventListener("fullscreenchange", f); document.removeEventListener("webkitfullscreenchange", f); };
  }, []);
  // Déjà ouvert depuis l'écran d'accueil : rien à proposer
  if ((navigator as any).standalone || window.matchMedia?.("(display-mode: standalone)").matches) return null;
  const toggle = async () => {
    try {
      if (on) { await (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc); return; }
      const ask = root.requestFullscreen || root.webkitRequestFullscreen;
      if (!ask) { setHelp(true); return; }
      await ask.call(root);
    } catch { if (!on) setHelp(true); }
  };
  return (
    <>
      <button onClick={toggle} className="shrink-0 inline-flex items-center gap-1.5 text-xs font-black px-3 py-2 rounded-full bg-[#2b3546] border border-white/25 text-white">⛶ {on ? "Quitter" : "Plein écran"}</button>
      {help && (
        <div onClick={() => setHelp(false)} className="fixed inset-0 z-50 bg-black/70 grid place-items-center p-4">
          <div role="dialog" aria-label="Plein écran" onClick={(e) => e.stopPropagation()} className="w-full max-w-[420px] rounded-2xl bg-white border border-[var(--line)] text-[var(--ink)] p-5">
            <h2 className="text-xl font-black">⛶ Plein écran sur iPhone</h2>
            <ol className="mt-3 space-y-2 text-base font-bold list-decimal pl-5">
              <li>Touche le bouton <b>Partager</b> de Safari (le carré avec la flèche).</li>
              <li>Choisis <b>« Sur l'écran d'accueil »</b>, puis <b>Ajouter</b>.</li>
              <li>Ouvre ShowSync avec la nouvelle icône : il s'affiche en plein écran.</li>
            </ol>
            <button onClick={() => setHelp(false)} className="mt-4 w-full py-3.5 rounded-2xl text-lg font-black mode-on bg-[#111827] text-white">Compris</button>
          </div>
        </div>
      )}
    </>
  );
}
