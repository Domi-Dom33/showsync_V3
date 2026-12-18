import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { FullscreenButton } from "./Fullscreen";
import { AlertsButton, unsubscribe, useAlerts } from "./Alerts";
import {
  useShowSync, ShowState, Top, POSTES, DELAY_OPTIONS, nowEff, liveAt, pauseSec, diffSec, isHeld, isPendingTop, isFreeWaiting,
  fmtCountdown, fmtHMSS, fmtNegative, fmtHM, fmtPlan, fmtClock, cellStyle, alertFor, QUALITY_UI, lsGet, lsSet,
} from "./lib/core";

/* ======================================================================
   PAGE OPÉRATEUR — /operateur — UNIQUEMENT OPÉRATEUR
   Pas de bandeau Avant le show, pas de pupitre, pas de menu Shows/EDIT/UTC,
   pas de tops des autres postes (le serveur ne les envoie même pas).
   ====================================================================== */
export default function Operateur() {
  const [poste, setPoste] = useState<string | null>(() => { const p = lsGet("showsync.poste"); return p && POSTES.includes(p) ? p : null; });
  const choose = (p: string | null) => { lsSet("showsync.poste", p); setPoste(p); };
  return poste ? <Connected key={poste} poste={poste} leave={() => { unsubscribe(); choose(null); }} /> : <Login onEnter={choose} />;
}

function Login({ onEnter }: { onEnter: (p: string) => void }) {
  const [pending, setPending] = useState<string | null>(null);
  return (
    <div className="min-h-screen">
      <div className="sticky top-0 z-40 bg-[#0b2f3a] text-white border-b border-cyan-900/20">
        <header className="mx-auto max-w-[1100px] px-3 sm:px-5 py-3 flex items-center gap-3">
          <div className="w-10 h-10 shrink-0 rounded-[10px] bg-cyan-500 text-white grid place-items-center font-black text-lg">🎧</div>
          <h1 className="text-[clamp(16px,2.2vw,22px)] font-extrabold">ShowSync · Opérateur</h1>
        </header>
      </div>
      <main className="mx-auto max-w-[1100px] px-3 sm:px-5 py-5">
        <div className="mx-auto max-w-[560px] bg-white rounded-2xl border border-[var(--line)] shadow-sm p-5 sm:p-7 text-center">
          <div className="text-4xl" aria-hidden="true">🎧</div>
          <h2 className="text-2xl font-black mt-3">Connexion Opérateur</h2>
          <p className="text-base font-bold mt-2">Choisis ton poste</p>
          <div className="mt-5 grid gap-2">
            {POSTES.map((op) => (
              <button key={op} onClick={() => setPending(op)} className={`w-full px-4 py-4 rounded-2xl text-lg font-black border ${pending === op ? "bg-[#0b2f3a] text-white border-[#0b2f3a]" : "bg-white border-[var(--line)] hover:bg-[var(--surface-2)]"}`}>{op}</button>
            ))}
          </div>
          <button onClick={() => pending && onEnter(pending)} disabled={!pending} className="mt-5 w-full bg-cyan-600 hover:bg-cyan-700 disabled:opacity-40 text-white px-4 py-4 rounded-2xl text-lg font-black">{pending ? `✅ ENTRER — ${pending}` : "ENTRER"}</button>
          <p className="text-xs text-[var(--muted)] mt-3">Ton poste est mémorisé sur ce téléphone.</p>
        </div>
      </main>
    </div>
  );
}

