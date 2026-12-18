'use strict';
/*
 * ShowSync V5 — serveur maître.
 * Règle d'or : le serveur est l'horloge maître et le show tourne ICI, pas sur le poste Chef.
 * Zéro dépendance (Node >= 16) : http + fs uniquement. Temps réel par SSE (/api/events)
 * avec repli automatique en polling côté client.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { createPush } = require('./push.js');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.SHOWSYNC_DATA || path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'state.json');

const POSTES = ['Régie', 'Éclairage', 'Pyro', 'Scène-Son', 'Coordination'];
const SECTIONS = ['Introduction', 'Présentation', 'Live', 'Questions', 'Outro'];
const ZONES = {
  paris: { label: 'Paris', tz: 'Europe/Paris' },
  mq: { label: 'Martinique', tz: 'America/Martinique' },
  'mq-1': { label: 'Martinique -1h', tz: 'Etc/GMT+5' },
  'mq+1': { label: 'Martinique +1h', tz: 'Etc/GMT+3' },
};
const SKIP_LATE_MS = 30000; // un top en retard de plus de 30 s (redémarrage serveur…) est marqué « passé », pas lancé
const ONLINE_MS = 12000;

const DEFAULTS = JSON.parse(fs.readFileSync(path.join(__dirname, 'shows.default.json'), 'utf8'));
const clone = (x) => JSON.parse(JSON.stringify(x));
// Check-list du Chef : lignes « avant le show » à cocher, jamais envoyées aux postes ni lancées. Par défaut : les titres « Check… ».
const isCheck = (x) => (x.check === undefined ? /^\s*check/i.test(x.title || '') : !!x.check);
for (const x of DEFAULTS.pre) x.check = isCheck(x);

/* ---------------- Fuseaux horaires (sans librairie) ---------------- */
const fmtCache = {};
function tzParts(ms, tz) {
  if (!fmtCache[tz]) fmtCache[tz] = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = {};
  for (const x of fmtCache[tz].formatToParts(new Date(ms))) p[x.type] = x.value;
  return p;
}
function tzOffset(ms, tz) {
  const p = tzParts(ms, tz);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}
function zonedToMs(dateStr, hm, tz) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [h, mi] = String(hm || '20:00').split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h || 0, mi || 0, 0);
  const off = tzOffset(guess, tz);
  let ms = guess - off;
  const off2 = tzOffset(ms, tz);
  if (off2 !== off) ms = guess - off2;
  return ms;
}
function todayIn(tz, ms = Date.now()) { const p = tzParts(ms, tz); return `${p.year}-${p.month}-${p.day}`; }
// Heure d'un top ou d'une note : HH:MM ou HH:MM:SS
const validTime = (s) => typeof s === 'string' && /^\d{1,2}:\d{2}(:\d{2})?$/.test(s);
const validHM = (s) => typeof s === 'string' && /^\d{1,2}:\d{2}$/.test(s);
const validDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

/* ---------------- Données ---------------- */
function opsForOwner(owner) {
  const o = String(owner || '').toLowerCase();
  if (o.includes('éclairage') || o.includes('eclairage') || o.includes('lumi')) return ['Éclairage'];
  if (o.includes('pyro')) return ['Pyro'];
  if (o.includes('scène') || o.includes('scene')) return ['Scène-Son'];
  if (o.includes('coord')) return ['Coordination'];
  if (o.includes('manuel') || o.includes('gilles')) return ['Coordination', 'Régie'];
  if (o.includes('équipe') || o.includes('equipe') || o.includes('tous')) return [...POSTES];
  return ['Régie'];
}
function cleanOps(arr, owner) {
  const ops = Array.isArray(arr) ? arr.filter((x) => POSTES.includes(x)) : [];
  return ops.length ? ops : opsForOwner(owner);
}
const isHex = (c) => /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(c || '');
const NOTE_COLOR = '#f5b301';
// Une note peut n'avoir aucun poste ; un top en a toujours au moins un
const opsOf = (x, owner) => (x.mark && Array.isArray(x.operators) ? x.operators.filter((o) => POSTES.includes(o)) : cleanOps(x.operators, owner));
function normTop(x, i, prefix, isPre) {
  const owner = String(x.owner || (isPre ? 'Régie' : 'Régie son')).slice(0, 80);
  const goBy = POSTES.includes(x.goBy) && !(x.free && !x.mark) && !(isPre && isCheck(x)) ? x.goBy : null; // poste qui donne le GO de ce top
  const operators = opsOf(x, owner);
  return {
    id: String(x.id || `${prefix}-${i}-${crypto.randomBytes(3).toString('hex')}`).slice(0, 80),
    offset: Number.isFinite(+x.offset) ? Math.round(+x.offset) : i * 90,
    title: String(x.title || `${isPre ? 'Pré' : 'Top'} ${i + 1}`).slice(0, 120),
    owner,
    duration: Math.max(1, Math.round(+x.duration || (isPre ? 30 : 90))),
    color: isHex(x.color) ? x.color : (isPre ? '#111827' : '#7c3aed'),
    note: String(x.note || '').slice(0, 120),
    operators: goBy && !operators.includes(goBy) ? [...operators, goBy] : operators,
    ...(goBy ? { goBy } : {}),
    ...(isPre && isCheck(x) ? {} : { finBy: POSTES.includes(x.finBy) ? x.finBy : null }), // qui donne le FIN OK : un poste, ou personne (Chef / AUTO)
    ...(x.chain && !goBy && !isPre && !x.mark && !x.free ? { chain: true } : {}), // enchaîné : part dès le FIN OK du top d'avant
    ...(Number.isInteger(x.section) && x.section >= 0 && x.section < 5 ? { section: x.section } : {}),
    ...(x.custom ? { custom: true } : {}),
    ...(isPre ? { check: isCheck(x), ...(isCheck(x) && x.noHour ? { noHour: true } : {}) } : {}),
    // Note : un vrai top (décompte, GO aux postes cochés, aucun poste possible), affiché en étiquette sur la timeline, sans bloc ni durée
    // (markColor : couleur de l'étiquette, à part de celle du bloc, pour retrouver cette dernière si la note redevient un top)
    ...(x.mark && !isPre ? { mark: true } : {}),
    ...(isHex(x.markColor) ? { markColor: x.markColor } : {}),
    // Top sans temps : donné à la main par le Chef, jamais de compte à rebours. noHour : même pas d'heure indicative.
    ...(x.free && !x.mark && !(isPre && isCheck(x)) ? { free: true, ...(x.noHour ? { noHour: true } : {}) } : {}),
  };
}
// Un top enchaîné ⚡ a besoin d'un FIN OK : s'il n'y a personne sur le top d'avant, on y met son poste
function ensureFin(prog) {
  const all = [...prog].sort((a, b) => a.offset - b.offset).filter((x) => !x.free), l = all.filter((x) => !x.mark);
  l.forEach((x, i) => {
    const p = l[i - 1], avant = all.filter((y) => y.offset < x.offset - 1).pop(); // une note juste avant peut aussi donner la fin
    if (x.chain && p && !p.finBy && !(avant && avant.mark && avant.finBy)) p.finBy = p.goBy || cleanOps(p.operators, p.owner)[0];
  });
}
// Shows d'avant ce réglage : FIN OK seulement là où il servait déjà (top suivant ⚡, ou confié à un poste du top)
function migrateFin(prog) {
  const l = [...prog].sort((a, b) => a.offset - b.offset).filter((x) => !x.mark && !x.free);
  l.forEach((x, i) => { if (x.finBy === undefined) { const n = l[i + 1]; x.finBy = n && n.goBy && (x.operators || []).includes(n.goBy) ? n.goBy : null; } });
  ensureFin(prog);
}
function defaultShows() {
  return DEFAULTS.shows.map((s) => ({ ...clone(s), date: '', pre: clone(DEFAULTS.pre) }));
}
function newRuntime() {
  return { checks: {}, fin: {}, seek: null, armed: null, goFrom: null, chain: null, reel: null, reelMiss: null, go: null, goBefore: null, startMs: null, shift: {}, fired: {}, skipped: {}, done: {}, standby: {}, missing: {}, checked: {}, delays: [], launched: null, hold: null, chronoStart: null, paused: false, pausedAt: null, pausedFor: null, mode: 'auto', run: 'live' };
}

let db = { shows: defaultShows(), currentShowId: 'cloture', zone: 'paris', settings: { showReal: true, boucans: true, requireStandby: false, manualStart: false }, rt: newRuntime() };
let test = null; // { anchor, fired, launched, done, standby, skipped, hold, checked, missing, prevMode }
let lastSync = null; // { at, by }

try {
  const saved = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  if (saved && Array.isArray(saved.shows) && saved.shows.length) db = { ...db, ...saved, settings: { ...db.settings, ...(saved.settings || {}) }, rt: { ...newRuntime(), ...(saved.rt || {}) } };
  for (const s of db.shows) migrateFin(s.prog || []);
  for (const s of db.shows) for (const x of s.pre || []) if (x.check === undefined) x.check = isCheck(x); // shows d'avant la check-list
  if (db.rt.hold && db.shows.some((s) => (s.pre || []).some((x) => x.check && x.id === db.rt.hold.topId))) db.rt.hold = null;
  if (db.rt.paused && db.rt.pausedFor === 'test') { db.rt.paused = false; db.rt.pausedAt = null; db.rt.pausedFor = null; } // redémarrage pendant un show test
  db.settings.requireStandby = false; // plus de bouton : en AUTO tout s'enchaîne ; pour retenir un top, « Chef prend la main »
  delete db.settings.showDay; // ancien réglage « Jour du show » : sa case n'existe plus, il bloquait l'AUTO et l'attente à T-10
  console.log('[showsync] état rechargé depuis', DATA_FILE);
} catch { /* premier démarrage */ }

