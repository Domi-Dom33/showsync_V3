import React, { useEffect, useMemo, useRef, useState } from "react";
import { Play, Pause, Square, Clock3, Radio, Plus, Trash2, Maximize, Volume2, AlertTriangle, Download, Upload, RotateCcw } from "lucide-react";
import { AlertsButton, useAlerts } from "./Alerts";
import { FullscreenButton } from "./Fullscreen";
import {
  useShowSync, ShowState, Top, POSTES, nowEff, effTarget, liveAt, pauseSec, diffSec, isHeld, isPendingTop, isFreeWaiting,
  fmtCountdown, fmtHMSS, fmtChrono, fmtHM, fmtPlan, fmtDur, fmtClock, cellStyle, QUALITY_UI, posteQuality, COLORS, NOTE_COLOR, hex6, inkOn,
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

function useSmallDevice() {
  const q = "(max-width: 1023px), (pointer: coarse)";
  const [v, setV] = useState(() => window.matchMedia?.(q).matches ?? false);
  useEffect(() => { const m = window.matchMedia?.(q); if (!m) return; const f = () => setV(m.matches); m.addEventListener?.("change", f); return () => m.removeEventListener?.("change", f); }, []);
  return v;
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

  // Télécommande : détail du top touché sur la timeline, et timeline centrée sur le top en cours
  const [infoId, setInfoId] = useState<string | null>(null);
  const mobTl = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showMenu, setShowMenu] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  // Téléphone ou tablette : télécommande (décompte, timeline, boutons), aucun réglage.
  const compact = useSmallDevice();
  const [fullscreen, setFullscreen] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [flash, setFlash] = useState(0);

  // Reset : deux clics (« Sûr ? » pendant 4 s) pour éviter de remettre le show à zéro par erreur
  const [askReset, setAskReset] = useState(false);
  const [topEdit, setTopEdit] = useState<string | null>(null); // top ouvert par double-clic sur la timeline
  useEffect(() => { if (!askReset) return; const id = window.setTimeout(() => setAskReset(false), 4000); return () => window.clearTimeout(id); }, [askReset]);


  // Passer devant le poste à qui on a confié le GO : deux clics
  const [askGo, setAskGo] = useState<string | null>(null);
  useEffect(() => { if (!askGo) return; const id = window.setTimeout(() => setAskGo(null), 4000); return () => window.clearTimeout(id); }, [askGo]);
  const twice = (key: string, need: boolean, f: () => void) => { if (need && askGo !== key) { setAskGo(key); return; } setAskGo(null); f(); };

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
  // En test, on raisonne en heure du show (celle de la conduite), pas en heure réelle
  const liveHM = (t: Top) => fmtHM(test ? t.base : liveAt(t, st, now), tz);
  const testClock = fmtClock(st.show.startMs + ((test && st.hold ? st.hold.start : ne) - (st.chronoStart ?? ne)), tz);
  const testWaiting = test && !st.started;
  // GO SHOW : le même départ en vrai et en test
  const goReady = !st.started && !!nextTop;
  const goSec = st.go ? Math.max(0, Math.ceil((st.go.at - ne) / 1000)) : null;
  // Top choisi sur la timeline : « Reprendre » repart de là, avec un T-10
  const [fromId, setFromId] = useState<string | null>(null);
  const fromTop = byId(fromId);
  const go = () => { setFromId(null); setSelectedId(null); run("goShow"); };
  const goFrom = (t: Top) => { setFromId(null); setSelectedId(null); run("goShow", { topId: t.id }); };
  const pickTimeline = (t: Top) => {
    if (Date.now() - dragEnd.current < 400) return; // fin de glissement, pas un clic
    if (fromId === t.id) { setFromId(null); setSelectedId(null); return; }
    setSelectedId(t.id); setFromId(t.id); // le show ne bouge pas tant qu'on n'a pas cliqué sur Reprendre
  };
  const realHM = (t: Top) => fmtPlan(t.base, tz);
  const liveLabel = (t: Top) => (st.settings.showReal || test ? liveHM(t) : `TEST ${liveHM(t)}`);
  const displayStart = `${st.show.start}:00`;
  const prog = tops.filter((t) => !t.pre);
  const pre = tops.filter((t) => t.pre);
  const timed = prog.filter((t) => !t.free && !t.mark); // conduite minutée (timeline, durée)
  // Barre de lecture de la timeline : avance dans le bloc du top en cours, jusqu'au prochain top
  const seq = tops.filter((t) => !t.free); // tout ce qui part à l'heure, notes comprises
  // Glisser la barre : `drag` = position visée dans la conduite (secondes), rien n'est envoyé avant de lâcher
  const [drag, setDrag] = useState<number | null>(null);
  const dragEnd = useRef(0);
  const tlRef = useRef<HTMLDivElement>(null);
  const segEnd = (i: number) => (timed[i + 1] ? timed[i + 1].offset : timed[i].offset + timed[i].duration);
  // Blocs de la timeline : chaque top pendant sa durée, puis un « temps mort » s'il n'y a rien jusqu'au top suivant
  type Seg = { t: Top; from: number; to: number; dead: boolean };
  const segs: Seg[] = timed.flatMap((t, i) => {
    const next = timed[i + 1], end = next ? Math.min(t.offset + t.duration, next.offset) : t.offset + t.duration;
    return [{ t, from: t.offset, to: end, dead: false }, ...(next && next.offset - end >= 1 ? [{ t, from: end, to: next.offset, dead: true }] : [])];
  });
  const segAt = (p: number) => { const i = segs.findIndex((x) => p < x.to); return i < 0 ? Math.max(0, segs.length - 1) : i; };
  const snap = (p: number) => { // jamais à moins de 10 s du top (ou de la note) qui suit
    const n = seq.findIndex((t) => t.offset > p);
    return n < 0 ? p : Math.max(seq[n - 1]?.offset ?? p, Math.min(p, seq[n].offset - 10));
  };
  const posAt = (x: number) => {
    const box = [...(tlRef.current?.children || [])].map((el) => el.getBoundingClientRect());
    if (!box.length) return 0;
    let i = box.findIndex((q) => x < q.right); if (i < 0) i = box.length - 1;
    const f = Math.min(1, Math.max(0, (x - box[i].left) / box[i].width));
    return snap(segs[i].from + f * (segs[i].to - segs[i].from));
  };
  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    const x0 = e.clientX; let pos: number | null = null;
    const move = (ev: PointerEvent) => { if (pos === null && Math.abs(ev.clientX - x0) < 4) return; pos = posAt(ev.clientX); setDrag(pos); };
    const stop = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", cancel); dragEnd.current = Date.now(); };
    const cancel = () => { stop(); setDrag(null); };
    const up = async () => { stop(); if (pos !== null) await run("seek", { pos }); setDrag(null); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", cancel);
  };
  const dragNext = drag === null ? undefined : seq.find((t) => t.offset > drag);
  const posClock = (p: number) => fmtClock(st.show.startMs + p * 1000, tz);
  // Position du show dans la conduite (secondes), puis bloc et avancée dans ce bloc
  const showPos = (() => {
    if (drag !== null) return drag;
    const first = timed[0]; if (!first || !st.started) return -Infinity;
    const n = nextTop ? seq.findIndex((t) => t.id === nextTop.id) : seq.length, c = seq[n - 1];
    if (!c || (nextTop && nextTop.pre)) return first.offset;
    const p = nextTop ? Math.min(nextTop.offset, nextTop.offset - (effTarget(nextTop, st, now) - ne) / 1000) : c.offset + (ne - c.target) / 1000;
    return Math.max(first.offset, c.offset, Math.min(p, Math.max(c.offset, segs[segs.length - 1].to)));
  })();
  // Juste à la limite (top retenu ou prêt à partir), on reste au bout du bloc en cours
  const headIdx = !Number.isFinite(showPos) ? 0 : segAt(nextTop && drag === null && showPos >= nextTop.offset ? nextTop.offset - 0.001 : showPos);
  const headFrac = segs[headIdx] && Number.isFinite(showPos) ? Math.min(1, Math.max(0, (showPos - segs[headIdx].from) / Math.max(1, segs[headIdx].to - segs[headIdx].from))) : 0;
  useEffect(() => {
    const box = mobTl.current, el = box?.children[headIdx] as HTMLElement | undefined;
    if (box && el) box.scrollTo({ left: el.offsetLeft - box.offsetLeft - 24, behavior: "smooth" });
  }, [headIdx, compact, st.started]);
  const infoTop = byId(infoId);
  // Notes : étiquettes au-dessus et en dessous des blocs. Chacune prend la première ligne où elle ne touche pas les autres.
  const marks = prog.filter((t) => t.mark);
  type NoteForm = { id?: string; time: string; title: string; operators: string[]; color: string; goBy?: string | null; finBy?: string | null };
  const [noteEdit, setNoteEdit] = useState<NoteForm | null>(null);
  const planHM = (offset: number) => fmtPlan(st.show.startMs + offset * 1000, tz);
  const LANES = ["haut", "bas", "haut", "bas", "haut", "bas"] as const; // lignes 0,2,4 au-dessus ; 1,3,5 en dessous
  const segOfMark = (o: number) => { const i = segs.findIndex((x) => o < x.to); return i < 0 ? segs.length - 1 : i; };
  const placed = (() => {
    const cells = [...((compact ? mobTl : tlRef).current?.children || [])] as HTMLElement[];
    const x0 = cells[0]?.offsetLeft ?? 0, last = cells[cells.length - 1], total = last ? last.offsetLeft + last.offsetWidth - x0 : 0;
    const busy: [number, number][][] = LANES.map(() => []);
    return marks.map((m, k) => {
      const i = segOfMark(m.offset), sg = segs[i]; if (!sg) return null;
      const f = Math.min(1, Math.max(0, (m.offset - sg.from) / Math.max(1, sg.to - sg.from)));
      const label = `${planHM(m.offset)} ${m.title}`, w = Math.min(230, 40 + label.length * 6.6);
      if (!cells[i] || cells.length !== segs.length) return { m, i, f, w, lane: k % 4, back: 0 };
      const x = cells[i].offsetLeft - x0 + f * cells[i].offsetWidth, back = Math.max(0, x + w - total), a = x - back;
      let lane = busy.findIndex((l) => l.every(([p, q]) => a >= q + 4 || a + w + 4 <= p)); if (lane < 0) lane = k % LANES.length;
      busy[lane].push([a, a + w]);
      return { m, i, f, w, lane, back };
    }).filter((x): x is NonNullable<typeof x> => !!x);
  })();
  const rows = (side: "haut" | "bas") => Math.max(0, ...placed.filter((q) => LANES[q.lane] === side).map((q) => Math.floor(q.lane / 2) + 1));
  const ROW = 24;
  // Clignotement de l'étiquette, pour le Chef : lent à partir de T-60, rapide à partir de T-10, et encore 8 s après son départ
  const noteBlink = (m: Top) => {
    if (!st.started || st.paused || drag !== null) return "";
    if (st.fired[m.id]) return now - st.fired[m.id] < 8000 ? "note-fast" : "";
    if (st.skipped[m.id]) return "";
    const n = d(m);
    return isHeld(m, st) || n <= 10 ? "note-fast" : n <= 60 ? "note-slow" : "";
  };
  const openNote = (m: Top) => setNoteEdit({ id: m.id, time: planHM(m.offset), title: m.title, operators: m.operators, color: m.color, goBy: m.goBy, finBy: m.finBy });
  const flags = (i: number, side: "haut" | "bas", onTap: (m: Top) => void) => rows(side) > 0 && (
    <div className="relative" style={{ height: rows(side) * ROW }}>
      {placed.filter((q) => q.i === i && LANES[q.lane] === side).map(({ m, f, w, lane, back }) => {
        const d0 = Math.floor(lane / 2) * ROW, edge = side === "haut" ? "bottom" : "top", gone = !isPendingTop(m, st), blink = noteBlink(m);
        return (
          <React.Fragment key={m.id}>
            <span aria-hidden="true" className={`absolute w-0.5 z-10 ${gone ? "opacity-40" : ""}`} style={{ background: hex6(m.color) === "#111827" ? "#6b7280" : m.color, left: `clamp(0px, ${f * 100}%, calc(100% - 2px))`, [edge]: 0, height: d0 + 12 }} />
            <button data-note={side} onClick={() => onTap(m)} title={`${planHM(m.offset)} · ${m.title}`} className={`absolute z-20 h-[20px] px-1.5 rounded text-[11px] font-bold leading-none whitespace-nowrap overflow-hidden text-ellipsis text-left border border-white/25 ${blink} ${nextTop?.id === m.id ? "ring-2 ring-white" : ""}`} style={{ background: m.color, color: inkOn(m.color), filter: gone && !blink ? "brightness(.45)" : undefined, left: `calc(${f * 100}% - ${back}px)`, width: w, [edge]: d0 + 2 }}>📌 <span className="mono">{planHM(m.offset)}</span> {m.title}</button>
          </React.Fragment>
        );
      })}
    </div>
  );
  const canDrag = st.started && !st.go && !test;
  const playhead = (<>
                    <span aria-hidden="true" className="absolute inset-y-0 left-0 bg-white/30 pointer-events-none" style={{ width: `${headFrac * 100}%` }} />
                    <span data-playhead aria-hidden="true" className="absolute inset-y-0 w-[5px] -ml-[2px] bg-white pointer-events-none z-10" style={{ left: `clamp(2px, ${headFrac * 100}%, calc(100% - 3px))`, boxShadow: "0 0 0 2px #111827, 0 0 10px 3px rgba(255,255,255,.9)", transition: drag === null ? "left .25s linear" : "none" }} />
                    {canDrag && !compact && <span data-handle title="Glisse pour avancer ou reculer le show" onPointerDown={startDrag} onClick={(e) => e.stopPropagation()} className="absolute inset-y-0 w-9 -ml-[18px] z-20 cursor-ew-resize grid place-items-center" style={{ left: `clamp(8px, ${headFrac * 100}%, calc(100% - 8px))`, touchAction: "none" }}><span className="w-5 h-7 rounded-md bg-white border-2 border-[#111827] text-[#111827] text-[10px] font-black grid place-items-center shadow">⇔</span></span>}
  </>);
  const freeWaiting = tops.filter((t) => isFreeWaiting(t, st) );
  const giveTop = (t: Top) => run("launch", { topId: t.id }, `Top donné : ${t.title}`);
  const totalDur = timed.reduce((a, p) => a + p.duration, 0);

  const departTop = tops.find((t) => !t.free && /TOP D[ÉE]PART/i.test(t.title)) || timed[0];
  const departPending = departTop && isPendingTop(departTop, st);
  const diffStart = departTop ? d(departTop) : 0;
  const showNow = test && st.hold ? st.hold.start : ne; // test retenu à T-10 : l'heure du show s'arrête
  const chronoSec = st.chronoStart ? Math.floor((showNow - st.chronoStart) / 1000) : 0;
  const chronoLabel = fmtChrono(chronoSec);

  const sectionIdx = (launchedTop && !nextTop) ? launchedTop.section : (nextTop?.section ?? launchedTop?.section ?? 0);
  const sectionName = st.sections[sectionIdx] || st.sections[0];
  const nextDiff = displayTop ? (nextTop ? d(nextTop) : -Math.floor((now - (st.fired[displayTop.id] || now)) / 1000)) : 0;
  const held = isHeld(nextTop, st);
  // À T-10 (et tant que le top est retenu) : seul le top concerné clignote en rouge
  const blinkId = nextTop && st.started && !st.paused && (held || (nextDiff >= 0 && nextDiff <= 10)) ? nextTop.id : null;
  const inWindow = !!nextTop && st.started && !held && !st.paused && nextDiff >= 0 && nextDiff <= 10;
  // Plusieurs tops à moins de 60 s : ils s'affichent en haut, côte à côte, dans l'ordre de départ (le premier est le cadre « Prochain top »)
  const soon = !nextTop || !st.started || test ? [] : seq.filter((t) => t.id !== nextTop.id && isPendingTop(t, st) && d(t) <= 60).sort((a, b) => d(a) - d(b) || a.index - b.index);
  const soonSize = soon.length > 1 ? "clamp(14px,4.3vw,48px)" : "clamp(20px,7.5vw,64px)"; // téléphone / iPad : 3 ou 2 cadres de large
  const soonCards = (max: number, big: boolean) => <>
    {soon.slice(0, max).map((t) => { const n = Math.max(0, d(t)), h = isHeld(t, st); return (
      <div key={t.id} data-soon={t.id} className={`rounded-xl border ${big ? "flex-1 basis-0 min-w-0 px-2 py-2.5 text-center" : "w-[240px] shrink-0 px-4 py-2"} ${!st.paused && (h || n <= 10) ? "blink-top" : ""}`} style={cellStyle(n, false)}>
        <p className="text-[11px] font-black tracking-widest uppercase leading-none opacity-80">{Math.abs(t.target - nextTop!.target) <= 1000 ? "En même temps" : "Ensuite"}</p>
        <p className={`mono font-black tabular-nums leading-none mt-1.5 ${big ? "" : "text-[clamp(26px,3.4vw,42px)]"}`} style={big ? { fontSize: soonSize } : undefined}>{h ? "T-10" : fmtCountdown(n)}</p>
        <p className={`text-xs font-bold leading-tight mt-1.5 ${big ? "line-clamp-2 [overflow-wrap:anywhere]" : "truncate"}`}>{liveHM(t)} · {t.mark ? "📌 " : ""}{t.title}</p>
      </div>); })}
    {soon.length > max && <div data-soonplus className="shrink-0 self-center rounded-full bg-[#ff7a00] text-white px-2.5 py-1.5 text-sm font-black">+{soon.length - max}</div>}
  </>;
  // Bips du Chef : un par seconde de T-10 au GO, puis un long au départ
  const bipLeft = st.go && !st.paused ? goSec : inWindow ? nextDiff : null;
  useAlerts({ alerts: [], count: bipLeft !== null && bipLeft >= 1 && bipLeft <= 10 ? bipLeft : null, goKey: st.launched && now - st.launched.at < 3000 ? `${st.launched.id}@${st.launched.at}` : null });
  // FIN OK : attendu des postes du top en cours, à partir d'1 min avant sa fin prévue
  const cur = st.current;
  const deadNow = !!cur?.deadAt && !st.go && ne >= cur.deadAt;
  // Ligne « en cours » : le top actuel, sauf pendant un temps mort ou une fois le dernier terminé
  const nowId = cur && !st.go && !deadNow && !(st.nextIndex === null && ne >= cur.endAt && cur.need.every((op) => cur.fin[op])) ? cur.topId : null;
  // La liste suit toute seule ce qui se passe, sauf si le Chef vient de la faire défiler lui-même
  const lastScroll = useRef(0);
  useEffect(() => {
    const f = () => { lastScroll.current = Date.now(); };
    window.addEventListener("wheel", f, { passive: true }); window.addEventListener("touchmove", f, { passive: true }); window.addEventListener("keydown", f);
    return () => { window.removeEventListener("wheel", f); window.removeEventListener("touchmove", f); window.removeEventListener("keydown", f); };
  }, []);
  const followKey = `${nowId}|${deadNow}|${nextTop?.id}`;
  useEffect(() => {
    if (!st.started || Date.now() - lastScroll.current < 10000) return;
    const el = document.querySelector("[data-now]") || (nextTop && document.querySelector(`[data-row="${CSS.escape(nextTop.id)}"]`));
    const tl = document.querySelector("[data-timeline]"); if (!el || !tl) return;
    const a = el.getBoundingClientRect(), top = (hdrRef.current?.getBoundingClientRect().bottom ?? 0) + 48, bottom = tl.getBoundingClientRect().top - 70;
    if (a.top < top || a.bottom > bottom) window.scrollBy({ top: a.top - top - Math.max(0, (bottom - top) / 3), behavior: "smooth" });
  }, [followKey, st.started]);
  const openEnds = st.go ? [] : (st.ends || []).filter((e) => !e.done && (e.endAt === null || e.endAt - ne <= 60000)); // FIN OK attendus
  const finWait = (op: string) => openEnds.find((e) => e.by === op);
  const freshFin = (op: string) => (st.ends || []).find((e) => e.by === op && e.done && e.done.by !== "chef" && now - e.done.at < 10000);
  const finAt = (id: string) => openEnds.some((e) => e.id === id) && <span data-finattendue className="block text-amber-800">🏁 fin attendue</span>;
  const waitingPostes = st.hold?.reason === "fin" ? [] : nextTop ? POSTES.filter((op) => (nextTop.operators.includes(op) && !st.standby[nextTop.id]?.[op]) || openEnds.some((e) => e.by === op && (e.auto || e.suite || st.mode === "manuel"))) : [];
  const pendingDelays = (st.delays || []).filter((x) => { const t = byId(x.topId); return x.status === "pending" && !!t && isPendingTop(t, st); });
  // Standby reçu à l'instant d'un poste (pas ceux validés par le Chef) : sa ligne clignote en vert 10 s
  const freshStandby = (op: string) => tops.filter((t) => { const x = st.standby[t.id]?.[op]; return !!x && x.by !== "chef" && !st.fired[t.id] && now - x.at < 10000; }).sort((a, b) => st.standby[b.id][op].at - st.standby[a.id][op].at)[0];
  const clients = st.clients || { count: 0, chef: 0, operateurs: 0, postes: {} };
  const qUi = QUALITY_UI[quality];
  const zones = st.zones || [];
  const syncAge = st.lastSync ? Math.max(0, Math.floor((now - st.lastSync.at) / 1000)) : null;

  // Top confié à un poste : c'est lui qui donne le GO, le Chef ne le fait qu'en secours
  const givenTop = byId(st.given?.topId);
  const given = st.given && givenTop && nextTop && isPendingTop(givenTop, st) && Math.abs(givenTop.target - nextTop.target) <= 1000 && nextDiff <= 10 ? st.given : null;
  const launcher = goReady || st.go ? null : st.launcher;
  const holdText = st.hold?.by
    ? `🎯 ${st.hold.retenu ? `${st.hold.by.toUpperCase()} A RETENU LE TOP` : `À ${st.hold.by.toUpperCase()} DE LANCER`}${clients.postes[st.hold.by]?.connected ? "" : " · 🔴 poste absent : donne le GO à sa place"}`
    : st.hold?.reason === "fin" ? "⚡ ENCHAÎNEMENT : ATTEND LE FIN OK"
    : st.hold?.reason === "manuel" ? "✋ À TOI DE LANCER" : "⏸ EN ATTENTE DES STANDBY";
  const holdFin = st.hold?.reason === "fin" ? ` de ${(st.hold.wait || []).join(", ")}` : "";
  const chefDisabled = !nextTop || !!st.go || (!!given && !!launcher);
  const chefLabel = !nextTop ? (test ? "✅ TEST TERMINÉ" : "✅ SHOW TERMINÉ")
    : st.go ? `GO SHOW · T-${goSec}`
    : goReady ? (askGo === "goshow" ? "Sûr ? Départ MAINTENANT" : "▶ GO SHOW")
    : launcher && given ? `GO donné · T-${Math.max(0, nextDiff)}`
    : launcher ? (askGo === `main${nextTop.id}` ? `Sûr ? GO sans ${launcher}` : `GO à la place de ${launcher}`)
    : held || st.mode === "manuel" ? "▶ GO TOP"
    : test ? "🧪 TEST - LANCER LE TOP SUIVANT"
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

  function toggleFullscreen() {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().then(() => setFullscreen(true)).catch(() => {});
    else document.exitFullscreen?.().then(() => setFullscreen(false)).catch(() => {});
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
  }, [compact]);

  const finSelect = (p: Top) => <select data-finby aria-label={`Qui donne le FIN OK : ${p.title}`} title="Qui dit que c'est fini. Son FIN OK enchaîne la suite ; sans, il en donne le GO à la main." value={p.finBy || ""} onClick={(e) => e.stopPropagation()} onChange={(e) => run("setFinBy", { topId: p.id, poste: e.target.value }, e.target.value ? `${e.target.value} donnera le FIN OK de « ${p.title} ».` : `« ${p.title} » : pas de FIN OK, la suite est en AUTO ou au Chef.`)} className={`text-xs font-black px-2.5 py-2 rounded-full border w-[168px] ${p.finBy ? "bg-amber-400 text-black border-amber-400" : "bg-white border-[var(--line)] text-[var(--muted)]"}`}><option value="">FIN : Auto / Chef</option>{POSTES.map((op) => <option key={op} value={op}>🏁 FIN : {op}</option>)}</select>;

  /* Blocs partagés entre la page complète et la télécommande (téléphone / iPad) */
  const postesList = (
                <div className="grid gap-2">
                  {POSTES.map((op) => {
                    const s0 = posteState(op, nextTop);
                    const fin = finWait(op), finGiven = freshFin(op);
                    const s = fin ? "fin" : s0;
                    const sync = QUALITY_UI[posteQuality(clients.postes[op])];
                    const asks = pendingDelays.filter((x) => x.poste === op);
                    const fresh = freshStandby(op);
                    const anim = asks.length ? "poste-time" : fresh || finGiven ? "poste-standby" : inWindow && (fin || s0 !== "na") ? "poste-blink" : "bg-white text-[#111827]";
                    return (
                      <div key={op} className={`rounded-lg ${anim}`}>
                      <button disabled={s === "na" || s === "ok"} onClick={() => fin ? run("finForce", { topId: fin.id, poste: op }, `FIN OK ${op} validé par le Chef.`) : nextTop && run("standbyForce", { topId: nextTop.id, poste: op }, `Standby ${op} pris par le Chef.`)} title={s === "waiting" || s === "missing" ? "Le Chef reprend : valider ce standby" : undefined} className={`w-full text-left flex items-center justify-between gap-2 rounded-lg px-3 py-2.5`}>
                        <span className="font-bold text-sm min-w-0 [overflow-wrap:anywhere]">{op}</span>
                        <span className={`text-xs font-bold px-2 py-1 rounded-full border shrink-0 ${s === "ok" ? "bg-emerald-100 text-emerald-700 border-emerald-200" : s === "missing" ? "bg-red-100 text-red-700 border-red-200" : s === "na" ? "bg-[var(--surface-2)] text-[var(--muted)] border-[var(--line)]" : "bg-amber-100 text-amber-800 border-amber-200"}`}>{s === "fin" ? "🏁 Fin attendue" : s === "ok" ? "🟢 Prêt" : s === "missing" ? (clients.postes[op]?.connected ? "🔴 Pas prêt" : "🔴 Absent") : s === "na" ? "— Non concerné" : "🟠 En attente"}</span>
                        <span className="inline-flex items-center text-xs shrink-0" title={`Synchro : ${sync.label}`}>{sync.dot}</span>
                      </button>
                      {finGiven && !asks.length && <p className="px-3 pb-2 text-xs font-black [overflow-wrap:anywhere]">🏁 FIN OK · {finGiven.title}</p>}
                      {fin && !finGiven && !asks.length && <p className="px-3 pb-2 text-xs font-bold [overflow-wrap:anywhere]">🏁 {fin.title}</p>}
                      {fresh && !finGiven && !asks.length && <p className="px-3 pb-2 text-xs font-black [overflow-wrap:anywhere]">✅ STANDBY donné · {fresh.title}</p>}
                      {asks.map((x) => (
                        <div key={x.id} className="px-3 pb-2.5">
                          <p className="text-xs font-black [overflow-wrap:anywhere]">⏱ Demande +{x.label} · {x.title}</p>
                          <div className="mt-1.5 flex gap-2">
                            <button onClick={() => run("delayResolve", { id: x.id, status: "accepted" }, `+${x.label} accepté — le top et les suivants décalent.`)} className="flex-1 px-3 py-2 rounded-full text-xs font-black bg-emerald-600 text-white">✅ Accepter</button>
                            <button onClick={() => run("delayResolve", { id: x.id, status: "refused" })} className="flex-1 px-3 py-2 rounded-full text-xs font-black bg-white text-[#111827] border border-[var(--line)]">❌ Refuser</button>
                          </div>
                        </div>
                      ))}
                      </div>
                    );
                  })}
                </div>
  );
  const modeButtons = (
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => run("mode", { mode: "auto" })} className={`px-3 py-3 rounded-xl text-sm font-bold border flex items-center justify-center gap-1.5 ${st.mode === "auto" ? "mode-on bg-white text-[#111827] border-white" : "bg-white/10 text-white border-white/25"}`}>🔁 AUTO-ENCHAÎNEMENT</button>
                <button onClick={() => run("mode", { mode: "manuel" })} className={`px-3 py-3 rounded-xl text-sm font-bold border flex items-center justify-center gap-1.5 ${st.mode === "manuel" ? "bg-amber-400 border-amber-400 text-black" : "bg-white/10 text-white border-white/25"}`}>✋ CHEF PREND LA MAIN</button>
              </div>
  );
  const mainButton = (
              <button onClick={() => (goReady ? goNow() : twice(`main${nextTop?.id}`, !!launcher, () => run("next")))} disabled={chefDisabled} className={`w-full ${launcher ? (askGo === `main${nextTop?.id}` ? "bg-amber-400 !text-black" : "bg-white/10 border border-white/25") : goReady || held || (st.mode === "manuel" && nextTop) ? "bg-emerald-600 hover:bg-emerald-700" : "bg-[var(--accent)] hover:bg-[var(--accent-dark)]"} disabled:opacity-50 disabled:cursor-not-allowed text-white px-6 py-4 rounded-2xl text-[clamp(16px,2.5vw,20px)] font-black tracking-tight shadow-md inline-flex items-center justify-center gap-2`}>{chefLabel}</button>
  );
  const toolButtons = (
              <div className="mt-3 flex gap-2">
                <button onClick={() => (st.paused && fromTop ? goFrom(fromTop) : run("pause"))} className={`flex-1 px-4 rounded-full text-sm font-bold py-2.5 bg-white/10`}>{st.paused ? "▶ Reprendre" : "⏸ Pause"}</button>
                <button onClick={() => run("stop")} className="flex-1 px-4 bg-white/10 rounded-full text-sm font-bold py-2.5">⏹ Stop</button>
                <button onClick={() => { if (!askReset) { setAskReset(true); return; } setAskReset(false); run("reset", {}, "Show remis au tout début."); }} title="Revenir au tout début du show" className={`flex-1 px-4 rounded-full text-sm font-bold py-2.5 ${askReset ? "bg-amber-400 text-black" : "bg-white/10"}`}>{askReset ? "Sûr ?" : "↺ Reset"}</button>
              </div>
  );
  // SHOW RÉEL : départ automatique à l'heure du premier top. Armé, GO SHOW demande confirmation (il partirait tout de suite)
  const goNow = () => twice("goshow", !!st.reel, go);
  const jour = st.reel ? new Date(st.reel.at).toLocaleDateString("fr-FR", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }) : "";
  const reelJour = st.reel && jour !== new Date(now).toLocaleDateString("fr-FR", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }) ? `${jour} ` : "";
  const reelButton = goReady && nextTop && <button data-reelbtn onClick={() => (st.reel ? run("reel", { on: false }, "Départ automatique annulé.") : run("reel", { on: true }))} title="Le show démarre tout seul à l'heure prévue du premier top" className={`mt-3 w-full px-4 py-3 rounded-2xl text-base font-black leading-tight border-2 ${st.reel ? "bg-white text-[#111827] border-white" : "bg-red-600 hover:bg-red-700 text-white border-red-600"}`}>{st.reel ? "✖ Annuler le départ auto" : "🔴 SHOW RÉEL"}<span className="block text-xs font-bold mt-0.5">{st.reel ? "le show ne partira plus tout seul" : `part tout seul à ${realHM(nextTop)}`}</span></button>;
  const reelBanner = st.reel ? <div data-reel className="shrink-0 bg-red-600 text-white text-center text-base font-black py-2 px-3">🔴 SHOW RÉEL — départ automatique {reelJour}à <span className="mono">{fmtHM(st.reel.at, tz)}</span>, dans <span className="mono">{fmtHMSS(Math.max(0, Math.ceil((st.reel.at - ne) / 1000)))}</span></div>
    : st.reelMiss && !st.started ? <div data-reel className="shrink-0 bg-amber-400 text-black text-center text-sm font-black py-2 px-3">⚠️ SHOW RÉEL pas parti : l'heure du premier top est passée. Utilise GO SHOW. <button onClick={() => run("reel", { on: false })} className="ml-3 px-3 py-1 rounded-full bg-white text-[#111827]">OK</button></div> : null;
  const goBanner = st.go && <div className="bg-emerald-600 text-white text-center text-base font-black py-2 px-3">▶ GO SHOW dans <span className="mono">{goSec}</span> s — {st.go.title}{st.paused ? " · en pause" : ""} <button onClick={() => run(test ? "reset" : "stop")} className="ml-3 px-3 py-1 rounded-full bg-white text-[#111827] text-sm">Annuler</button></div>;
  const givenBanner = given && given.by !== "chef" && !st.paused && <div data-given className="shrink-0 bg-emerald-600 text-white text-center text-base font-black py-2 px-3">{given.by === "fin" ? "⚡ FIN OK, ON ENCHAÎNE" : given.auto ? `🎯 ${given.by.toUpperCase()} EST PRÊT, ÇA PART TOUT SEUL` : `🎯 ${given.by.toUpperCase()} A DONNÉ LE GO`} — <span className="mono">T-{Math.max(0, nextDiff)}</span> · {givenTop!.title}</div>;
  const pauseBanner = st.paused && !testWaiting && <div className="shrink-0 bg-amber-400 text-black text-center text-sm font-black py-1.5 px-3">⏸ PAUSE depuis <span data-pause className="mono">{fmtHMSS(pauseSec(st, now))}</span> — les tops à venir se décalent d'autant</div>;
  const freeCard = freeWaiting.length > 0 && (
            <div className="bg-white rounded-2xl border border-emerald-300 shadow-sm p-4 sm:p-5">
              <h2 className="font-extrabold">📣 Tops sans temps ({freeWaiting.length})</h2>
              <p className="text-xs text-[var(--muted)] mt-0.5">Tu les donnes quand tu veux. Le reste du show ne bouge pas.</p>
              <div className="mt-3 grid gap-2">
                {freeWaiting.map((t) => {
                  const ready = t.operators.filter((op) => st.standby[t.id]?.[op]);
                  return (
                    <div key={t.id} className="flex flex-wrap items-center gap-3 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2.5">
                      <div className="flex-1 min-w-[180px]">
                        <p className="font-bold text-sm [overflow-wrap:anywhere]">{t.noHour ? "" : `Vers ${realHM(t)} · `}{t.title}</p>
                        <p className="text-xs text-[var(--muted)] [overflow-wrap:anywhere]">{t.operators.join(", ")} · standby {ready.length}/{t.operators.length}</p>
                      </div>
                      <button onClick={() => giveTop(t)} className="px-4 py-3 rounded-full text-sm font-black bg-emerald-600 hover:bg-emerald-700 text-white whitespace-nowrap">📣 DONNER LE TOP</button>
                    </div>
                  );
                })}
              </div>
            </div>
          );

  /* ================= TÉLÉPHONE / IPAD : télécommande ================= */
  if (compact) return (
    <div className="h-[100dvh] flex flex-col overflow-hidden">
      {/* FIXE EN HAUT : décompte du prochain top */}
      <header className="shrink-0 bg-white border-b border-[var(--line)] px-3 pb-2" style={{ paddingTop: "calc(.5rem + var(--safe-area-inset-top))" }}>
        <div className="flex items-center justify-between gap-2 text-xs font-bold">
          <span className="mono text-base">{fmtClock(now, tz)}</span>
          <span className={quality === "ok" ? "text-emerald-600" : quality === "warn" ? "text-amber-600" : "text-red-600"}>{qUi.dot} {quality === "bad" ? "Serveur injoignable" : qUi.label}{st.paused ? " · ⏸ Pause" : ""}</span>
          <span className="flex gap-1.5"><AlertsButton mini /><FullscreenButton /></span>
        </div>
        <div data-next className="mt-2 flex items-stretch gap-1.5">
        <div className={`flex-1 basis-0 min-w-0 rounded-xl ${soon.length ? "px-2" : "px-4"} py-2.5 border text-center ${blinkId ? "blink-top" : ""} ${!nextTop || ((nextDiff > 60 || !st.started) && !test) ? "bg-[#111827] text-white border-[#111827]" : ""}`} style={nextTop && ((nextDiff <= 60 && st.started) || test) ? cellStyle(Math.max(0, nextDiff), test) : undefined}>
          <p className="text-[11px] font-black tracking-widest uppercase leading-none opacity-80">Prochain top</p>
          <p className="mono font-black tabular-nums leading-none mt-1.5" style={{ fontSize: soon.length ? soonSize : "clamp(40px,12vw,84px)" }}>{held ? "T-10" : !nextTop ? "Terminé" : !st.started && nextDiff <= 0 ? "GO ?" : fmtCountdown(nextDiff)}</p>
          {nextTop && <p className={`${soon.length ? "text-xs line-clamp-2" : "text-sm sm:text-lg"} font-bold leading-tight mt-1.5 [overflow-wrap:anywhere]`}>{liveHM(nextTop)} · {nextTop.mark ? "📌 " : ""}{nextTop.title}</p>}
          {deadNow && <p className="text-xs font-black mt-1 opacity-80">⏸ Temps mort depuis <span className="mono">{fmtHMSS(Math.max(0, Math.floor((ne - cur!.deadAt!) / 1000)))}</span></p>}
        </div>
        {soonCards(2, true)}
        </div>
      </header>
      {goBanner}
      {reelBanner}
      {givenBanner}
      {pauseBanner}
      {held && !st.go && <p className="shrink-0 bg-amber-400 text-black text-center text-sm font-black py-1.5 px-3">{st.hold?.by || st.hold?.reason === "fin" ? `${holdText}${holdFin}${waitingPostes.length ? ` · standby manquant : ${waitingPostes.join(", ")}` : ""}` : st.hold?.reason === "manuel" ? `✋ À toi de lancer${waitingPostes.length ? ` · standby manquant : ${waitingPostes.join(", ")}` : ""}` : waitingPostes.length ? `⏸ Standby manquant : ${waitingPostes.join(", ")}` : "⏸ Tous les postes sont prêts"}</p>}
      {msg?.kind === "err" && <p className="shrink-0 bg-red-50 text-red-700 text-center text-sm font-bold py-1.5 px-3">{msg.text}</p>}
      {/* ÇA DÉFILE : timeline + boutons */}
      <main data-scroll className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3">
        <div className="remote mx-auto w-full max-w-[820px] space-y-3">
          {/* Demandes de temps : seulement quand il y en a une */}
          {pendingDelays.map((x) => (
            <div key={x.id} className="rounded-2xl poste-time p-3">
              <p className="text-sm font-black [overflow-wrap:anywhere]">⏱ {x.poste} demande +{x.label} · {x.title}</p>
              <div className="mt-2 flex gap-2">
                <button onClick={() => run("delayResolve", { id: x.id, status: "accepted" })} className="flex-1 py-3 rounded-full text-sm font-black bg-emerald-600 text-white">✅ Accepter</button>
                <button onClick={() => run("delayResolve", { id: x.id, status: "refused" })} className="flex-1 py-3 rounded-full text-sm font-black bg-white text-[#111827] border border-[var(--line)]">❌ Refuser</button>
              </div>
            </div>
          ))}
          <div className="rounded-2xl bg-white border border-[var(--line)] p-3">
            <p className="text-sm font-extrabold">Timeline <span className="font-normal text-xs text-[var(--muted)]">touche un top pour voir le détail</span></p>
            <div ref={mobTl} data-mobtl className="mt-2 flex rounded-xl overflow-x-auto overflow-y-hidden border border-[var(--line)]">
              {segs.map((sg, i) => { const t = sg.t; return (
                <div key={t.id + (sg.dead ? "-vide" : "")} className="shrink-0 basis-[112px] min-w-0" style={{ flexGrow: sg.to - sg.from }}>
                {flags(i, "haut", (m) => setInfoId(m.id))}
                {sg.dead ? (
                  <div data-dead title={`Temps mort · ${fmtDur(sg.to - sg.from)}`} className={`dead-time relative w-full h-24 overflow-hidden flex flex-col items-center justify-center text-center px-1 text-[11px] font-bold leading-tight text-[var(--muted)] ${sg.to <= showPos ? "opacity-40" : ""}`}>
                    <span>Temps mort</span><span className="mono">{fmtDur(sg.to - sg.from)}</span>
                    {i === headIdx && st.started && playhead}
                  </div>
                ) : (
                <button onClick={() => setInfoId(t.id)} className={`relative w-full h-24 overflow-hidden flex flex-col items-center justify-center text-white px-1.5 ${nextTop?.id === t.id ? "ring-2 ring-inset ring-white" : ""} ${!isPendingTop(t, st) && segs[headIdx]?.t.id !== t.id ? "opacity-40" : ""}`} style={{ background: t.color, color: inkOn(t.color), boxShadow: "inset 0 0 0 1px rgba(255,255,255,.14)" }}>
                  <span className="mono text-sm font-bold">{liveHM(t)}</span>
                  <span className="w-full text-center text-xs font-bold leading-tight mt-0.5 line-clamp-3 break-words">{t.title}</span>
                  {i === headIdx && st.started && playhead}
                </button>)}
                {flags(i, "bas", (m) => setInfoId(m.id))}
                </div>
              ); })}
            </div>
          </div>
          {freeCard}
          <div className="rounded-2xl bg-[#111827] text-white p-3">{modeButtons}{reelButton}{toolButtons}
            <button data-sync onClick={() => run("sync")} className={`mt-3 w-full py-3 rounded-full text-sm font-bold ${st.lastSync && now - st.lastSync.at < 8000 ? "bg-emerald-600 text-white" : "bg-white/10"}`}>{st.lastSync && now - st.lastSync.at < 8000 ? "✅ Synchro envoyée à tous" : "🔄 Synchroniser"}</button>
          </div>
        </div>
      </main>
      {/* FIXE EN BAS : GO SHOW / GO TOP */}
      <footer className="shrink-0 bg-white border-t border-[var(--line)] px-3 pt-3" style={{ paddingBottom: "calc(.75rem + env(safe-area-inset-bottom,0px))" }}>
        <div className="mx-auto w-full max-w-[820px] big-go">{mainButton}</div>
      </footer>
      {infoTop && <TopInfo t={infoTop} st={st} isNext={nextTop?.id === infoTop.id} remaining={held && nextTop?.id === infoTop.id ? "T-10" : fmtCountdown(d(infoTop))} plan={realHM(infoTop)} live={liveHM(infoTop)} close={() => setInfoId(null)} />}
    </div>
  );

  return (
    <div className="min-h-screen overflow-x-clip transition-colors" style={test ? { background: Object.keys(st.fired).length % 2 ? "#ffe0a3" : "#fff4d6" } : undefined}>
      {test && flash > 0 && <div key={flash} aria-hidden="true" className="test-flash fixed inset-0 pointer-events-none z-[60]" />}
      {/* ================= BANDEAU FIXE HAUT — CHEF UNIQUEMENT ================= */}
      <div ref={hdrRef} style={{ top: "var(--safe-area-inset-top)" }} className="sticky z-40 border-b border-[var(--line)] bg-white/95 backdrop-blur">
        <header>
          <div className="mx-auto w-full px-3 sm:px-5 py-3 flex flex-wrap items-center gap-2 sm:gap-3">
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
              <button onClick={() => { setShowMenu((v) => !v); }} className="px-4 py-2 rounded-full text-sm font-bold bg-[var(--surface-2)] border border-[var(--line)]">📁 Shows</button>
              {showMenu && <ShowsMenu st={st} run={run} close={() => setShowMenu(false)} />}
            </div>
            <button onClick={() => { setEditOpen(true); setShowMenu(false); }} className="px-4 py-2 rounded-full text-sm font-bold bg-white border border-[var(--line)] hover:bg-[var(--surface-2)]">✏️ EDIT</button>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-bold bg-white border border-[var(--line)]">
              <span>🕐 UTC</span>
              <select aria-label="Fuseau horaire" value={st.zone} onChange={(e) => run("zone", { zone: e.target.value })} className="bg-transparent font-bold outline-none">
                {zones.map((z) => <option key={z.id} value={z.id}>{z.label}</option>)}
              </select>
            </label>
            <button onClick={() => { setShowMenu(false); run("sync"); }} title="Remet tout de suite tous les téléphones et la page Chef à l'heure du serveur" className={`px-4 py-2 rounded-full text-sm font-bold border whitespace-nowrap ${syncBanner ? "bg-emerald-600 border-emerald-600 text-white" : "bg-white border-[var(--line)] hover:bg-[var(--surface-2)]"}`}>{syncBanner ? "✅ Synchronisé" : "🔄 Synchronisation Serveur"}</button>
              {goReady && <button onClick={goNow} title="Décompte T-10 sur tous les postes, puis le premier top part" className="go-show px-5 py-2.5 rounded-full text-base font-black bg-emerald-600 hover:bg-emerald-700 text-white whitespace-nowrap">{askGo === "goshow" ? "Sûr ?" : "▶ GO SHOW"}</button>}
            </div>
            <div className="ml-auto flex flex-wrap justify-end items-center gap-2 sm:gap-4">
              <AlertsButton />
              <button onClick={toggleFullscreen} className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-full bg-[var(--surface-2)] border border-[var(--line)] hover:bg-white"><Maximize size={14} /> {fullscreen ? "Quitter plein écran" : "Plein écran"}</button>
              {/* Prochain top : toujours visible, à côté de l'heure */}
              <div data-prochains className="flex flex-wrap justify-end items-stretch gap-2 min-w-0">
              <div className={`rounded-xl px-4 py-2 border ${soon.length && drag === null ? "w-[240px] shrink-0" : "min-w-[190px] max-w-[min(420px,60vw)]"} ${blinkId ? "blink-top" : ""} ${!nextTop || ((nextDiff > 60 || !st.started) && !test) ? "bg-[#111827] text-white border-[#111827]" : ""}`} style={nextTop && ((nextDiff <= 60 && st.started) || test) ? cellStyle(Math.max(0, nextDiff), test) : undefined}>
                <p className="text-[11px] font-black tracking-widest uppercase leading-none opacity-80">{drag !== null ? "Aperçu · prochain top" : "Prochain top"}</p>
                <p className="mono font-black tabular-nums leading-none mt-1.5 text-[clamp(26px,3.4vw,42px)]">{drag !== null ? (dragNext ? fmtCountdown(Math.ceil(dragNext.offset - drag)) : "Terminé") : held ? "T-10" : !nextTop ? "Terminé" : !st.started && nextDiff <= 0 ? "GO ?" : fmtCountdown(nextDiff)}</p>
                {(drag !== null ? dragNext : nextTop) && <p className="text-xs font-bold leading-tight mt-1.5 truncate">{drag !== null ? `${realHM(dragNext!)} · ${dragNext!.title}` : `${liveHM(nextTop!)} · ${nextTop!.mark ? "📌 " : ""}${nextTop!.title}`}</p>}
              </div>
              {drag === null && soonCards(4, false)}
              </div>
              <div className="text-right">
                <div className="mono text-[clamp(20px,3vw,32px)] leading-none font-bold tabular-nums">{fmtClock(now, tz)}</div>
                <div className={`text-[11px] font-semibold flex items-center justify-end gap-1 mt-1 ${quality === "ok" ? "text-emerald-600" : quality === "warn" ? "text-amber-600" : "text-red-600"}`}><span aria-hidden="true">{qUi.dot}</span> Heure locale · {quality === "bad" ? "Serveur injoignable" : quality === "warn" ? "Décalage" : "Serveur OK"} {st.paused && <span className="text-amber-600">· Pause</span>}</div>
              </div>
            </div>
          </div>
          {launchedTop && st.fired[launchedTop.id] && <div className="bg-[var(--accent)] text-white text-center text-sm font-bold py-1.5 px-3">● TOP LANCÉ — {launchedTop.title} · {fmtHM(st.launched!.at, tz)} · {test ? "TEST" : st.given?.topId === launchedTop.id && st.given.by !== "chef" ? (st.given.by === "fin" ? "ENCHAÎNÉ" : `GO ${st.given.by}`) : st.mode === "auto" && !launchedTop.free ? "AUTO" : "CHEF"}</div>}
          {test && <div className="bg-[#ffb020] text-black text-center text-sm font-bold py-1.5 px-3">{testWaiting ? "🧪 SHOW TEST — clique sur GO SHOW, ou choisis un top sur la timeline" : <>🧪 SHOW TEST — heure du show : <span className="mono">{testClock}</span></>}</div>}
          {goBanner}
          {reelBanner}
          {givenBanner}
          {pauseBanner}
          {st.seek && now - st.seek.at < 12000 && <div className="bg-[#111827] text-white text-center text-sm font-black py-1.5 px-3">⏩ Show placé à {posClock(st.seek.pos)} <button onClick={() => run("undoSeek", {}, "Le show est revenu où il était.")} className="ml-3 px-3 py-1 rounded-full bg-white text-[#111827] text-sm">Annuler</button></div>}
          {held && nextTop && <div className="bg-amber-400 text-black text-center text-sm font-black py-1.5 px-3">{holdText}{holdFin} — {nextTop.title}{holdFin ? "" : waitingPostes.length ? ` · standby manquant : ${waitingPostes.join(", ")}` : " · tous les postes sont prêts"}</div>}
          {syncBanner && <div className="bg-emerald-600 text-white text-center text-sm font-bold py-1.5 px-3">✅ Synchro envoyée — tout le monde synchronisé à {fmtClock(st.lastSync!.at, tz)}</div>}
          {msg && <div className={`text-center text-sm font-bold py-1.5 px-3 ${msg.kind === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{msg.text}</div>}
        </header>
        {/* BANDEAU AVANT LE SHOW — pleine largeur, ne défile pas */}
        <div className="w-full bg-[#111827] text-white border-t border-white/10" aria-label="Avant le show">
          <div className="mx-auto w-full px-3 sm:px-5 py-2 flex flex-wrap items-center gap-x-5 gap-y-2">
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
              {deadNow && <span data-deadnow className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-amber-100 text-amber-800 text-xs font-black shrink-0">⏸ Temps mort depuis <span className="mono">{fmtHMSS(Math.max(0, Math.floor((ne - cur!.deadAt!) / 1000)))}</span></span>}
              <span className="text-xs text-white/70 [overflow-wrap:anywhere]">Coulisses · micros coupés sauf régie</span>
            </div>
          </div>
        </div>
      </div>

      <main className="mx-auto w-full px-3 sm:px-5 py-4 sm:py-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px] items-start">
        {/* ================= GAUCHE — PUPITRE DE CONTRÔLE ================= */}
        <section className="min-w-0 space-y-4" style={{ paddingBottom: 144 + (rows("haut") + rows("bas")) * ROW }}>
          {freeCard}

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

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 empty:hidden">
            {pre.map((p) => {
              const diff = d(p); const active = selectedId === p.id; const isNext = nextTop?.id === p.id;
              return (
                <div key={p.id} onClick={() => setSelectedId(p.id)} className={`text-left bg-white rounded-xl border p-3.5 shadow-sm cursor-pointer hover:border-[var(--accent)] ${blinkId === p.id ? "blink-red" : ""} ${active || isNext ? "border-[var(--accent)] ring-2 ring-red-100" : "border-[var(--line)]"}`}>
                  <div className="flex justify-between items-center gap-2"><span className="mono font-bold text-lg">{p.noHour ? "—" : realHM(p)}</span><span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${isNext ? "bg-[var(--accent)] text-white" : "bg-[var(--surface-2)]"}`}>{st.fired[p.id] ? "LANCÉ" : p.free ? "SANS TEMPS" : st.skipped[p.id] ? "PASSÉ" : isNext ? "PROCHAIN" : "À VENIR"}</span></div>
                  <p className="font-bold mt-2 leading-tight [overflow-wrap:anywhere]">{p.title}</p>
                  <p className="text-xs text-[var(--muted)] mt-1">{p.owner} · {p.note}</p>
                  <div className="mt-2">{delayBadge(p.id)}</div>
                  <div className="mt-2">{finSelect(p)}</div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <p className="mono text-sm font-semibold inline-block px-2 py-1 rounded border" style={cellStyle(p.free ? 9999 : diff, test && !p.free)}>{p.free ? "au signal" : isPendingTop(p, st) ? `dans ${isHeld(p, st) ? "T-10" : fmtCountdown(diff)}` : "—"}</p>
                    {p.free && isFreeWaiting(p, st) && <button onClick={(e) => { e.stopPropagation(); giveTop(p); }} className="text-[11px] font-black px-2.5 py-1.5 rounded-full bg-emerald-600 text-white whitespace-nowrap">📣 Donner le top</button>}
                    {!p.free && isPendingTop(p, st) && <button onClick={(e) => { e.stopPropagation(); run("launch", { topId: p.id }); }} className="text-[11px] font-black px-2.5 py-1.5 rounded-full bg-[#111827] text-white whitespace-nowrap">▶ Lancer ce top</button>}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="bg-white rounded-2xl border border-[var(--line)] shadow-sm overflow-clip">
            <div className="p-4 sm:p-5 pb-3 flex flex-wrap justify-between gap-2 items-center">
              <div><h2 className="text-lg sm:text-xl font-extrabold">Programme du show</h2><p className="text-xs text-[var(--muted)] mt-0.5">La colonne de gauche montre où on en est.</p></div>
              <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-[var(--surface-2)] border border-[var(--line)]">{timed.length} tops{marks.length ? ` + ${marks.length} note${marks.length > 1 ? "s" : ""}` : ""}{prog.some((t) => t.free) ? ` + ${prog.filter((t) => t.free).length} sans temps` : ""} · {Math.round(totalDur / 60)} min</span>
            </div>
            {/* Légende fixe, sous le bandeau, pendant que la liste défile */}
            <div data-legende className="sticky z-20 px-4 sm:px-5 py-2.5 flex items-center gap-3 text-xs font-bold text-[var(--ink)] bg-[var(--surface-2)] border-y border-[var(--line)]" style={{ top: hdr }}><span className="w-[104px] shrink-0">Où on en est</span><span className="flex gap-2 shrink-0 text-center"><span className="w-[84px]">Prévu</span><span className="w-[84px]">Réel</span><span className="w-[84px]">Décompte</span></span><span className="pl-[22px]">Top</span></div>
            <div className="divide-y divide-[var(--line)]">
              {prog.map((p) => {
                // Temps mort affiché à l'heure où il commence, avant la première ligne qui tombe dedans ou après
                const shown = prog.filter((x) => !x.free), at = shown.indexOf(p);
                const hole = p.free ? undefined : segs.find((x) => x.dead && x.from <= p.offset && p.offset <= x.to && (at <= 0 || shown[at - 1].offset < x.from));
                const diff = d(p); const active = selectedId === p.id; const isNext = nextTop?.id === p.id; const pend = isPendingTop(p, st);
                const isNow = nowId === p.id, inHole = !!hole && deadNow && hole.t.id === cur!.topId;
                return (
                  <React.Fragment key={p.id}>
                  {hole && <div data-hole data-now={inHole || undefined} className={`dead-time px-4 sm:px-5 py-2 flex items-center gap-3 text-xs font-bold ${inHole ? "border-l-4 border-l-amber-400 bg-amber-50 text-amber-800 py-3" : "text-[var(--muted)]"}`}><span className="w-[104px] shrink-0">{inHole ? <>▶ ON EST LÀ<span className="block mono text-sm">{fmtHMSS(Math.max(0, Math.floor((ne - cur!.deadAt!) / 1000)))}</span></> : hole.to <= showPos ? "✅ passé" : ""}</span><span className="mono">{planHM(hole.from)} → {planHM(hole.to)}</span> Temps mort · {fmtDur(hole.to - hole.from)}</div>}
                  <div data-row={p.id} data-now={isNow || undefined} onClick={() => setSelectedId(p.id)} className={`px-4 sm:px-5 py-3.5 flex flex-wrap items-center gap-3 cursor-pointer ${isNow ? "bg-emerald-50 border-l-4 border-l-emerald-500" : active || isNext ? "bg-red-50/80 border-l-4 border-l-[var(--accent)]" : ""} ${!pend && !isNow ? "opacity-50" : ""} ${blinkId === p.id ? "blink-red" : ""}`}>
                    {/* Où on en est */}
                    <span data-etat className="w-[104px] shrink-0 text-xs font-black leading-tight">
                      {isNow ? <span className="text-emerald-700">▶ EN COURS<span className="block mono text-sm">{fmtHMSS(Math.max(0, Math.floor((ne - cur!.at) / 1000)))}</span>{finAt(p.id)}</span>
                        : st.fired[p.id] ? <span className="text-emerald-700">✅ FAIT<span className="block mono font-bold text-[var(--muted)]">{fmtClock(st.fired[p.id], tz)}</span>{finAt(p.id)}</span>
                        : st.skipped[p.id] ? <span className="text-[var(--muted)]">⏭ SAUTÉ</span>
                        : isNext ? <span className="inline-block px-2 py-1 rounded-full bg-[var(--accent)] text-white">PROCHAIN</span>
                        : p.free ? <span className="text-[var(--muted)]">au signal</span>
                        : <span className="font-bold text-[var(--muted)]">à venir</span>}
                    </span>
                    {/* Les temps : prévu, réel, décompte */}
                    <div data-temps className="shrink-0 flex items-center gap-2">
                      <span className="mono text-sm w-[84px] text-center py-1 rounded bg-[var(--surface-2)] border border-[var(--line)]">{p.noHour ? "—" : realHM(p)}</span>
                      <span className="mono text-sm font-bold w-[84px] text-center py-1 rounded border" style={pend && !p.free ? cellStyle(diff, test) : { borderColor: "var(--line)", color: "var(--muted)" }}>{st.fired[p.id] ? fmtHM(st.fired[p.id], tz) : pend && !p.free ? liveLabel(p) : "—"}</span>
                      <span className={`mono text-sm font-bold w-[84px] text-center ${pend && diff <= 10 && diff >= 0 ? "text-[var(--accent)]" : ""}`}>{!pend || p.free ? "—" : isHeld(p, st) ? "T-10" : fmtCountdown(diff)}</span>
                    </div>
                    <span className="w-2.5 h-10 rounded-full shrink-0 border border-white/25" style={{ background: p.color }} />
                    <div className="min-w-[150px] flex-1">
                      <p className="font-bold leading-tight [overflow-wrap:anywhere]">{p.title} {p.custom && <span className="text-[11px] bg-violet-100 text-violet-700 px-1.5 py-0.5 rounded-full ml-1">ajouté</span>}{p.mark && <span className="text-[11px] bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-full ml-1">📌 note</span>}{p.free && <span className="text-[11px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded-full ml-1">sans temps</span>}</p>
                      <p className="text-xs text-[var(--muted)]">{p.owner}{p.note ? ` · ${p.note}` : ""} · {p.operators.join(", ") || "aucun poste"}{p.free || p.mark ? "" : ` · ${fmtDur(p.duration)}`}</p>
                      {(p.goBy || p.goFin) && pend && st.mode !== "manuel" && <p data-pret className={`text-xs font-bold mt-0.5 ${p.ready ? "text-emerald-700" : "text-[var(--muted)]"}`}>{p.ready ? `✅ ${p.goBy || p.goFin} prêt : part tout seul` : `S'arrête à T-10 pour le GO de ${p.goBy || p.goFin}, sauf avec ${p.prevFins?.length ? `le FIN OK (ou standby) de ${[...new Set(p.prevFins.map((x) => x.by))].join(" et ")}${p.goBy && !p.prevFins.some((x) => x.by === p.goBy) ? ` et le standby de ${p.goBy}` : ""}` : "son standby"}`}</p>}
                      <div className="mt-1">{delayBadge(p.id)}</div>
                    </div>
                    {p.free && pend && <button onClick={(e) => { e.stopPropagation(); giveTop(p); }} className="text-xs font-black px-3 py-2 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white whitespace-nowrap">📣 Donner le top</button>}
                    {(pend || isNow || finAt(p.id)) && <div className="flex flex-col gap-1.5">{!p.free && pend && <select data-goby aria-label={`Qui donne le GO : ${p.title}`} title="Qui donne le GO de ce top" value={p.chain ? "fin" : p.goBy || ""} onClick={(e) => e.stopPropagation()} onChange={(e) => run("setGoBy", { topId: p.id, poste: e.target.value }, e.target.value === "fin" ? `« ${p.title} » partira dès le FIN OK du top d'avant.` : e.target.value ? `${e.target.value} donnera le GO de « ${p.title} ».` : `« ${p.title} » : GO en AUTO ou par le Chef.`)} className={`text-xs font-black px-2.5 py-2 rounded-full border w-[168px] ${p.chain ? "bg-violet-600 text-white border-violet-600" : p.goBy ? "bg-cyan-600 text-white border-cyan-600" : "bg-white border-[var(--line)] text-[var(--muted)]"}`}><option value="">GO : Auto / Chef</option>{!p.mark && <option value="fin">⚡ GO : après FIN OK</option>}{POSTES.map((op) => <option key={op} value={op}>🎯 GO : {op}</option>)}</select>}
                      {finSelect(p)}
                    </div>}
                    {!p.free && (pend || test) && <button onClick={(e) => { e.stopPropagation(); twice(p.id, !!p.goBy, () => run("launch", { topId: p.id })); }} className={`text-xs font-black px-3 py-2 rounded-full whitespace-nowrap ${askGo === p.id ? "bg-amber-400 text-black" : "bg-[#111827] text-white"}`}>{askGo === p.id ? `Sûr ? Sans ${p.goBy}` : "▶ Lancer ce top"}</button>}
                    {p.custom && <button onClick={(e) => { e.stopPropagation(); run("deleteTop", { id: p.id }, "Top supprimé."); }} aria-label={`Supprimer ${p.title}`} className="p-2 rounded-full border border-[var(--line)] hover:bg-red-50"><Trash2 size={15} /></button>}
                  </div>
                  </React.Fragment>
                );
              })}
            </div>
          </div>

          {/* TIMELINE — fixée en bas de l'écran quoi qu'il arrive, la liste des tops défile derrière */}
          <div data-timeline className="fixed bottom-2 left-3 right-3 sm:left-5 sm:right-5 lg:right-[416px] z-30 bg-white rounded-2xl border border-[var(--line)] shadow-[0_-6px_24px_rgba(17,24,39,.18)] p-3 sm:p-4">
            {drag !== null && <div className="absolute left-1/2 -translate-x-1/2 -top-12 px-5 py-2 rounded-full bg-[#111827] text-white font-black whitespace-nowrap shadow-lg">Heure du show : <span className="mono text-lg">{posClock(drag)}</span></div>}
            <div className="flex justify-between items-center gap-2"><h2 className="font-extrabold">Timeline <span className="font-normal text-xs text-[var(--muted)]">glisse la barre pour avancer ou reculer · clique un top pour reprendre de là · double-clique pour le modifier</span></h2><button onClick={() => setNoteEdit({ time: planHM(Number.isFinite(showPos) ? showPos : timed[0]?.offset ?? 0), title: "", operators: [], color: NOTE_COLOR })} className="ml-auto mr-2 px-3 py-1.5 rounded-full text-xs font-black bg-amber-400 text-black whitespace-nowrap">📌 + Note</button><span className="text-xs text-[var(--muted)]">{timed[0] ? liveHM(timed[0]) : displayStart} → {timed[timed.length - 1] ? liveHM(timed[timed.length - 1]) : displayStart}{st.settings.boucans ? " · Boucans 2026" : ""}</span></div>
            <div ref={tlRef} className="mt-2 flex rounded-xl overflow-x-auto overflow-y-hidden border border-[var(--line)]">
              {segs.map((sg, i) => { const p = sg.t; return (
                <div key={p.id + (sg.dead ? "-vide" : "")} className="shrink-0 basis-[92px] min-w-0" style={{ flexGrow: sg.to - sg.from }}>
                {flags(i, "haut", openNote)}
                {sg.dead ? (
                  <div data-dead title={`Temps mort · ${fmtDur(sg.to - sg.from)}`} className={`dead-time relative w-full h-16 overflow-hidden flex flex-col items-center justify-center text-center px-1 text-[11px] font-bold leading-tight text-[var(--muted)] ${sg.to <= showPos ? "opacity-40" : ""}`}>
                    <span>Temps mort</span><span className="mono">{fmtDur(sg.to - sg.from)}</span>
                    {i === headIdx && st.started && playhead}
                  </div>
                ) : (
                <button onClick={() => pickTimeline(p)} onDoubleClick={() => { if (Date.now() - dragEnd.current < 400) return; setFromId(null); setSelectedId(null); setTopEdit(p.id); }} title={`${p.title} — double-clic pour modifier`} className={`relative w-full h-16 overflow-hidden flex items-center justify-center text-white text-[11px] sm:text-xs font-bold px-1 ${selectedId === p.id || nextTop?.id === p.id ? "ring-2 ring-inset ring-black/40" : ""} ${fromId === p.id ? "ring-4 ring-inset ring-white" : !isPendingTop(p, st) && segs[headIdx]?.t.id !== p.id ? "opacity-40" : ""}`} style={{ background: p.color, color: inkOn(p.color), boxShadow: fromId === p.id || selectedId === p.id || nextTop?.id === p.id ? undefined : "inset 0 0 0 1px rgba(255,255,255,.14)" }}>
                  <span className="[overflow-wrap:anywhere] leading-tight">{p.goBy && <span className="block text-[10px]">🎯 {p.goBy}</span>}{p.chain && "⚡ "}{p.title.split("·")[0]}</span>
                  {i === headIdx && st.started && playhead}
                </button>)}
                {flags(i, "bas", openNote)}
                </div>
              ); })}
            </div>
          </div>
        </section>

        {/* ================= DROITE — ÉTAT DES POSTES + BOUTONS ================= */}
        <aside className="space-y-4 lg:sticky" style={{ top: hdr + 16, ["--card-max" as any]: `calc(100dvh - ${Math.round(hdr) + 32}px)` }}>
          <div className={`text-white rounded-2xl shadow-sm overflow-hidden relative flex flex-col lg:max-h-[var(--card-max)] ${test ? "bg-[#3b2a00]" : "bg-[#111827]"}`}>
            {/* ÉTAT DES POSTES (pour le prochain top) */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 bg-white/5 border-b border-white/10">
              <div>
                {postesList}
              </div>
            </div>
            {/* EN BAS FIXE : mode + bouton unique */}
            <div className="shrink-0 p-4 pt-3">
              {modeButtons}
              <div className="mt-3">{mainButton}</div>
              {reelButton}
              {fromTop && !st.go && <button onClick={() => goFrom(fromTop)} className="mt-3 w-full px-4 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-base font-black leading-tight [overflow-wrap:anywhere]">▶ Reprendre à {realHM(fromTop)}<span className="block text-sm font-bold mt-0.5">{fromTop.title}</span></button>}
              {toolButtons}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-[var(--line)] p-4 text-sm">
            <p className="font-bold flex items-center gap-1.5"><Volume2 size={16} className="text-[var(--accent)]" /> Consigne régie</p>
            <p className="text-[var(--muted)] text-xs mt-1.5 leading-relaxed">Silence radio jusqu’au top départ. Un seul canal parle : la régie. Le show tourne sur le serveur : fermer cette page n’arrête rien.</p>
          </div>
        </aside>
      </main>
      {topEdit && <TopModal key={topEdit} id={topEdit} st={st} run={run} close={() => setTopEdit(null)} />}
      {noteEdit && <NoteModal init={noteEdit} run={run} close={() => setNoteEdit(null)} />}
      {editOpen && <EditModal st={st} run={run} close={() => setEditOpen(false)} />}
    </div>
  );
}

/* ----------------------- Choix de couleur (tops et notes) ----------------------- */
function ColorPick({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const v = hex6(value), free = !COLORS.some(([, c]) => c === v);
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Couleur">
      {COLORS.map(([n, c]) => <button key={c} type="button" title={n} aria-label={n} aria-pressed={c === v} onClick={() => onChange(c)} className={`w-7 h-7 rounded-full border border-white/30 grid place-items-center text-xs font-black ${c === v ? "ring-2 ring-offset-2 ring-offset-[var(--card)] ring-white" : ""}`} style={{ background: c, color: inkOn(c) }}>{c === v ? "✓" : ""}</button>)}
      <label title="Autre couleur" className={`relative h-7 px-2.5 rounded-full border border-[var(--line)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${free ? "ring-2 ring-white" : ""}`}>
        <span className="w-3.5 h-3.5 rounded-full border border-white/30" style={{ background: free ? v : "conic-gradient(red,yellow,lime,cyan,blue,magenta,red)" }} /> Autre
        <input type="color" aria-label="Autre couleur" value={v} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
      </label>
    </div>
  );
}

/* ----------------------- Note sur la timeline : ajouter / modifier / supprimer ----------------------- */
function NoteModal({ init, run, close }: { init: { id?: string; time: string; title: string; operators: string[]; color: string; goBy?: string | null; finBy?: string | null }; run: (a: string, b?: any, ok?: string) => Promise<any>; close: () => void }) {
  const born = useRef(Date.now()); // un double-clic sur la note l'ouvre : le 2e clic ne doit pas la refermer
  const [time, setTime] = useState(init.time);
  const [title, setTitle] = useState(init.title);
  const [ops, setOps] = useState<string[]>(init.operators);
  const [goBy, setGoBy] = useState(init.goBy || "");
  const [finBy, setFinBy] = useState(init.finBy || "");
  const [color, setColor] = useState(init.color);
  const [err, setErr] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await run("saveMark", { id: init.id, time, title, operators: ops, color, goBy, finBy }, init.id ? "Note modifiée." : "Note ajoutée sur la timeline.");
    if (r.ok) close(); else setErr(r.msg || "Non enregistré");
  };
  const del = async () => { const r = await run("deleteMark", { id: init.id }, "Note supprimée."); if (r.ok) close(); };
  return (
    <div onClick={() => { if (Date.now() - born.current > 500) close(); }} className="fixed inset-0 z-50 bg-black/60 grid place-items-center p-4">
      <form onSubmit={save} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Note" className="w-full max-w-[460px] rounded-2xl bg-white border border-[var(--line)] shadow-xl p-5">
        <h2 className="text-lg font-extrabold">📌 {init.id ? "Modifier la note" : "Nouvelle note"}</h2>
        <p className="text-xs text-[var(--muted)] mt-1">Un top comme les autres (décompte, GO), affiché en étiquette sur la timeline, sans bloc. Sans poste coché, il reste juste pour toi.</p>
        <div className="mt-4 flex gap-2">
          <label className="w-[160px] shrink-0"><span className="text-xs text-[var(--muted)]">Heure prévue</span><input type="time" step={1} required value={time} onChange={(e) => setTime(e.target.value)} className="w-full mt-1 px-3 py-2.5 rounded-lg border border-[var(--line)] bg-white" /></label>
          <label className="flex-1 min-w-0"><span className="text-xs text-[var(--muted)]">Texte</span><input autoFocus required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. Fin du concert" className="w-full mt-1 px-3 py-2.5 rounded-lg border border-[var(--line)] bg-white" /></label>
        </div>
        <p className="mt-3 text-xs text-[var(--muted)]">Postes qui reçoivent le GO</p>
        <div className="mt-1 flex flex-wrap gap-1.5">{POSTES.map((op) => { const on = ops.includes(op); return <button key={op} type="button" onClick={() => { setOps(on ? ops.filter((x) => x !== op) : [...ops, op]); if (on && goBy === op) setGoBy(""); }} className={`px-3 py-1.5 rounded-full text-sm font-bold border ${on ? "mode-on bg-[#111827] text-white border-[#111827]" : "bg-white border-[var(--line)]"}`}>{op}</button>; })}</div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <label><span className="text-xs text-[var(--muted)]">🎯 Qui donne le GO</span><select data-notego value={goBy} onChange={(e) => { const op = e.target.value; setGoBy(op); if (op && !ops.includes(op)) setOps([...ops, op]); }} className="w-full mt-1 px-2 py-2.5 rounded-lg border border-[var(--line)] bg-white text-sm font-bold"><option value="">Auto / Chef</option>{POSTES.map((op) => <option key={op} value={op}>{op}</option>)}</select></label>
          <label><span className="text-xs text-[var(--muted)]">🏁 Qui donne le FIN OK</span><select data-notefin value={finBy} onChange={(e) => setFinBy(e.target.value)} className="w-full mt-1 px-2 py-2.5 rounded-lg border border-[var(--line)] bg-white text-sm font-bold"><option value="">Auto / Chef</option>{POSTES.map((op) => <option key={op} value={op}>{op}</option>)}</select></label>
        </div>
        <p className="mt-3 mb-1.5 text-xs text-[var(--muted)]">Couleur</p>
        <ColorPick value={color} onChange={setColor} />
        {err && <p className="mt-2 text-sm font-bold text-red-600">{err}</p>}
        <div className="mt-4 flex flex-wrap gap-2 justify-end">
          {init.id && <button type="button" onClick={del} className="mr-auto px-4 py-2.5 rounded-full text-sm font-bold border border-[var(--line)] bg-white">Supprimer</button>}
          <button type="button" onClick={close} className="px-4 py-2.5 rounded-full text-sm font-bold border border-[var(--line)] bg-white">Annuler</button>
          <button className="px-4 py-2.5 rounded-full text-sm font-black bg-amber-400 text-black">Enregistrer</button>
        </div>
      </form>
    </div>
  );
}