function Connected({ poste, leave }: { poste: string; leave: () => void }) {
  const sync = useShowSync("operateur", poste);
  const { state: st, now, quality, act } = sync;
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [openReq, setOpenReq] = useState<string | null>(null);
  useEffect(() => { if (!msg) return; const id = window.setTimeout(() => setMsg(null), 4000); return () => window.clearTimeout(id); }, [msg]);

  const run = async (a: string, args: any, ok?: string) => {
    const r = await act(a, { ...args, poste });
    setMsg(r.ok ? (ok ? { kind: "ok", text: ok } : null) : { kind: "err", text: r.msg || "Non envoyé" });
  };

  // Vibration au top (si le téléphone le permet)
  const lastBuzz = useRef<string | null>(null);
  useEffect(() => {
    const id = st?.launched?.id;
    if (id && id !== lastBuzz.current) { lastBuzz.current = id; try { navigator.vibrate?.([300, 120, 300]); } catch { /* */ } }
  }, [st?.launched?.id]);

  const q = QUALITY_UI[quality];
  const tz = st?.tz || "Europe/Paris";
  const chefOk = !!st?.chefConnected && quality !== "bad";

  return (
    <div className="min-h-screen">
      {/* Barre haut simple */}
      <div className="sticky top-0 z-40 border-b border-cyan-900/20 bg-[#0b2f3a] text-white">
        <header className="mx-auto max-w-[1100px] px-3 sm:px-5 py-3 flex flex-wrap items-center gap-2 sm:gap-3">
          <span className="font-black text-base sm:text-lg px-3 py-1.5 rounded-full bg-white/10 border border-white/20">Poste : {poste}</span>
          <span className={`inline-flex items-center gap-1 text-[11px] font-black px-2 py-1 rounded-full border ${q.tone}`}><span aria-hidden="true">{q.dot}</span>Sync · {q.label}</span>
          <span className={`inline-flex items-center gap-1 text-[11px] font-black px-2 py-1 rounded-full border ${chefOk ? "bg-emerald-100 text-emerald-700 border-emerald-200" : "bg-red-100 text-red-700 border-red-200"}`}><span aria-hidden="true">{chefOk ? "🟢" : "🔴"}</span>{chefOk ? "Chef connecté" : "Chef déconnecté"}</span>
          <div className="ml-auto flex items-center gap-2"><AlertsButton poste={poste} mini /><FullscreenButton />
          <div className="text-right">
            <div className="mono text-[clamp(20px,3vw,28px)] leading-none font-bold tabular-nums">{fmtClock(now, tz)}</div>
            <div className="text-[11px] text-cyan-200 font-semibold mt-0.5">Heure serveur</div>
          </div></div>
        </header>
      </div>
      {!st ? (
        <main className="mx-auto max-w-[1100px] px-3 sm:px-5 py-8 text-center text-sm text-[var(--muted)]">Connexion au serveur…</main>
      ) : (
        <OperatorBody st={st} now={now} poste={poste} run={run} msg={msg} openReq={openReq} setOpenReq={setOpenReq} leave={leave} />
      )}
    </div>
  );
}