const cur = () => db.shows.find((s) => s.id === db.currentShowId) || db.shows[0];
const zoneInfo = () => ZONES[db.zone] || ZONES.paris;

function anchorShow() {
  const s = cur();
  const tz = zoneInfo().tz;
  db.rt.startMs = zonedToMs(validDate(s.date) ? s.date : todayIn(tz), validHM(s.start) ? s.start : '20:00', tz);
}
/* SHOW RÉEL : armé à l'avance, le show part tout seul à l'heure prévue du premier top (T-10 compris). */
function anchorReel(now) {
  anchorShow();
  // Tops d'avant le show déjà passés : on ne les attend plus, le premier est le suivant
  const first = () => { for (const t of buildTops()) if (t.pre && isPending(t) && t.target - now < 10000 && now - t.target < 12 * 3600000) db.rt.skipped[t.id] = now; return nextTop(buildTops()); };
  // Sans date : le prochain passage de cette heure (un show à 00:10 armé à 23:50, c'est demain)
  if (!validDate(cur().date)) { const t = buildTops().find((x) => !x.free && !x.pre); if (t && now - t.target > 12 * 3600000) { const tz = zoneInfo().tz; db.rt.startMs = zonedToMs(todayIn(tz, now + 86400000), validHM(cur().start) ? cur().start : '20:00', tz); } }
  return first();
}
function resetRuntime() {
  const keepMode = db.rt.mode;
  db.rt = newRuntime();
  db.rt.mode = keepMode;
  test = null;
  anchorShow();
}
if (!db.rt.startMs) resetRuntime();

/* ---------------- Séquence des tops ---------------- */
function buildTops() {
  const s = cur();
  const start = db.rt.startMs;
  const list = [];
  (s.pre || []).filter((r) => !r.check).forEach((r) => list.push({ r, pre: true, sec: 0 }));
  (s.prog || []).forEach((r, j) => list.push({ r, pre: false, sec: Math.min(1 + j, 4) }));
  const tops = list
    .map(({ r, pre, sec }, k) => ({
      id: r.id, title: r.title, owner: r.owner, note: r.note || '', color: r.mark ? r.markColor || NOTE_COLOR : r.color, duration: r.duration,
      operators: opsOf(r, r.owner), section: Number.isInteger(r.section) ? r.section : sec,
      pre, mark: !!r.mark, custom: !!r.custom, goBy: (!r.free && r.goBy) || null, finBy: r.finBy || null, chain: !pre && !r.free && !r.mark && !r.goBy && !!r.chain, free: !!r.free, noHour: !!r.noHour, offset: r.offset, base: start + r.offset * 1000, k,
    }))
    .sort((a, b) => a.base - b.base || !!b.goBy - !!a.goBy || a.k - b.k); // à la même seconde, le top dont un poste donne le GO passe devant
  tops.forEach((t, i) => { t.index = i; t.target = t.base + (db.rt.shift[t.id] || 0); delete t.k; });
  // finId / fin : le top dont on attend le FIN OK, et de qui (deux tops à la même seconde partagent le leur)
  // prevFins : les FIN OK dont dépend ce top : celui du top d'avant, et celui de la note juste avant
  // goFin : sans GO confié ni ⚡, c'est celui qui donne la fin qui lance
  const items = tops.filter((t) => !t.free), blocks = items.filter((t) => !t.mark), near = (a, b) => Math.abs(a.base - b.base) <= 1000;
  for (const t of blocks) { const f = t.finBy ? t : blocks.find((x) => x.finBy && near(x, t)); t.fin = f ? f.finBy : null; t.finId = f ? f.id : t.id; }
  const src = (x) => ({ id: x.id, by: x.finBy, title: x.title });
  for (const t of items) {
    const before = items.filter((x) => x.base < t.base - 1000), last = before[before.length - 1];
    const group = items.filter((x) => near(x, t)), out = [];
    if (group.some((x) => !x.mark)) { const p = before.filter((x) => !x.mark).pop(); const f = p && p.fin && blocks.find((x) => x.id === p.finId); if (f) out.push(src(f)); }
    if (last) for (const x of before) if (x.mark && x.finBy && near(x, last)) out.push(src(x));
    t.prevFins = out;
    const lead = out[out.length - 1];
    t.goFin = lead && !group.some((x) => x.goBy || x.chain) ? lead.by : null;
  }
  for (const t of tops) if (t.free) t.prevFins = [];
  return tops;
}
// En attente dans la conduite minutée (les tops sans temps n'en font pas partie : ils ne bloquent et ne décalent rien).
const isPending = (t) => !t.free && !db.rt.fired[t.id] && !db.rt.skipped[t.id];
function nextTop(tops) { return tops.find(isPending); }
function shiftFrom(tops, fromIndex, deltaMs) {
  if (!deltaMs) return;
  for (const t of tops) if (t.index >= fromIndex && isPending(t)) db.rt.shift[t.id] = (db.rt.shift[t.id] || 0) + deltaMs;
}

/* GO confié à un poste : le top s'arrête à T-10 (AUTO ou pas) et attend le GO de ce poste.
   Les tops prévus à la même seconde partent ensemble : ils attendent et suivent le même GO. */
const sameTime = (a, b) => Math.abs(a.target - b.target) <= 1000;
function launcherOf(tops, t) {
  if (!t || db.rt.mode === 'manuel') return null; // Chef prend la main : le GO est à lui, quoi qu'il arrive
  const g = t.goBy ? t : tops.find((x) => x.goBy && isPending(x) && sameTime(x, t));
  if (g) return g.goBy;
  // Pas de GO confié : après un top (ou une note) fini par un poste, c'est ce poste qui lance la suite
  if (tops.some((x) => x.chain && isPending(x) && sameTime(x, t))) return null;
  const f = (t.prevFins || []).filter((x) => db.rt.fired[x.id]);
  return f.length ? f[f.length - 1].by : null;
}
// Les FIN OK encore attendus avant ce top. Le standby donné par ce poste sur ce top en fait office ; sa fin sur un élément plus récent aussi.
const finGiven = (id, by) => !!(db.rt.fin[id] || {})[by];
function missFin(tops, t) {
  if (!t) return [];
  const l = (t.prevFins || []).filter((x) => db.rt.fired[x.id]);
  return l.filter((x, i) => !l.slice(i).some((y) => y.by === x.by && finGiven(y.id, y.by)) && !tops.some((y) => isPending(y) && sameTime(y, t) && ownStandby(y, x.by)));
}
// Le FIN OK du top en cours est donné (s'il en faut un), et le poste qui a le GO a donné son standby (son FIN OK en vaut un) :
// le top ne s'arrête pas à T-10.
// Un standby validé par le Chef ne compte pas : il ne vaut pas le GO de ce poste.
const goReady = (tops, t) => tops.filter((x) => x.goBy && isPending(x) && (x.id === t.id || sameTime(x, t)))
  .every((x) => { const s = (db.rt.standby[x.id] || {})[x.goBy]; return s && s.by !== 'chef'; }) && !missFin(tops, t).length;
/* Enchaînement : ce top part dès que les postes du top d'avant ont donné FIN OK (T-10 puis GO), en AUTO comme en Chef,
   sans standby. Seule la pause l'arrête. FIN OK pas encore donné à T-10 : il l'attend. */
const chained = (tops, t) => !!t && db.rt.mode !== 'manuel' && !launcherOf(tops, t) && (t.chain || tops.some((x) => x.chain && isPending(x) && sameTime(x, t)));
const waitFin = (tops, t) => (chained(tops, t) ? missFin(tops, t).map((x) => x.by) : []);
function runChain(tops, now) {
  const rt = db.rt, n = tops.find((t) => t.id === rt.chain.to);
  if (!n || rt.mode === 'manuel' || nextBlock(tops) !== n || !n.chain || launcherOf(tops, n) || missFin(tops, n).length) { rt.chain = null; return; }
  const notes = tops.filter((t) => t.mark && isPending(t) && t.index < n.index);
  if (notes.some((t) => launcherOf(tops, t))) return; // une note attend encore le GO d'un poste
  rt.chain = null;
  if (rt.hold || n.target - now > 10000) {
    const at = now + 10000;
    shiftFrom(tops, n.index, at - n.target);
    for (const t of notes) rt.shift[t.id] = (rt.shift[t.id] || 0) + at - t.target; // les notes d'ici là partent avec
  }
  rt.hold = null; rt.armed = n.id; rt.checked[n.id] = true; rt.goFrom = { topId: n.id, by: 'fin', at: now };
  changed();
}
const isArmed = (tops, t) => { const a = db.rt.armed && tops.find((x) => x.id === db.rt.armed); return !!a && (a.id === t.id || sameTime(a, t)); };
// Le Chef change le poste qui lance pendant que le top attend : l'attente continue, sous la nouvelle main
function refreshHold() {
  const h = db.rt.hold;
  if (!h) return;
  const tops = buildTops(), t = tops.find((x) => x.id === h.topId);
  if (!t || t.free) { db.rt.hold = null; return; }
  h.index = t.index; h.by = launcherOf(tops, t); if (!h.by) delete h.retenu;
  h.reason = h.by ? 'poste' : waitFin(tops, t).length ? 'fin' : ['poste', 'fin'].includes(h.reason) ? 'manuel' : h.reason;
}

