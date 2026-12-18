import { useCallback, useEffect, useRef, useState } from "react";

/* ===================== Types (vue envoyée par le serveur) ===================== */
export type Top = {
  id: string; index: number; title: string; owner: string; note: string; color: string; duration: number;
  operators: string[]; section: number; pre: boolean; mark: boolean; custom: boolean; goBy: string | null; chain: boolean; finBy: string | null; goFin?: string | null; prevFins?: { id: string; by: string; title: string }[]; ready?: boolean; free: boolean; noHour: boolean; offset: number; base: number; target: number;
};
export type Delay = { id: string; topId: string; title: string; poste: string; sec: number; label: string; status: "pending" | "accepted" | "refused"; at: number };
export type PosteInfo = { connected: boolean; rtt?: number | null; age?: number; n?: number };
export type ShowState = {
  serverTime: number; role: "chef" | "operateur";
  show: { id: string; name: string; dateLabel: string; dateShort: string; date: string; start: string; startMs: number };
  zone: string; zoneLabel: string; tz: string; sections: string[]; postes: string[];
  mode: "auto" | "manuel"; run: "live" | "stopped"; testActive: boolean; testReal: boolean; paused: boolean; pausedAt: number | null;
  hold: { topId: string; index: number; start: number; reason: "manuel" | "standby" | "poste" | "fin"; by?: string | null; retenu?: boolean; wait?: string[] } | null;
  launcher: string | null; given: { topId: string; by: string; at: number; auto?: boolean } | null;
  launched: { id: string; at: number } | null;
  fired: Record<string, number>; skipped: Record<string, number>;
  done: Record<string, Record<string, number>>; standby: Record<string, Record<string, { at: number; by: string }>>;
  missing: Record<string, string[]>; nextIndex: number | null; chronoStart: number | null;
  settings: { showReal: boolean; boucans: boolean; requireStandby: boolean; manualStart: boolean };
  seek: { at: number; pos: number } | null;
  current: { topId: string; title: string; at: number; endAt: number; deadAt: number | null; need: string[]; fin: Record<string, { at: number; by: string }> } | null;
  ends: { id: string; by: string; title: string; at: number; endAt: number | null; done: { at: number; by: string } | null; suite: string | null; auto: string | null }[];
  alerts?: { key: string; title: string; body: string }[];
  reel: { at: number; title: string } | null; reelMiss: number | null;
  started: boolean; go: { topId: string; title: string; at: number } | null;
  lastSync: { at: number } | null; chefConnected: boolean;
  tops: Top[]; delays: Delay[];
  // Chef uniquement
  shows?: { id: string; name: string; dateLabel: string; start: string }[];
  checklist?: { id: string; title: string; note: string; noHour: boolean; at: number; done: number | null }[];
  showDef?: any; zones?: { id: string; label: string; tz: string }[];
  clients?: { count: number; chef: number; operateurs: number; postes: Record<string, PosteInfo> };
  // Opérateur uniquement
  poste?: string | null;
};
export type Quality = "ok" | "warn" | "bad";

export const POSTES = ["Régie", "Éclairage", "Pyro", "Scène-Son", "Coordination"];
export const DELAY_OPTIONS = [
  { label: "10 sec", sec: 10 }, { label: "30 sec", sec: 30 }, { label: "1 min", sec: 60 }, { label: "2 min", sec: 120 },
  { label: "3 min", sec: 180 }, { label: "4 min", sec: 240 }, { label: "5 min", sec: 300 },
];

/* ===================== Stockage local (léger, jamais critique) ===================== */
export function lsGet(k: string): string | null { try { return window.localStorage.getItem(k); } catch { return null; } }
export function lsSet(k: string, v: string | null) { try { if (v === null) window.localStorage.removeItem(k); else window.localStorage.setItem(k, v); } catch { /* indisponible */ } }
function clientId() {
  try {
    let id = window.sessionStorage.getItem("showsync.cid");
    if (!id) { id = Math.random().toString(36).slice(2) + Date.now().toString(36); window.sessionStorage.setItem("showsync.cid", id); }
    return id;
  } catch { return Math.random().toString(36).slice(2); }
}

/* ===================== Synchro horloge serveur + temps réel ===================== */
type Sample = { rtt: number; off: number; at: number };