const GO_SHOW_MS = 8000; // durée d'affichage du GO avant de passer au top suivant
function OperatorBody({ st, now, poste, run, msg, openReq, setOpenReq, leave }: {
  st: ShowState; now: number; poste: string; run: (a: string, args: any, ok?: string) => Promise<void>;
  msg: { kind: "ok" | "err"; text: string } | null; openReq: string | null; setOpenReq: (v: string | null) => void; leave: () => void;
}) {
  const tz = st.tz;
  const test = st.testActive;
  const tops = st.tops; // déjà filtrés par le serveur : SES tops seulement
  const ne = nowEff(st, now);
  const d = (t: Top) => diffSec(t, st, now);
  const liveHM = (t: Top) => fmtHM(test ? t.base : liveAt(t, st, now), tz);
  const realHM = (t: Top) => fmtPlan(t.base, tz);
  // Ce qui est en cours (pour tous les postes) et FIN OK (postes concernés, à partir d'1 min avant la fin prévue)
  const cur = st.go ? null : st.current;
  const dead = !!cur?.deadAt && ne >= cur.deadAt; // temps mort : rien jusqu'au prochain top
  const elapsed = cur ? Math.max(0, Math.floor((ne - cur.at) / 1000)) : 0;
  const finGiven = !!cur?.fin[poste];
  // FIN OK à donner : top en cours (1 min avant sa fin prévue), note ou top sans temps (dès son départ)
  const myEnds = st.go ? [] : (st.ends || []).filter((e) => {
    if (e.by !== poste || e.done || (st.hold?.by === poste && e.auto)) return false;
    const left = e.endAt === null ? null : Math.ceil((e.endAt - ne) / 1000);
    return left === null || (left <= 60 && (ne - e.at >= 8000 || left <= 10));
  });
  const lead = (t: Top) => (st.mode === "manuel" ? null : t.goBy || t.goFin); // qui donne le GO de ce top
  const standbyOk = (t: Top) => !!st.standby[t.id]?.[poste];

  // GO TOP : au départ du top (AUTO ou Chef), le GO se valide tout seul, reste affiché 8 s (3 s si le suivant arrive dans moins de 10 s), puis mon prochain top prend la place.
  const firedMine = tops.filter((t) => st.fired[t.id]).sort((a, b) => st.fired[b.id] - st.fired[a.id]);
  const lastFired = firedMine[0];
  const pending = tops.filter((t) => !t.free && isPendingTop(t, st));
  const freeWaiting = tops.filter((t) => isFreeWaiting(t, st)); // donnés au signal du Chef, sans compte à rebours
  const goAge = lastFired ? now - st.fired[lastFired.id] : Infinity; // temps réel, même en pause
  const nextSoon = !!pending[0] && d(pending[0]) <= 10 && !st.paused;
  const go: Top | undefined = lastFired && goAge < (nextSoon ? 3000 : GO_SHOW_MS) ? lastFired : pending[0];
  const goLaunched = !!(go && st.fired[go.id]);
  const goDiff = go ? (goLaunched ? -Math.floor((ne - st.fired[go.id]) / 1000) : d(go)) : 0;
  const goHeld = isHeld(go, st);
  const goWindow = !!go && !goLaunched && !goHeld && !st.paused && st.started && goDiff >= 0 && goDiff <= 10;
  // Top confié à ce poste : c'est lui qui donne le GO, comme le Chef quand il prend la main
  const myGo = goHeld && st.hold?.by === poste;
  const holder = st.hold?.by ? (st.hold.by === poste ? "TON GO" : st.hold.by.toUpperCase()) : st.hold?.reason === "fin" ? "FIN" : "CHEF";
  const canRetain = goWindow && st.launcher === poste && !!st.given;
  // La fenêtre ne clignote que pour le GO : rouge de T-10 au GO, rien tant que le Chef retient le top. Avant, c'est le bouton STANDBY qui clignote.
  const blink = !go || goLaunched || st.paused || !st.started ? "" : goWindow || myGo ? "blink-red" : "";
  // Bouton STANDBY pas encore donné : orange à partir de T-2 min, rouge à partir de T-20. Fixe si le Chef retient le top ou en pause.
  const sbBlink = (t: Top) => {
    if (!(st.started || st.reel) || st.paused || standbyOk(t) || !isPendingTop(t, st) || t.free || (t.chain && st.mode !== "manuel") || lead(t) === poste || !t.operators.includes(poste)) return "";
    const n = d(t), held = isHeld(t, st);
    return n < 0 || n > 120 ? "" : `${n <= 20 ? "sb-red" : "sb-orange"}${held ? " sb-still" : ""}`;
  };
  // Le GO est à ce poste et il a donné son standby : le top part tout seul, sauf s'il reprend la main
  const solo = (t: Top) => lead(t) === poste && !!t.ready;
  const sbLabel = (t: Top, long: boolean) => (solo(t) ? "✅ PART TOUT SEUL" : standbyOk(t) ? (long ? "✅ STANDBY DONNÉ" : "✅ STANDBY") : "STANDBY");
  const soloNote = (t: Top) => lead(t) === poste && !st.fired[t.id] && (solo(t)
    ? <button data-reprendre onClick={() => run("standbyOff", { topId: t.id }, "Tu as repris la main : le top attendra ton GO à T-10.")} className="mt-2 w-full py-3 rounded-2xl text-sm font-black bg-white border border-[var(--line)]">↩ Reprendre la main (arrêt à T-10)</button>
    : <p className="mt-2 text-xs font-bold text-[var(--muted)]">{t.prevFins?.length ? `Il part tout seul avec ${t.prevFins.map((x) => `${x.by === poste ? "ton FIN OK" : `le FIN OK de ${x.by}`} sur « ${x.title} »`).join(" et ")}${t.prevFins.every((x) => x.by === poste) ? ", ou ton STANDBY ici" : t.goBy && !t.prevFins.some((x) => x.by === poste) ? ", et ton STANDBY" : ""}. Sinon il s'arrête à T-10 et attend ton GO.` : "Avec ton STANDBY, il part tout seul à l'heure. Sans, il s'arrête à T-10 et attend ton GO."}</p>);
  // Bips : un par seconde de T-10 au GO sur mes tops (et pour tout le monde au GO SHOW), puis un long au départ
  const goLeft = st.go && !st.paused ? Math.ceil((st.go.at - ne) / 1000) : goWindow && goDiff >= 1 ? goDiff : null;
  useAlerts({ alerts: st.alerts || [], count: goLeft !== null && goLeft >= 1 && goLeft <= 10 ? goLeft : null, goKey: st.launched && now - st.launched.at < 3000 ? `${st.launched.id}@${st.launched.at}` : null });
  const following = pending.filter((t) => t.id !== go?.id);
  const finished = tops.filter((t) => t.id !== go?.id && (st.fired[t.id] || st.skipped[t.id]));

  const delayBadge = (topId: string) => {
    const list = st.delays.filter((x) => x.topId === topId);
    const p = list.find((x) => x.status === "pending");
    if (p) return <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">⏳ Demande +{p.label} envoyée au Chef</span>;
    const last = list[list.length - 1];
    if (last?.status === "accepted") return <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">✅ +{last.label} accepté par le Chef</span>;
    if (last?.status === "refused") return <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700">❌ +{last.label} refusé</span>;
    return null;
  };
  const delayButton = (t: Top) => {
    const isPend = st.delays.some((x) => x.topId === t.id && x.status === "pending");
    const open = openReq === t.id;
    return (
      <div className="w-full">
        <button onClick={() => setOpenReq(open ? null : t.id)} disabled={isPend} className={`w-full py-4 rounded-2xl text-lg font-black ${isPend ? "bg-amber-100 text-amber-800" : "bg-white border border-[var(--line)] hover:bg-[var(--surface-2)]"}`}>{isPend ? "⏳ En attente du Chef" : "⏱ DEMANDER DU TEMPS"}</button>
        {open && !isPend && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {DELAY_OPTIONS.map((o) => <button key={o.sec} onClick={() => { setOpenReq(null); run("delayRequest", { topId: t.id, sec: o.sec }, `Demande +${o.label} envoyée au Chef.`); }} className="px-3 py-2 rounded-full text-sm font-bold bg-[#0b2f3a] text-white">+{o.label}</button>)}
          </div>
        )}
        <div className="mt-1.5">{delayBadge(t.id)}</div>
      </div>
    );
  };
  const timeCells = (t: Top, diff: number) => (
    <div className="flex flex-col gap-1 shrink-0 min-w-[86px]">
      <span className="mono text-sm px-2 py-1 rounded bg-[var(--surface-2)] border border-[var(--line)] text-[var(--muted)] text-center">{realHM(t)}</span>
      <span className="mono text-sm font-bold px-2 py-1 rounded border text-center" style={cellStyle(diff, test)}>{st.settings.showReal || test ? liveHM(t) : `TEST ${liveHM(t)}`}</span>
    </div>
  );

  return (
    <main className="mx-auto max-w-[1100px] px-3 sm:px-5 py-4 sm:py-5 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-[var(--muted)] [overflow-wrap:anywhere] flex-1">{st.show.name} · {st.show.dateLabel} · Début {st.show.start}:00</p>
        {test && <span className="text-xs font-black px-2.5 py-1.5 rounded-full bg-[#ffb020] text-black">🧪 SHOW TEST</span>}
        <button onClick={leave} className="px-3 py-1.5 rounded-full text-xs font-bold border border-[var(--line)] bg-white">↩ Changer de poste</button>
      </div>
      {st.mode === "manuel" ? (
        <div className="rounded-2xl bg-red-100 border-2 border-red-400 text-red-900 px-4 py-3.5 font-black text-sm sm:text-base">✋ LE CHEF A PRIS LA MAIN — c'est lui qui donne tous les GO</div>
      ) : (
        <div className="rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-800 px-4 py-3.5 font-black text-sm sm:text-base">🔁 SHOW EN AUTO — enchaînement automatique</div>
      )}
      <AlertsButton poste={poste} big />
      {st.reel && <div data-reel className="rounded-2xl bg-red-600 text-white px-4 py-3.5 font-black text-sm sm:text-base">🔴 SHOW RÉEL — départ automatique à <span className="mono">{fmtHM(st.reel.at, tz)}</span>, dans <span className="mono">{fmtHMSS(Math.max(0, Math.ceil((st.reel.at - ne) / 1000)))}</span></div>}
      {st.paused && <div className="rounded-2xl bg-amber-100 border border-amber-300 text-amber-900 px-4 py-3 font-black text-sm">{test && !st.started ? "🧪 SHOW TEST — en attente du GO SHOW" : <>⏸ PAUSE depuis <span data-pause className="mono">{fmtHMSS(pauseSec(st, now))}</span> — les heures se décalent</>}</div>}
      {msg && <p className={`text-sm font-bold ${msg.kind === "ok" ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</p>}

      {cur && (
        <div data-elapsed className="rounded-2xl bg-white border border-[var(--line)] px-4 py-3 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <p className="text-[11px] font-black tracking-widest uppercase text-[var(--muted)]">{dead ? "⏸ Temps mort" : "En cours"}</p>
            <p className="font-extrabold leading-tight mt-0.5 [overflow-wrap:anywhere]">{dead ? `${cur.title} : terminé` : cur.title}</p>
            {st.chronoStart && ne >= st.chronoStart && <p className="text-xs text-[var(--muted)] mt-1">Show commencé depuis <span className="mono font-bold">{fmtHMSS(Math.floor((ne - st.chronoStart) / 1000))}</span></p>}
            {finGiven && <p className="text-xs font-black text-emerald-700 mt-1">🏁 FIN OK donné</p>}
          </div>
          <div className="text-right shrink-0">
            <p className="text-[11px] font-bold text-[var(--muted)]">depuis</p>
            <p className={`mono font-black tabular-nums leading-none ${dead ? "text-amber-800" : "text-emerald-700"}`} style={{ fontSize: "clamp(26px,7.5vw,44px)" }}>{fmtHMSS(dead ? Math.floor((ne - cur.deadAt!) / 1000) : elapsed)}</p>
          </div>
        </div>
      )}
      {myEnds.map((e) => { const finLeft = e.endAt === null ? null : Math.ceil((e.endAt - ne) / 1000); return (
        <article key={e.id} data-fin={e.id} className="rounded-2xl border-2 border-amber-400 bg-white p-5 shadow-sm text-center">
          <p className="text-sm font-black tracking-widest">🏁 {finLeft === null ? <>PARTI DEPUIS <span className="mono">{fmtHMSS(Math.max(0, Math.floor((ne - e.at) / 1000)))}</span> — C'EST FINI ?</> : finLeft > 0 ? `FIN PRÉVUE DANS ${fmtHMSS(finLeft)}` : "FIN PRÉVUE — C'EST FINI ?"}</p>
          <p className="mt-2 text-xl font-black leading-tight [overflow-wrap:anywhere]">{e.title}</p>
          {e.suite && <p data-suite className="mt-3 rounded-xl bg-violet-600 text-white px-3 py-2 text-sm font-black [overflow-wrap:anywhere]">⚡ Ton FIN OK lance la suite : {e.suite}</p>}
          {e.auto && !st.hold && <p data-auto className="mt-3 rounded-xl bg-cyan-600 text-white px-3 py-2 text-sm font-black [overflow-wrap:anywhere]">🎯 Avec ton FIN OK, « {e.auto} » partira tout seul à l'heure. Ton STANDBY sur ce top marche aussi. Sans rien, il attendra ton GO.</p>}
          <button onClick={() => run("finOk", { topId: e.id }, "FIN OK envoyé au Chef.")} className="mt-4 w-full py-5 rounded-2xl text-2xl font-black bg-amber-400 text-black">🏁 FIN OK</button>
          <p className="mt-2 text-xs text-[var(--muted)]">{e.suite || !e.auto ? "Appuie quand c'est vraiment fini." : "Appuie quand c'est vraiment fini : ça compte comme ton standby pour la suite."}</p>
        </article>
      ); })}
      {st.go && (
        <article className={`rounded-2xl border p-5 sm:p-6 shadow-sm text-center bg-white border-[var(--line)] ${st.paused ? "" : "blink-red"}`}>
          <p className="text-lg font-black tracking-widest">▶ GO SHOW</p>
          <div className="mt-3 rounded-xl bg-[#0b2f3a] text-white py-6 px-3">
            <div className="mono font-black tabular-nums leading-none" style={{ fontSize: "clamp(72px,22vw,150px)", color: "#ff5a5a" }}>T-{Math.max(0, Math.ceil((st.go.at - ne) / 1000))}</div>
          </div>
          <p className="mt-4 text-xl font-black leading-tight [overflow-wrap:anywhere]">{st.go.title}</p>
          <p className="mt-1 text-sm font-bold">{tops.some((t) => t.id === st.go!.topId) ? "👉 C'est ton top" : "Le show démarre"}</p>
        </article>
      )}
      {st.go ? null : go ? (
        <article className={`rounded-2xl border p-5 sm:p-6 shadow-sm ${goLaunched ? "bg-emerald-50 border-emerald-400" : "border-[var(--line)] bg-white"} ${blink}`}>
          <div className="flex flex-wrap justify-between items-start gap-2">
            <span className="inline-flex items-center gap-2 text-xs font-black tracking-widest px-3 py-1.5 rounded-full bg-[#0b2f3a] text-white">🔴 GO TOP</span>
            {goHeld && <span className="inline-flex items-center gap-1 text-xs font-black px-3 py-1.5 rounded-full bg-red-100 text-red-800 border border-red-300">⏸ T-10 — EN ATTENTE {holder === "CHEF" ? "DU CHEF" : holder === "FIN" ? "DU FIN OK" : `DE ${holder}`}</span>}
            <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${goLaunched ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-800"}`}>{goLaunched ? "✅ GO VALIDÉ" : "PROCHAIN"}</span>
          </div>
          {!goLaunched && !goHeld && alertFor(goDiff) === "3min" && <div className="mt-4 rounded-xl bg-yellow-100 border border-yellow-400 text-yellow-900 px-4 py-3 font-bold text-sm sm:text-base">⚠ Dans 3 min — prépare-toi</div>}
          {!goLaunched && !goHeld && alertFor(goDiff) === "1min" && <div className="mt-4 rounded-xl bg-orange-100 border border-orange-400 text-orange-900 px-4 py-3 font-bold text-sm sm:text-base">🔶 Dans 1 min — prêt ?</div>}
          {go.free ? <p className="mt-4 text-sm font-bold text-[var(--muted)]">Top sans temps, donné par le Chef à {fmtHM(st.fired[go.id], tz)}</p> : <div className="mt-4 flex flex-wrap items-end gap-x-4 gap-y-1">
            <span className="mono text-sm px-2 py-1 rounded bg-[var(--surface-2)] border border-[var(--line)] text-[var(--muted)]">{realHM(go)}</span>
            <span className="mono text-sm font-bold px-2 py-1 rounded border" style={cellStyle(goDiff, test)}>{liveHM(go)}</span>
            <span className="text-xs text-[var(--muted)]">heure prévue en gris · heure du top en couleur</span>
          </div>}
          <h3 className="text-[clamp(26px,5vw,40px)] font-black leading-tight mt-3 [overflow-wrap:anywhere]">{go.title}</h3>
          <p className="text-sm sm:text-base text-[var(--muted)] mt-2 [overflow-wrap:anywhere]">{go.note ? `${go.note} · ` : ""}Poste : {poste} · {go.owner}</p>
          {lead(go) && !goLaunched && !myGo && <p data-lanceur className="mt-3 inline-block rounded-full bg-cyan-600 text-white px-3 py-1.5 text-sm font-black">{lead(go) === poste ? "🎯 C'est toi qui donnes le GO de ce top" : `🎯 GO donné par ${lead(go)}`}</p>}
          {go.chain && st.mode !== "manuel" && !goLaunched && <p className="mt-3 inline-block rounded-full bg-violet-600 text-white px-3 py-1.5 text-sm font-black">⚡ Part tout seul dès la fin du top d'avant</p>}
          {myGo ? (
            <div data-mongo className="mt-5 text-center rounded-xl bg-[#0b2f3a] text-white border-2 border-emerald-500 p-4">
              <p className="text-lg font-black">{st.hold?.retenu ? "✋ Tu as retenu le top" : "🎯 C'est à toi de lancer"}</p>
              {(() => { const m = st.hold?.wait || []; return <p className={`mt-1 text-sm font-bold ${m.length ? "text-amber-400" : "text-white/80"}`}>{m.length ? `Standby manquant : ${m.join(", ")}` : "Les postes sont prêts, ils attendent ton GO"}</p>; })()}
              <button disabled={st.paused || (!!st.hold?.retenu && now - st.hold.start < 1500)} onClick={() => run("goTop", { topId: st.hold!.topId }, "GO donné : T-10 sur tous les postes du top.")} className="mt-4 w-full py-8 rounded-2xl text-4xl font-black bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white">▶ GO TOP</button>
              <p className="mt-2 text-xs text-white/80">{st.paused ? "Show en pause" : "Lance le T-10, puis le top part tout seul."}</p>
            </div>
          ) : goHeld ? (
            <div className="mt-5 text-center rounded-xl bg-white border-2 border-red-300 py-5 px-3">
              <div className="font-black leading-none text-red-700" style={{ fontSize: "clamp(34px,8vw,60px)" }}>⏸ T-10</div>
              <p className="mt-2 text-sm font-bold text-red-700">Chrono stoppé à T-10 — {st.hold?.reason === "fin" ? `part dès le FIN OK de ${(st.hold.wait || []).join(", ")}` : `${st.hold?.by || "le Chef"} va donner le GO`}</p>
            </div>
          ) : goWindow ? (
            <div className="mt-5 text-center rounded-xl bg-[#0b2f3a] text-white py-5 px-3">
              <div className="mono font-black tabular-nums leading-none" style={{ fontSize: "clamp(56px,14vw,110px)", color: "#ff5a5a" }}>T-{goDiff}</div>
              <p className="mt-2 text-sm font-bold text-white/80">GO dans {goDiff}s</p>
              {canRetain && <button disabled={now - st.given!.at < 1500} onClick={() => run("holdTop", { topId: go.id }, "Top retenu : il attend ton GO.")} className="mt-4 w-full py-5 rounded-2xl text-2xl font-black bg-amber-400 text-black disabled:opacity-40">✋ RETENIR</button>}
            </div>
          ) : goLaunched ? (
            <div className="mt-5 text-center rounded-xl bg-emerald-600 text-white py-5 px-3">
              <div className="font-black leading-none" style={{ fontSize: "clamp(40px,9vw,72px)" }}>✅ GO !</div>
              <p className="mt-2 text-sm font-bold">Top parti, validé sur ton poste</p>
            </div>
          ) : (
            <p className={`mono font-black tabular-nums leading-none mt-5 rounded-xl px-3 py-2 inline-block`} style={{ fontSize: "clamp(40px,10vw,72px)", ...(goDiff <= 60 || test ? cellStyle(goDiff, test) : {}) }}>{!st.started && goDiff <= 10 ? "Attente GO" : fmtCountdown(goDiff)}</p>
          )}
          {!goLaunched && !myGo && !canRetain && <div className="mt-4 grid gap-3 sm:grid-cols-2 items-start">
            {(go.operators.includes(poste) || lead(go) === poste) && <button onClick={() => run("standby", { topId: go.id }, "STANDBY envoyé au Chef.")} disabled={standbyOk(go) || goLaunched} className={`${sbBlink(go)} w-full py-4 rounded-2xl text-lg font-black ${standbyOk(go) ? "bg-emerald-100 text-emerald-700" : "bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"}`}>{sbLabel(go, true)}</button>}
            {!goLaunched && delayButton(go)}
          </div>}
          {!myGo && !canRetain && soloNote(go)}
          {!goLaunched && <p className="mt-2 text-xs text-[var(--muted)]">{!go.operators.includes(poste) && lead(go) !== poste ? "Pas de standby à donner" : <>Standby : {standbyOk(go) ? "✅ donné" : (st.missing[go.id] || []).includes(poste) ? `❌ manquant${st.settings.requireStandby ? " — le Chef reprend la main" : ""}` : "⏳ en attente"}</>}</p>}
          {goHeld && st.hold?.reason === "standby" && <p className="mt-1 text-xs font-bold text-red-600 flex items-center gap-1"><AlertTriangle size={13} /> Standby manquant : le Chef a repris la main.</p>}
        </article>
      ) : freeWaiting.length === 0 && (
        <p className="bg-white rounded-2xl border border-[var(--line)] p-5 text-sm">{finished.length ? "Plus de top à venir pour le poste" : "Aucun top pour le poste"} {poste}.</p>
      )}

      {freeWaiting.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-extrabold text-lg pt-2">📣 Au signal du Chef</h3>
          {freeWaiting.map((t) => (
            <article key={t.id} className="bg-emerald-50 rounded-xl border border-emerald-200 p-3 sm:p-4 shadow-sm flex flex-wrap items-center gap-3">
              <div className="min-w-[160px] flex-1">
                <p className="font-extrabold leading-tight [overflow-wrap:anywhere]">{t.title}</p>
                <p className="text-xs text-[var(--muted)] mt-1 [overflow-wrap:anywhere]">{t.noHour ? "Sans temps" : `Sans temps · vers ${realHM(t)}`}{t.note ? ` · ${t.note}` : ""} · {t.owner}</p>
              </div>
              <button onClick={() => run("standby", { topId: t.id }, "STANDBY envoyé au Chef.")} disabled={standbyOk(t)} className={`shrink-0 px-4 py-2.5 rounded-full text-sm font-black ${standbyOk(t) ? "bg-emerald-100 text-emerald-700" : "bg-emerald-600 hover:bg-emerald-700 text-white"}`}>{standbyOk(t) ? "✅ STANDBY" : "STANDBY"}</button>
            </article>
          ))}
        </div>
      )}

      {following.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-extrabold text-lg pt-2">À venir</h3>
          {following.map((t) => {
            const diff = d(t); const alert = alertFor(diff);
            return (
              <article key={t.id} className="bg-white rounded-xl border border-[var(--line)] p-3 sm:p-4 shadow-sm">
                {alert === "3min" && <div className="mb-2 rounded-lg bg-yellow-100 border border-yellow-400 text-yellow-900 px-3 py-2 font-bold text-xs sm:text-sm">⚠ Dans 3 min — prépare-toi</div>}
                {alert === "1min" && <div className="mb-2 rounded-lg bg-orange-100 border border-orange-400 text-orange-900 px-3 py-2 font-bold text-xs sm:text-sm">🔶 Dans 1 min — prêt ?</div>}
                <div className="flex flex-wrap items-center gap-3">
                  {timeCells(t, diff)}
                  <div className="min-w-[160px] flex-1">
                    <p className="font-extrabold leading-tight [overflow-wrap:anywhere]">{t.title}</p>
                    <p className="text-xs text-[var(--muted)] mt-1 [overflow-wrap:anywhere]">{t.note ? `${t.note} · ` : ""}{t.owner}</p>
                    {t.chain && st.mode !== "manuel" && <p className="text-xs mt-1 font-black text-violet-700">⚡ Part tout seul dès la fin du top d'avant</p>}
                    {lead(t) && <p className="text-xs mt-1 font-black text-cyan-600">🎯 {lead(t) === poste ? "C'est toi qui donnes le GO" : `GO donné par ${lead(t)}`}</p>}
                    <p className="text-xs mt-1 text-[var(--muted)]">Standby : {standbyOk(t) ? "✅ donné" : "⏳ en attente"}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="mono text-lg font-black tabular-nums">{isHeld(t, st) ? "T-10" : fmtNegative(diff)}</p>
                    <p className="text-[11px] text-[var(--muted)]">compte à rebours</p>
                  </div>
                  {(t.operators.includes(poste) || lead(t) === poste) && <button onClick={() => run("standby", { topId: t.id }, "STANDBY envoyé au Chef.")} disabled={standbyOk(t)} className={`${sbBlink(t)} shrink-0 px-4 py-2.5 rounded-full text-sm font-black ${standbyOk(t) ? "bg-emerald-100 text-emerald-700" : "bg-emerald-600 hover:bg-emerald-700 text-white"}`}>{sbLabel(t, false)}</button>}
                </div>
                {soloNote(t)}
                <div className="mt-3">{delayButton(t)}</div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