/* ---------------- Actions du moteur ---------------- */
const DEPART = /TOP D[ÉE]PART/i;
function fire(t, now) {
  db.rt.fired[t.id] = now;
  db.rt.launched = { id: t.id, at: now };
  if (!db.rt.chronoStart && (DEPART.test(t.title) || !t.pre)) db.rt.chronoStart = now; // chrono du show
}
function fireFree(t, now) {
  // Top sans temps : part tout de suite, sans toucher au chrono, au mode, à la pause ni aux autres tops.
  const rt = test || db.rt;
  rt.fired[t.id] = now;
  rt.launched = { id: t.id, at: now };
  delete rt.done[t.id];
  delete db.rt.fin[t.id];
}
function launchTop(tops, t, now) {
  // « Lancer ce top » : re-time ce top à maintenant et décale les suivants du retard.
  for (const x of tops) if (x.index < t.index && isPending(x)) db.rt.skipped[x.id] = now;
  const late = now - t.target;
  // Premier lancement du show : toute la conduite se cale sur ce départ, même en avance. Ensuite : seulement le retard.
  if (late > 0 || (!started() && (DEPART.test(t.title) || !t.pre))) shiftFrom(tops, t.index + 1, late);
  db.rt.shift[t.id] = now - t.base; // son heure réelle = maintenant (chrono « en cours », fin prévue)
  delete db.rt.fin[t.id];
  db.rt.hold = null;
  db.rt.run = 'live';
  fire(t, now);
}
function nextTest(tops) { return tops.find((t) => !t.free && !test.fired[t.id] && !test.skipped[t.id]); }
function relaunch(tops, now, by) {
  if (test) {
    // En test : même règle, l'heure du show repart 10 s avant le top retenu et tout le reste suit.
    const n = nextTest(tops);
    db.rt.mode = 'auto';
    test.hold = null;
    if (n) { test.anchor = now + 10000 - n.offset * 1000; test.checked[n.id] = true; }
    return;
  }
  // MANUEL : « RELANCER LE TOP » → repart de T-10 et repasse en AUTO.
  // Show retenu pour un standby manquant : on repasse en AUTO. « Chef prend la main » choisi par le Chef : on y reste.
  const nxt = nextTop(tops);
  if (nxt && !db.rt.hold && db.rt.armed === nxt.id && nxt.target - now <= 10000) return; // déjà en décompte
  if (db.rt.hold && db.rt.hold.reason === 'standby') db.rt.mode = 'auto';
  db.rt.run = 'live';
  if (!nxt) { db.rt.hold = null; return; }
  shiftFrom(tops, nxt.index, now + 10000 - nxt.target);
  db.rt.goFrom = { topId: nxt.id, by: by || 'chef', at: now };
  db.rt.armed = nxt.id; db.rt.checked[nxt.id] = true; // le Chef a repris : pas de nouveau contrôle standby
  db.rt.hold = null;
}
function setPaused(p, now) {
  const rt = db.rt;
  if (p === rt.paused) return;
  if (p) { rt.paused = true; rt.pausedAt = now; rt.pausedFor = test ? 'test' : 'live'; return; }
  const delta = now - (rt.pausedAt || now);
  if (rt.pausedFor === 'test' && test) { test.anchor += delta; if (test.hold) test.hold.start += delta; }
  if (rt.pausedFor === 'live') {
    const tops = buildTops();
    for (const t of tops) if (!t.free) rt.shift[t.id] = (rt.shift[t.id] || 0) + delta;
    if (rt.hold) rt.hold.start += delta;
    if (rt.chronoStart) rt.chronoStart += delta;
  }
  rt.paused = false; rt.pausedAt = null; rt.pausedFor = null;
}
function startTest(now) {
  // Show test : répétition aux délais réels avec la même conduite que le vrai show. Le temps reste figé au début
  // jusqu'à GO SHOW, ou jusqu'à ce que le Chef lance un top : l'heure du show saute alors à ce top et les suivants se recalent dessus.
  if (db.rt.paused) setPaused(false, now);
  db.rt.delays = [];
  const prog = buildTops().filter((t) => !t.free);
  const first = prog.length ? prog[0].offset : 0;
  test = { real: true, anchor: now - first * 1000, fired: {}, skipped: {}, launched: null, done: {}, standby: {}, hold: null, checked: {}, missing: {}, go: null, prevMode: test ? test.prevMode : db.rt.mode };
  setPaused(true, now);
}
function placeTest(tops, t, now) {
  // Place le show test sur un top : ceux d'avant sont passés, lui et les suivants sont à venir.
  for (const x of tops) {
    if (x.free) continue;
    delete test.skipped[x.id]; delete test.checked[x.id]; delete test.missing[x.id];
    if (x.index >= t.index) { delete test.fired[x.id]; delete test.done[x.id]; delete test.standby[x.id]; }
    else if (!test.fired[x.id]) test.skipped[x.id] = now;
  }
  test.hold = null;
}
function jumpTest(tops, t, now) {
  placeTest(tops, t, now);
  test.anchor = now - t.offset * 1000;
  test.fired[t.id] = now; test.launched = { id: t.id, at: now };
}
/* GO SHOW : le seul départ du show, en vrai comme en test. Décompte T-10 sur tous les postes, puis le premier top part
   quoi qu'il arrive (heure, standby, mode) et toute la conduite se cale dessus. topId = top choisi sur la timeline : on repart de là. */
const started = () => (test ? !!(test.go || test.launched) : !!(db.rt.go || db.rt.chronoStart));
function goArm(rt, t, before) {
  rt.armed = t.id; rt.checked[t.id] = true; rt.hold = null; rt.run = 'live'; rt.go = { topId: t.id }; rt.goBefore = before;
  return { ok: true };
}
function goShow(now, topId, at = now + 10000, auto = false) {
  db.rt.reel = null; db.rt.reelMiss = null; // parti, ou annulé ensuite : plus de départ automatique
  const before = test ? null : clone({ ...db.rt, goBefore: null }); // pour « Annuler »
  if (db.rt.paused) setPaused(false, now);
  const tops = buildTops();
  const rt = db.rt;
  if (test) {
    const t = (topId && tops.find((x) => x.id === topId && !x.free)) || nextTest(tops);
    if (!t) return { ok: false, msg: 'Aucun top à lancer' };
    placeTest(tops, t, now);
    test.anchor = now + 10000 - t.offset * 1000;
    test.launched = null; test.checked[t.id] = true; test.go = { topId: t.id };
    rt.mode = 'auto';
    return { ok: true };
  }
  if (topId) {
    // Top choisi sur la timeline : T-10 puis la conduite repart de là, en avant comme en arrière.
    const t = tops.find((x) => x.id === topId && !x.free);
    if (!t) return { ok: false, msg: 'Top introuvable' };
    for (const x of tops) {
      if (x.free) continue;
      if (x.index < t.index) { if (!rt.fired[x.id]) rt.skipped[x.id] = now; continue; }
      for (const m of [rt.fired, rt.skipped, rt.done, rt.standby, rt.checked, rt.missing, rt.fin]) delete m[x.id];
      rt.shift[x.id] = now + 10000 - t.base;
    }
    const depart = tops.find((x) => !x.free && (DEPART.test(x.title) || !x.pre));
    rt.chronoStart = depart && t.index > depart.index ? now + 10000 - (t.base - depart.base) : null;
    rt.launched = null;
    return goArm(rt, t, before);
  }
  if (started()) return { ok: false, msg: 'Le show est déjà lancé (Reset pour repartir du début)' };
  if (!auto) rt.skipped = {};
  const t = nextTop(tops);
  if (!t) return { ok: false, msg: 'Aucun top à lancer' };
  shiftFrom(tops, 0, at - t.target);
  return goArm(rt, t, before);
}
/* Barre de la timeline : place le show à une position de la conduite (en secondes), sans lancer de top.
   Jamais à moins de 10 s du top suivant : les postes ont toujours leur T-10. */
