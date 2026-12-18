import React, { useEffect, useRef, useState } from "react";
import { lsGet, lsSet } from "./lib/core";

/* Bips, vibrations et notifications.
   Un navigateur n'autorise le son qu'après une touche sur l'écran : le bouton « Activer les alertes » sert à ça,
   ensuite n'importe quelle touche suffit à réveiller le son après un rechargement. */
export type Alert = { key: string; title: string; body: string };
let ctx: AudioContext | null = null;
const audio = () => { const C = window.AudioContext || (window as any).webkitAudioContext; if (!ctx && C) ctx = new C(); return ctx; };
const wake = () => { try { const c = audio(); if (c && c.state !== "running") c.resume(); } catch { /* pas de son */ } };
const bips: { f: number; at: number }[] = ((window as any).__bips = []); // trace, pour les tests
function bip(f: number, dur: number, when = 0) {
  if (lsGet("showsync.son") === "0") return;
  bips.push({ f, at: Date.now() }); if (bips.length > 100) bips.shift();
  if (!ctx || ctx.state !== "running") return;
  const t = ctx.currentTime + when, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = "square"; o.frequency.value = f;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.01); g.gain.setValueAtTime(0.35, t + dur - 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + dur + 0.02);
}
const double = () => { bip(1175, 0.16); bip(1568, 0.25, 0.2); };
const vibre = () => { try { navigator.vibrate?.([400, 150, 400, 150, 400]); } catch { /* iPhone : pas de vibration depuis une page */ } };
const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const canNotify = () => "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;

const toKey = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
const post = (body: any) => fetch("/api/push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
async function subscribe(poste: string, essai: boolean): Promise<{ ok: boolean; msg?: string }> {
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const { key } = await (await fetch("/api/push", { cache: "no-store" })).json();
  if (!key) return { ok: false, msg: "notifications indisponibles sur le serveur" };
  let sub = await reg.pushManager.getSubscription();
  const old = sub?.options?.applicationServerKey; // clé du serveur changée : on se réabonne
  if (sub && old && btoa(String.fromCharCode(...new Uint8Array(old))) !== btoa(String.fromCharCode(...toKey(key)))) { await sub.unsubscribe(); sub = null; }
  sub = sub || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(key) }));
  return post({ poste, sub: sub.toJSON(), essai });
}
/** Changement de poste : ce téléphone ne doit plus recevoir les demandes de l'ancien. */
export async function unsubscribe() {
  try { const sub = await (await navigator.serviceWorker?.getRegistration("/"))?.pushManager.getSubscription(); if (sub) { await post({ off: true, sub: { endpoint: sub.endpoint } }); await sub.unsubscribe(); } } catch { /* */ }
}

/** count : 10…1 pendant un décompte, sinon null. goKey : identifiant du dernier top parti à l'instant. */
export function useAlerts({ alerts, count, goKey }: { alerts: Alert[]; count: number | null; goKey: string | null }) {
  useEffect(() => { const ev = ["pointerdown", "keydown"]; ev.forEach((e) => window.addEventListener(e, wake)); return () => ev.forEach((e) => window.removeEventListener(e, wake)); }, []);
  const seen = useRef(new Set<string>());
  const keys = alerts.map((a) => a.key).join("|");
  useEffect(() => {
    const fresh = alerts.filter((a) => !seen.current.has(a.key));
    seen.current = new Set(alerts.map((a) => a.key));
    if (fresh.length) { double(); vibre(); }
  }, [keys]);
  useEffect(() => { if (count !== null && count >= 1 && count <= 10) bip(880, 0.12); }, [count]);
  const last = useRef<string | null | undefined>(undefined);
  useEffect(() => { if (last.current !== undefined && goKey && goKey !== last.current) bip(1320, 0.6); last.current = goKey; }, [goKey]);
}

/** Bouton d'alertes. Avec un poste : son + vibration + notifications. Sans (Chef) : son seulement. */
export function AlertsButton({ poste, big, mini }: { poste?: string; big?: boolean; mini?: boolean }) {
  const [, force] = useState(0);
  const [info, setInfo] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { const id = window.setInterval(() => force((n) => n + 1), 1000); return () => window.clearInterval(id); }, []);
  useEffect(() => { if (!info) return; const id = window.setTimeout(() => setInfo(null), 12000); return () => window.clearTimeout(id); }, [info]);
  // Déjà autorisé : on remet ce téléphone sur son poste à chaque ouverture
  useEffect(() => { if (poste && canNotify() && Notification.permission === "granted" && lsGet("showsync.son") !== "0") subscribe(poste, false).catch(() => {}); }, [poste]);
  const off = lsGet("showsync.son") === "0";
  const son = ctx?.state === "running";
  const ready = !off && son && !(poste && canNotify() && Notification.permission === "default");
  const enable = async () => {
    lsSet("showsync.son", "1"); wake(); setBusy(true);
    window.setTimeout(() => { double(); vibre(); }, 120);
    try {
      if (!poste) setInfo({ ok: true, text: "Son activé." });
      else if (!canNotify()) setInfo({ ok: false, text: iPhone ? "Son activé. Pour les notifications sur iPhone : Safari → Partager → « Sur l'écran d'accueil », ouvre ShowSync avec l'icône, puis réactive les alertes." : "Son et vibration activés. Ce navigateur ne gère pas les notifications : utilise Chrome." });
      else {
        const p = await Notification.requestPermission();
        if (p !== "granted") setInfo({ ok: false, text: "Son et vibration activés, mais les notifications sont bloquées : autorise-les pour ce site dans les réglages du téléphone." });
        else { const r = await subscribe(poste, true); setInfo(r.ok ? { ok: true, text: "Alertes activées : tu dois recevoir une notification d'essai." } : { ok: false, text: `Son activé, mais la notification d'essai n'est pas partie (${r.msg || "erreur"}).` }); }
      }
    } catch (e: any) { setInfo({ ok: false, text: `Son activé, mais pas les notifications (${e?.message || "erreur"}).` }); }
    setBusy(false);
  };
  const disable = () => { lsSet("showsync.son", "0"); if (poste) unsubscribe(); setInfo({ ok: true, text: "Alertes coupées sur cet appareil." }); };
  const note = info && <p data-alertinfo className={`text-sm font-bold ${info.ok ? "text-emerald-700" : "text-amber-800"}`}>{info.text}</p>;
  if (big) return ready && !info ? null : (
    <div className="space-y-2">
      {!ready && <button data-alertes disabled={busy} onClick={enable} className="w-full rounded-2xl bg-cyan-600 text-white px-4 py-4 text-lg font-black">🔔 Activer les alertes<span className="block text-xs font-bold mt-0.5">bip, vibration et notification quand on te demande ton STANDBY</span></button>}
      {note}
    </div>
  );
  return <button data-son onClick={() => (ready ? disable() : enable())} aria-label={ready ? "Couper le son" : "Activer le son"} title={ready ? "Couper le son" : "Activer le son"} className={`shrink-0 inline-flex items-center gap-1.5 text-xs font-black px-3 py-2 rounded-full border ${ready ? "bg-[#2b3546] border-white/25 text-white" : "bg-amber-400 border-amber-400 text-black"}`}>{ready ? (mini ? "🔔" : "🔔 Son") : off ? (mini ? "🔕" : "🔕 Son coupé") : mini ? "🔔 Son ?" : "🔔 Activer le son"}</button>;
}