export function useShowSync(role: "chef" | "operateur", poste: string | null) {
  const [state, setState] = useState<ShowState | null>(null);
  const [tick, setTick] = useState(0);
  const cid = useRef(clientId());
  const samples = useRef<Sample[]>([]);
  const offset = useRef(0);
  const lastHelloOk = useRef(0);
  const lastMsg = useRef(0); // dernier message SSE (state/ping) ou polling réussi
  const sseOpen = useRef(false);

  const pickOffset = () => {
    const recent = samples.current.slice(-8);
    if (!recent.length) return;
    const best = recent.reduce((a, b) => (b.rtt < a.rtt ? b : a));
    offset.current = best.off;
  };
  const hello = useCallback(async () => {
    const t0 = performance.now();
    const before = Date.now();
    try {
      const last = samples.current[samples.current.length - 1];
      const res = await fetch("/api/hello", { method: "POST", headers: { "content-type": "application/json" }, cache: "no-store", body: JSON.stringify({ cid: cid.current, role, poste, rtt: last ? Math.round(last.rtt) : null }) });
      const rtt = performance.now() - t0;
      const j = await res.json();
      const after = before + rtt;
      samples.current.push({ rtt, off: j.t + rtt / 2 - after, at: Date.now() });
      if (samples.current.length > 20) samples.current.shift();
      pickOffset();
      lastHelloOk.current = Date.now();
      lastMsg.current = Math.max(lastMsg.current, Date.now() - 3000);
    } catch { /* réseau coupé : le voyant passera au rouge */ }
  }, [role, poste]);

  const burst = useCallback(async () => { samples.current = []; for (let i = 0; i < 5; i++) { await hello(); await new Promise((r) => setTimeout(r, 120)); } }, [hello]);

  const poll = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ role, cid: cid.current, ...(poste ? { poste } : {}) });
      const res = await fetch(`/api/state?${qs}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      setState(await res.json());
      lastMsg.current = Date.now();
    } catch { /* silencieux */ }
  }, [role, poste]);

  useEffect(() => {
    burst();
    const helloId = window.setInterval(hello, 3000);
    const qs = new URLSearchParams({ role, cid: cid.current, ...(poste ? { poste } : {}) });
    let es: EventSource | null = null;
    try {
      es = new EventSource(`/api/events?${qs}`);
      es.addEventListener("open", () => { sseOpen.current = true; });
      es.addEventListener("error", () => { sseOpen.current = false; });
      es.addEventListener("state", (e: MessageEvent) => { try { setState(JSON.parse(e.data)); lastMsg.current = Date.now(); } catch { /* */ } });
      es.addEventListener("ping", () => { lastMsg.current = Date.now(); });
      es.addEventListener("resync", () => { lastMsg.current = Date.now(); burst(); });
    } catch { es = null; }
    // Repli : si le flux temps réel ne passe pas (proxy, 4G…), on interroge le serveur chaque seconde.
    const pollId = window.setInterval(() => { if (Date.now() - lastMsg.current > 4500) poll(); }, 1000);
    poll();
    const tickId = window.setInterval(() => setTick((t) => t + 1), 200);
    return () => { window.clearInterval(helloId); window.clearInterval(pollId); window.clearInterval(tickId); es?.close(); };
  }, [role, poste, hello, burst, poll]);

  const now = Date.now() + offset.current;
  const best = samples.current.length ? Math.min(...samples.current.slice(-8).map((s) => s.rtt)) : null;
  const connected = Date.now() - lastMsg.current < 6000;
  const helloAge = Date.now() - lastHelloOk.current;
  let quality: Quality = "bad";
  if (connected && lastHelloOk.current) {
    const half = (best ?? 9999) / 2;
    quality = helloAge < 12000 && half < 500 ? "ok" : helloAge < 30000 && half < 2000 ? "warn" : "warn";
  }
  if (!connected) quality = "bad";

  const act = useCallback(async (action: string, args: any = {}) => {
    try {
      const res = await fetch("/api/action", { method: "POST", headers: { "content-type": "application/json" }, cache: "no-store", body: JSON.stringify({ action, args, role, cid: cid.current, poste }) });
      const j = await res.json().catch(() => ({}));
      if (!sseOpen.current) poll();
      return j as { ok: boolean; msg?: string };
    } catch { return { ok: false, msg: "Serveur injoignable" }; }
  }, [role, poste, poll]);

  return { state, now, tick, offsetMs: offset.current, rtt: best, quality, connected, act, resync: burst };
}

/* ===================== Calculs d'affichage ===================== */
export const nowEff = (st: ShowState, now: number) => (st.paused && st.pausedAt ? st.pausedAt : now);
/** Cible effective d'un top : en MANUEL à T-10, le top retenu et les suivants « flottent » (chrono arrêté). */
export function effTarget(t: Top, st: ShowState, now: number) {
  let x = t.target;
  if (st.hold && t.index >= st.hold.index && !st.fired[t.id]) x += nowEff(st, now) - st.hold.start;
  return x;
}
/** Heure réelle affichée : l'heure de départ si le top est parti ; sinon l'heure à venir, qui recule à chaque seconde de pause. */
export const liveAt = (t: Top, st: ShowState, now: number) => st.fired[t.id] || effTarget(t, st, now) + (st.paused && st.pausedAt ? Math.max(0, now - st.pausedAt) : 0);
export const pauseSec = (st: ShowState, now: number) => (st.paused && st.pausedAt ? Math.max(0, Math.floor((now - st.pausedAt) / 1000)) : 0);
export function diffSec(t: Top, st: ShowState, now: number) { return Math.ceil((effTarget(t, st, now) - nowEff(st, now)) / 1000); }
// Retenu à T-10 : le top qui attend, et ceux prévus à la même seconde (ils partent avec lui)
export const isHeld = (t: Top | undefined, st: ShowState) => !!(t && st.hold && (st.hold.topId === t.id || (!t.free && isPendingTop(t, st) && Math.abs(t.target - st.hold.start - 10000) <= 1000)));
/** Top sans temps : donné à la main par le Chef, aucun compte à rebours. */
export const isFreeWaiting = (t: Top, st: ShowState) => t.free && !st.fired[t.id];
export const isPendingTop = (t: Top, st: ShowState) => !st.fired[t.id] && !st.skipped[t.id];

const pad = (n: number) => String(n).padStart(2, "0");
export function fmtHMSS(total: number) { const a = Math.max(0, total); return `${pad(Math.floor(a / 3600))}:${pad(Math.floor((a % 3600) / 60))}:${pad(a % 60)}`; }
export function fmtCountdown(diff: number) { if (diff <= 10 && diff >= 0) return `T-${diff}`; if (diff < 0) return "T-0"; return fmtHMSS(diff); }
export function fmtNegative(diff: number) { if (diff >= 0) return fmtCountdown(diff); return `-${fmtHMSS(-diff)}`; }
export function fmtChrono(sec: number) { const a = Math.max(0, sec); return a >= 3600 ? fmtHMSS(a) : `${pad(Math.floor(a / 60))}:${pad(a % 60)}`; }

const fmtCache: Record<string, Intl.DateTimeFormat> = {};
function fmt(tz: string, secs: boolean) {
  const k = tz + secs;
  if (!fmtCache[k]) {
    try { fmtCache[k] = new Intl.DateTimeFormat("fr-FR", { timeZone: tz, hour: "2-digit", minute: "2-digit", ...(secs ? { second: "2-digit" } : {}), hourCycle: "h23" }); }
    catch { fmtCache[k] = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", ...(secs ? { second: "2-digit" } : {}), hourCycle: "h23" }); }
  }
  return fmtCache[k];
}
/** Heures toujours calculées depuis l'heure serveur, dans le fuseau du show (jamais celui du téléphone). */
export const fmtHM = (ms: number, tz: string) => fmt(tz, true).format(new Date(ms)); // partout en hh:mm:ss
export const fmtClock = (ms: number, tz: string) => fmt(tz, true).format(new Date(ms));
/** Heure prévue, hh:mm:ss comme tous les temps de ShowSync. */
export const fmtPlan = fmtHM;
export const fmtDur = (s: number) => fmtHMSS(Math.round(s));

export function cellStyle(diff: number, test: boolean): import("react").CSSProperties {
  if (test) return { background: "#ffb020", color: "#111827", borderColor: "#ffb020" };
  if (diff <= 10 && diff >= 0) return { background: "#ff2d2d", color: "#ffffff", borderColor: "#ff2d2d" };
  if (diff <= 60 && diff > 10) return { background: "#ff7a00", color: "#ffffff", borderColor: "#ff7a00" };
  return { background: "var(--card)", color: "var(--muted)", borderColor: "var(--line)" };
}
export const alertFor = (diff: number): "3min" | "1min" | null => (diff <= 180 && diff > 60 ? "3min" : diff <= 60 && diff > 10 ? "1min" : null);

export const QUALITY_UI: Record<Quality, { dot: string; label: string; tone: string }> = {
  ok: { dot: "🟢", label: "Synchronisé", tone: "bg-emerald-100 text-emerald-700 border-emerald-200" },
  warn: { dot: "🟠", label: "Décalage", tone: "bg-amber-100 text-amber-800 border-amber-200" },
  bad: { dot: "🔴", label: "Déconnecté", tone: "bg-red-100 text-red-700 border-red-200" },
};
export function posteQuality(p?: PosteInfo): Quality {
  if (!p || !p.connected) return "bad";
  const half = (p.rtt ?? 9999) / 2;
  if ((p.age ?? 0) > 8000 || half >= 500) return "warn";
  return "ok";
}

/* ===================== Couleurs des tops et des notes ===================== */
export const NOTE_COLOR = "#f5b301";
export const COLORS: [string, string][] = [["Rouge", "#e01f2d"], ["Orange", "#f97316"], ["Jaune", "#f5b301"], ["Vert", "#0f9d63"], ["Turquoise", "#0891b2"], ["Bleu", "#2563eb"], ["Violet", "#7c3aed"], ["Rose", "#db2777"], ["Gris", "#6b7280"], ["Noir", "#111827"], ["Blanc", "#e5e7eb"]];
export const hex6 = (c: string) => (/^#[0-9a-f]{3}$/i.test(c) ? "#" + [...c.slice(1)].map((x) => x + x).join("") : /^#[0-9a-f]{6}/i.test(c) ? c.slice(0, 7) : "#7c3aed").toLowerCase();
/** Texte noir ou blanc selon la couleur du fond, pour rester lisible. */
export const inkOn = (c: string) => { const h = hex6(c), v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return v[0] * 0.299 + v[1] * 0.587 + v[2] * 0.114 > 150 ? "#111827" : "#ffffff"; };