function seekShow(now, pos) {
  if (test || !started()) return { ok: false, msg: 'Lance d’abord le show avec GO SHOW' };
  const rt = db.rt;
  const tops = buildTops().filter((t) => !t.free);
  const prog = tops.filter((t) => !t.pre);
  if (!Number.isFinite(pos) || !prog.length || goView(tops, rt.fired)) return { ok: false, msg: 'Impossible pendant le décompte' };
  const last = prog[prog.length - 1];
  let p = Math.min(Math.max(pos, prog[0].offset), last.offset + last.duration);
  const nxt = tops.find((t) => t.offset > p);
  if (nxt) { const cur = tops.filter((t) => t.offset <= p).pop(); p = Math.max(cur ? cur.offset : p, Math.min(p, nxt.offset - 10)); }
  const before = clone({ ...rt, goBefore: null, seek: null });
  const ref = rt.paused && rt.pausedAt ? rt.pausedAt : now; // en pause : on déplace, et ça reste en pause
  for (const t of tops) {
    rt.shift[t.id] = ref + (t.offset - p) * 1000 - t.base;
    delete rt.checked[t.id]; delete rt.missing[t.id];
    if (t.offset <= p) { if (!rt.fired[t.id]) rt.skipped[t.id] = now; continue; }
    if (rt.fired[t.id] || rt.skipped[t.id]) { delete rt.fired[t.id]; delete rt.skipped[t.id]; delete rt.done[t.id]; delete rt.standby[t.id]; delete rt.fin[t.id]; }
  }
  const depart = tops.find((t) => DEPART.test(t.title) || !t.pre);
  rt.chronoStart = ref - (p - depart.offset) * 1000;
  rt.launched = null; rt.hold = null; rt.armed = null; rt.run = 'live'; rt.go = { topId: null }; rt.goBefore = null;
  rt.seek = { at: now, pos: p, before };
  return { ok: true };
}
function stopTest() {
  if (db.rt.paused && db.rt.pausedFor === 'test') { db.rt.paused = false; db.rt.pausedAt = null; db.rt.pausedFor = null; }
  if (test) db.rt.mode = test.prevMode;
  test = null;
  // Sortie du show test : le show réel repart proprement, au premier top (rien de consommé par le test). La check-list reste cochée.
  const checks = db.rt.checks;
  resetRuntime();
  db.rt.checks = checks;
}

/* Top en cours : le dernier parti avant le prochain (les notes ne comptent pas : le concert continue). Ses postes donnent « FIN OK » à la fin prévue ; ça vaut standby. */
function currentTop(tops) {
  if (test || !started()) return null;
  const list = tops.filter((t) => !t.free && !t.mark), n = list.findIndex(isPending);
  return (n < 0 ? list[list.length - 1] : list[n - 1]) || null;
}
const nextBlock = (tops) => tops.find((t) => isPending(t) && !t.mark); // prochain top hors notes
// Le standby donné par ce poste sur le top suivant fait office de FIN OK (mais il ne lance rien avant l'heure)
const ownStandby = (t, op) => { const s = t && (db.rt.standby[t.id] || {})[op]; return !!s && s.by !== 'chef'; };

function tick() {
  const now = Date.now();
  const rt = db.rt;
  if (rt.paused) return;
  const tops = buildTops();
  if (test) {
    if (test.hold) return; // retenu à T-10 : rien n'avance avant la validation du Chef
    const n = nextTest(tops);
    const target = n && test.anchor + n.offset * 1000;
    if (n && target - now <= 10000 && !test.checked[n.id]) {
      const missing = n.operators.filter((op) => !(test.standby[n.id] || {})[op]);
      if (missing.length) test.missing[n.id] = missing;
      const reason = rt.mode === 'manuel' ? 'manuel' : missing.length && db.settings.requireStandby ? 'standby' : null;
      if (reason) { rt.mode = 'manuel'; test.hold = { topId: n.id, start: target - 10000, reason }; } else test.checked[n.id] = true;
      changed();
      if (reason) return;
    }
    const mine = tops.filter((t) => !t.free);
    let firedOne = false;
    for (const top of mine) {
      if (test.fired[top.id] || test.skipped[top.id]) continue;
      if (test.anchor + top.offset * 1000 <= now) {
        if (!test.checked[top.id]) break; // le contrôle des standby passe avant
        test.fired[top.id] = now; test.launched = { id: top.id, at: now }; firedOne = true;
      } else break;
    }
    if (firedOne) changed();
    return; // le test dure jusqu'à ce que le Chef le quitte
  }
  if (!started()) { // rien ne part seul avant GO SHOW, sauf SHOW RÉEL armé
    if (!rt.reel) return;
    const t = nextTop(tops), left = t ? t.target - now : -Infinity;
    if (left > 10000) return;
    if (left > -SKIP_LATE_MS) goShow(now, null, left > 9000 ? t.target : now + 10000, true); // serveur en retard de quelques secondes : T-10 complet quand même
    else { rt.reel = null; rt.reelMiss = now; } // heure ratée (serveur éteint…) : jamais de départ surprise
    changed();
    return;
  }
  if (rt.run === 'live' && rt.chain) { runChain(tops, now); return; }
  if (rt.run !== 'live' || rt.hold) return;
  const nxt = nextTop(tops);
  if (!nxt) return;
  const rem = nxt.target - now;
  if (rem <= 10000 && rem > -SKIP_LATE_MS) {
    if (launcherOf(tops, nxt) && !isArmed(tops, nxt) && goReady(tops, nxt)) { // il passe T-10 tout seul, le poste peut encore le retenir
      rt.armed = nxt.id; rt.goFrom = { topId: nxt.id, by: launcherOf(tops, nxt), at: now, auto: true }; changed();
    }
    const by = launcherOf(tops, nxt), suite = chained(tops, nxt);
    if ((by || (suite ? waitFin(tops, nxt).length : rt.mode === 'manuel')) && !isArmed(tops, nxt)) { rt.hold = { topId: nxt.id, index: nxt.index, start: nxt.target - 10000, reason: by ? 'poste' : suite ? 'fin' : 'manuel', by }; changed(); return; }
    if (!rt.checked[nxt.id]) {
      rt.checked[nxt.id] = true;
      const noStandby = nxt.operators.filter((op) => !(rt.standby[nxt.id] || {})[op]);
      // Une note posée pendant un top n'attend pas sa fin ; à partir de la fin prévue, si
      const missing = [...new Set([...noStandby, ...missFin(tops, nxt).map((x) => x.by)])];
      if (missing.length) rt.missing[nxt.id] = missing;
      if (missing.length && db.settings.requireStandby) {
        rt.mode = 'manuel';
        rt.hold = { topId: nxt.id, index: nxt.index, start: nxt.target - 10000, reason: 'standby' };
        changed();
        return;
      }
      changed();
    }
  }
  if (rem <= 0) {
    if (rem < -SKIP_LATE_MS) rt.skipped[nxt.id] = now; else fire(nxt, now);
    changed();
  }
}

/* ---------------- Alertes des postes : bip et vibration sur la page, notification même téléphone verrouillé ---------------- */
let push = null;
try { push = createPush(DATA_DIR, process.env.SHOWSYNC_PUSH_TEST); } catch (e) { console.error('[showsync] notifications indisponibles :', e.message); }
let alerts = null; // clé -> { key, poste, title, body }
const duree = (s) => (s >= 60 ? `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}` : `${s} s`);
function currentAlerts(now) {
  const rt = db.rt, out = new Map();
  if (test || rt.run !== 'live' || !(started() || rt.reel)) return out;
  const tops = buildTops(), add = (poste, key, title, body) => { const k = `${key}|${poste}`; out.set(k, (alerts && alerts.get(k)) || { key: k, poste, title, body }); };
  if (!goView(tops, rt.fired)) for (const t of tops) {
    if (t.free || (t.chain && rt.mode !== 'manuel') || !isPending(t)) continue;
    const left = Math.ceil((t.target + (rt.hold && t.index >= rt.hold.index ? now - rt.hold.start : 0) - now) / 1000);
    if (left <= 0 || left > 120) continue;
    for (const op of t.operators) {
      if ((rt.standby[t.id] || {})[op] || (rt.hold && rt.hold.by === op)) continue;
      add(op, `sb|${t.id}`, `🟠 STANDBY demandé : ${t.title}`, `Dans ${duree(left)}. Ouvre ShowSync et donne ton STANDBY.`);
      if (left <= 20) add(op, `sb2|${t.id}`, `🔴 STANDBY urgent : ${t.title}`, `Dans ${duree(left)} et pas encore de STANDBY.`);
    }
  }
  for (const e of endsView(tops)) {
    const left = e.endAt === null ? null : Math.ceil((e.endAt - now) / 1000);
    if (e.done || (rt.hold && rt.hold.by === e.by && e.auto) || (left !== null && !(left <= 60 && (now - e.at >= 8000 || left <= 10)))) continue;
    add(e.by, `fin|${e.id}`, `🏁 FIN OK demandé : ${e.title}`, 'Ouvre ShowSync et appuie sur FIN OK quand c’est fini.');
  }
  if (rt.hold && rt.hold.by) { const t = tops.find((x) => x.id === rt.hold.topId); if (t) add(rt.hold.by, `go|${t.id}`, `🎯 À toi de lancer : ${t.title}`, 'Tout le monde attend ton GO TOP.'); }
  return out;
}
setInterval(() => {
  if (db.rt.paused) return; // en pause : rien de nouveau, et rien n'est redemandé à la reprise
  const next = currentAlerts(Date.now()), first = !alerts, old = alerts || new Map();
  const fresh = [...next.values()].filter((a) => !old.has(a.key));
  const same = !fresh.length && next.size === old.size;
  alerts = next;
  if (push && !first) for (const a of fresh) push.send(a.poste, { key: a.key, title: a.title, body: a.body }).catch(() => {});
  if (!same) changed();
}, 500);

