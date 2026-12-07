import React, { useEffect, useMemo, useRef, useState } from "react";
import { Play, Pause, Square, Clock3, Radio, Plus, Trash2, Maximize, Volume2, AlertTriangle, Download, Upload, RotateCcw } from "lucide-react";
import {
  useShowSync, ShowState, Top, POSTES, nowEff, effTarget, diffSec, isHeld, isPendingTop,
  fmtCountdown, fmtHMSS, fmtChrono, fmtHM, fmtClock, cellStyle, alertFor, QUALITY_UI, posteQuality,
} from "./lib/core";

type Msg = { kind: "ok" | "err"; text: string } | null;

/* ======================================================================
   PAGE CHEF — /chef — UNIQUEMENT CHEF
   ====================================================================== */
export default function Chef() {
  const sync = useShowSync("chef", null);
  const st = sync.state;
  if (!st) return <Loading quality={sync.quality} />;
  return <ChefScreen st={st} sync={sync} />;
}

function Loading({ quality }: { quality: string }) {
  return (
    <main className="min-h-screen grid place-items-center p-6">
      <div className="text-center">
        <div className="w-12 h-12 mx-auto rounded-[12px] bg-[var(--accent)] text-white grid place-items-center font-black text-xl">S</div>
        <p className="mt-4 font-black text-lg">ShowSync · Chef</p>
        <p className="text-sm text-[var(--muted)] mt-1">{quality === "bad" ? "Connexion au serveur…" : "Chargement du show…"}</p>
      </div>
    </main>
  );
}