/* ----------------------- Télécommande : fenêtre de détail d'un top ----------------------- */
function TopInfo({ t, st, isNext, remaining, plan, live, close }: { t: Top; st: ShowState; isNext: boolean; remaining: string; plan: string; live: string; close: () => void }) {
  const fired = st.fired[t.id], skipped = st.skipped[t.id];
  const dur = fmtDur(t.duration);
  const line = (k: string, v: React.ReactNode) => <div className="flex gap-3 py-2.5 border-b border-[var(--line)]"><dt className="w-28 shrink-0 text-sm text-[var(--muted)]">{k}</dt><dd className="flex-1 min-w-0 text-base font-bold [overflow-wrap:anywhere]">{v}</dd></div>;
  return (
    <div onClick={close} className="fixed inset-0 z-50 bg-black/70 grid place-items-center p-3">
      <div role="dialog" aria-label={t.title} onClick={(e) => e.stopPropagation()} className="w-full max-w-[520px] max-h-[88dvh] overflow-y-auto rounded-2xl bg-white border border-[var(--line)] shadow-xl">
        <div className="h-2 rounded-t-2xl" style={{ background: t.color }} />
        <div className="p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-2xl font-black leading-tight [overflow-wrap:anywhere]">{t.title}</h2>
            <span className={`shrink-0 text-xs font-black px-2.5 py-1 rounded-full ${fired ? "bg-emerald-100 text-emerald-700" : isNext ? "bg-[var(--accent)] text-white" : "bg-[var(--surface-2)] text-[var(--muted)]"}`}>{fired ? "✅ LANCÉ" : skipped ? "PASSÉ" : isNext ? "PROCHAIN" : "À VENIR"}</span>
          </div>
          <dl className="mt-3">
            {line("Heure prévue", <span className="mono">{plan}</span>)}
            {fired ? line("Lancé à", <span className="mono">{fmtClock(fired, st.tz)}</span>) : !skipped && <>
              {live !== plan && line("Heure réelle", <span className="mono">{live}</span>)}
              {line("Dans", <span className="mono text-xl">{remaining}</span>)}
            </>}
            {!t.mark && line("Durée", dur)}
            {line("FIN OK", t.finBy ? `🏁 ${t.finBy}` : "Auto / Chef")}
            {!t.free && line("GO donné par", t.chain ? "⚡ Dès la fin du top d'avant" : t.goBy ? `🎯 ${t.goBy}` : t.goFin ? `🏁 ${t.goFin}, après son FIN OK` : "Auto / Chef")}
            {line("Responsable", t.owner || "—")}
            {t.note && line("Note", t.note)}
            {line("Postes", t.operators.length === 0 ? "Aucun" : <span className="flex flex-wrap gap-1.5">{t.operators.map((op) => <span key={op} className={`text-sm px-2.5 py-1 rounded-full ${st.standby[t.id]?.[op] ? "bg-emerald-100 text-emerald-700" : "bg-[var(--surface-2)]"}`}>{st.standby[t.id]?.[op] ? "🟢 " : ""}{op}</span>)}</span>)}
          </dl>
          <button onClick={close} className="mt-4 w-full py-4 rounded-2xl text-lg font-black mode-on bg-[#111827] text-white">Fermer</button>
        </div>
      </div>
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
            <span className={`text-xs ${s.id === st.show.id ? "text-white/80" : "text-[var(--muted)]"}`}>{s.dateLabel} · Début {s.start}:00</span>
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
type DraftTop = { id: string; time: string; title: string; owner: string; duration: number; color: string; note: string; operators: string[]; free: boolean; noHour: boolean; check?: boolean; mark?: boolean; markColor?: string; goBy?: string | null; chain?: boolean; finBy?: string | null };
const draftOf = (st: ShowState, p: any, isPre: boolean): DraftTop => ({ id: p.id, time: p.noHour ? "" : fmtClock(st.show.startMs + p.offset * 1000, st.tz), check: p.check, mark: isPre ? undefined : !!p.mark, markColor: p.markColor, goBy: p.goBy || null, chain: !!p.chain, finBy: p.finBy || null, free: !!p.free, noHour: !!p.noHour, title: p.title, owner: p.owner, duration: p.duration, color: p.color, note: p.note || "", operators: p.operators || [] });
const topRow = (start: string, p: DraftTop, idx: number, onUpd: (id: string, patch: Partial<DraftTop>) => void, onDel: (() => void) | null) => (
    <div key={p.id} className="grid gap-2 sm:grid-cols-[150px_1fr_130px_150px] items-end rounded-xl border border-[var(--line)] bg-[var(--surface-2)] p-3">
      <label className="block"><span className="text-xs text-[var(--muted)]">{p.check ? "Heure (facultatif)" : p.free ? "Vers (facultatif)" : "Heure"}</span><input type="time" step={1} value={p.time} onChange={(e) => onUpd(p.id, { time: e.target.value })} className="w-full mt-1 px-2 py-2 rounded-lg border border-[var(--line)] bg-white" /></label>
      <label className="block min-w-0"><span className="text-xs text-[var(--muted)]">Top</span><input value={p.title} onChange={(e) => onUpd(p.id, { title: e.target.value })} className="w-full mt-1 px-2 py-2 rounded-lg border border-[var(--line)] bg-white" /></label>
      <label className="block"><span className="text-xs text-[var(--muted)]">Responsable</span><input value={p.owner} onChange={(e) => onUpd(p.id, { owner: e.target.value })} className="w-full mt-1 px-2 py-2 rounded-lg border border-[var(--line)] bg-white" /></label>
      <div className="block"><span className="text-xs text-[var(--muted)]">Durée</span>
        <div className="mt-1 flex items-center gap-1 text-xs text-[var(--muted)]">
          <input type="number" min={0} aria-label="Durée, minutes" value={Math.floor((p.duration || 0) / 60)} onChange={(e) => onUpd(p.id, { duration: Math.max(0, Math.floor(Number(e.target.value) || 0)) * 60 + (p.duration || 0) % 60 })} className="w-full min-w-0 px-2 py-2 rounded-lg border border-[var(--line)] bg-white text-base text-[var(--ink)]" />min
          <input type="number" min={0} max={59} aria-label="Durée, secondes" value={(p.duration || 0) % 60} onChange={(e) => onUpd(p.id, { duration: Math.floor((p.duration || 0) / 60) * 60 + Math.min(59, Math.max(0, Math.floor(Number(e.target.value) || 0))) })} className="w-full min-w-0 px-2 py-2 rounded-lg border border-[var(--line)] bg-white text-base text-[var(--ink)]" />s
        </div>
      </div>
      <div className="sm:col-span-4 flex flex-wrap items-center gap-1.5">
        {!p.check && <span className="text-[11px] text-[var(--muted)] mr-1">Postes :</span>}
        {!p.check && POSTES.map((op) => { const on = p.operators.includes(op); return <button key={op} type="button" onClick={() => onUpd(p.id, { operators: on ? p.operators.filter((x) => x !== op) : [...p.operators, op], ...(on && p.goBy === op ? { goBy: null } : {}) })} className={`px-2.5 py-1 rounded-full text-xs font-bold border ${on ? "mode-on bg-[#111827] text-white border-[#111827]" : "bg-white border-[var(--line)]"}`}>{op}</button>; })}
        {onDel && <button type="button" onClick={onDel} className="ml-auto px-3 py-1.5 rounded-full text-xs font-bold bg-white border border-[var(--line)] hover:bg-red-50">Supprimer</button>}
        {!p.check && !p.free && <label className="w-full flex flex-wrap items-center gap-2 py-1 text-[11px] text-[var(--muted)]">Qui donne le GO : <select value={p.chain ? "fin" : p.goBy || ""} onChange={(e) => { const fin = e.target.value === "fin", op = fin ? null : e.target.value || null; onUpd(p.id, { goBy: op, chain: fin, ...(op && !p.operators.includes(op) ? { operators: [...p.operators, op] } : {}) }); }} className="px-2 py-1.5 rounded-lg border border-[var(--line)] bg-white text-sm font-bold text-[var(--ink)]"><option value="">Auto / Chef</option>{p.check === undefined && !p.mark && <option value="fin">⚡ Dès la fin du top d'avant (FIN OK)</option>}{POSTES.map((op) => <option key={op} value={op}>🎯 {op}</option>)}</select></label>}
        {!p.check && <label data-finedit className="w-full flex flex-wrap items-center gap-2 py-1 text-[11px] text-[var(--muted)]">Qui donne le FIN OK : <select value={p.finBy || ""} onChange={(e) => onUpd(p.id, { finBy: e.target.value || null })} className="px-2 py-1.5 rounded-lg border border-[var(--line)] bg-white text-sm font-bold text-[var(--ink)]"><option value="">Auto / Chef (pas de FIN OK)</option>{POSTES.map((op) => <option key={op} value={op}>🏁 {op}</option>)}</select> son FIN OK enchaîne le top suivant, sinon il en donne le GO</label>}
        {!p.check && <div className="w-full flex flex-wrap items-center gap-2 py-1"><span className="text-[11px] text-[var(--muted)]">Couleur :</span><ColorPick value={p.mark ? p.markColor || NOTE_COLOR : p.color} onChange={(c) => onUpd(p.id, p.mark ? { markColor: c } : { color: c })} /></div>}
        {p.check !== undefined && <label className="w-full inline-flex items-center gap-2 text-xs font-bold cursor-pointer"><input type="checkbox" checked={p.check} onChange={(e) => onUpd(p.id, { check: e.target.checked, ...(!e.target.checked && !p.time ? { time: start } : {}) })} /> Note du Chef <span className="font-normal text-[var(--muted)]">reste ici dans EDIT, pas dans le show ni sur les postes</span></label>}
        {p.mark !== undefined && <label className="w-full inline-flex items-center gap-2 text-xs font-bold cursor-pointer"><input type="checkbox" checked={p.mark} onChange={(e) => onUpd(p.id, { mark: e.target.checked, ...(!p.time ? { time: start } : {}) })} /> 📌 Note sur la timeline <span className="font-normal text-[var(--muted)]">un top normal, mais en étiquette sur la timeline (pas de bloc)</span></label>}
        {!p.check && !p.mark && <label className="w-full inline-flex items-center gap-2 text-xs font-bold cursor-pointer"><input type="checkbox" checked={p.free} onChange={(e) => onUpd(p.id, { free: e.target.checked, ...(!e.target.checked && !p.time ? { time: start } : {}) })} /> Sans temps <span className="font-normal text-[var(--muted)]">pas de compte à rebours, donné à la main</span></label>}
        <span className="text-[11px] text-[var(--muted)] w-full">{idx < 0 ? "" : `Top ${idx + 1}`}</span>
      </div>
    </div>
  );

/* ----------------------- Double-clic sur la timeline : modifier un seul top ----------------------- */
function TopModal({ id, st, run, close }: { id: string; st: ShowState; run: (a: string, b?: any, ok?: string) => Promise<any>; close: () => void }) {
  const [p, setP] = useState<DraftTop | null>(() => { const x = (st.showDef?.prog || []).find((y: any) => y.id === id); return x ? draftOf(st, x, false) : null; });
  const [err, setErr] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  if (!p) return null;
  const save = async (e: React.FormEvent) => { e.preventDefault(); const r = await run("saveTop", { id, top: p }, "Top modifié."); if (r.ok) close(); else setErr(r.msg || "Non enregistré"); };
  const del = async () => { if (!sure) { setSure(true); return; } const r = await run("deleteTop", { id }, "Top supprimé."); if (r.ok) close(); };
  return (
    <div className="fixed inset-0 z-50 bg-black/60 overflow-y-auto"><div className="min-h-full grid place-items-center p-4">
      <form data-topmodal onSubmit={save} role="dialog" aria-label="Modifier le top" className="w-full max-w-[820px] rounded-2xl bg-white border border-[var(--line)] shadow-xl p-5">
        <h2 className="text-lg font-extrabold mb-3">✏️ Modifier le top</h2>
        {topRow(st.show.start, p, -1, (_, patch) => { setErr(null); setP((x) => ({ ...x!, ...patch })); }, null)}
        {err && <p className="mt-3 text-sm font-bold text-red-600">{err}</p>}
        <div className="mt-4 flex flex-wrap gap-2 justify-end">
          <button type="button" onClick={del} className={`mr-auto px-4 py-2.5 rounded-full text-sm font-bold border border-[var(--line)] ${sure ? "bg-amber-400 text-black" : "bg-white"}`}>{sure ? "Sûr ? Supprimer" : "Supprimer"}</button>
          <button type="button" onClick={close} className="px-4 py-2.5 rounded-full text-sm font-bold border border-[var(--line)] bg-white">Annuler</button>
          <button className="px-4 py-2.5 rounded-full text-sm font-black bg-emerald-600 text-white">Enregistrer</button>
        </div>
      </form>
    </div></div>
  );
}
function EditModal({ st, run, close }: { st: ShowState; run: (a: string, b?: any, ok?: string) => Promise<any>; close: () => void }) {
  const s = st.showDef || {};
  const toDraft = (list: any[], isPre: boolean): DraftTop[] => (list || []).map((p: any) => draftOf(st, p, isPre));
  const [name, setName] = useState<string>(s.name || "");
  const [dateLabel, setDateLabel] = useState<string>(s.dateLabel || "");
  const [date, setDate] = useState<string>(s.date || "");
  const [start, setStart] = useState<string>(s.start || "20:00");
  const [zone, setZone] = useState<string>(st.zone);
  const [pre, setPre] = useState<DraftTop[]>(() => toDraft(s.pre, true));
  const [prog, setProg] = useState<DraftTop[]>(() => toDraft(s.prog, false));
  const [err, setErr] = useState<string | null>(null);
  const upd = (set: React.Dispatch<React.SetStateAction<DraftTop[]>>) => (id: string, patch: Partial<DraftTop>) => set((l) => l.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const updPre = upd(setPre), updProg = upd(setProg);
  const save = async () => {
    const r = await run("editShow", { name, dateLabel, date, start, zone, pre, prog }, "Show modifié — Chef et Opérateurs voient la même version.");
    if (r.ok) close(); else setErr(r.msg || "Enregistrement refusé");
  };
  const row = (p: DraftTop, idx: number, onUpd: (id: string, patch: Partial<DraftTop>) => void, onDel: (() => void) | null) => topRow(start, p, idx, onUpd, onDel);
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/50 py-6">
      <div className="min-h-full flex items-center justify-center px-3">
        <div className="w-full max-w-[920px] bg-white rounded-2xl border border-[var(--line)] shadow-xl p-4 sm:p-5">
          <div className="flex flex-wrap justify-between gap-2 items-center"><h2 className="text-lg font-extrabold">✏️ Modifier le show — {st.show.name}</h2><button onClick={close} className="px-3 py-1.5 rounded-full text-sm font-bold border border-[var(--line)]">Fermer</button></div>
          <p className="text-xs text-[var(--muted)] mt-1">Sans téléchargement : l’enregistrement met à jour le serveur, donc Chef et Opérateurs immédiatement.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="text-xs font-bold text-[var(--muted)]">Nom du show</span><input value={name} onChange={(e) => setName(e.target.value)} className="w-full mt-1 px-3 py-2.5 rounded-lg border border-[var(--line)]" /></label>
            <label className="block"><span className="text-xs font-bold text-[var(--muted)]">Date affichée</span><input value={dateLabel} onChange={(e) => setDateLabel(e.target.value)} placeholder="Samedi 14 novembre" className="w-full mt-1 px-3 py-2.5 rounded-lg border border-[var(--line)]" /></label>
            <label className="block"><span className="text-xs font-bold text-[var(--muted)]">Date du calendrier (vide = aujourd’hui)</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full mt-1 px-3 py-2.5 rounded-lg border border-[var(--line)]" /></label>
            <label className="block"><span className="text-xs font-bold text-[var(--muted)]">Heure de début prévue</span><input type="time" value={start} onChange={(e) => setStart(e.target.value)} className="w-full mt-1 px-3 py-2.5 rounded-lg border border-[var(--line)]" /></label>
            <label className="block sm:col-span-2"><span className="text-xs font-bold text-[var(--muted)]">Fuseau (UTC)</span><select value={zone} onChange={(e) => setZone(e.target.value)} className="w-full mt-1 px-3 py-2.5 rounded-lg border border-[var(--line)] bg-white">{(st.zones || []).map((z) => <option key={z.id} value={z.id}>{z.label}</option>)}</select></label>
          </div>
          <div className="mt-5 flex flex-wrap justify-between gap-2 items-center"><h3 className="font-extrabold">Avant le show ({pre.length})</h3><button onClick={() => setPre((l) => [...l, { id: `pre-${Date.now()}`, time: start, title: "Nouveau top", owner: "Régie", duration: 30, color: "#111827", note: "", operators: ["Régie"], free: false, noHour: false, check: false }])} className="px-3 py-2 rounded-full text-sm font-bold bg-[#111827] text-white">+ Ajouter avant le show</button></div>
          <div className="mt-2 grid gap-2">{pre.map((p, i) => row(p, i, updPre, () => setPre((l) => l.filter((x) => x.id !== p.id))))}</div>
          <div className="mt-5 flex flex-wrap justify-between gap-2 items-center"><h3 className="font-extrabold">Tops du show ({prog.length})</h3><button onClick={() => setProg((l) => [...l, { id: `edit-${Date.now()}`, time: start, title: "Nouveau top", owner: "Régie son", duration: 90, color: "#7c3aed", note: "", operators: ["Régie"], free: false, noHour: false, mark: false }])} className="px-3 py-2 rounded-full text-sm font-bold bg-[#111827] text-white">+ Ajouter un top</button></div>
          <div className="mt-2 grid gap-2">{prog.map((p, i) => row(p, i, updProg, () => setProg((l) => l.filter((x) => x.id !== p.id))))}{prog.length === 0 && <p className="text-sm">Aucun top — ajoute un top.</p>}</div>
          {err && <p className="mt-3 text-xs font-semibold text-red-600">{err}</p>}
          <div className="mt-4 flex flex-wrap gap-2 justify-end"><button onClick={close} className="px-4 py-2.5 rounded-full text-sm font-bold border border-[var(--line)] bg-white">Annuler</button><button onClick={save} className="px-4 py-2.5 rounded-full text-sm font-bold bg-[var(--accent)] text-white">Enregistrer les modifications</button></div>
        </div>
      </div>
    </div>
  );
}