/* ---------------- Clients / présence ---------------- */
const presence = new Map(); // cid -> { role, poste, lastSeen, rtt }
const sse = new Set(); // { cid, role, poste, res }
function touch(cid, role, poste, rtt) {
  if (!cid) return;
  const p = presence.get(cid) || {};
  presence.set(cid, { role: role || p.role, poste: POSTES.includes(poste) ? poste : (role === 'operateur' ? p.poste : null), lastSeen: Date.now(), rtt: Number.isFinite(rtt) ? rtt : p.rtt });
}
function clientsSummary() {
  const now = Date.now();
  const live = [...presence.values()].filter((p) => now - p.lastSeen < ONLINE_MS);
  const postes = {};
  for (const op of POSTES) {
    const list = live.filter((p) => p.role === 'operateur' && p.poste === op);
    const best = list.sort((a, b) => (a.rtt ?? 9e9) - (b.rtt ?? 9e9))[0];
    postes[op] = best ? { connected: true, rtt: best.rtt ?? null, age: now - best.lastSeen, n: list.length } : { connected: false };
  }
  return { count: live.length, chef: live.filter((p) => p.role === 'chef').length, operateurs: live.filter((p) => p.role === 'operateur').length, postes };
}
setInterval(() => { const now = Date.now(); for (const [k, p] of presence) if (now - p.lastSeen > 5 * 60000) presence.delete(k); }, 60000);

// Top en cours, envoyé à tous : chrono « depuis… », et fin prévue pour le FIN OK
function currentView(tops) {
  const c = currentTop(tops);
  if (!c) return null;
  const nxt = nextBlock(tops), end = c.target + c.duration * 1000;
  // Temps mort : un trou est prévu avant le top suivant, et le top en cours est fini (FIN OK de tous ses postes, ou fin prévue s'il a été sauté)
  const hole = nxt && nxt.offset - (c.offset + c.duration) >= 1;
  const fin = db.rt.fin[c.finId] || {}, real = !!db.rt.fired[c.id] && !!c.fin, done = real && fin[c.fin];
  const deadAt = !hole || (real && !done && missFin(tops, nxt).some((x) => x.id === c.finId)) ? null : done ? done.at : end;
  return { deadAt, topId: c.id, title: c.title, at: c.target, endAt: nxt ? Math.min(end, nxt.target) : end, need: real ? [c.fin] : [], fin };
}
// Les FIN OK en cours : top en cours, notes et tops sans temps partis. Chacun reste jusqu'au départ de ce qui le suit.
function endsView(tops) {
  if (test || !started()) return [];
  const rt = db.rt, c = currentTop(tops), cv = currentView(tops), out = [];
  for (const t of tops) {
    if (!t.finBy || !rt.fired[t.id]) continue;
    const suite = t.free ? [] : tops.filter((x) => x.prevFins.some((y) => y.id === t.id));
    const libre = t.free || !tops.some((x) => x.prevFins && x.prevFins.some((y) => y.id === t.id)); // rien après lui : juste pour information
    const bloc = !t.free && !t.mark;
    if (bloc ? !c || c.finId !== t.id : !libre && !suite.some(isPending)) continue;
    const n = suite.find(isPending), done = (rt.fin[t.id] || {})[t.finBy] || null, chain = n && chained(tops, n) ? n : null;
    const office = !done && n && !chain && !missFin(tops, n).some((x) => x.id === t.id); // son standby sur la suite suffit
    if (office) continue;
    out.push({ id: t.id, by: t.finBy, title: t.title, at: t.free ? rt.fired[t.id] : t.target, endAt: bloc ? cv.endAt : null, done, suite: chain ? chain.title : null, auto: n && !chain && launcherOf(tops, n) === t.finBy ? n.title : null });
  }
  return out;
}
// Décompte GO SHOW en cours : envoyé à TOUS les postes, concernés ou non par le premier top
function goView(tops, fired) {
  const g = (test || db.rt).go;
  const t = g && tops.find((x) => x.id === g.topId);
  return t && !fired[t.id] && !(test || db.rt).skipped[t.id] ? { topId: t.id, title: t.title, at: t.target } : null;
}

// Postes dont le standby manque encore pour ce qui part avec le top retenu
function holdWait(tops) {
  const h = tops.find((t) => t.id === db.rt.hold.topId);
  if (db.rt.hold.reason === 'fin') return [...new Set(missFin(tops, h).map((x) => x.by))];
  return h ? POSTES.filter((op) => op !== db.rt.hold.by && tops.some((t) => isPending(t) && sameTime(t, h) && t.operators.includes(op) && !(db.rt.standby[t.id] || {})[op])) : [];
}

/* ---------------- Vue envoyée aux pages ---------------- */
function view(role, poste) {
  const now = Date.now();
  const tops = buildTops();
  const s = cur();
  const z = zoneInfo();
  let fired = db.rt.fired, launched = db.rt.launched, done = db.rt.done, standby = db.rt.standby;
  if (test) {
    tops.forEach((t) => { t.target = test.anchor + t.offset * 1000; });
    ({ fired, launched, done, standby } = test);
  }
  const nxt = tops.find((t) => !t.free && !fired[t.id] && !(test || db.rt).skipped[t.id]);
  // Ce top passera T-10 tout seul : FIN OK et standby nécessaires déjà donnés
  if (!test) for (const t of tops) t.ready = db.rt.mode !== 'manuel' && isPending(t) && !!(t.goBy || t.goFin) && t.prevFins.every((x) => !isPending(tops.find((y) => y.id === x.id)) || ownStandby(t, x.by)) && goReady(tops, t);
  const summary = clientsSummary();
  const v = {
    serverTime: now,
    role,
    show: { id: s.id, name: s.name, dateLabel: s.dateLabel, dateShort: s.dateShort || s.dateLabel, date: s.date || '', start: s.start, startMs: db.rt.startMs },
    zone: db.zone, zoneLabel: z.label, tz: z.tz,
    sections: SECTIONS, postes: POSTES,
    mode: db.rt.mode, run: db.rt.run, testActive: !!test, testReal: !!(test && test.real),
    paused: db.rt.paused, pausedAt: db.rt.pausedAt,
    hold: test ? (test.hold && { ...test.hold, index: tops.findIndex((t) => t.id === test.hold.topId) }) : db.rt.hold && { ...db.rt.hold, wait: holdWait(tops) },
    launcher: test ? null : launcherOf(tops, nxt), // poste qui donne le GO du prochain top
    given: !test && db.rt.goFrom && (db.rt.armed === db.rt.goFrom.topId) ? db.rt.goFrom : null, // GO donné, et par qui
    launched, fired, skipped: (test || db.rt).skipped, done, standby, missing: (test || db.rt).missing,
    nextIndex: nxt ? nxt.index : null,
    chronoStart: test ? test.anchor : db.rt.chronoStart,
    settings: db.settings,
    started: started(),
    go: goView(tops, fired),
    reel: !test && db.rt.reel && nxt && !started() ? { at: nxt.target, title: nxt.title } : null, // départ automatique armé
    reelMiss: db.rt.reelMiss,
    seek: role === 'chef' && db.rt.seek ? { at: db.rt.seek.at, pos: db.rt.seek.pos } : null,
    lastSync,
    chefConnected: summary.chef > 0,
    current: currentView(tops),
    ends: endsView(tops),
  };
  if (role === 'chef') {
    v.tops = tops;
    v.delays = db.rt.delays;
    v.checklist = (s.pre || []).filter((x) => x.check).map((x) => ({ id: x.id, title: x.title, note: x.note || '', noHour: !!x.noHour, at: db.rt.startMs + x.offset * 1000, done: db.rt.checks[x.id] || null }))
      .sort((a, b) => a.noHour - b.noHour || a.at - b.at);
    v.shows = db.shows.map((x) => ({ id: x.id, name: x.name, dateLabel: x.dateLabel, start: x.start }));
    v.showDef = s;
    v.clients = summary;
    v.zones = Object.entries(ZONES).map(([id, x]) => ({ id, label: x.label, tz: x.tz }));
  } else {
    // Page Opérateur : UNIQUEMENT les tops de son poste.
    const mine = POSTES.includes(poste) ? tops.filter((t) => t.operators.includes(poste) || t.goFin === poste) : []; // + ceux qu'il doit lancer après son FIN OK
    v.poste = poste || null;
    v.alerts = alerts ? [...alerts.values()].filter((a) => a.poste === poste) : [];
    v.tops = mine;
    v.delays = db.rt.delays.filter((d) => d.poste === poste);
    const ids = new Set(mine.map((t) => t.id));
    const pick = (m) => Object.fromEntries(Object.entries(m).filter(([k]) => ids.has(k)));
    Object.assign(v, { fired: pick(v.fired), skipped: pick(v.skipped), done: pick(v.done), standby: pick(v.standby), missing: pick(v.missing) });
    if (v.launched && !ids.has(v.launched.id)) v.launched = null;
  }
  return v;
}

/* ---------------- Diffusion + sauvegarde ---------------- */
let bTimer = null, sTimer = null;
function changed() {
  if (!bTimer) bTimer = setTimeout(() => { bTimer = null; broadcast(); }, 25);
  if (!sTimer) sTimer = setTimeout(() => { sTimer = null; save(); }, 400);
}
function sendTo(c, event, data) { try { c.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch { /* fermé */ } }
function broadcast() { for (const c of sse) sendTo(c, 'state', view(c.role, c.poste)); }
function save() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DATA_FILE + '.tmp', JSON.stringify(db));
    fs.renameSync(DATA_FILE + '.tmp', DATA_FILE);
  } catch (e) { console.error('[showsync] sauvegarde impossible :', e.message); }
}
setInterval(tick, 200);
setInterval(broadcast, 4000);
setInterval(() => { const t = Date.now(); for (const c of sse) { sendTo(c, 'ping', { t }); touch(c.cid, c.role, c.poste); } }, 2000);