function ChefScreen({ st, sync }: { st: ShowState; sync: ReturnType<typeof useShowSync> }) {
  const { now, act, quality } = sync;
  const tz = st.tz;
  const ne = nowEff(st, now);
  const tops = st.tops;
  const test = st.testActive;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showMenu, setShowMenu] = useState(false);
  const [syncMenu, setSyncMenu] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [flash, setFlash] = useState(0);
  const [newTime, setNewTime] = useState("20:06");
  const [newTitle, setNewTitle] = useState("");
  const [newOwner, setNewOwner] = useState("Régie son");

  const run = async (action: string, args: any = {}, okText?: string) => {
    const r = await act(action, args);
    if (!r.ok) setMsg({ kind: "err", text: r.msg || "Action refusée" });
    else if (r.msg || okText) setMsg({ kind: "ok", text: r.msg || okText! });
    return r;
  };
  useEffect(() => { if (!msg) return; const id = window.setTimeout(() => setMsg(null), 5000); return () => window.clearTimeout(id); }, [msg]);

  // Test : le fond Chef change à chaque top (5 s puis 3 s)
  const lastLaunch = useRef<string | null>(null);
  useEffect(() => {
    const key = st.launched ? `${st.launched.id}@${st.launched.at}` : null;
    if (key && key !== lastLaunch.current && test) setFlash((f) => f + 1);
    lastLaunch.current = key;
  }, [st.launched, test]);

  const byId = (id?: string | null) => tops.find((t) => t.id === id);
  const nextTop = st.nextIndex !== null ? tops[st.nextIndex] : undefined;
  const launchedTop = byId(st.launched?.id);
  const displayTop = nextTop || launchedTop;
  const d = (t: Top) => diffSec(t, st, now);
  const liveHM = (t: Top) => fmtHM(effTarget(t, st, now), tz);
  const realHM = (t: Top) => fmtHM(t.base, tz);
  const liveLabel = (t: Top) => (st.settings.showReal || test ? liveHM(t) : `TEST ${liveHM(t)}`);
  const displayStart = st.show.start;
  const prog = tops.filter((t) => !t.pre);
  const pre = tops.filter((t) => t.pre);
  const totalDur = prog.reduce((a, p) => a + p.duration, 0);

  const departTop = tops.find((t) => /TOP D[ÉE]PART/i.test(t.title)) || prog[0];
  const departPending = departTop && isPendingTop(departTop, st);
  const diffStart = departTop ? d(departTop) : 0;
  const chronoSec = st.chronoStart ? Math.floor((ne - st.chronoStart) / 1000) : 0;
  const chronoLabel = fmtChrono(chronoSec);

  const sectionIdx = (launchedTop && !nextTop) ? launchedTop.section : (nextTop?.section ?? launchedTop?.section ?? 0);
  const sectionName = st.sections[sectionIdx] || st.sections[0];
  const nextDiff = displayTop ? (nextTop ? d(nextTop) : -Math.floor((now - (st.fired[displayTop.id] || now)) / 1000)) : 0;
  const held = isHeld(nextTop, st);
  const inWindow = !!nextTop && !held && !st.paused && nextDiff >= 0 && nextDiff <= 10;
  const missingNext = nextTop ? (st.missing[nextTop.id] || []).filter((op) => !st.standby[nextTop.id]?.[op]) : [];
  const allOkNext = nextTop ? nextTop.operators.every((op) => st.standby[nextTop.id]?.[op]) : false;
  const pendingDelays = (st.delays || []).filter((x) => x.status === "pending");
  const upcoming = nextTop ? tops.filter((t) => t.index > nextTop.index && isPendingTop(t, st)).slice(0, 8) : [];
  const clients = st.clients || { count: 0, chef: 0, operateurs: 0, postes: {} };
  const qUi = QUALITY_UI[quality];
  const zones = st.zones || [];
  const syncAge = st.lastSync ? Math.max(0, Math.floor((now - st.lastSync.at) / 1000)) : null;
  const opsConnected = POSTES.filter((p) => clients.postes[p]?.connected).length;

  const chefDisabled = test || !nextTop;
  const chefLabel = test ? "🧪 SHOW TEST EN COURS"
    : !nextTop ? "✅ SHOW TERMINÉ"
    : held && st.hold?.reason === "standby" && !allOkNext ? "⚠️ REPRENDRE LA MAIN - LANCER QUAND MÊME"
    : held || st.mode === "manuel" ? "▶ RELANCER LE TOP - REPARTIR EN AUTO"
    : "▶ LANCER LE TOP SUIVANT";

  const posteState = (op: string, t?: Top): "ok" | "waiting" | "missing" | "na" => {
    if (!t || !t.operators.includes(op)) return "na";
    if (st.standby[t.id]?.[op]) return "ok";
    if ((st.missing[t.id] || []).includes(op)) return "missing";
    if (!clients.postes[op]?.connected) return "missing";
    return "waiting";
  };
  const delayBadge = (topId: string) => {
    const list = (st.delays || []).filter((x) => x.topId === topId);
    const p = list.find((x) => x.status === "pending");
    if (p) return <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">⏳ {p.poste} demande +{p.label}</span>;
    const a = [...list].reverse().find((x) => x.status === "accepted");
    if (a) return <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">✅ +{a.label} accepté</span>;
    return null;
  };
  const statusBadge = (t: Top) => {
    if (st.fired[t.id]) {
      const doneBy = Object.keys(st.done[t.id] || {});
      const all = t.operators.every((op) => doneBy.includes(op));
      return <span className={`text-[11px] px-1.5 py-0.5 rounded-full ml-1 ${all ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}`}>{all ? "✅ FAIT" : `🔴 LANCÉ${doneBy.length ? ` · fait : ${doneBy.join(", ")}` : ""}`}</span>;
    }
    if (st.skipped[t.id]) return <span className="text-[11px] bg-[var(--surface-2)] text-[var(--muted)] px-1.5 py-0.5 rounded-full ml-1">passé</span>;
    return null;
  };

  function toggleFullscreen() {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().then(() => setFullscreen(true)).catch(() => {});
    else document.exitFullscreen?.().then(() => setFullscreen(false)).catch(() => {});
  }
  async function addTop(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) { setMsg({ kind: "err", text: "Indique un titre pour ajouter ce top." }); return; }
    const r = await run("addTop", { time: newTime, title: newTitle.trim(), owner: newOwner }, "Top ajouté et enregistré sur le serveur.");
    if (r.ok) setNewTitle("");
  }

  const syncBanner = st.lastSync && syncAge !== null && syncAge < 8;
  // Hauteur réelle du bandeau fixe → la carte « Prochain top » tient dans l'écran
  const hdrRef = useRef<HTMLDivElement>(null);
  const [hdr, setHdr] = useState(200);
  useEffect(() => {
    const el = hdrRef.current; if (!el) return;
    const upd = () => setHdr(el.getBoundingClientRect().height);
    upd();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(upd) : null;
    ro?.observe(el); window.addEventListener("resize", upd);
    return () => { ro?.disconnect(); window.removeEventListener("resize", upd); };
  }, []);

  return (
    <div className="min-h-screen overflow-x-clip transition-colors" style={test ? { background: Object.keys(st.fired).length % 2 ? "#ffe0a3" : "#fff4d6" } : undefined}>
      {test && flash > 0 && <div key={flash} aria-hidden="true" className="test-flash fixed inset-0 pointer-events-none z-[60]" />}
      {/* ================= BANDEAU FIXE HAUT — CHEF UNIQUEMENT ================= */}
      <div ref={hdrRef} style={{ top: "var(--safe-area-inset-top)" }} className="sticky z-40 border-b border-[var(--line)] bg-white/95 backdrop-blur">
        <header>
          <div className="bg-[#111827] text-white">
            <div className="mx-auto max-w-[1500px] px-3 sm:px-5 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm font-bold">
              <span>SHOWSYNC</span>
              <span className="inline-flex items-center gap-1.5" title="Voyant serveur"><span aria-hidden="true">{qUi.dot}</span> Serveur {quality === "ok" ? "connecté" : quality === "warn" ? "décalage" : "déconnecté"}</span>
              <span>{clients.count} client{clients.count > 1 ? "s" : ""} connecté{clients.count > 1 ? "s" : ""}</span>
              <span className="mono">horloge serveur {fmtClock(now, tz)}</span>
              <span className={`px-2 py-0.5 rounded-full text-[11px] font-black ${test ? "bg-[#ffb020] text-black" : "bg-emerald-500 text-white"}`}>{test ? "SHOW TEST" : "SHOW LIVE"}{st.paused ? " · PAUSE" : ""}</span>
              <span className="ml-auto px-2 py-1 rounded-full bg-[var(--accent)] text-white text-[11px] font-black">PAGE CHEF</span>
            </div>
          </div>
          <div className="mx-auto max-w-[1500px] px-3 sm:px-5 py-3 flex flex-wrap items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 shrink-0 rounded-[10px] bg-[var(--accent)] text-white grid place-items-center font-black text-lg">S</div>
              <div className="min-w-0">
                <h1 className="text-[clamp(16px,2.2vw,24px)] leading-tight font-extrabold tracking-tight [overflow-wrap:anywhere]">ShowSync · {st.show.name} · {st.show.dateShort} · Début prévu {displayStart}</h1>
                <p className="text-[13px] text-[var(--muted)] mt-1 [overflow-wrap:anywhere]">{st.show.dateLabel} · top départ prévu {displayStart} · UTC : {st.zoneLabel}{test ? " · 🧪 SHOW TEST" : ""}</p>
              </div>
            </div>
            {/* Boutons Shows / EDIT / UTC / Synchronisation : toujours sur la même ligne */}
            <div className="flex flex-nowrap items-center gap-2 sm:gap-3">
            {/* Shows : choisir / importer / exporter JSON */}
            <div className="relative">
              <button onClick={() => { setShowMenu((v) => !v); setSyncMenu(false); }} className="px-4 py-2 rounded-full text-sm font-bold bg-[var(--surface-2)] border border-[var(--line)]">📁 Shows</button>
              {showMenu && <ShowsMenu st={st} run={run} close={() => setShowMenu(false)} />}
            </div>
            <button onClick={() => { setEditOpen(true); setShowMenu(false); setSyncMenu(false); }} className="px-4 py-2 rounded-full text-sm font-bold bg-white border border-[var(--line)] hover:bg-[var(--surface-2)]">✏️ EDIT</button>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-bold bg-white border border-[var(--line)]">
              <span>🕐 UTC</span>
              <select aria-label="Fuseau horaire" value={st.zone} onChange={(e) => run("zone", { zone: e.target.value })} className="bg-transparent font-bold outline-none">
                {zones.map((z) => <option key={z.id} value={z.id}>{z.label}</option>)}
              </select>
            </label>
            <div className="relative">
              <button onClick={() => { setSyncMenu((v) => !v); setShowMenu(false); }} className="px-4 py-2 rounded-full text-sm font-bold bg-white border border-[var(--line)] hover:bg-[var(--surface-2)]">🔄 Synchronisation Serveur</button>
              {syncMenu && (
                <div className="absolute left-0 top-full mt-2 w-[min(390px,92vw)] bg-white rounded-2xl border border-[var(--line)] shadow-xl p-4 z-50 max-h-[70vh] overflow-y-auto">
                  <div className="flex justify-between items-center"><p className="font-extrabold text-sm">Synchronisation Serveur</p><button onClick={() => setSyncMenu(false)} className="text-sm px-2 py-1 rounded-full border border-[var(--line)]">Fermer</button></div>
                  <div className="mt-3 grid gap-2 text-sm">
                    <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--line)] px-3 py-2.5"><p className="text-xs text-[var(--muted)]">Heure serveur</p><p className="mono font-bold mt-0.5">{fmtClock(now, tz)} · aller-retour {sync.rtt !== null ? `${Math.round(sync.rtt)} ms` : "—"}</p></div>
                    <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--line)] px-3 py-2.5"><p className="text-xs text-[var(--muted)]">Dernière synchro générale</p><p className="mono font-bold mt-0.5">{st.lastSync ? `${fmtClock(st.lastSync.at, tz)} · il y a ${syncAge}s` : "—"}</p></div>
                    <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--line)] px-3 py-2.5"><p className="text-xs text-[var(--muted)]">Clients connectés</p><p className="font-bold mt-0.5">{clients.count} au total · {clients.chef} Chef · {clients.operateurs} opérateur{clients.operateurs > 1 ? "s" : ""} · postes {opsConnected}/5</p></div>
                  </div>
                  <p className="mt-3 text-sm font-bold">Voyants par poste</p>
                  <div className="mt-2 grid gap-1.5">
                    {POSTES.map((op) => { const q = posteQuality(clients.postes[op]); const u = QUALITY_UI[q]; const p = clients.postes[op]; return (
                      <div key={op} className="flex items-center justify-between gap-2 rounded-lg border border-[var(--line)] px-3 py-2 text-sm"><span className="font-bold">{op}</span><span className={`inline-flex items-center gap-1.5 text-xs font-black px-2 py-1 rounded-full border ${u.tone}`}><span aria-hidden="true">{u.dot}</span>{p?.connected ? `${u.label} · ±${Math.round((p.rtt ?? 0) / 2)} ms` : "Absent"}</span></div>
                    ); })}
                  </div>
                  <label className="mt-3 flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={st.settings.requireStandby} onChange={(e) => run("setting", { key: "requireStandby", value: e.target.checked })} /> Standby obligatoire (sinon le Chef reprend la main à T-10)</label>
                  <button onClick={() => run("sync", {}, "📡 Synchro envoyée à tout le monde")} className="mt-3 w-full px-3 py-3 rounded-xl text-sm font-black bg-[var(--accent)] text-white">🔄 SYNC — SYNCHRONISER TOUT LE MONDE</button>
                  <p className="mt-2 text-xs text-[var(--muted)]">Heure donnée par le serveur — jamais celle du téléphone. Le show tourne sur le serveur : Chef et Opérateurs affichent la même heure, en local comme en 4G.</p>
                </div>
              )}
            </div>
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <button onClick={() => run("test")} className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-full border ${test ? "bg-[var(--accent)] text-white border-[var(--accent)]" : "bg-white border-[var(--line)]"}`}>{test ? "🔴 SHOW TEST EN COURS - ARRÊTER" : "🧪 LANCER SHOW TEST"}</button>
              <button onClick={() => run("testReal")} className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-full border ${st.testReal ? "bg-[var(--accent)] text-white border-[var(--accent)]" : "bg-white border-[var(--line)]"}`}>{st.testReal ? "🔴 TEST TEMPS RÉELS - ARRÊTER" : "⏱️ TEST AUX TEMPS RÉELS"}</button>
              <button onClick={() => run("testReal")} className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-full border ${st.testReal ? "bg-[var(--accent)] text-white border-[var(--accent)]" : "bg-white border-[var(--line)]"}`}>{st.testReal ? "🔴 TEST TEMPS RÉELS - ARRÊTER" : "⏱️ TEST AUX TEMPS RÉELS"}</button>
              <button onClick={toggleFullscreen} className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-full bg-[var(--surface-2)] border border-[var(--line)] hover:bg-white"><Maximize size={14} /> {fullscreen ? "Quitter plein écran" : "Plein écran"}</button>
              <div className="text-right">
                <div className="mono text-[clamp(20px,3vw,32px)] leading-none font-bold tabular-nums">{fmtClock(now, tz)}</div>
                <div className={`text-[11px] font-semibold flex items-center justify-end gap-1 mt-1 ${quality === "ok" ? "text-emerald-600" : quality === "warn" ? "text-amber-600" : "text-red-600"}`}><span aria-hidden="true">{qUi.dot}</span> Heure serveur · {quality === "bad" ? "Serveur injoignable" : quality === "warn" ? "Décalage" : "Serveur OK"} {st.paused && <span className="text-amber-600">· Pause</span>}</div>
              </div>
            </div>
          </div>
          {launchedTop && st.fired[launchedTop.id] && <div className="bg-[var(--accent)] text-white text-center text-sm font-bold py-1.5 px-3">● TOP LANCÉ — {launchedTop.title} · {fmtHM(st.launched!.at, tz)} · {test ? "TEST" : st.mode === "auto" ? "AUTO" : "CHEF"}</div>}
          {test && <div className="bg-[#ffb020] text-black text-center text-sm font-bold py-1.5 px-3">🧪 SHOW TEST — les tops partent avec les délais prévus du show, à partir de maintenant (tops avant-show ignorés)</div>}
          {syncBanner && <div className="bg-emerald-600 text-white text-center text-sm font-bold py-1.5 px-3">✅ Synchro envoyée — tout le monde synchronisé à {fmtClock(st.lastSync!.at, tz)}</div>}
          {msg && <div className={`text-center text-sm font-bold py-1.5 px-3 ${msg.kind === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{msg.text}</div>}
        </header>
        {/* BANDEAU AVANT LE SHOW — pleine largeur, ne défile pas */}
        <div className="w-full bg-[#111827] text-white border-t border-white/10" aria-label="Avant le show">
          <div className="mx-auto max-w-[1500px] px-3 sm:px-5 py-2 flex flex-wrap items-center gap-x-5 gap-y-2">
            <div className="flex items-center gap-3 min-w-0">
              <div className="shrink-0">
                <p className="text-[10px] font-bold tracking-widest text-white/60 uppercase leading-none">{departPending ? "Avant le show" : "Show en cours"}</p>
                <p className="text-[11px] text-white/70 mt-1 leading-none">{departPending ? "Top départ dans" : "Chrono du show"}</p>
              </div>
              <span className="mono font-black tabular-nums leading-none shrink-0" style={{ fontSize: "clamp(24px,3.5vw,34px)" }}>{departPending ? fmtCountdown(diffStart) : chronoLabel}</span>
              <p className="text-xs text-white/80 leading-tight min-w-0 [overflow-wrap:anywhere]">départ prévu à <b className="text-white">{departTop ? liveHM(departTop) : displayStart}</b>{departPending ? ` · ${diffStart > 0 ? `encore ${fmtHMSS(diffStart)}` : "heure du départ"}` : ""}</p>
              {test && <span className="text-[11px] font-black px-2 py-1 rounded-full bg-[#ffb020] text-black shrink-0">🧪 SHOW TEST</span>}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-red-50 text-[var(--accent)] text-xs font-bold shrink-0"><Radio size={14} /> Silence radio</span>
              <span className="text-xs text-white/70 [overflow-wrap:anywhere]">Coulisses · micros coupés sauf régie</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 ml-auto">
              <button onClick={() => run("pause")} className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-bold ${st.paused ? "bg-amber-400 text-black" : "bg-white text-[#111827]"}`}>{st.paused ? <Play size={14} /> : <Pause size={14} />} {st.paused ? "Reprendre" : "Pause"}</button>
              <button onClick={() => run("stop")} className="inline-flex items-center gap-1.5 bg-white/10 border border-white/25 px-3 py-2 rounded-full text-xs font-bold"><Square size={13} /> Stop</button>
              <button onClick={() => run("setting", { key: "showReal", value: !st.settings.showReal })} className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-bold border ${st.settings.showReal ? "bg-white text-[#111827] border-white" : "bg-emerald-500 text-white border-emerald-500"}`}><Clock3 size={14} /> {st.settings.showReal ? "Vraies heures" : "Heures test"}</button>
              <button onClick={() => run("setting", { key: "boucans", value: !st.settings.boucans })} className={`px-3 py-2 rounded-full text-xs font-bold border ${st.settings.boucans ? "bg-[var(--accent)] text-white border-[var(--accent)]" : "bg-white/10 text-white border-white/25"}`}>Boucans 2026</button>
              <span className="text-[11px] text-white/70 font-semibold">{st.paused ? "⏸ Chronos figés" : st.run === "stopped" ? "Arrêté — bouton unique pour repartir" : held ? "⏸ T-10 — en attente du Chef" : launchedTop && st.fired[launchedTop.id] ? `Dernier top : ${launchedTop.title}` : "En attente du premier top"}</span>
            </div>
          </div>
        </div>
      </div>

      <main className="mx-auto max-w-[1500px] px-3 sm:px-5 py-4 sm:py-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px] items-start">
        {/* ================= GAUCHE — PUPITRE DE CONTRÔLE ================= */}
        <section className="min-w-0 space-y-4">
          <div className="bg-white rounded-2xl border border-[var(--line)] shadow-sm p-4 sm:p-5">
            <div className="flex flex-wrap justify-between gap-2 items-start">
              <p className="font-extrabold text-base sm:text-lg">Pupitre de contrôle</p>
              <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-[var(--surface-2)] border border-[var(--line)]">Chrono <span className="mono">{chronoLabel}</span></span>
            </div>
            <h2 className="text-[clamp(22px,3.5vw,32px)] font-black leading-tight mt-2 [overflow-wrap:anywhere]">{sectionName} {sectionIdx + 1}/{st.sections.length}</h2>
            <p className="text-sm text-[var(--muted)] mt-1 [overflow-wrap:anywhere]">{displayTop ? `${liveHM(displayTop)} · ${displayTop.title} · ${displayTop.owner}` : "Aucun top"}</p>
            <div className="mt-3 h-2.5 rounded-full bg-[var(--surface-2)] border border-[var(--line)] overflow-hidden" role="progressbar" aria-valuenow={sectionIdx + 1} aria-valuemin={1} aria-valuemax={5}>
              <div className="h-full bg-[var(--accent)] transition-all" style={{ width: `${((sectionIdx + 1) / st.sections.length) * 100}%` }} />
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {st.sections.map((name, idx) => {
                const target = tops.find((t) => t.section === idx);
                return <button key={name} onClick={() => target && setSelectedId(target.id)} className={`px-3 py-2 rounded-full text-xs sm:text-sm font-bold border ${idx === sectionIdx ? "bg-[#111827] text-white border-[#111827]" : "bg-white border-[var(--line)] hover:bg-[var(--surface-2)]"}`}>{idx + 1}. {name}</button>;
              })}
            </div>
            {/* Heure prévue et compte à rebours : même taille */}
            <div className={`mt-4 rounded-2xl text-white px-4 py-4 grid grid-cols-2 gap-3 ${test ? "bg-[#7a5200]" : "bg-[#111827]"}`}>
              <div className="min-w-0">
                <p className="text-[11px] font-bold tracking-widest text-white/60 uppercase">Heure prévue</p>
                <p className="mono font-black tabular-nums leading-none mt-1" style={{ fontSize: "clamp(34px,5.5vw,64px)" }}>{displayTop ? `${liveHM(displayTop)}` : "--:--"}</p>
                <p className="text-xs text-white/60 mt-1 [overflow-wrap:anywhere]">{displayTop ? displayTop.title : ""}</p>
              </div>
              <div className="min-w-0 text-right">
                <p className="text-[11px] font-bold tracking-widest text-white/60 uppercase">{nextTop ? "Compte à rebours" : "Depuis le top"}</p>
                <p className="mono font-black tabular-nums leading-none mt-1 inline-block rounded-lg px-2" style={{ fontSize: "clamp(34px,5.5vw,64px)", ...(nextTop && (nextDiff <= 60 || test) ? cellStyle(nextDiff, test) : {}) }}>{held ? "T-10" : nextTop ? fmtCountdown(nextDiff) : displayTop ? `-${fmtHMSS(-nextDiff)}` : "—"}</p>
                <p className="text-xs text-white/60 mt-1">{held ? "⏸ arrêté à T-10 — en attente du Chef" : "T-10 → T-0"}</p>
              </div>
            </div>
            <p className="mt-3 text-xs text-[var(--muted)]">Chrono du show : <span className="mono font-bold text-[var(--ink)]">{chronoLabel}</span> · Jaune = test · Orange = à 1 min · Rouge = à 10 s · Alertes à 3 min et 1 min</p>
          </div>

          {pendingDelays.length > 0 && (
            <div className="bg-white rounded-2xl border border-amber-300 shadow-sm p-4 sm:p-5">
              <h2 className="font-extrabold">⏳ Demandes de temps en attente ({pendingDelays.length})</h2>
              <div className="mt-3 grid gap-2">
                {pendingDelays.map((req) => (
                  <div key={req.id} className="flex flex-wrap items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5">
                    <div className="flex-1 min-w-[180px]"><p className="font-bold text-sm [overflow-wrap:anywhere]">{req.poste} · {req.title}</p><p className="text-xs text-[var(--muted)]">Demande +{req.label}</p></div>
                    <button onClick={() => run("delayResolve", { id: req.id, status: "accepted" }, `+${req.label} accepté — le top et les suivants décalent.`)} className="px-3 py-2 rounded-full text-sm font-black bg-emerald-600 text-white">✅ Accepter</button>
                    <button onClick={() => run("delayResolve", { id: req.id, status: "refused" })} className="px-3 py-2 rounded-full text-sm font-black bg-white border border-[var(--line)]">❌ Refuser</button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            {pre.map((p) => {
              const diff = d(p); const active = selectedId === p.id; const isNext = nextTop?.id === p.id;
              return (
                <div key={p.id} onClick={() => setSelectedId(p.id)} className={`text-left bg-white rounded-xl border p-3.5 shadow-sm cursor-pointer hover:border-[var(--accent)] ${active || isNext ? "border-[var(--accent)] ring-2 ring-red-100" : "border-[var(--line)]"}`}>
                  <div className="flex justify-between items-center gap-2"><span className="mono font-bold text-lg">{realHM(p)}</span><span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${isNext ? "bg-[var(--accent)] text-white" : "bg-[var(--surface-2)]"}`}>{st.fired[p.id] ? "LANCÉ" : st.skipped[p.id] ? "PASSÉ" : isNext ? "PROCHAIN" : "À VENIR"}</span></div>
                  <p className="font-bold mt-2 leading-tight [overflow-wrap:anywhere]">{p.title}</p>
                  <p className="text-xs text-[var(--muted)] mt-1">{p.owner} · {p.note}</p>
                  <div className="mt-2">{delayBadge(p.id)}</div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <p className="mono text-sm font-semibold inline-block px-2 py-1 rounded border" style={cellStyle(diff, test)}>{isPendingTop(p, st) ? `dans ${isHeld(p, st) ? "T-10" : fmtCountdown(diff)}` : "—"}</p>
                    {isPendingTop(p, st) && !test && <button onClick={(e) => { e.stopPropagation(); run("launch", { topId: p.id }); }} className="text-[11px] font-black px-2.5 py-1.5 rounded-full bg-[#111827] text-white whitespace-nowrap">▶ Lancer ce top</button>}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="bg-white rounded-2xl border border-[var(--line)] shadow-sm overflow-hidden">
            <div className="p-4 sm:p-5 pb-3 flex flex-wrap justify-between gap-2 items-center">
              <div><h2 className="text-lg sm:text-xl font-extrabold">Programme du show</h2><p className="text-xs text-[var(--muted)] mt-0.5">Heure prévue en gris, heure {st.settings.showReal ? "réelle (avec décalages)" : "test"} en couleur. « Lancer ce top » re-time le top à maintenant et décale les suivants du retard.</p></div>
              <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-[var(--surface-2)] border border-[var(--line)]">{prog.length} tops · {Math.round(totalDur / 60)} min</span>
            </div>
            <div className="divide-y divide-[var(--line)]">
              {prog.map((p) => {
                const diff = d(p); const active = selectedId === p.id; const isNext = nextTop?.id === p.id; const pend = isPendingTop(p, st);
                return (
                  <div key={p.id} onClick={() => setSelectedId(p.id)} className={`px-4 sm:px-5 py-3.5 flex flex-wrap items-center gap-3 cursor-pointer ${active || isNext ? "bg-red-50/80 border-l-4 border-l-[var(--accent)]" : ""} ${!pend ? "opacity-70" : ""}`}>
                    <span className="w-2.5 h-10 rounded-full shrink-0" style={{ background: p.color }} />
                    <div className="min-w-[150px] flex-1">
                      <p className="font-bold leading-tight [overflow-wrap:anywhere]">{p.title} {p.custom && <span className="text-[11px] bg-violet-100 text-violet-700 px-1.5 py-0.5 rounded-full ml-1">ajouté</span>}{statusBadge(p)}</p>
                      <p className="text-xs text-[var(--muted)]">{p.owner}{p.note ? ` · ${p.note}` : ""} · {p.operators.join(", ")} · {Math.round(p.duration)} s</p>
                      <div className="mt-1">{delayBadge(p.id)}</div>
                    </div>
                    <div className="flex items-center gap-2 sm:gap-3">
                      <span className="mono text-sm px-2 py-1 rounded bg-[var(--surface-2)] border border-[var(--line)]">{realHM(p)}</span>
                      <span className="mono text-sm font-bold px-2 py-1 rounded border" style={cellStyle(diff, test)}>{liveLabel(p)}</span>
                      <span className={`mono text-sm font-bold min-w-[72px] text-center ${diff <= 10 && diff >= 0 ? "text-[var(--accent)]" : ""}`}>{pend ? (isHeld(p, st) ? "T-10" : fmtCountdown(diff)) : "—"}</span>
                    </div>
                    {pend && !test && <button onClick={(e) => { e.stopPropagation(); run("launch", { topId: p.id }); }} className="text-xs font-black px-3 py-2 rounded-full bg-[#111827] text-white whitespace-nowrap">▶ Lancer ce top</button>}
                    {p.custom && <button onClick={(e) => { e.stopPropagation(); run("deleteTop", { id: p.id }, "Top supprimé."); }} aria-label={`Supprimer ${p.title}`} className="p-2 rounded-full border border-[var(--line)] hover:bg-red-50"><Trash2 size={15} /></button>}
                  </div>
                );
              })}
            </div>
            <form onSubmit={addTop} className="p-4 sm:p-5 bg-[var(--surface-2)] border-t border-[var(--line)]">
              <p className="font-bold text-sm mb-2 flex items-center gap-1.5"><Plus size={16} /> Ajouter un top</p>
              <div className="flex flex-wrap gap-2">
                <label className="flex-1 min-w-[110px]"><span className="text-xs text-[var(--muted)]">Heure</span><input type="time" value={newTime} onChange={(e) => setNewTime(e.target.value)} className="w-full mt-1 px-3 py-2.5 rounded-lg border border-[var(--line)] bg-white" /></label>
                <label className="flex-[2] min-w-[160px]"><span className="text-xs text-[var(--muted)]">Titre</span><input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Ex. Son 5 · Titre" className="w-full mt-1 px-3 py-2.5 rounded-lg border border-[var(--line)] bg-white" /></label>
                <label className="flex-1 min-w-[130px]"><span className="text-xs text-[var(--muted)]">Responsable / poste</span><input value={newOwner} onChange={(e) => setNewOwner(e.target.value)} className="w-full mt-1 px-3 py-2.5 rounded-lg border border-[var(--line)] bg-white" /></label>
                <button className="self-end bg-[var(--accent)] text-white px-4 py-2.5 rounded-full text-sm font-bold">Ajouter</button>
              </div>
              <p className="text-[11px] text-[var(--muted)] mt-1">Enregistré sur le serveur : Chef et Opérateurs voient la même version.</p>
            </form>
          </div>

          <div className="bg-white rounded-2xl border border-[var(--line)] shadow-sm p-4 sm:p-5">
            <div className="flex justify-between items-center gap-2"><h2 className="font-extrabold">Timeline</h2><span className="text-xs text-[var(--muted)]">{prog[0] ? liveHM(prog[0]) : displayStart} → {prog[prog.length - 1] ? liveHM(prog[prog.length - 1]) : displayStart}{st.settings.boucans ? " · Boucans 2026" : ""}</span></div>
            <div className="mt-4 flex h-16 sm:h-20 rounded-xl overflow-hidden border border-[var(--line)]">
              {prog.map((p) => (
                <button key={p.id} onClick={() => setSelectedId(p.id)} title={p.title} className={`relative flex items-center justify-center text-white text-[11px] sm:text-xs font-bold px-1 ${selectedId === p.id || nextTop?.id === p.id ? "ring-2 ring-inset ring-black/40" : ""} ${!isPendingTop(p, st) ? "opacity-60" : ""}`} style={{ flexGrow: p.duration, background: p.color }}>
                  <span className="[overflow-wrap:anywhere] leading-tight">{p.title.split("·")[0]}</span>
                </button>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-3 text-xs text-[var(--muted)]">{prog.map((p) => <span key={p.id} className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ background: p.color }} /> {p.title}</span>)}</div>
          </div>
        </section>

        {/* ================= DROITE — CARTE « PROCHAIN TOP » ================= */}
        <aside className="space-y-4 lg:sticky" style={{ top: hdr + 16, ["--card-max" as any]: `calc(100dvh - ${Math.round(hdr) + 32}px)` }}>
          <div className={`text-white rounded-2xl shadow-sm overflow-hidden relative flex flex-col lg:max-h-[var(--card-max)] lg:min-h-[480px] ${test ? "bg-[#3b2a00]" : "bg-[#111827]"}`}>
            {/* EN HAUT FIXE */}
            <div className="shrink-0 p-4 pb-3 relative">
              <div className="absolute right-0 top-0 w-28 h-28 bg-[var(--accent)] rounded-full blur-2xl opacity-40 -mr-8 -mt-8" />
              <p className="text-xs font-bold tracking-widest text-white/60 uppercase relative">Prochain top</p>
              <div className="mono font-bold tabular-nums leading-none mt-3 relative" style={{ fontSize: "clamp(38px,4.4vw,56px)", color: nextTop && nextDiff <= 10 && nextDiff >= 0 ? "#ff5a5a" : nextTop && nextDiff <= 60 ? "#ffa64d" : undefined }}>{held ? "T-10" : nextTop ? fmtCountdown(nextDiff) : "—"}</div>
              <p className="mt-2 text-white/70 text-sm">{displayTop?.owner || ""}</p>
              <p className="text-xl font-extrabold leading-tight mt-1 [overflow-wrap:anywhere]">{nextTop ? `${liveHM(nextTop)} · ${nextTop.title}` : "Show terminé"}</p>
              {nextTop && <p className="mt-2 text-sm text-white/70 [overflow-wrap:anywhere]">{nextTop.note ? `${nextTop.note} · ` : ""}Poste : {nextTop.operators.join(", ")}</p>}
              {nextTop && alertFor(nextDiff) === "3min" && !held && <div className="mt-3 rounded-xl bg-yellow-100 border border-yellow-400 text-yellow-900 px-4 py-2.5 font-black text-sm">⚠ Dans 3 min</div>}
              {nextTop && alertFor(nextDiff) === "1min" && !held && <div className="mt-3 rounded-xl bg-orange-100 border border-orange-400 text-orange-900 px-4 py-2.5 font-black text-sm">🔶 Dans 1 min</div>}
              {held && <div className="mt-3 rounded-xl bg-orange-100 border border-orange-400 text-orange-900 px-4 py-3 font-black text-sm">⏸ T-10 — EN ATTENTE DU CHEF{st.hold?.reason === "standby" ? ` · standby manquant : ${missingNext.join(", ") || "—"}` : ""}</div>}
              {st.paused && <div className="mt-3 rounded-xl bg-amber-100 border border-amber-300 text-amber-900 px-4 py-3 font-black text-sm">⏸ PAUSE — chronos figés</div>}
              {st.mode === "manuel" ? <div className="mt-2 rounded-xl bg-red-100 border border-red-300 text-red-900 px-3 py-2 font-black text-sm">✋ SHOW EN MANUEL — le Chef a repris la main</div> : <div className="mt-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-2 font-black text-sm">🔁 AUTO — enchaînement automatique</div>}
            </div>
            {/* EN DESSOUS QUI DÉFILE */}
            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 bg-white/5 border-y border-white/10 space-y-4">
              <div>
                <div className="flex flex-wrap justify-between gap-2 items-center"><p className="font-extrabold text-sm sm:text-base [overflow-wrap:anywhere]">Standby {nextTop ? `— ${liveHM(nextTop)} · ${nextTop.title}` : ""}</p></div>
                <div className="mt-3 grid gap-2">
                  {POSTES.map((op) => {
                    const s = posteState(op, nextTop);
                    const sync = QUALITY_UI[posteQuality(clients.postes[op])];
                    const blink = inWindow && s !== "na";
                    return (
                      <button key={op} disabled={s === "na" || s === "ok"} onClick={() => nextTop && run("standbyForce", { topId: nextTop.id, poste: op }, `Standby ${op} pris par le Chef.`)} title={s === "waiting" || s === "missing" ? "Le Chef reprend : valider ce standby" : undefined} className={`w-full text-left flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 ${blink ? "poste-blink" : "bg-white text-[#111827]"}`}>
                        <span className="font-bold text-sm min-w-0 [overflow-wrap:anywhere]">{op}</span>
                        <span className={`text-xs font-bold px-2 py-1 rounded-full border shrink-0 ${s === "ok" ? "bg-emerald-100 text-emerald-700 border-emerald-200" : s === "missing" ? "bg-red-100 text-red-700 border-red-200" : s === "na" ? "bg-[var(--surface-2)] text-[var(--muted)] border-[var(--line)]" : "bg-amber-100 text-amber-800 border-amber-200"}`}>{s === "ok" ? "🟢 Prêt" : s === "missing" ? (clients.postes[op]?.connected ? "🔴 Pas prêt" : "🔴 Absent") : s === "na" ? "— Non concerné" : "🟠 En attente"}</span>
                        <span className="inline-flex items-center text-xs shrink-0" title={`Synchro : ${sync.label}`}>{sync.dot}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-[11px] text-white/60">🟢 prêt · 🟠 en attente · 🔴 pas prêt / absent. Touchez un poste en attente pour reprendre son standby à la main.</p>
              </div>
              {pendingDelays.length > 0 && (
                <div className="space-y-2">
                  <p className="font-extrabold text-sm">Demandes + de temps ({pendingDelays.length})</p>
                  {pendingDelays.map((req) => (
                    <div key={req.id} className="bg-white text-[#111827] rounded-lg px-3 py-2.5">
                      <p className="font-bold text-sm [overflow-wrap:anywhere]">{req.poste} · {req.title}</p>
                      <p className="text-xs text-[var(--muted)]">Demande +{req.label}</p>
                      <div className="mt-2 flex gap-2">
                        <button onClick={() => run("delayResolve", { id: req.id, status: "accepted" })} className="px-3 py-1.5 rounded-full text-xs font-black bg-emerald-600 text-white">✅ Accepter</button>
                        <button onClick={() => run("delayResolve", { id: req.id, status: "refused" })} className="px-3 py-1.5 rounded-full text-xs font-black bg-white border border-[var(--line)]">❌ Refuser</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div>
                <p className="font-extrabold text-sm">Tops suivants</p>
                <div className="mt-2 grid gap-1.5">
                  {upcoming.length === 0 && <p className="text-xs text-white/60">Aucun autre top.</p>}
                  {upcoming.map((t) => (
                    <div key={t.id} className="flex items-center gap-2 rounded-lg bg-white/10 px-3 py-2">
                      <span className="w-1.5 h-7 rounded-full shrink-0" style={{ background: t.color }} />
                      <span className="mono text-sm font-bold shrink-0">{liveHM(t)}</span>
                      <span className="text-sm min-w-0 flex-1 [overflow-wrap:anywhere]">{t.title}<span className="block text-[11px] text-white/60">{t.operators.join(", ")}</span></span>
                      <span className="mono text-xs text-white/70 shrink-0">{fmtCountdown(d(t))}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            {/* EN BAS FIXE : mode + bouton unique */}
            <div className="shrink-0 p-4 pt-3">
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => run("mode", { mode: "auto" })} className={`px-3 py-3 rounded-xl text-sm font-bold border flex items-center justify-center gap-1.5 ${st.mode === "auto" ? "bg-white text-[#111827] border-white" : "bg-white/10 text-white border-white/25"}`}>🔁 AUTO-ENCHAÎNEMENT</button>
                <button onClick={() => run("mode", { mode: "manuel" })} className={`px-3 py-3 rounded-xl text-sm font-bold border flex items-center justify-center gap-1.5 ${st.mode === "manuel" ? "bg-amber-400 border-amber-400 text-black" : "bg-white/10 text-white border-white/25"}`}>✋ CHEF PREND LA MAIN</button>
              </div>
              <button onClick={() => run("next")} disabled={chefDisabled} className="mt-3 w-full bg-[var(--accent)] hover:bg-[var(--accent-dark)] disabled:opacity-50 disabled:cursor-not-allowed text-white px-6 py-4 rounded-2xl text-[clamp(16px,2.5vw,20px)] font-black tracking-tight shadow-md inline-flex items-center justify-center gap-2">{chefLabel}</button>
              <p className="mt-2 text-sm text-white/70">
                {test ? "Test : un seul tour des tops prévus, puis retour au show." : held ? "Le chrono est arrêté à T-10. Relancer : repart de T-10 à T-0 puis repasse en AUTO." : st.mode === "manuel" ? "MANUEL : à T-10 le chrono s’arrête et attend le Chef." : st.run === "stopped" ? "Show arrêté : le bouton relance le top suivant." : "Le bouton lance les tops un par un, dans l’ordre."}
              </p>
              {held && st.hold?.reason === "standby" && <p className="mt-1 text-xs font-bold text-red-300 flex items-center gap-1"><AlertTriangle size={13} /> Standby manquant — le Chef reprend la main.</p>}
              <div className="mt-3 flex gap-2">
                <button onClick={() => run("pause")} className="flex-1 px-4 bg-white/10 rounded-full text-sm font-bold py-2.5">{st.paused ? "▶ Reprendre" : "⏸ Pause"}</button>
                <button onClick={() => run("stop")} className="flex-1 px-4 bg-white/10 rounded-full text-sm font-bold py-2.5">⏹ Stop</button>
              </div>
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-[var(--line)] p-4 text-sm">
            <p className="font-bold flex items-center gap-1.5"><Volume2 size={16} className="text-[var(--accent)]" /> Consigne régie</p>
            <p className="text-[var(--muted)] text-xs mt-1.5 leading-relaxed">Silence radio jusqu’au top départ. Un seul canal parle : la régie. Le show tourne sur le serveur : fermer cette page n’arrête rien.</p>
          </div>
        </aside>
      </main>
      {editOpen && <EditModal st={st} run={run} close={() => setEditOpen(false)} />}
    </div>
  );
}

/* ----------------------- Menu Shows (import / export JSON) ----------------------- */
function ShowsMenu({ st, run, close }: { st: ShowState; run: (a: string, b?: any, ok?: string) => Promise<any>; close: () => void }) {
  const [importText, setImportText] = useState("");
  const [exportText, setExportText] = useState("");
  const [local, setLocal] = useState<Msg>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const exportJson = () => {
    const s = st.showDef || {};
    const payload = { name: s.name, dateLabel: s.dateLabel, date: s.date || "", start: s.start, zone: st.zone, pre: s.pre, prog: (s.prog || []).map((p: any) => ({ ...p, time: st.tops.find((t) => t.id === p.id) ? fmtHM(st.tops.find((t) => t.id === p.id)!.base, st.tz) : undefined })), exportedAt: new Date(st.serverTime).toISOString() };
    return JSON.stringify(payload, null, 2);
  };
  const download = () => {
    const text = exportJson(); setExportText(text);
    try {
      const blob = new Blob([text], { type: "application/json" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
      a.download = `${(st.show.name || "show").replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "show"}.json`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch { /* le texte reste affiché */ }
  };
  const doImport = async (raw: string) => {
    try {
      const parsed = JSON.parse(raw);
      const r = await run("importShow", { show: parsed });
      if (r.ok) { setImportText(""); close(); } else setLocal({ kind: "err", text: r.msg || "Import refusé" });
    } catch (e: any) { setLocal({ kind: "err", text: `JSON invalide : ${e.message || "vérifie le texte"}` }); }
  };
  return (
    <div className="absolute left-0 top-full mt-2 w-[min(360px,92vw)] bg-white rounded-2xl border border-[var(--line)] shadow-xl p-4 z-50 max-h-[70vh] overflow-y-auto">
      <div className="flex justify-between items-center"><p className="font-extrabold text-sm">Choisir un show</p><button onClick={close} className="text-sm px-2 py-1 rounded-full border border-[var(--line)]">Fermer</button></div>
      <div className="mt-3 grid gap-2">
        {(st.shows || []).map((s) => (
          <button key={s.id} onClick={() => { run("selectShow", { id: s.id }); close(); }} className={`text-left px-3 py-2.5 rounded-xl border text-sm ${s.id === st.show.id ? "bg-[var(--accent)] text-white border-[var(--accent)]" : "bg-white border-[var(--line)]"}`}>
            <span className="font-bold block [overflow-wrap:anywhere]">{s.name}</span>
            <span className={`text-xs ${s.id === st.show.id ? "text-white/80" : "text-[var(--muted)]"}`}>{s.dateLabel} · Début {s.start}</span>
          </button>
        ))}
      </div>
      <button onClick={() => { run("reset", {}, "Show réinitialisé (tops, standby, décalages)."); close(); }} className="mt-3 inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-sm font-bold border border-[var(--line)]"><RotateCcw size={14} /> Réinitialiser ce show</button>
      <div className="mt-4 flex flex-wrap gap-2">
        <button onClick={() => setExportText(exportJson())} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-sm font-bold bg-[#111827] text-white"><Upload size={14} /> Exporter JSON</button>
        <button onClick={download} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-sm font-bold border border-[var(--line)]"><Download size={14} /> Fichier .json</button>
      </div>
      {exportText && <textarea readOnly value={exportText} rows={6} className="w-full mt-2 px-3 py-2 rounded-lg border border-[var(--line)] bg-[var(--surface-2)] text-xs mono" />}
      <label className="block mt-4 text-sm font-bold">⬇ Importer JSON</label>
      <textarea value={importText} onChange={(e) => setImportText(e.target.value)} rows={4} placeholder='{"name":"...","start":"20:00","prog":[{"time":"20:00","title":"...","owner":"Régie son","duration":90}]}' className="w-full mt-1 px-3 py-2 rounded-lg border border-[var(--line)] bg-white text-xs mono" />
      <div className="mt-2 flex flex-wrap gap-2">
        <button onClick={() => doImport(importText)} className="px-3 py-2 rounded-full text-sm font-bold bg-[var(--accent)] text-white">Importer</button>
        <button onClick={() => fileRef.current?.click()} className="px-3 py-2 rounded-full text-sm font-bold border border-[var(--line)]">Choisir un fichier…</button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) doImport(await f.text()); e.target.value = ""; }} />
      </div>
      {local && <p className={`mt-2 text-xs font-semibold ${local.kind === "ok" ? "text-emerald-700" : "text-red-600"}`}>{local.text}</p>}
    </div>
  );
}

/* ----------------------- EDIT : éditer le show sans télécharger ----------------------- */
type DraftTop = { id: string; time: string; title: string; owner: string; duration: number; color: string; note: string; operators: string[] };
function EditModal({ st, run, close }: { st: ShowState; run: (a: string, b?: any, ok?: string) => Promise<any>; close: () => void }) {
  const s = st.showDef || {};
  const toDraft = (list: any[]): DraftTop[] => (list || []).map((p: any) => {
    const t = st.tops.find((x) => x.id === p.id);
    return { id: p.id, time: t ? fmtHM(t.base, st.tz) : st.show.start, title: p.title, owner: p.owner, duration: p.duration, color: p.color, note: p.note || "", operators: p.operators || [] };
  });
  const [name, setName] = useState<string>(s.name || "");
  const [dateLabel, setDateLabel] = useState<string>(s.dateLabel || "");
  const [date, setDate] = useState<string>(s.date || "");
  const [start, setStart] = useState<string>(s.start || "20:00");
  const [zone, setZone] = useState<string>(st.zone);
  const [pre, setPre] = useState<DraftTop[]>(() => toDraft(s.pre));
  const [prog, setProg] = useState<DraftTop[]>(() => toDraft(s.prog));
  const [err, setErr] = useState<string | null>(null);
  const upd = (set: React.Dispatch<React.SetStateAction<DraftTop[]>>) => (id: string, patch: Partial<DraftTop>) => set((l) => l.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const updPre = upd(setPre), updProg = upd(setProg);
  const save = async () => {
    const r = await run("editShow", { name, dateLabel, date, start, zone, pre, prog }, "Show modifié — Chef et Opérateurs voient la même version.");
    if (r.ok) close(); else setErr(r.msg || "Enregistrement refusé");
  };
  const row = (p: DraftTop, idx: number, onUpd: (id: string, patch: Partial<DraftTop>) => void, onDel: (() => void) | null) => (
    <div key={p.id} className="grid gap-2 sm:grid-cols-[100px_1fr_140px_80px] items-end rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3">
      <label className="block"><span className="text-xs text-[var(--muted)]">Heure</span><input type="time" value={p.time} onChange={(e) => onUpd(p.id, { time: e.target.value })} className="w-full mt-1 px-2 py-2 rounded-lg border border-[var(--line)] bg-white" /></label>
      <label className="block min-w-0"><span className="text-xs text-[var(--muted)]">Top</span><input value={p.title} onChange={(e) => onUpd(p.id, { title: e.target.value })} className="w-full mt-1 px-2 py-2 rounded-lg border border-[var(--line)] bg-white" /></label>
      <label className="block"><span className="text-xs text-[var(--muted)]">Responsable</span><input value={p.owner} onChange={(e) => onUpd(p.id, { owner: e.target.value })} className="w-full mt-1 px-2 py-2 rounded-lg border border-[var(--line)] bg-white" /></label>
      <label className="block"><span className="text-xs text-[var(--muted)]">Durée (s)</span><input type="number" min={5} value={p.duration} onChange={(e) => onUpd(p.id, { duration: Number(e.target.value) })} className="w-full mt-1 px-2 py-2 rounded-lg border border-[var(--line)] bg-white" /></label>
      <div className="sm:col-span-4 flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-[var(--muted)] mr-1">Postes :</span>
        {POSTES.map((op) => { const on = p.operators.includes(op); return <button key={op} type="button" onClick={() => onUpd(p.id, { operators: on ? p.operators.filter((x) => x !== op) : [...p.operators, op] })} className={`px-2.5 py-1 rounded-full text-xs font-bold border ${on ? "bg-[#111827] text-white border-[#111827]" : "bg-white border-[var(--line)]"}`}>{op}</button>; })}
        {onDel && <button type="button" onClick={onDel} className="ml-auto px-3 py-1.5 rounded-full text-xs font-bold bg-white border border-[var(--line)] hover:bg-red-50">Supprimer</button>}
        <span className="text-[11px] text-[var(--muted)] w-full">Top {idx + 1}</span>
      </div>
    </div>
  );
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/50 py-6">
      <div className="min-h-full flex items-center justify-center px-3">
        <div className="w-full max-w-[820px] bg-white rounded-2xl border border-[var(--line)] shadow-xl p-4 sm:p-5">
          <div className="flex flex-wrap justify-between gap-2 items-center"><h2 className="text-lg font-extrabold">✏️ Modifier le show — {st.show.name}</h2><button onClick={close} className="px-3 py-1.5 rounded-full text-sm font-bold border border-[var(--line)]">Fermer</button></div>
          <p className="text-xs text-[var(--muted)] mt-1">Sans téléchargement : l’enregistrement met à jour le serveur, donc Chef et Opérateurs immédiatement.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="text-xs font-bold text-[var(--muted)]">Nom du show</span><input value={name} onChange={(e) => setName(e.target.value)} className="w-full mt-1 px-3 py-2.5 rounded-lg border border-[var(--line)]" /></label>
            <label className="block"><span className="text-xs font-bold text-[var(--muted)]">Date affichée</span><input value={dateLabel} onChange={(e) => setDateLabel(e.target.value)} placeholder="Samedi 14 novembre" className="w-full mt-1 px-3 py-2.5 rounded-lg border border-[var(--line)]" /></label>
            <label className="block"><span className="text-xs font-bold text-[var(--muted)]">Date du calendrier (vide = aujourd’hui)</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full mt-1 px-3 py-2.5 rounded-lg border border-[var(--line)]" /></label>
            <label className="block"><span className="text-xs font-bold text-[var(--muted)]">Heure de début prévue</span><input type="time" value={start} onChange={(e) => setStart(e.target.value)} className="w-full mt-1 px-3 py-2.5 rounded-lg border border-[var(--line)]" /></label>
            <label className="block sm:col-span-2"><span className="text-xs font-bold text-[var(--muted)]">Fuseau (UTC)</span><select value={zone} onChange={(e) => setZone(e.target.value)} className="w-full mt-1 px-3 py-2.5 rounded-lg border border-[var(--line)] bg-white">{(st.zones || []).map((z) => <option key={z.id} value={z.id}>{z.label}</option>)}</select></label>
          </div>
          <h3 className="font-extrabold mt-5">Avant le show ({pre.length})</h3>
          <div className="mt-2 grid gap-2">{pre.map((p, i) => row(p, i, updPre, () => setPre((l) => l.filter((x) => x.id !== p.id))))}</div>
          <div className="mt-5 flex flex-wrap justify-between gap-2 items-center"><h3 className="font-extrabold">Tops du show ({prog.length})</h3><button onClick={() => setProg((l) => [...l, { id: `edit-${Date.now()}`, time: start, title: "Nouveau top", owner: "Régie son", duration: 90, color: "#7c3aed", note: "", operators: ["Régie"] }])} className="px-3 py-2 rounded-full text-sm font-bold bg-[#111827] text-white">+ Ajouter un top</button></div>
          <div className="mt-2 grid gap-2">{prog.map((p, i) => row(p, i, updProg, () => setProg((l) => l.filter((x) => x.id !== p.id))))}{prog.length === 0 && <p className="text-sm">Aucun top — ajoute un top.</p>}</div>
          {err && <p className="mt-3 text-xs font-semibold text-red-600">{err}</p>}
          <div className="mt-4 flex flex-wrap gap-2 justify-end"><button onClick={close} className="px-4 py-2.5 rounded-full text-sm font-bold border border-[var(--line)] bg-white">Annuler</button><button onClick={save} className="px-4 py-2.5 rounded-full text-sm font-bold bg-[var(--accent)] text-white">Enregistrer les modifications</button></div>
        </div>
      </div>
    </div>
  );
}