/* ---------------- Import / édition de show ---------------- */
function offsetFromHM(hm, startHM) {
  const [h, m, sec = 0] = hm.split(':').map(Number);
  const [sh, sm] = startHM.split(':').map(Number);
  let off = (h * 60 + m - (sh * 60 + sm)) * 60 + sec;
  if (off < -12 * 3600) off += 24 * 3600; // passage de minuit
  if (off > 12 * 3600) off -= 24 * 3600;
  return off;
}
// Check-list : une heure du matin, c'est le matin du show (de 21 h avant le début à 3 h après)
function checkOffset(hm, startHM) { const off = ((offsetFromHM(hm, startHM) % 86400) + 86400) % 86400; return off > 3 * 3600 ? off - 86400 : off; }
function importShow(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('JSON de show invalide');
  const start = validHM(raw.start) ? raw.start : '20:00';
  const toOff = (x, i) => (Number.isFinite(+x.offset) && x.offset !== '' && x.offset != null ? +x.offset : validTime(x.time) ? offsetFromHM(x.time, start) : i * 90);
  const progIn = raw.prog || raw.tops || raw.show || [];
  const hasTime = (x) => (Number.isFinite(+x.offset) && x.offset !== '' && x.offset != null) || validTime(x.time);
  let prev = 0; // un top sans temps ni heure garde sa place : juste après le top précédent
  const progOff = (x, i) => { prev = x.free && !hasTime(x) ? prev : toOff(x, i); return prev; };
  const prog = (Array.isArray(progIn) ? progIn : []).map((x, i) => normTop({ ...x, id: x.id ? `imp-${x.id}` : undefined, noHour: x.noHour || !hasTime(x), offset: progOff(x, i) }, i, 'imp', false));
  if (!prog.length) throw new Error('Ce JSON ne contient aucun top (prog / tops).');
  const preIn = raw.pre || raw.preTops;
  const pre = Array.isArray(preIn) && preIn.length ? preIn.map((x, i) => normTop({ ...x, noHour: x.noHour || !hasTime(x), offset: (x.free || isCheck(x)) && !hasTime(x) ? -900 : toOff(x, i) }, i, 'imp-pre', true)) : clone(DEFAULTS.pre);
  const id = `imported-${Date.now().toString(36)}`;
  const show = { id, name: String(raw.name || raw.title || 'Show importé').slice(0, 120), dateLabel: String(raw.dateLabel || raw.date || '').slice(0, 60), dateShort: String(raw.dateShort || raw.dateLabel || '').slice(0, 60), date: validDate(raw.date) ? raw.date : '', start, pre, prog };
  db.shows.push(show);
  return show;
}
function editShow(d) {
  const s = cur();
  if (!d || typeof d !== 'object') throw new Error('Édition invalide');
  const start = validHM(d.start) ? d.start : s.start;
  if (typeof d.name === 'string' && d.name.trim()) s.name = d.name.trim().slice(0, 120);
  if (typeof d.dateLabel === 'string') { s.dateLabel = d.dateLabel.trim().slice(0, 60); s.dateShort = s.dateLabel; }
  if (typeof d.date === 'string') s.date = validDate(d.date) ? d.date : '';
  s.start = start;
  // Top sans temps et sans heure : il garde sa place, juste après le top précédent de la liste.
  const placer = (first) => { let prev = first; return (p, dflt) => { prev = validTime(p.time) ? (p.check ? checkOffset : offsetFromHM)(p.time, start) : p.free || p.check || p.mark ? prev : dflt; return prev; }; };
  if (Array.isArray(d.prog)) {
    const place = placer(0);
    s.prog = d.prog.map((p, i) => normTop({ ...p, offset: place(p, i * 90), noHour: !validTime(p.time), note: p.note ?? p.title, operators: p.mark || (p.operators && p.operators.length) ? p.operators : opsForOwner(p.owner) }, i, 'edit', false)).sort((a, b) => a.offset - b.offset);
  }
  if (Array.isArray(d.pre)) {
    const place = placer(-900);
    s.pre = d.pre.map((p, i) => normTop({ ...p, offset: place(p, +p.offset || 0), noHour: !validTime(p.time) }, i, 'edit-pre', true));
  }
  if (d.zone && ZONES[d.zone]) db.zone = d.zone;
  // Un top passé « sans temps » redevient disponible et ne retient plus le show à T-10.
  for (const t of [...(s.pre || []), ...(s.prog || [])]) if (t.free || t.check) { delete db.rt.skipped[t.id]; if (db.rt.hold && db.rt.hold.topId === t.id) db.rt.hold = null; }
  anchorShow();
}

/* ---------------- Actions HTTP ---------------- */
const CHEF_ACTIONS = new Set(['reel', 'finForce', 'goShow', 'seek', 'undoSeek', 'next', 'launch', 'relaunch', 'mode', 'pause', 'stop', 'test', 'testReal', 'sync', 'standbyForce', 'delayResolve', 'selectShow', 'zone', 'importShow', 'editShow', 'addTop', 'deleteTop', 'saveMark', 'deleteMark', 'addCheck', 'deleteCheck', 'toggleCheck', 'setGoBy', 'setFinBy', 'saveTop', 'setting', 'reset']);
function act(action, a, from) {
  const now = Date.now();
  const rt = db.rt;
  let tops = buildTops();
  const byId = (id) => tops.find((t) => t.id === id);
  const st = test ? test.standby : rt.standby;
  const dn = test ? test.done : rt.done;
  const miss = (test || rt).missing;
  switch (action) {
    case 'seek': return changed(), seekShow(now, Number(a.pos));
    case 'undoSeek': {
      if (!rt.seek || now - rt.seek.at > 15000) return { ok: false, msg: 'Trop tard pour annuler' };
      db.rt = { ...newRuntime(), ...rt.seek.before };
      break;
    }
    case 'goShow': return changed(), goShow(now, a.topId);
    case 'reel': {
      if (!a.on) { rt.reel = null; rt.reelMiss = null; break; }
      if (test || started()) return { ok: false, msg: 'Le show est déjà lancé (Reset pour repartir du début)' };
      if (rt.paused) return { ok: false, msg: 'Le show est en pause' };
      rt.shift = {}; rt.skipped = {}; rt.hold = null; rt.run = 'live'; // les heures prévues, sans décalage
      const t = anchorReel(now);
      if (!t) return { ok: false, msg: 'Aucun top à lancer' };
      if (t.target - now < 10000) return { ok: false, msg: 'L’heure du premier top est déjà passée : change l’heure ou la date dans EDIT, ou utilise GO SHOW' };
      rt.reel = { at: now }; rt.reelMiss = null;
      break;
    }
    case 'next': {
      if (!started()) return changed(), goShow(now);
      if (rt.paused) setPaused(false, now), (tops = buildTops());
      if (test) {
        const n = nextTest(tops);
        if (!n) return { ok: false, msg: 'Test terminé' };
        if (test.hold || rt.mode === 'manuel') { relaunch(tops, now); break; }
        jumpTest(tops, n, now);
        break;
      }
      const nxt = nextTop(tops);
      if (rt.hold || rt.mode === 'manuel' || launcherOf(tops, nxt)) { relaunch(tops, now); break; } // top confié à un poste : le Chef peut le donner à sa place, avec T-10
      if (!nxt) return { ok: false, msg: 'Show terminé' };
      launchTop(tops, nxt, now);
      break;
    }
    case 'launch': {
      let t = byId(a.topId);
      if (t && t.free) { fireFree(t, now); break; }
      if (rt.paused) { setPaused(false, now); tops = buildTops(); t = byId(a.topId); }
      if (!t) return { ok: false, msg: 'Top introuvable' };
      if (test) {
        // « Lancer ce top » pendant le show test : l'heure du show saute à ce top (en avant comme en arrière).
        jumpTest(tops, t, now);
        break;
      }
      if (rt.fired[t.id]) { delete rt.fired[t.id]; }
      delete rt.skipped[t.id];
      launchTop(tops, t, now);
      break;
    }
    case 'relaunch': relaunch(tops, now); break;
    case 'mode': {
      if (a.mode === 'auto') { rt.mode = 'auto'; if (!test) refreshHold(); if ((test || rt).hold && !(!test && (rt.hold.by || rt.hold.reason === 'fin'))) relaunch(tops, now); } // AUTO ne donne jamais le GO à la place d'un poste
      else { rt.mode = 'manuel'; rt.armed = null; rt.chain = null; refreshHold(); } // même un T-10 lancé par un poste s'arrête et attend le Chef
      break;
    }
    case 'pause': setPaused(!rt.paused, now); break;
    case 'stop': {
      if (test) { stopTest(); break; }
      const g = rt.go && buildTops().find((t) => t.id === rt.go.topId);
      if (g && isPending(g)) { // Stop pendant le T-10 du GO SHOW : départ annulé, tout revient comme avant le clic
        if (rt.goBefore) db.rt = { ...newRuntime(), ...rt.goBefore }; else rt.go = null;
        break;
      }
      rt.launched = null; rt.hold = null; rt.chain = null; rt.reel = null; rt.run = 'stopped';
      break;
    }
    case 'test': if (test) stopTest(); else startTest(now); break;
    case 'testReal': if (test) stopTest(); else startTest(now); break;
    case 'sync': {
      lastSync = { at: now };
      for (const c of sse) sendTo(c, 'resync', { t: now });
      break;
    }
    case 'standbyForce': {
      if (!a.topId || !POSTES.includes(a.poste)) return { ok: false };
      st[a.topId] = { ...(st[a.topId] || {}), [a.poste]: { at: now, by: 'chef' } };
      if (miss[a.topId]) miss[a.topId] = miss[a.topId].filter((p) => p !== a.poste);
      break;
    }
    case 'delayResolve': {
      const d = rt.delays.find((x) => x.id === a.id);
      if (!d || d.status !== 'pending') return { ok: false };
      d.status = a.status === 'accepted' ? 'accepted' : 'refused';
      d.resolvedAt = now;
      if (d.status === 'accepted' && test) { test.anchor += d.sec * 1000; if (test.hold) test.hold.start += d.sec * 1000; } // en test : l'heure du show recule d'autant
      else if (d.status === 'accepted') { const t = byId(d.topId); if (t) shiftFrom(tops, t.index, d.sec * 1000); if (rt.hold && t && rt.hold.index >= t.index) rt.hold.start += d.sec * 1000; }
      break;
    }
    case 'selectShow': {
      if (!db.shows.some((s) => s.id === a.id)) return { ok: false };
      db.currentShowId = a.id; resetRuntime();
      break;
    }
    case 'reset': if (test) startTest(now); else resetRuntime(); break; // en test : retour au début du test
    case 'zone': if (ZONES[a.zone]) { db.zone = a.zone; if (rt.reel && !started()) anchorReel(now); else anchorShow(); } break;
    case 'importShow': {
      const s = importShow(a.show);
      db.currentShowId = s.id; resetRuntime();
      return { ok: true, msg: `Show « ${s.name} » importé et sélectionné.` };
    }
    case 'editShow': editShow(a); ensureFin(cur().prog); refreshHold(); if (rt.reel && !started()) anchorReel(now); break;
    case 'addTop': {
      const free = !!a.free, hasHour = validTime(a.time);
      if (!String(a.title || '').trim() || (!free && !hasHour)) return { ok: false, msg: free ? 'Titre obligatoire' : 'Heure et titre obligatoires' };
      const s = cur();
      const last = s.prog.reduce((m, x) => Math.max(m, x.offset), 0); // sans heure : en fin de programme
      s.prog.push(normTop({ time: a.time, title: a.title, owner: a.owner, offset: hasHour ? offsetFromHM(a.time, s.start) : last, note: 'Top ajouté', custom: true, free, noHour: !hasHour, color: '#7c3aed', operators: a.operators }, s.prog.length, 'custom', false));
      s.prog.sort((x, y) => x.offset - y.offset);
      break;
    }
    case 'addCheck': {
      const title = String(a.title || '').trim();
      if (!title) return { ok: false, msg: 'Écris ce qu’il faut vérifier.' };
      const s = cur(), hasHour = validTime(a.time);
      s.pre = [...(s.pre || []), normTop({ title, owner: 'Chef', check: true, noHour: !hasHour, offset: hasHour ? checkOffset(a.time, s.start) : -900 }, (s.pre || []).length, 'check', true)];
      break;
    }
    case 'deleteCheck': { const s = cur(); s.pre = (s.pre || []).filter((p) => !(p.check && p.id === a.id)); delete rt.checks[a.id]; break; }
    case 'toggleCheck': {
      if (!(cur().pre || []).some((p) => p.check && p.id === a.id)) return { ok: false, msg: 'Ligne introuvable' };
      if (rt.checks[a.id]) delete rt.checks[a.id]; else rt.checks[a.id] = now;
      break;
    }
    case 'saveMark': { // ajoute une note, ou modifie celle dont on donne l'id
      const title = String(a.title || '').trim().slice(0, 120);
      if (!title || !validTime(a.time)) return { ok: false, msg: 'Heure et texte obligatoires' };
      const s = cur(), offset = offsetFromHM(a.time, s.start), m = a.id && s.prog.find((p) => p.mark && p.id === a.id);
      if (a.id && !m) return { ok: false, msg: 'Note introuvable' };
      const operators = Array.isArray(a.operators) ? a.operators.filter((o) => POSTES.includes(o)) : m ? m.operators : [];
      const who = (v, old) => (v === undefined ? old : POSTES.includes(v) ? v : null);
      const goBy = who(a.goBy, m && m.goBy), finBy = who(a.finBy, m && m.finBy);
      if (goBy && !operators.includes(goBy)) { if (a.goBy) operators.push(goBy); }
      if (m) { m.title = title; m.offset = offset; m.operators = operators; if (goBy && operators.includes(goBy)) m.goBy = goBy; else delete m.goBy; m.finBy = finBy || null; if (isHex(a.color)) m.markColor = a.color; refreshHold(); } else s.prog.push(normTop({ title, owner: 'Chef', mark: true, offset, operators, goBy, finBy, markColor: a.color }, s.prog.length, 'note', false));
      s.prog.sort((x, y) => x.offset - y.offset);
      ensureFin(s.prog); refreshHold();
      break;
    }
    case 'deleteMark': { const s = cur(); s.prog = s.prog.filter((p) => !(p.mark && p.id === a.id)); ensureFin(s.prog); refreshHold(); break; }
    case 'deleteTop': { const s = cur(); s.prog = s.prog.filter((p) => p.id !== a.id); break; }
    case 'setting': if (['showReal', 'boucans', 'manualStart'].includes(a.key)) db.settings[a.key] = !!a.value; break;
    case 'saveTop': { // modifie UN top (double-clic sur la timeline) sans toucher au reste du show
      const s = cur(), i = s.prog.findIndex((p) => p.id === a.id), p = a.top || {};
      if (i < 0) return { ok: false, msg: 'Top introuvable' };
      const old = s.prog[i], live = byId(old.id);
      if (!String(p.title || '').trim()) return { ok: false, msg: 'Titre obligatoire' };
      if (!p.free && !validTime(p.time)) return { ok: false, msg: 'Heure obligatoire' };
      const offset = validTime(p.time) ? offsetFromHM(p.time, s.start) : old.offset;
      if (started() && !test && !old.free && !p.free && offset !== old.offset) {
        // Show lancé : jamais un départ surprise à cause d'un changement d'heure
        if (!isPending(live)) return { ok: false, msg: 'Ce top est déjà passé : son heure ne change plus' };
        if ((rt.hold && sameTime(live, byId(rt.hold.topId) || live)) || isArmed(tops, live)) return { ok: false, msg: 'Ce top est à T-10 : son heure ne change plus' };
        const ref = rt.paused ? rt.pausedAt : rt.hold ? rt.hold.start : now;
        if (live.target + (offset - old.offset) * 1000 < ref + 11000) return { ok: false, msg: 'Trop tôt : cette heure est déjà passée dans le show (il faut au moins 10 s avant le top)' };
      }
      s.prog[i] = normTop({ ...old, ...p, id: old.id, custom: old.custom, section: old.section, offset, noHour: !validTime(p.time) }, i, 'edit', false);
      s.prog.sort((x, y) => x.offset - y.offset);
      ensureFin(s.prog);
      if (s.prog.some((x) => x.id === old.id && x.free)) delete rt.skipped[old.id];
      refreshHold();
      break;
    }
    case 'setFinBy': { // qui donne le FIN OK de ce top : un poste, ou personne (Chef / AUTO)
      const s = cur(), x = [...(s.pre || []), ...s.prog].find((p) => p.id === a.topId);
      if (!x || x.check) return { ok: false, msg: 'Top introuvable' };
      x.finBy = POSTES.includes(a.poste) ? a.poste : null;
      let msg;
      for (const n of buildTops()) if (n.chain && !n.prevFins.length) { delete s.prog.find((p) => p.id === n.id).chain; msg = `Plus de FIN OK avant « ${n.title} » : il n’est plus enchaîné ⚡.`; }
      refreshHold(); changed();
      return { ok: true, ...(msg ? { msg } : {}) };
    }
    case 'setGoBy': { // qui donne le GO de ce top : un poste, ou personne (AUTO / Chef)
      const s = cur(), x = [...(s.pre || []), ...s.prog].find((p) => p.id === a.topId);
      if (!x || x.free || x.check) return { ok: false, msg: 'Top introuvable' };
      delete x.chain;
      if (a.poste === 'fin') {
        if (x.mark || !s.prog.includes(x)) return { ok: false, msg: 'Impossible sur une note' };
        x.chain = true; delete x.goBy; ensureFin(s.prog);
      } else if (POSTES.includes(a.poste)) { x.goBy = a.poste; const ops = opsOf(x, x.owner); x.operators = ops.includes(a.poste) ? ops : [...ops, a.poste]; } else delete x.goBy;
      refreshHold();
      break;
    }
    /* --- Opérateur --- */
    case 'goTop': { // GO donné par le poste à qui le Chef a confié ce top : T-10 partout, puis le top part
      if (test || rt.paused) return { ok: false, msg: 'Le show est en pause' };
      if (!rt.hold || rt.hold.topId !== a.topId || !rt.hold.by || rt.hold.by !== a.poste) return { ok: false, msg: 'Ce n’est pas à toi de lancer maintenant' };
      if (rt.hold.retenu && now - rt.hold.start < 1500) return { ok: false, msg: 'Top retenu — appuie encore pour lancer' }; // double appui sur RETENIR
      for (const t of tops) if (isPending(t) && t.operators.includes(a.poste) && sameTime(t, byId(a.topId))) rt.standby[t.id] = { ...(rt.standby[t.id] || {}), [a.poste]: { at: now, by: a.poste } };
      for (const x of byId(a.topId).prevFins) if (x.by === a.poste && rt.fired[x.id]) rt.fin[x.id] = { ...(rt.fin[x.id] || {}), [a.poste]: { at: now, by: a.poste } }; // lancer la suite = c'est fini
      relaunch(tops, now, a.poste);
      break;
    }
    case 'standbyOff': { // le poste qui a le GO retire son standby : son top s'arrêtera de nouveau à T-10
      const t = byId(a.topId);
      if (!t || (t.goBy || t.goFin) !== a.poste || !isPending(t) || isArmed(tops, t)) return { ok: false, msg: 'Trop tard : utilise RETENIR' };
      if (rt.standby[t.id]) delete rt.standby[t.id][a.poste];
      for (const x of t.prevFins) if (x.by === a.poste && rt.fin[x.id]) delete rt.fin[x.id][a.poste];
      break;
    }
    case 'holdTop': { // pendant son T-10, ce poste peut encore retenir le top : retour à T-10, en attente
      const t = byId(a.topId), n = nextTop(tops);
      if (test || rt.paused || rt.hold || !t || !n || !isArmed(tops, n) || !isArmed(tops, t) || goView(tops, rt.fired) || launcherOf(tops, n) !== a.poste) return { ok: false, msg: 'Trop tard pour retenir' };
      shiftFrom(tops, n.index, now + 10000 - n.target);
      for (const x of tops) if (isPending(x) && sameTime(x, n) && rt.standby[x.id]) delete rt.standby[x.id][a.poste]; // il reprend la main
      for (const x of n.prevFins) if (x.by === a.poste && rt.fin[x.id]) delete rt.fin[x.id][a.poste];
      rt.armed = null; rt.goFrom = null;
      rt.hold = { topId: n.id, index: n.index, start: now, reason: 'poste', by: a.poste, retenu: true };
      break;
    }
    case 'finOk': case 'finForce': {
      const e = endsView(tops).find((x) => x.id === a.topId && x.by === a.poste), c = byId(a.topId);
      if (!e) return { ok: false, msg: 'Ce top n’est plus en cours' };
      const by = action === 'finForce' ? 'chef' : a.poste;
      rt.fin[c.id] = { ...(rt.fin[c.id] || {}), [a.poste]: { at: now, by } };
      if (c.free) break; // un top sans temps ne commande rien d'autre
      // FIN OK = prêt pour la suite : les notes d'ici là, et ce qui vient juste après
      const suite = tops.filter((t) => isPending(t) && t.prevFins.some((x) => x.id === c.id)), lim = suite.length ? Math.max(...suite.map((t) => t.index)) : -1;
      for (const n of tops) {
        if (!isPending(n) || n.index > lim) continue;
        if (n.operators.includes(a.poste) && !(rt.standby[n.id] || {})[a.poste]) rt.standby[n.id] = { ...(rt.standby[n.id] || {}), [a.poste]: { at: now, by } };
        if (rt.missing[n.id]) rt.missing[n.id] = rt.missing[n.id].filter((p) => p !== a.poste);
      }
      const n = suite.find((t) => t.chain);
      if (n && rt.mode !== 'manuel' && rt.run === 'live' && !missFin(tops, n).length) rt.chain = { to: n.id }; // en pause : partira à la reprise
      break;
    }
    case 'standby': {
      const t = byId(a.topId);
      if (!t || !(t.operators.includes(a.poste) || t.goFin === a.poste)) return { ok: false };
      st[t.id] = { ...(st[t.id] || {}), [a.poste]: { at: now, by: a.poste } };
      if (miss[t.id]) miss[t.id] = miss[t.id].filter((p) => p !== a.poste);
      break;
    }
    case 'done': {
      const t = byId(a.topId);
      if (!t || !t.operators.includes(a.poste)) return { ok: false };
      dn[t.id] = { ...(dn[t.id] || {}), [a.poste]: now };
      break;
    }
    case 'delayRequest': {
      const t = byId(a.topId);
      const sec = Math.round(+a.sec);
      if (!t || t.free || !POSTES.includes(a.poste) || ![10, 30, 60, 120, 180, 240, 300].includes(sec)) return { ok: false };
      if (rt.delays.some((d) => d.topId === t.id && d.poste === a.poste && d.status === 'pending')) return { ok: false, msg: 'Une demande est déjà en attente pour ce top.' };
      rt.delays.push({ id: crypto.randomBytes(5).toString('hex'), topId: t.id, title: t.title, poste: a.poste, sec, label: sec < 60 ? `${sec} sec` : `${sec / 60} min`, status: 'pending', at: now });
      break;
    }
    default: return { ok: false, msg: 'Action inconnue' };
  }
  changed();
  return { ok: true };
}

/* ---------------- Serveur HTTP ---------------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const PAGES = { '/': 'index.html', '/chef': 'chef.html', '/operateur': 'operateur.html' };

function json(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 2e6) { reject(new Error('Trop gros')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new Error('JSON invalide')); } });
    req.on('error', reject);
  });
}
function serveFile(res, file, noCache) {
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Introuvable'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': noCache ? 'no-cache' : 'public, max-age=3600' });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  let p = decodeURIComponent(url.pathname);
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  const q = url.searchParams;
  try {
    if (p === '/api/time') return json(res, 200, { t: Date.now() });
    if (p === '/api/state' && req.method === 'GET') {
      touch(q.get('cid'), q.get('role'), q.get('poste'));
      return json(res, 200, view(q.get('role') === 'chef' ? 'chef' : 'operateur', q.get('poste')));
    }
    if (p === '/api/hello' && req.method === 'POST') {
      const b = await readBody(req);
      touch(String(b.cid || ''), b.role === 'chef' ? 'chef' : 'operateur', b.poste, Number(b.rtt));
      return json(res, 200, { t: Date.now() });
    }
    if (p === '/api/push' && req.method === 'GET') return json(res, 200, { key: push ? push.publicKey : null });
    if (p === '/api/push' && req.method === 'POST') {
      const b = await readBody(req);
      if (!push) return json(res, 503, { ok: false, msg: 'notifications indisponibles sur le serveur' });
      if (b.off) { push.remove(String((b.sub || {}).endpoint || '')); return json(res, 200, { ok: true }); }
      if (!POSTES.includes(b.poste)) return json(res, 400, { ok: false, msg: 'Poste inconnu' });
      const s = await push.add(b.poste, b.sub);
      if (!s) return json(res, 400, { ok: false, msg: 'abonnement refusé' });
      if (!b.essai) return json(res, 200, { ok: true });
      const code = await push.try(s, { key: 'essai', essai: true, title: `✅ Alertes activées : ${b.poste}`, body: 'Tu recevras ici les demandes de STANDBY.' });
      return json(res, 200, code >= 200 && code < 300 ? { ok: true } : { ok: false, msg: code ? `service de notification : ${code}` : 'le serveur n’a pas accès à Internet' });
    }
    if (p === '/api/events' && req.method === 'GET') {
      const c = { cid: q.get('cid') || crypto.randomBytes(6).toString('hex'), role: q.get('role') === 'chef' ? 'chef' : 'operateur', poste: q.get('poste'), res };
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write(`:${' '.repeat(2048)}\nretry: 1500\n\n`);
      req.socket.setNoDelay(true);
      sse.add(c);
      touch(c.cid, c.role, c.poste);
      sendTo(c, 'state', view(c.role, c.poste));
      req.on('close', () => sse.delete(c));
      if (c.role === 'chef') changed(); // les opérateurs voient le Chef connecté
      return;
    }
    if (p === '/api/action' && req.method === 'POST') {
      const b = await readBody(req);
      const action = String(b.action || '');
      const role = b.role === 'chef' ? 'chef' : 'operateur';
      if (CHEF_ACTIONS.has(action) && role !== 'chef') return json(res, 403, { ok: false, msg: 'Réservé au Chef' });
      touch(String(b.cid || ''), role, b.poste);
      const r = act(action, b.args || {}, role);
      return json(res, r.ok ? 200 : 400, { ...r, serverTime: Date.now() });
    }
    if (p.startsWith('/api/')) return json(res, 404, { ok: false, msg: 'API inconnue' });
    if (PAGES[p]) return serveFile(res, path.join(PUBLIC_DIR, PAGES[p]), true);
    const file = path.normalize(path.join(PUBLIC_DIR, p));
    if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end(); return; }
    return serveFile(res, file, p.endsWith('.html') || p === '/sw.js' || p.endsWith('.webmanifest'));
  } catch (e) {
    return json(res, 400, { ok: false, msg: e.message || 'Erreur' });
  }
});
server.keepAliveTimeout = 65000;
server.listen(PORT, HOST, () => console.log(`[showsync] V5 sur http://${HOST}:${PORT} — /chef et /operateur`));
const bye = () => { save(); process.exit(0); };
process.on('SIGTERM', bye);
process.on('SIGINT', bye);
