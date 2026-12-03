// PianoCheck — UI y cableado de pantallas.
import { validateScore, buildSteps, midiName, midiToKey, keyToMidi, isTied } from "./model.js";
import { createSession } from "./engine.js";
import { createMidiInput } from "./midi.js";
import { createMidiChord } from "./midi-chord.js";
import * as instruments from "./instruments.js";
import { suggestFingering, fingeringMatters } from "./fingering.js";
import { errorHand, handMarks } from "./step-feedback.js";
import { createMetronome } from "./metronome.js";
import { msUntil, secUntil, ctxTimeOf, sanitizeTs, pulseElapsed } from "./clock.js";
import { summarizeFrames } from "./fps.js";
import { createRenderer } from "./render.js";
import { demoScore } from "./demo.js";
import { createKeyboard, describeMove, nearestMissing, computeRange } from "./keyboard.js";
import { findPhrases, phraseAt, repeatNotice, measureRangeText } from "./phrases.js";
import { phraseColor } from "./render.js";
import { buildShareUrl, decodeCfg, extractToken, maskKey, PROVIDER_NAMES } from "./share.js";
import { sameKind, normRange, isWholeRange, rangeText, passageSteps, currentPair, hardestMeasures, coverage, measureSummary, harderHand, handsWithNotes, attemptKey, equivalentAttempts, bestEquivalent, nextAction, mergePractice, latestPractice, rememberedMode } from "./passage.js";
import { clickUnit, createPlayer } from "./playback.js";
import { createListen } from "./listen.js";
import { createTheory } from "./teoria.js";
import { streakDays } from "./lessons.js";
import { masteredKeys, theoryDays, theoryDayKey } from "./store.js";
import { parseMusicLink, resolveSong } from "./links.js";
import { searchSong, fetchEditionFile, classifyFailure, buildSearchLinks } from "./catalog.js";
import { PIECES, getPieceScore } from "./pieces.js";
import { analyzeScore, melodyOnly, addAccompaniment } from "./arrange.js";
import { windowFor, DEFAULT_WINDOW, measureStarts, measureStates, createPulse, beatMs, normMode, TIMING_ES, devText, trendText, timingAction, MODE_NAMES, calibrateLatency, smartMetroStep } from "./timing.js";
import { setDuration, toggleTie, suggestTies, applySuggestedTies, diffAgainst, repairFromReference, moveHand, setFinger, shiftPitch, deleteNote, insertEvent, setComment, setReviewed, createHistory } from "./review.js";
import { detectIssues, needsImportCheck } from "./issues.js";
import { buildTaskFile, serializeTask, parseTaskFile, taskFileName, describeTask, MAX_TASK_BYTES, MAX_TASK_TEXT } from "./task.js";
import { buildSummary } from "./summary.js";
import { summarizeMistakes, measuresToPractice, groupRanges } from "./mistakes.js";
import { createTimeTracker, splitByDay, formatDuration, totals as ptTotals, TEORIA_ID, LIBRE_ID, DEFAULT_IDLE_MS, normalizeLog, dayKey } from "./practice-time.js";
import { dueMeasures } from "./spaced.js";
import { ladderStep, ladderBpm, LADDER_STAGES } from "./ladder.js";
import { generateSightExercise, nextSightLevel, SIGHT_LEVELS } from "./sightread.js";
import { buildTake, takeMetrics, dynamicsMetrics, MAX_TAKE_MS, MAX_TAKE_EVENTS } from "./takes.js";
import { createProgressScreen } from "./progress-screen.js";
import { createLibraryScreen } from "./library-screen.js";
import { createPracticeScreen } from "./practice-screen.js";
import { createSynth } from "./synth.js";
import { LIB_LIMITS } from "./mylib.js";
import { createAnnotateUI } from "./annotate-ui.js";
import { createRecorder, recorderSupported, extFor, clock, MAX_RECORD_MS } from "./recorder.js";
import { mountWelcome } from "./welcome.js";
import { createPdfProgress } from "./pdf-progress.js";
import { drawGoat, isGoatTake } from "./goat-reward.js";
import { originKind, ORIGIN_NAMES, FILTERS, queryLibrary, filterCounts, draftsOf, isDraft, bestOf, buildLibraryExport, serializeLibrary, parseLibraryExport, planMerge, libraryFileName, shouldRemindBackup, BACKUP_EVERY_DAYS } from "./mylib.js";
import { createTxFlow } from "./txflow.js";
import { holdInfo, createHoldTracker, summarizeHolds, holdLine, holdWeakText, beatsText, normHoldMode, HOLD_MODE_NAMES, endRefOf } from "./hold.js";

const MAX_STREAK = 5;
const stopOnMiss = () => settings.stopOnMiss === true;   // «Detener tras 5 errores seguidos»: opcional, apagado de fábrica
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Los módulos de lectura/almacenamiento se cargan bajo demanda para que un fallo en uno no rompa el resto.
const lazy = (() => { const c = {}; return (n) => (c[n] ||= import(`./${n}.js`)); })();
const store = {
  list: async () => (await lazy("store")).listScores(),
  save: async (s) => (await lazy("store")).saveScore(s),
  get: async (id) => (await lazy("store")).getScore(id),
  del: async (id) => (await lazy("store")).deleteScore(id),
  settings: async () => { try { return (await (await lazy("store")).getSettings()) || {}; } catch (e) { return {}; } },
  saveSettings: async (o) => (await lazy("store")).saveSettings(o),
  addAttempt: async (a) => (await lazy("store")).addAttempt(a),
  summaries: async () => { try { return await (await lazy("store")).attemptSummaries(); } catch (e) { return {}; } },
  reviews: async () => { try { return await (await lazy("store")).allReviews(); } catch (e) { return []; } },
  attempts: async (id) => { try { return await (await lazy("store")).listAttempts(id); } catch (e) { return []; } },
  theory: async () => (await lazy("store")).getTheoryProgress(),
  saveTheory: async (...a) => (await lazy("store")).saveTheoryResult(...a),
};

const DEFAULT_SETTINGS = { provider: "anthropic", apiKey: "", model: "", onscreenKeyboard: false, micSensitivity: 0.5, seenConnectHint: false, guide: true, showPhrases: true, scoreView: "continua", scoreTheme: "hoja", scoreSize: "mediano", countIn: false, lastPractice: {}, pulseWindow: 120, tasks: {}, hideMarks: false, lastSearch: null, timbre: "piano", listenSpeed: 1, listenRepeat: false, listenHands: "both", listenMetro: false, listenCountIn: false, listenMuteMine: false, listenAlong: false, listenVolume: 0.8, holdMode: "mostrar", showPaid: false, saveTakes: true, stopOnMiss: false, lastBpm: 0, annoScale: 1, proMode: false, latencyMs: null, smartMetro: false, sightLevel: 0, hideMelodyOnly: true, instrumentNames: {}, instrumentUsage: {} };
let settings = { ...DEFAULT_SETTINGS };
let current = null;      // partitura en práctica / revisión
let hands = "both";
let session = null, steps = [];
let screen = "library";
let wakeLock = null;
let editState = null;    // {score, selected, history, isNew}
let importToken = 0;

/* ---------- utilidades ---------- */
const clone = (o) => JSON.parse(JSON.stringify(o));
function toast(msg, ms = 2600) {
  const t = $("toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), ms);
}
function newId() { return (crypto.randomUUID ? crypto.randomUUID() : "s" + Date.now() + Math.random().toString(36).slice(2)); }
const HANDS_ES = { rh: "mano derecha", lh: "mano izquierda" };
const LEVEL_ES = { principiante: "Principiante", intermedio: "Intermedio", pro: "Pro" };
const ic = (name, cls = "") => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

/* Diálogo de confirmación propio (en lugar de confirm() nativo). */
function confirmDialog({ title, text, yes = "Eliminar", no = "Cancelar", danger = true }) {
  return new Promise((resolve) => {
    $("confirm-title").textContent = title; $("confirm-text").textContent = text || "";
    $("confirm-yes").textContent = yes; $("confirm-no").textContent = no;
    $("confirm-yes").classList.toggle("danger", danger); $("confirm-yes").classList.toggle("solid", danger); $("confirm-yes").classList.toggle("primary", !danger);
    const opener = document.activeElement;
    const done = (v) => { $("confirm").hidden = true; $("confirm-yes").onclick = $("confirm-no").onclick = null; document.removeEventListener("keydown", onKey, true); opener && opener.focus && opener.focus(); resolve(v); };
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); done(false); } };
    document.addEventListener("keydown", onKey, true);
    $("confirm-yes").onclick = () => done(true); $("confirm-no").onclick = () => done(false);
    $("confirm").hidden = false; $("confirm-no").focus();
  });
}

/* ---------- navegación ---------- */
const screens = ["library", "mylib", "search", "review", "practice", "result", "settings", "theory", "progress"];
const welcome = mountWelcome($("empty-state"));
function show(name, push = true) {
  const prev = screen;
  if (prev === "result" && name !== "result" && $("goat-reward").open) $("goat-reward").close();
  screen = name; practiceScreen.setScreen(name);
  screens.forEach((s) => ($("screen-" + s).hidden = s !== name));
  $("app").dataset.screen = name;
  if (prev === "library" && name !== "library") welcome.stop();
  if (prev === "practice" && name !== "practice") practiceScreen.leavePractice();
  if (prev === "review" && name !== "review") { annoR.exit(true); lcR.close("silent"); }
  if (prev === "settings" && name !== "settings") { hideShareQr(); stopScan(); }
  if (prev === "theory" && name !== "theory") leaveTheory();
  if (prev === "search" && name === "library" && srch && srch.ctl) srch.ctl.abort();
  if (prev === "settings" && name === "search") resumeSearchAfterSettings();
  if (prev === "result" && name !== "result") practiceScreen.discardTake();
  if (push && name !== "library" && prev !== name) history.pushState({ s: name }, "", "");
  if (name === "library") refreshLibrary();
  if (name === "mylib") refreshMyLib();
  if (name === "review") requestAnimationFrame(() => reviewR.redraw());
  if (name === "practice") requestAnimationFrame(() => practiceR.redraw());
  if (prev === "progress" && name !== "progress") progressUI.leave();
  ptSync();   // el contador de tiempo sigue a la pantalla (práctica, teoría o nada)
}
function goLibrary() {
  if (history.state && history.state.s) { history.back(); return; }
  show("library", false);
}
/* Marca «PianoCheck»: al inicio por el mismo camino que el «atrás» de la pantalla actual (sin saltear salidas ni confirmaciones). */
function goHome() {
  if (screen !== "library") { goLibrary(); return; }
  const top = document.querySelector("#screen-library .content");
  if (top) top.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
$("brand-home").addEventListener("click", goHome);
window.addEventListener("popstate", () => {
  // El botón "atrás" del sistema vuelve a la biblioteca (o a la pantalla anterior lógica).
  if (screen === "settings" && prevBeforeSettings && prevBeforeSettings !== "library") { show(prevBeforeSettings, false); return; }
  if (!$("busy").hidden) { cancelImport(); return; }
  if (!$("sheet-new").hidden) { closeSheet(); return; }
  if (!$("sheet-arrange").hidden) { closeArrange(); return; }
  if (history.state && history.state.s === "search" && srch) { show("search", false); refreshSearchLocal(); return; }
  show("library", false);
});
let prevBeforeSettings = "library";

/* ---------- renderers ---------- */
const reviewR = createRenderer($("review-score"), { mode: "page", lockMode: true });   // Revisión siempre por página
const practiceR = createRenderer($("practice-score"));
/* Práctica pro: la partitura no recibe marcas de acierto/error ni rótulos mientras se toca (isPro vive en practice-screen.js). */
for (const k of ["markStep", "markError", "setTag", "resolveError"]) { const f = practiceR[k]; practiceR[k] = (...a) => (practiceScreen.isPro() && a[1] !== null && a[1] !== undefined ? undefined : f(...a)); }
{ const f = practiceR.setHolds; practiceR.setHolds = (v) => f(practiceScreen.isPro() ? [] : v); }
{ const f = practiceR.hasError; practiceR.hasError = (...a) => (practiceScreen.isPro() ? false : f(...a)); }                               // Práctica: continua o por página (Ajustes)

/* Anotar: marcas a mano ancladas al compás, una capa por pantalla (Práctica y Revisión); el ojo las oculta/muestra en las dos. */
const annoPersist = { get: async (id) => (await lazy("store")).getAnnotations(id), save: async (id, d) => (await lazy("store")).saveAnnotations(id, d) };
const annoHidden = { getHidden: () => !!settings.hideMarks, setHidden: (v) => { settings.hideMarks = !!v; store.saveSettings({ hideMarks: !!v }).catch(() => {}); annoP.refresh(); annoR.refresh(); } };
const annoScaleOpt = { getScale: () => settings.annoScale || 1, setScale: (v) => { settings.annoScale = v; store.saveSettings({ annoScale: v }).catch(() => {}); annoP.refresh && annoP.refresh(); annoR.refresh && annoR.refresh(); } };
const annoP = createAnnotateUI({ renderer: practiceR, host: $("practice-anno"), area: $("practice-area"), persist: annoPersist, toast, ...annoHidden, ...annoScaleOpt, hint: "Dibujá sobre la partitura. Con dos dedos o con los botones de desplazamiento te movés. La evaluación queda en pausa mientras anotás.", onActive: (on, silent) => practiceScreen.practiceAnnoMode(on, silent) });
const annoR = createAnnotateUI({ renderer: reviewR, host: $("review-anno"), area: $("review-area"), persist: annoPersist, toast, ...annoHidden, ...annoScaleOpt, onActive: (on) => { $("review-annotate").setAttribute("aria-pressed", String(on)); if (on) { editState && (editState.selected = null); updateEditUi(); } } });
$("review-annotate").addEventListener("click", () => { if (annoR.isActive()) annoR.exit(); else annoR.enter(); });
/* ---------- reproductor (Play): motor compartido + barra de transporte en Práctica y en Revisión ---------- */
const player = createPlayer({ timbre: "piano" });
const lprefs = { get: (k) => settings[k], set: (p) => { Object.assign(settings, p); store.saveSettings(p).catch(() => {}); } };
/** Último paso (del render) cuyo instante ya pasó. */
function stepAtBeat(list, beat) {
  let lo = 0, hi = list.length - 1, best = null;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (list[mid].t <= beat + 1e-6) { best = list[mid]; lo = mid + 1; } else hi = mid - 1; }
  return best;
}
let lcLastCursor = -2;
const lcP = createListen({ player, host: $("lt-practice"), kind: "practice", prefs: lprefs, toast, title: () => (current && current.title) || "",
  adapter: {
    score: () => current, practiceHands: () => practiceScreen.getHands(), stepAt: (b) => stepAtBeat(practiceScreen.getAllSteps(), b),
    onOpen: () => practiceScreen.listenEnter(), onClose: (r) => practiceScreen.listenLeave(r), onFrame: (f) => practiceScreen.listenFrame(f), onSound: (f) => practiceScreen.listenSound(f), onPlaying: (p) => practiceScreen.listenPlaying(p),
    onPractice: () => lcP.close("practice"),
  } });
let reviewSteps = [];
const lcR = createListen({ player, host: $("lt-review"), kind: "review", prefs: lprefs, toast, title: () => (editState && editState.score.title) || "",
  adapter: {
    score: () => (editState ? editState.score : null), practiceHands: () => "both", stepAt: (b) => stepAtBeat(reviewSteps, b),
    onOpen: () => { $("review-play").classList.add("on"); },
    onClose: () => { $("review-play").classList.remove("on"); reviewR.setCursor(null); },
    onFrame: (f) => { if (f.step) reviewR.setCursor(f.step.i); },
    onPlaying: (p) => { const b = $("review-play"); b.querySelector("use").setAttribute("href", p ? "#i-pause" : "#i-play"); b.setAttribute("aria-label", p ? "Pausar la escucha" : "Escuchar la partitura (Play)"); if (p) requestWake(); },
  } });
function reviewListen() {
  if (!editState) return;
  if (lcR.isOpen) { lcR.toggle(); return; }
  if (annoR.isActive()) annoR.exit();
  const bpm = Math.max(30, Math.min(240, +$("review-bpm").value || editState.score.bpm || 80));
  lcR.open({ bpm, autoplay: true });
}
$("review-play").addEventListener("click", reviewListen);
$("btn-anno").addEventListener("click", () => { if (annoP.isActive()) annoP.exit(); else annoP.enter(); });

/* Aspecto de la partitura: vista, hoja (tema) y tamaño. Se guardan en los ajustes y se aplican al instante. */
const LOOK_OPTS = { scoreView: ["continua", "pagina"], scoreTheme: ["hoja", "sepia", "oscuro"], scoreSize: ["chico", "mediano", "grande", "atril"] };
function normalizeLook() { for (const k in LOOK_OPTS) if (!LOOK_OPTS[k].includes(settings[k])) settings[k] = DEFAULT_SETTINGS[k]; }
function syncWinUi() { document.querySelectorAll("#set-win button").forEach((b) => { const on = +b.dataset.win === (settings.pulseWindow || DEFAULT_WINDOW); b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }); }
$("set-win").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; settings.pulseWindow = +b.dataset.win; store.saveSettings({ pulseWindow: settings.pulseWindow }).catch(() => {}); syncWinUi(); });

/* ----- calibración del desfase de audio ("tocá al clic"): se aplica en latencyMs() / A pulso ----- */
const CAL_CLICKS = 8, CAL_SKIP = 2;   // los primeros clics son de acomodo: no entran en la medición
let calibrating = null;   // { clicks: [], taps: [] } mientras está abierto el diálogo; null si no se está calibrando
let calOff = null;
function syncLatencyUi() {
  const has = Number.isFinite(settings.latencyMs);
  $("latency-status").textContent = has ? `Desfase calibrado: ${settings.latencyMs} ms. Se descuenta en «A pulso».` : "Todavía no calibraste el desfase de audio de este dispositivo.";
  $("latency-clear").hidden = !has;
}
$("latency-clear").addEventListener("click", () => { settings.latencyMs = null; store.saveSettings({ latencyMs: null }).catch(() => {}); syncLatencyUi(); toast("Calibración borrada.", 2200); });
function openLatencyCal() {
  calibrating = null;
  $("latency-cal-text").textContent = "Vas a escuchar unos clics de metrónomo. Esperá el primero y después tocá cualquier nota justo cuando escuches cada uno.";
  $("latency-cal-start").hidden = false; $("latency-cal-start").textContent = "Empezar";
  $("latency-cal-cancel").textContent = "Cancelar";
  $("latency-cal").hidden = false;
}
function closeLatencyCal() {
  $("latency-cal").hidden = true;
  if (calOff) { calOff(); calOff = null; }
  metro.stop();
  calibrating = null;
}
function runLatencyCal() {
  calibrating = { clicks: [], taps: [] };
  $("latency-cal-text").textContent = "Escuchá el metrónomo y tocá cualquier nota con cada clic…";
  $("latency-cal-start").hidden = true;
  metro.setBeats(1); metro.setBpm(72);
  metro.start();
  if (!metro.isRunning) { $("latency-cal-text").textContent = "Este navegador no puede reproducir el metrónomo."; $("latency-cal-start").hidden = false; calibrating = null; return; }
  calOff = metro.onBeat((i, info) => {
    if (!calibrating) return;
    calibrating.clicks.push(info.perf);
    if (calibrating.clicks.length >= CAL_CLICKS) finishLatencyCal();
  });
}
function finishLatencyCal() {
  if (calOff) { calOff(); calOff = null; }
  metro.stop();
  const data = calibrating; calibrating = null;
  const clicks = data.clicks.slice(CAL_SKIP);
  const taps = data.taps.filter((t) => t >= clicks[0] - 300);   // descarta los toques de los clics de acomodo
  const r = calibrateLatency(clicks, taps);
  if (!r) {
    $("latency-cal-text").textContent = "No se pudo medir: tocá justo cuando escuchás cada clic, sin adelantarte. Probá de nuevo.";
  } else {
    settings.latencyMs = r.ms;
    store.saveSettings({ latencyMs: r.ms }).catch(() => {});
    syncLatencyUi();
    $("latency-cal-text").textContent = `Desfase medido: ${r.ms} ms (con ${r.n} de ${clicks.length} toques). Se va a descontar en «A pulso». Podés repetirlo cuando quieras.`;
  }
  $("latency-cal-start").hidden = false; $("latency-cal-start").textContent = "Repetir";
  $("latency-cal-cancel").textContent = "Cerrar";
}
$("latency-open").addEventListener("click", openLatencyCal);
$("latency-cal-start").addEventListener("click", runLatencyCal);
$("latency-cal-cancel").addEventListener("click", closeLatencyCal);
function syncLookUi() {
  const mark = (id, attr, val) => document.querySelectorAll(`#${id} button`).forEach((b) => { const on = b.dataset[attr] === val; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
  mark("look-theme", "theme", settings.scoreTheme); mark("set-theme", "theme", settings.scoreTheme);
  mark("look-size", "size", settings.scoreSize); mark("set-size", "size", settings.scoreSize);
  mark("set-view", "view", settings.scoreView); mark("look-view", "view", settings.scoreView);
}
function applyLook() {
  normalizeLook();
  practiceR.setLook({ view: settings.scoreView === "pagina" ? "page" : "cont", theme: settings.scoreTheme, size: settings.scoreSize });
  reviewR.setLook({ theme: settings.scoreTheme, size: settings.scoreSize });
  syncLookUi(); syncWinUi(); syncLatencyUi();
}
function setLookPref(patch) {
  settings = { ...settings, ...patch };
  store.saveSettings(patch).catch(() => {});
  applyLook();
}
for (const [id, attr, key] of [["look-theme", "theme", "scoreTheme"], ["set-theme", "theme", "scoreTheme"], ["look-size", "size", "scoreSize"], ["set-size", "size", "scoreSize"], ["set-view", "view", "scoreView"], ["look-view", "view", "scoreView"]]) {
  $(id).addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setLookPref({ [key]: b.dataset[attr] }); });
}

/* ---------- biblioteca (pantalla propia: library-screen.js) ---------- */
async function resolveScore(id) {
  if (id === demoScore.id) return clone(demoScore);
  const s = await store.get(id);
  if (!s) throw new Error("No se encontró la partitura.");
  return validateScore(s).score;
}
const libraryScreen = createLibraryScreen({
  store, getSettings: () => settings, getScreen: () => screen,
  resolveScore, toast, confirmDialog, show, goLibrary, closePSheet,
  startPractice: (score, o) => practiceScreen.startPractice(score, o), applyKeyboardSetting, openPSheet, enterAnnotate: () => annoP.enter(),
  getMidiConnected: () => midiConnected, getMic: () => mic,
  openReview, openProgress, openTaskSheet, openArrange, openSheet,
  playPiece, listenPiece, saveTasks,
  renderPracticeCard, loadPracticeLog, getPtByScore: () => ptByScore,
  renderSearchCard, refreshTheoryCard, refreshSightCard: () => practiceScreen.refreshSightCard(), refreshPendingPdf,
  taskCardHtml,
});
const { refreshLibrary, refreshMyLib } = libraryScreen;

/* ---------- hoja "Nueva partitura" ---------- */
// "Ajustar arreglo" (opcional): el nivel NO se elige; sólo se le puede pedir a la IA que deje la melodía, que agregue acompañamiento o, avanzado, algo más elaborado.
const ARRANGE_MODES = {
  auto: { level: "auto", style: "auto", name: "Automático", desc: "La IA elige la complejidad según lo que pide la pieza (registro, saltos, ritmo y armonía) y arranca de lo más sencillo que siga sonando a la canción." },
  melodia: { level: "auto", style: "melodia", name: "Solo melodía", desc: "Sólo la mano derecha, con el ritmo de la canción." },
  acomp: { level: "auto", style: "acompanamiento", name: "Agregar acompañamiento", desc: "La melodía en la derecha y un acompañamiento sencillo en la izquierda." },
  elaborado: { level: "pro", style: "acompanamiento", name: "Más elaborado", desc: "Arreglo completo, con acordes y un acompañamiento con movimiento. Es más difícil de tocar." },
};
let composeArrange = "auto", sheetOpener = null, importCtx = null;
const arrangeSegHtml = () => Object.entries(ARRANGE_MODES).map(([k, m]) => `<button type="button" data-arrange="${k}" class="${k === composeArrange ? "on" : ""}" aria-pressed="${k === composeArrange}">${m.name}</button>`).join("");
function setArrange(k) {
  if (!ARRANGE_MODES[k]) return;
  composeArrange = k;
  document.querySelectorAll("#adjust-seg button").forEach((b) => { const on = b.dataset.arrange === k; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
  $("adjust-now").textContent = ARRANGE_MODES[k].name; $("adjust-desc").textContent = ARRANGE_MODES[k].desc;
  document.querySelectorAll("#search-body [data-arrange]").forEach((b) => { const on = b.dataset.arrange === k; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
  const d = document.querySelector("#search-body .gen-desc"); if (d) d.textContent = ARRANGE_MODES[k].desc;
}
$("adjust-seg").addEventListener("click", (e) => { const b = e.target.closest("button[data-arrange]"); if (b) setArrange(b.dataset.arrange); });
setArrange("auto");
function setSheetPath(p) {
  document.querySelectorAll("#sheet-paths button").forEach((b) => { const on = b.dataset.path === p; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
  $("path-ai").hidden = p !== "ai"; $("path-import").hidden = p !== "import"; $("path-audio").hidden = p !== "audio";
  const pages = $("pdf-pages"); if (pages) pages.closest("label").hidden = p !== "import";   // sólo sirve para importar un PDF
}
document.querySelectorAll("#sheet-paths button").forEach((b) => b.addEventListener("click", () => setSheetPath(b.dataset.path)));
/** o.path "ai"|"import"; o.query texto inicial; o.importFor {title, artist, sourceUrl}: lo importado se guarda con esos datos. */
function openSheet(o = {}) {
  sheetOpener = document.activeElement;
  importCtx = o.importFor || null;
  setSheetPath(o.path || "ai");
  if (typeof o.query === "string") { $("compose-query").value = o.query; }
  const c = $("import-ctx"); c.hidden = !importCtx;
  if (importCtx) c.innerHTML = `Para <b>«${esc(importCtx.title)}»</b>${importCtx.artist ? ` de ${esc(importCtx.artist)}` : ""}. La partitura que importes conserva ese título, el artista y el enlace de la búsqueda.`;
  $("sheet-new").hidden = false;
  ($("path-import").hidden ? $("compose-query") : $("imp-pdf")).focus();
}
function closeSheet() { $("sheet-new").hidden = true; sheetOpener && sheetOpener.focus && screen === "library" && sheetOpener.focus(); }
$("btn-new").addEventListener("click", () => openSheet());
$("empty-new").addEventListener("click", () => openSheet({ path: "import" }));
$("sheet-close").addEventListener("click", closeSheet);
$("sheet-new").addEventListener("click", (e) => { if (e.target === $("sheet-new")) closeSheet(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("sheet-new").hidden && $("confirm").hidden && $("busy").hidden) closeSheet(); });
$("compose-query").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("compose-go").click(); } });
$("compose-artist").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("compose-go").click(); } });

/* ---------- pedir una canción con enlace ---------- */
// El enlace sólo sirve para saber qué canción es: no se descarga ni se escucha audio.
// link: null | { url, phase: "busy" | "confirm" | "album", warn?, hint? }
let link = null, linkCtl = null, queryTimer = 0;
function renderLink() {
  $("link-box").hidden = !link;
  $("link-busy").hidden = !(link && link.phase === "busy");
  $("link-confirm").hidden = !(link && link.phase === "confirm");
  const w = $("link-warn"); w.hidden = !(link && link.phase === "album"); w.textContent = link && link.phase === "album" ? "Ese enlace es de un álbum o lista: pegá el de una canción puntual." : "";
  $("compose-go").disabled = !!link && (link.phase === "busy" || link.phase === "album");
  $("compose-artist-wrap").hidden = !!link;
}
function resetLink() { if (linkCtl) { linkCtl.abort(); linkCtl = null; } link = null; renderLink(); }
function showConfirm(title, artist, msg, focus) {
  link.phase = "confirm";
  $("link-title").value = title || ""; $("link-artist").value = artist || "";
  $("link-found").innerHTML = msg;
  renderLink();
  if (focus) $("link-title").focus();
}
async function startResolve(text) {
  const parsed = parseMusicLink(text);
  if (!parsed) { resetLink(); return; }
  if (link && link.url === parsed.url) return;   // ya está resolviendo o confirmando ese mismo enlace
  if (linkCtl) linkCtl.abort();
  const ctl = new AbortController(); linkCtl = ctl;
  link = { url: parsed.url, phase: "busy", hint: link && link.hint };
  renderLink();
  let r;
  try { r = await resolveSong(parsed, { signal: ctl.signal }); } catch (e) { r = { title: "", artist: "", source: "none" }; }
  if (ctl !== linkCtl) return;   // cancelado o reemplazado
  linkCtl = null;
  if (r.needsTrack) { link.phase = "album"; renderLink(); return; }
  if (r.source === "none" || !r.title) {
    const other = parsed.service === "otro";
    showConfirm(link.hint || "", "", other ? "Ese enlace no es de un servicio de música que conozca (YouTube, Spotify, Apple Music, Deezer o SoundCloud). Escribí el nombre de la canción." : "No pude saber qué canción es. Escribí el nombre de la canción.", true);
    return;
  }
  showConfirm(r.title, r.artist, `Encontré: <b>«${esc(r.title)}»</b>${r.artist ? ` — ${esc(r.artist)}` : ""}. ¿Armo esta?`, false);
}
$("link-cancel").addEventListener("click", () => {
  if (!link || link.phase !== "busy") return;
  const c = linkCtl; linkCtl = null; if (c) c.abort();
  showConfirm(link.hint || "", "", "Cancelaste la búsqueda. Escribí el nombre de la canción.", true);
});
$("compose-query").addEventListener("input", () => {
  clearTimeout(queryTimer);
  queryTimer = setTimeout(() => { const v = $("compose-query").value; if (parseMusicLink(v)) startResolve(v); else if (link) resetLink(); }, 350);
});
$("compose-paste").addEventListener("click", async () => {
  let t = null;
  try { if (navigator.clipboard && navigator.clipboard.readText) t = await navigator.clipboard.readText(); } catch (e) { t = null; }
  const q = $("compose-query");
  if (t === null) { q.focus(); toast("No pude leer el portapapeles. Mantené apretado el campo y elegí Pegar.", 4500); return; }
  if (!t.trim()) { q.focus(); toast("No hay nada copiado.", 2600); return; }
  q.value = t.trim().slice(0, 400);
  clearTimeout(queryTimer);
  if (parseMusicLink(q.value)) startResolve(q.value); else { if (link) resetLink(); q.focus(); }
});
async function onComposeGo() {
  const raw = $("compose-query").value.trim();
  if (!raw) { toast("Escribí el título de una canción o pegá un enlace."); $("compose-query").focus(); return; }
  const parsed = parseMusicLink(raw);
  if (!parsed) { const artist = $("compose-artist").value.trim(); closeSheet(); $("compose-query").value = ""; $("compose-artist").value = ""; openSearch({ title: raw, artist }); return; }
  if (!link || link.url !== parsed.url) { startResolve(raw); return; }   // primero confirmar qué canción es
  if (link.phase !== "confirm") return;
  const title = $("link-title").value.trim();
  if (!title) { toast("Escribí el título de la canción."); $("link-title").focus(); return; }
  const artist = $("link-artist").value.trim();
  closeSheet(); $("compose-query").value = ""; resetLink();
  openSearch({ title, artist, sourceUrl: parsed.url });
}
/** Compartir desde otras apps (Android, share_target GET): ?title=…&text=…&url=… abre "Pedir una canción" con el enlace. */
function handleIncomingShare() {
  const q = new URLSearchParams(location.search);
  if (!(q.has("url") || q.has("text") || q.has("title"))) return;
  history.replaceState(history.state, "", location.pathname + location.hash);
  const url = q.get("url") || "", text = q.get("text") || "", title = (q.get("title") || "").trim();
  const p = parseMusicLink(url) || parseMusicLink(text) || parseMusicLink(title);
  if (!p) {
    const t = (text || title || url).trim();
    if (t) { openSheet({ query: t.slice(0, 400) }); toast("Recibí el texto que compartiste.", 2600); }
    return;
  }
  link = null; renderLink();
  openSheet({ query: p.url });
  if (title && !parseMusicLink(title)) link = { url: "", phase: "busy", hint: title.slice(0, 120) };
  startResolve(p.url);
}

/* ---------- importación ---------- */
const pdfProgress = createPdfProgress($("pdf-live"));
const busy = { open(title) { pdfProgress.clear(); $("busy-title").textContent = title; $("busy-log").textContent = ""; $("busy-err").hidden = true; $("busy-settings").hidden = true; $("busy-resume-pdf").hidden = true; $("busy-spinner").classList.remove("stop"); $("busy-close").textContent = "Cancelar"; $("busy").hidden = false; },
  log(msg) { $("busy-log").textContent = msg; },
  error(msg, needSettings) { $("busy-log").textContent = ""; $("busy-spinner").classList.add("stop"); $("busy-err").textContent = msg; $("busy-err").hidden = false; $("busy-settings").hidden = !needSettings; $("busy-close").textContent = "Cerrar"; },
  close() { $("busy").hidden = true; } };
let lastImportKind = "";
let pendingPdf = null;
function renderPendingPdf(job) {
  pendingPdf = job;
  $("pdf-resume-card").hidden = !job;
  if (!job) return;
  $("pdf-resume-title").textContent = job.file.name;
  const n = Object.keys(job.completed).length;
  $("pdf-resume-progress").textContent = n ? `${n} ${n === 1 ? "parte guardada" : "partes guardadas"}` : "Archivo listo para leer";
}
async function refreshPendingPdf() {
  renderPendingPdf(await (await lazy("store")).getPendingPdfImport());
}
function cancelImport() { if (composeAbort) { try { composeAbort.abort(); } catch (e) { /* nada */ } }
  importToken++; busy.close(); refreshPendingPdf().catch(() => {}); }
$("busy-close").addEventListener("click", cancelImport);
$("busy-settings").addEventListener("click", () => { cancelImport(); openSettings(); });

let composeAbort = null;
$("compose-go").addEventListener("click", onComposeGo);

const ORIGIN_OF = { photo: "foto", images: "imagenes", pdf: "pdf" };
async function digestPdf(file) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function resumePdf() {
  const job = pendingPdf;
  if (job) await runImport("pdf", [job.file], job.context, job);
}
$("pdf-resume-go").addEventListener("click", resumePdf);
$("busy-resume-pdf").addEventListener("click", resumePdf);
$("pdf-resume-discard").addEventListener("click", async () => {
  const job = pendingPdf;
  if (!job) return;
  if (!await confirmDialog({ title: "¿Descartar la importación?", text: "Se borra el avance guardado de este PDF.", yes: "Descartar", no: "Conservar" })) return;
  try { const st = await lazy("store"); await st.updatePendingPdfImport(job.id, () => null); st.deletePdfPages(job.id).catch(() => {}); await refreshPendingPdf(); }
  catch { toast("No se pudo descartar el avance guardado."); }
});
async function runImport(kind, files, ctxOverride, savedPdf) {
  files = Array.from(files || []); if (!files.length) return;
  // varias imágenes de una misma partitura: se leen en orden de nombre (P1, P2, … P10), no en el orden en que el selector las devuelva
  if (kind === "images" && files.length > 1) files.sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), undefined, { numeric: true, sensitivity: "base" }));
  if (kind === "task") { await runImportTask(files[0]); return; }
  let ctx = ctxOverride || importCtx; importCtx = null;   // datos de la búsqueda que originó la importación (título, artista, enlace)
  lastImportKind = kind;
  const pdfRange = savedPdf?.range ?? (kind === "pdf" ? $("pdf-pages").value.replace(/\s+/g, "") : "");
  const token = ++importToken;
  const alive = () => token === importToken;
  const needsAi = kind === "photo" || kind === "images" || kind === "pdf";
  let job = savedPdf, pdfStore;
  busy.open(needsAi ? "Leyendo partitura con IA" : "Importando partitura");
  try {
    let score;
    let importWarnings = [];
    if (kind === "pdf") {
      pdfStore = await lazy("store");
      if (!job) {
        busy.log("Guardando el PDF en este dispositivo…");
        const hash = await digestPdf(files[0]);
        const old = await pdfStore.getPendingPdfImport();
        if (!alive()) return;
        if (old && old.hash === hash && old.range === pdfRange) job = old;
        else {
          if (old && Object.keys(old.completed).length) {
            const replace = await confirmDialog({ title: "Hay un PDF pendiente", text: "Empezar otra importación reemplaza el avance guardado. Si querés conservarlo, tocá Retomar PDF en el inicio.", yes: "Empezar otra", no: "Conservar el avance" });
            if (!alive()) return;
            if (!replace) { busy.close(); renderPendingPdf(old); return; }
          }
          const next = { id: newId(), hash, file: files[0], range: pdfRange, context: ctx, completed: {} };
          if (old) pdfStore.deletePdfPages(old.id).catch(() => {});
          try { await pdfStore.savePendingPdfImport(next); }
          catch { throw new Error("No se pudo guardar el PDF en este dispositivo. Liberá espacio y reintentá."); }
          job = next;
        }
      }
      ctx = job.context;
      if (!alive()) return;
      renderPendingPdf(job);
    }
    if (needsAi) {
      if (job && !navigator.onLine) {
        busy.error("Sin conexión. El PDF y las partes leídas siguen guardados en este dispositivo.");
        $("busy-resume-pdf").hidden = false;
        return;
      }
      if (!settings.apiKey) {
        busy.error("Falta la API key. Cargala en Ajustes para leer fotos y PDF con IA.", true); return;
      }
      if (!navigator.onLine && !job) { busy.error("Sin conexión a internet: la lectura por IA la necesita."); return; }
      busy.log("Preparando imágenes…");
      const ctl = new AbortController();
      composeAbort = ctl;
      const imp = await lazy("importers"), omr = await lazy("omr");
      let blobs = [];
      if (kind === "pdf") {
        let cached = null;
        if (job) { try { cached = await pdfStore.getPdfPages(job.id); } catch { cached = null; } }
        if (cached && Array.isArray(cached.images) && cached.images.length && cached.range === pdfRange) {
          busy.log("Usando las páginas ya preparadas…");
          blobs = Object.assign(cached.images, { pageNumbers: cached.pageNumbers, totalPages: cached.totalPages, blank: cached.blank || [] });
        } else {
          busy.log("Convirtiendo el PDF a imágenes…");
          blobs = await imp.pdfToImages(files[0], {
            range: pdfRange, signal: ctl.signal,
            onPage: (page, total) => alive() && busy.log(`Preparando página ${page} de ${total}…`),
          });
          if (job) pdfStore.savePdfPages(job.id, { images: [...blobs], pageNumbers: blobs.pageNumbers, totalPages: blobs.totalPages, blank: blobs.blank, range: pdfRange }).catch(() => {});   // si no entra, se prepara de nuevo la próxima vez
        }
        if (blobs.blank.length) importWarnings.push(`Páginas sin contenido visible: ${blobs.blank.join(", ")}.`);
      } else {
        for (let i = 0; i < files.length; i++) { busy.log(`Preparando imagen ${i + 1} de ${files.length}…`); blobs.push(await imp.prepareImage(files[i])); }
      }
      if (!alive()) return;
      if (!blobs.length) throw new Error("No se obtuvieron imágenes para leer.");
      if (job) {
        busy.log("Leyendo el PDF. Cada parte se guarda al terminar.");
        $("busy-spinner").classList.add("stop");
        pdfProgress.start(blobs.pageNumbers, job.completed);
      }
      const checkpoint = job && {
        completed: job.completed,
        async save(id, parsed) {
          // Guardar una copia de cada resultado antes de dar el fragmento por terminado.
          const updated = await pdfStore.updatePendingPdfImport(job.id, (current) => {
            current.completed[id] = parsed;
            return current;
          });
          if (!updated) throw new Error("La importación cambió en otra pestaña.");
          job.completed[id] = parsed;
        },
      };
      score = await omr.recognizeScore(blobs, {
        provider: settings.provider || "anthropic", apiKey: settings.apiKey, model: settings.model,
        checkpoint, concurrency: job?.serial ? 1 : undefined,
        signal: ctl.signal,
        onWarning: (msg) => { if (!importWarnings.includes(msg)) importWarnings.push(msg); },
        onPart: (event) => { if (job && alive()) pdfProgress.update(event); },
        onProgress: (m) => { if (alive() && (!job || m === "Armando la partitura…")) busy.log(m); },
      });
      if (!score.title || score.title === "Sin título") score.title = files[0].name.replace(/\.[^.]+$/, "");
    } else {
      busy.log("Leyendo el archivo…");
      const imp = await lazy("importers");
      score = kind === "midi" ? await imp.importMidiFile(files[0]) : await imp.importMusicXml(files[0]);
      if (!score.title) score.title = files[0].name.replace(/\.[^.]+$/, "");
    }
    if (!alive()) return;
    const v = validateScore(score);
    if (!v.ok || !v.score.measures.length) { busy.error("No se pudo leer ninguna nota de la partitura. " + (v.errors || []).slice(0, 2).join(" ")); return; }
    v.score.id = v.score.id || newId();
    v.score.origin = ORIGIN_OF[kind] || "importada";   // foto / imágenes / PDF: se le buscan avisos de importación en Revisión; MusicXML / MIDI: sólo "importada"
    if (ctx) {
      if (ctx.title) v.score.title = ctx.title;
      if (ctx.artist) v.score.artist = ctx.artist;
      if (/^https?:\/\/\S+$/i.test(ctx.sourceUrl || "")) v.score.sourceUrl = ctx.sourceUrl;
    }
    if (job) {
      // Usar el mismo ID al retomar, por si se cerró la app justo después de guardar el borrador.
      v.score.id = job.id;
      v.score.draft = true;
      const existing = await store.get(job.id);
      if (!alive()) return;
      if (!existing) await store.save(v.score);
      if (!alive()) return;
      await pdfStore.updatePendingPdfImport(job.id, () => null);
      pdfStore.deletePdfPages(job.id).catch(() => {});
      if (!alive()) return;
      renderPendingPdf(null);
      if (existing) v.score = existing;
    }
    busy.close();
    openReview(v.score, !job, [...importWarnings, ...v.errors], ctx ? `Importada para «${ctx.title}»${ctx.artist ? " de " + ctx.artist : ""}. Revisá las notas antes de practicar.` : (kind === "pdf" ? "Revisá las notas y la digitación antes de practicar, especialmente donde hay varias voces." : undefined));
    if (ctx && editState) editState.fromSearch = true;
  } catch (err) {
    if (!alive()) return;
    console.error(err);
    if (job && err?.kind === "rate" && !job.serial) {
      job.serial = true;
      await pdfStore.updatePendingPdfImport(job.id, (current) => ({ ...current, serial: true })).catch(() => {});
    }
    if (!alive()) return;
    if (job) renderPendingPdf(job);
    const kept = job ? Object.keys(job.completed).length : 0;
    const detail = kept ? ` Avance guardado: ${kept} ${kept === 1 ? "parte" : "partes"}. Podés retomar este PDF desde el inicio.` : "";
    busy.error((err && err.message ? err.message : String(err)) + detail, ["auth", "model"].includes(err?.kind));
    $("busy-resume-pdf").hidden = !job || !["network", "rate", "server", "storage"].includes(err?.kind);
  } finally { if (alive() && needsAi) composeAbort = null; }
}
const importMap = { "imp-photo": ["file-photo", "photo"], "imp-images": ["file-images", "images"], "imp-pdf": ["file-pdf", "pdf"], "imp-xml": ["file-xml", "xml"], "imp-midi": ["file-midi", "midi"], "imp-task": ["file-task", "task"] };
const NEEDS_KEY_IMPORT = new Set(["photo", "images", "pdf"]);   // leen con IA
for (const [btn, [inp, kind]] of Object.entries(importMap)) {
  $(btn).addEventListener("click", () => { if (NEEDS_KEY_IMPORT.has(kind) && !hasApiKey()) { askForKey(); return; } closeSheet(); $(inp).click(); });
  $(inp).addEventListener("change", (e) => { const f = e.target.files; runImport(kind, f); e.target.value = ""; });
}

/* ---------- buscar una canción: resultados ---------- */
// Orden (todos gratuitos): tu biblioteca → incluidas en PianoCheck → ediciones gratuitas encontradas (IA con búsqueda web) → Crear con IA → Transcribir desde un audio → Tocarla vos → Importar un archivo.
// srch = { title, artist, sourceUrl, library, local, ai: "idle"|"loading"|"nokey"|"skipped"|"done", res, gen, edit, directFail, ctl, token }
let srch = null, srchToken = 0;
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } };
const SEARCH_TTL = 14 * 86400000;

function persistSearch() {
  if (!srch) return;
  const ls = { title: srch.title, artist: srch.artist, sourceUrl: srch.sourceUrl, at: Date.now() };
  if (srch.res && srch.res.editions && srch.res.editions.length) { ls.editions = srch.res.editions; ls.kind = srch.res.identified && srch.res.identified.kind; }
  settings.lastSearch = ls;
  store.saveSettings({ lastSearch: ls }).catch(() => {});
}
function clearLastSearch() {
  if (!settings.lastSearch) return;
  settings.lastSearch = null;
  store.saveSettings({ lastSearch: null }).catch(() => {});
  renderSearchCard();
}
function renderSearchCard() {
  const ls = settings.lastSearch, on = !!(ls && ls.title && Date.now() - (ls.at || 0) < SEARCH_TTL);
  $("search-card").hidden = !on;
  if (!on) return;
  $("search-card-title").textContent = ls.artist ? `«${ls.title}» — ${ls.artist}` : `«${ls.title}»`;
  $("search-card-sub").textContent = "Volvé a tus resultados para importar la edición que conseguiste.";
  const go = $("search-card-go"); go.textContent = `Seguir con «${ls.title}»`; go.setAttribute("aria-label", `Seguir con «${ls.title}»`);
}
$("search-card-go").addEventListener("click", () => { const ls = settings.lastSearch; if (ls) openSearch(ls, { cached: true }); });
$("search-card-x").addEventListener("click", clearLastSearch);

/** Abre la pantalla de resultados y lanza la búsqueda. q = {title, artist?, sourceUrl?, editions?}; o.cached reutiliza las ediciones ya encontradas. */
function openSearch(q, o = {}) {
  if (srch && srch.ctl) srch.ctl.abort();
  const s = srch = {
    title: String(q.title || "").trim(), artist: String(q.artist || "").trim(), sourceUrl: String(q.sourceUrl || "").trim(),
    library: [], local: null, ai: "idle", res: null, gen: null, edit: false, directFail: {}, ctl: null, token: ++srchToken, paid: !!settings.showPaid,
  };
  if (!s.title) { toast("Escribí el título de la canción."); return; }
  if (o.cached && Array.isArray(q.editions) && q.editions.length) {
    s.res = { editions: q.editions, errors: [], retryable: false, rejected: 0, identified: { title: s.title, artist: s.artist, kind: q.kind || "unknown" }, cached: true };
    s.ai = "done";
  }
  if (!o.cached) persistSearch();
  show("search");
  renderSearch();
  $("search-body").scrollTop = 0;
  runSearch(s);
}
async function runSearchLocal(s) {
  let lib = [];
  try { lib = (await store.list()) || []; } catch (e) { lib = []; }
  const r = await searchSong({ title: s.title, artist: s.artist, sourceUrl: s.sourceUrl }, { library: lib, freeOnly: !settings.showPaid });   // sin IA: sólo biblioteca, incluidas y enlaces
  if (s !== srch) return;
  s.library = lib; s.local = r;
  renderSearch();
}
async function runSearch(s) {
  await runSearchLocal(s);
  if (s !== srch || s.ai === "done") return;
  await runSearchAi(s, false);
}
function refreshSearchLocal() { if (srch) runSearchLocal(srch); }
function resumeSearchAfterSettings() {
  const s = srch; if (!s) return;
  if (s.paid !== !!settings.showPaid) { s.paid = !!settings.showPaid; runSearchLocal(s); if (settings.apiKey) runSearchAi(s, true); else { s.ai = "nokey"; s.res = null; renderSearch(); } return; }
  if (!settings.apiKey) return;
  if (s.ai === "nokey" || (s.res && s.res.errors.some((e) => e.kind === "auth"))) runSearchAi(s, true);
  else if (s.gen && s.gen.kind === "auth") { s.gen = null; renderSearch(); }
}
async function runSearchAi(s, force) {
  if (!settings.apiKey) { s.ai = "nokey"; renderSearch(); return; }
  if (s.local && (s.local.inLibrary.length || s.local.included.length) && !force) { s.ai = "skipped"; renderSearch(); return; }
  if (s.ctl) s.ctl.abort();
  const ctl = new AbortController(); s.ctl = ctl; s.ai = "loading"; s.res = null; renderSearch();
  const res = await searchSong({ title: s.title, artist: s.artist, sourceUrl: s.sourceUrl }, { library: s.library, ai: { provider: settings.provider || "anthropic", apiKey: settings.apiKey, model: settings.model || undefined }, signal: ctl.signal, skipAiIfLocal: false, freeOnly: !settings.showPaid });
  if (s !== srch || ctl.signal.aborted) return;
  s.paid = !!settings.showPaid;
  s.ctl = null; s.res = res; s.ai = "done";
  persistSearch();
  renderSearch();
}

const SCOPE_ES = { song: "Canción", album: "Cancionero o álbum que la incluye", collection: "Cancionero o álbum que la incluye" };
const FORMAT_ES = { musicxml: "MusicXML", midi: "MIDI", pdf: "PDF", web: "Página web" };
const spin = (t) => `<div class="srch-load" role="status"><span class="spinner sm" aria-hidden="true"></span><span>${t}</span></div>`;

const isFreeEd = (e) => e && e.free === true;
function editionHtml(ed, i, s) {
  const fail = s.directFail[ed.url];
  const free = isFreeEd(ed);
  const showFile = !ed.importable || !!fail;
  return `<li class="ed" data-i="${i}">
    <div class="ed-top"><b class="ed-t">${esc(ed.title)}</b>${ed.artist ? `<span class="ed-a">${esc(ed.artist)}</span>` : ""}</div>
    <div class="ed-src">Fuente: <b>${esc(ed.publisher)}</b>${hostOf(ed.url) && hostOf(ed.url) !== String(ed.publisher).toLowerCase() ? ` · ${esc(hostOf(ed.url))}` : ""}</div>
    <div class="tags"><span class="tag ${free ? "free" : "paid"}">${free ? (ed.access === "open" ? "Gratis · acceso libre" : "Gratis del autor") : "Comercial"}</span><span class="tag scope ${ed.scope === "song" ? "song" : "album"}">${SCOPE_ES[ed.scope] || "Canción"}</span><span class="tag">${FORMAT_ES[ed.format] || "Página web"}</span></div>
    ${ed.note ? `<p class="ed-note">${esc(ed.note)}</p>` : ""}
    ${fail ? `<p class="ed-fail" role="status">${ic("warn", "sm")}<span>${esc(fail)}</span></p>` : ""}
    <div class="row wrap">
      ${ed.importable ? `<button class="btn primary" data-act="direct" aria-label="Importar ${esc(ed.title)}">${ic("share", "sm")}Importar</button>` : ""}
      <a class="btn${ed.importable ? "" : " primary"}" href="${esc(ed.url)}" target="_blank" rel="noopener noreferrer" aria-label="Abrir ${esc(ed.title)} (se abre en otra pestaña)">${ic("ext", "sm")}Abrir</a>
      ${showFile ? `<button class="btn" data-act="import-ed" aria-label="Importar archivo descargado de ${esc(ed.title)}">${ic("pdf", "sm")}${free ? "Importar archivo descargado" : "Importar un archivo"}</button>` : ""}
    </div></li>`;
}
function catalogLinksHtml(s) {
  const links = s.local ? s.local.searchLinks : buildSearchLinks({ title: s.title, artist: s.artist }, { freeOnly: !settings.showPaid });
  if (!links.length) return "";
  return `<div class="srch-cats"><p class="srch-h-s">${settings.showPaid ? "Buscar en catálogos" : "Buscá vos en catálogos gratuitos"}</p><ul class="cat-links">${links.map((l) => `<li><a class="btn" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${ic("ext", "sm")}${esc(l.label)}</a></li>`).join("")}</ul></div>`;
}
function editionsSection(s) {
  const paid = !!settings.showPaid;
  const title = paid ? "Ediciones encontradas" : "Ediciones gratuitas encontradas";
  const h = `<h3 class="srch-h">${ic("book")}${title}${keyTag()}</h3><p class="expect"><b>Qué esperar:</b> la partitura real, tal cual. Sólo si es de acceso libre (dominio público o licencia abierta) o su autor la regala; en canciones modernas casi nunca hay.</p>`;
  const wrap = (inner, busyAttr = "") => `<section class="srch-sec path" aria-label="${title}"${busyAttr}>${h}${inner}${catalogLinksHtml(s)}</section>`;
  if (s.ai === "nokey") return wrap(`<div class="srch-note">${ic("info")}<div><p>Para buscar ediciones gratuitas en la web necesito tu API key de IA.</p><span>Los otros caminos de abajo (transcribir, grabar, importar) funcionan sin ella.</span></div><button class="btn" data-act="need-key">Ir a Ajustes</button></div>`);
  if (s.ai === "loading" || s.ai === "idle") return wrap(`${spin("Buscando ediciones gratuitas en la web…")}<div class="skel" aria-hidden="true"></div>`, ` aria-busy="true"`);
  if (s.ai === "skipped") return wrap(`<div class="srch-note">${ic("info")}<div><p>Ya hay una versión para tocar, así que no busqué ediciones.</p></div><button class="btn" data-act="search-ai">Buscar ediciones igual</button></div>`);
  const r = s.res || { editions: [], errors: [] };
  const all = r.editions || [];
  const eds = paid ? all : all.filter(isFreeEd);
  const errs = (r.errors || []).filter((e) => e.source === "ai");
  let out = "";
  if (eds.length) {
    if (eds.some((e) => e.scope !== "song")) out += `<p class="hint srch-hint">«${esc(s.title)}» puede ser también el nombre de un álbum. Las ediciones marcadas como cancionero o álbum incluyen la canción junto con otras.</p>`;
    out += `<ul class="eds">${eds.map((e) => editionHtml(e, all.indexOf(e), s)).join("")}</ul>`;
  }
  if (errs.length) {
    const auth = errs.some((e) => e.kind === "auth");
    out += `<div class="srch-note warn" role="alert">${ic("warn")}<div><p>${esc(errs[0].message)}</p></div><div class="srch-btns">${auth ? `<button class="btn" data-act="settings">Ir a Ajustes</button>` : ""}${r.retryable ? `<button class="btn primary" data-act="retry-ai">${ic("restart", "sm")}Reintentar</button>` : ""}</div></div>`;
  } else if (!eds.length) {
    out += `<div class="srch-note">${ic("info")}<div><p>No encontré una edición gratuita de esta canción.</p><span>Seguí con los caminos de abajo.</span></div></div>`;
  } else {
    out += `<div class="row srch-again"><button class="btn sm ghost" data-act="search-ai">${ic("restart", "sm")}Buscar de nuevo</button></div>`;
  }
  return wrap(out);
}
function genFailText(err) {
  const k = err && err.kind;
  if (k === "compose" || k === "refusal") return "La IA no pudo reconstruir esta canción.";
  if (k === "parse") return "La respuesta de la IA no se pudo leer.";
  const c = classifyFailure(err);
  if (c === "network") return "No se pudo conectar con la IA. Revisá tu conexión.";
  if (c === "rate") return "La IA llegó a su límite de uso por ahora.";
  if (c === "auth") return "Falta una API key válida para pedirle la canción a la IA.";
  return "La IA no pudo armar esta canción.";
}
function renderSearch() {
  const s = srch; if (!s) return;
  const body = $("search-body");
  if (s.edit) { const t = $("se-title"), a = $("se-artist"); if (t) s.editTitle = t.value; if (a) s.editArtist = a.value; }
  const st = body.scrollTop, local = s.local;
  const lk = s.sourceUrl ? `<p class="srch-link">${ic("ext", "sm")}<a href="${esc(s.sourceUrl)}" target="_blank" rel="noopener noreferrer">Enlace: ${esc(hostOf(s.sourceUrl) || s.sourceUrl)}</a></p>` : "";
  let h = `<section class="srch-head" aria-label="Canción buscada">
    <div class="srch-id"><span class="srch-k">Partitura de</span><h2 class="srch-title">${esc(s.title)}</h2>${s.artist ? `<p class="srch-artist">${esc(s.artist)}</p>` : ""}${lk}</div>
    ${s.edit ? `<div class="srch-edit"><label class="field-s">Título<input id="se-title" type="text" maxlength="120" autocomplete="off" value="${esc(s.editTitle ?? s.title)}"></label><label class="field-s">Artista (opcional)<input id="se-artist" type="text" maxlength="120" autocomplete="off" value="${esc(s.editArtist ?? s.artist)}"></label><div class="row wrap"><button class="btn primary" data-act="edit-go">${ic("search", "sm")}Buscar de nuevo</button><button class="btn" data-act="edit-cancel">Cancelar</button></div></div>`
      : `<div class="row wrap"><button class="btn" data-act="edit">${ic("pencil", "sm")}Editar búsqueda</button><button class="btn" data-act="import-mine">${ic("pdf", "sm")}Importar un archivo</button></div>`}
  </section>`;
  if (s.gen && s.gen.status === "failed") {
    const g = s.gen;
    h += `<div class="srch-fail" role="alert">${ic("warn")}<div class="sf-t"><b>${esc(g.msg)}</b>${g.detail ? `<span>${esc(g.detail)}</span>` : ""}<span>No perdí tu búsqueda: seguís con «${esc(s.title)}»${s.artist ? " de " + esc(s.artist) : ""}${s.sourceUrl ? " y su enlace" : ""}.${g.compose ? " Probá alguno de los otros caminos." : ""}</span></div>
      <div class="sf-btns">${g.compose ? `<button class="btn primary" data-act="tx-file">${ic("wave", "sm")}Transcribir desde un audio</button><button class="btn" data-act="take">${ic("midi", "sm")}Tocarla vos</button><button class="btn" data-act="import-mine">${ic("pdf", "sm")}Importar un archivo</button>` : `<button class="btn primary" data-act="import-mine">${ic("pdf", "sm")}Importar un archivo</button>`}<button class="btn" data-act="edit">${ic("pencil", "sm")}Editar la búsqueda</button>${g.kind === "auth" ? `<button class="btn" data-act="settings">Ir a Ajustes</button>` : ""}${g.retryable ? `<button class="btn" data-act="gen">${ic("restart", "sm")}Reintentar</button>` : ""}</div></div>`;
  }
  // 1) tu biblioteca
  if (!local) h += `<section class="srch-sec" aria-label="En tu biblioteca" aria-busy="true"><h3 class="srch-h">En tu biblioteca</h3>${spin("Mirando tu biblioteca…")}</section>`;
  else if (local.inLibrary.length) {
    h += `<section class="srch-sec" aria-label="En tu biblioteca"><h3 class="srch-h">En tu biblioteca</h3><p class="expect"><b>Qué esperar:</b> exactamente la partitura que ya guardaste. Sin costo ni esfuerzo.</p><ul class="eds">${local.inLibrary.map((m) => {
      const sc = s.library.find((x) => x.id === m.scoreId) || {};
      const meta = [sc.derivedFrom ? "Versión de «" + (sc.derivedFrom.title || "otra") + "»" : "", sc.measures ? `${sc.measures.length} compases` : ""].filter(Boolean).join(" · ");
      return `<li class="ed lib" data-id="${esc(m.scoreId)}"><div class="ed-top"><b class="ed-t">${esc(m.title)}</b></div>${meta ? `<div class="ed-src">${esc(meta)}</div>` : ""}<div class="row wrap"><button class="btn primary" data-act="play-lib" aria-label="Tocar ${esc(m.title)}">${ic("hand", "sm")}Tocar</button><button class="btn" data-act="listen-lib" aria-label="Escuchar ${esc(m.title)}">${ic("play", "sm")}Escuchar</button></div></li>`;
    }).join("")}</ul></section>`;
  }
  // 2) incluidas en PianoCheck
  if (local && local.included.length) {
    const byPiece = [];
    for (const m of local.included) { let g = byPiece.find((x) => x.id === m.pieceId); if (!g) byPiece.push(g = { id: m.pieceId, vs: [] }); g.vs.push(m); }
    h += `<section class="srch-sec" aria-label="Incluidas en PianoCheck"><h3 class="srch-h">Incluidas en PianoCheck</h3><p class="expect"><b>Qué esperar:</b> arreglos ya listos en la app; la melodía es fiel y el arreglo es sencillo.</p><ul class="eds">${byPiece.map((g) => {
      const pc = PIECES.find((x) => x.id === g.id) || { title: g.vs[0].title, composer: "" };
      const [main, ...more] = g.vs;
      return `<li class="ed inc" data-p="${esc(g.id)}"><div class="ed-top"><b class="ed-t">${esc(pc.title)}</b>${pc.composer ? `<span class="ed-a">${esc(pc.composer)}</span>` : ""}</div>
        <div class="ed-src">${esc(main.label === "Solo melodía" ? "Melodía sencilla" : main.label)}${more.length ? " · hay una versión con acompañamiento" : ""} · incluida</div>
        <div class="row wrap"><button class="btn primary" data-act="play-piece" data-v="${esc(main.versionId)}" aria-label="Tocar ${esc(pc.title)}: ${esc(main.label)}">${ic("hand", "sm")}Tocar</button><button class="btn" data-act="listen-piece" data-v="${esc(main.versionId)}" aria-label="Escuchar ${esc(pc.title)}: ${esc(main.label)}">${ic("play", "sm")}Escuchar</button>${more.map((v) => `<button class="btn" data-act="play-piece" data-v="${esc(v.versionId)}" aria-label="Tocar ${esc(pc.title)}: ${esc(v.label)}">${esc(v.label)}</button>`).join("")}</div></li>`;
    }).join("")}</ul></section>`;
  }
  if (local && !local.inLibrary.length && !local.included.length) h += `<p class="srch-none">No está en tu biblioteca ni entre las partituras incluidas.</p>`;
  // 3) ediciones gratuitas (y catálogos gratuitos)
  h += editionsSection(s);
  // 4) crear con IA
  h += `<section class="srch-sec path main" aria-label="Crear con IA"><h3 class="srch-h">${ic("sparkle")}Crear con IA${keyTag()}</h3>
    <p class="expect"><b>Qué esperar:</b> la IA arma la canción de memoria en dos pasos (hoja guía con tonalidad, acordes y forma; después las notas) y se verifica sola. Suele acertar canciones conocidas, con errores: escuchala y corregila. Esfuerzo bajo. Necesita tu API key.</p>
    <details class="adjust"><summary>Ajustar arreglo <span class="adjust-now">${ARRANGE_MODES[composeArrange].name}</span></summary>
      <div class="seg wide opts adjust-seg" role="group" aria-label="Ajustar arreglo">${arrangeSegHtml()}</div><p class="hint gen-desc">${ARRANGE_MODES[composeArrange].desc}</p></details>
    <div class="row wrap"><button class="btn primary" data-act="gen">${ic("sparkle", "sm")}Crear con IA</button></div></section>`;
  // 5) transcribir desde un audio
  h += `<section class="srch-sec path" aria-label="Transcribir desde un audio"><h3 class="srch-h">${ic("wave")}Transcribir desde un audio</h3>
    <p class="expect"><b>Qué esperar:</b> convierte un audio tuyo en notas, en este dispositivo. Muy bueno con una melodía clara; regular con voces o bandas. Esfuerzo medio. PianoCheck no descarga audio de YouTube ni de otros servicios.</p>
    <div class="row wrap"><button class="btn" data-act="tx-file">${ic("wave", "sm")}Elegir un archivo de audio</button><button class="btn" data-act="tx-mic">${ic("mic", "sm")}Grabar con el micrófono</button></div></section>`;
  // 6) tocarla o tararearla
  h += `<section class="srch-sec path" aria-label="Tocarla o tararearla vos"><h3 class="srch-h">${ic("midi")}Tocarla o tararearla vos</h3>
    <p class="expect"><b>Qué esperar:</b> grabás la melodía que sabés. Con piano MIDI es exacta; con micrófono se transcribe. Después le sumás acompañamiento. Esfuerzo medio: tenés que saberla.</p>
    <div class="row wrap"><button class="btn" data-act="take">${ic("rec", "sm")}Grabar la melodía</button></div></section>`;
  // 7) importar un archivo
  h += `<section class="srch-sec path" aria-label="Importar un archivo que ya tengas"><h3 class="srch-h">${ic("pdf")}Importar un archivo que ya tengas</h3>
    <p class="expect"><b>Qué esperar:</b> la fidelidad del archivo. Foto y PDF se leen con IA (con algún error); MusicXML y MIDI entran tal cual. Esfuerzo bajo.</p>
    <div class="row wrap"><button class="btn" data-act="import-mine">${ic("pdf", "sm")}Importar un archivo</button></div></section>`;
  body.innerHTML = h;
  body.scrollTop = st;
  if (s.edit && !s.editFocused) { s.editFocused = true; const t = $("se-title"); if (t) t.focus(); }
}

async function playLocalScore(sc) {
  clearLastSearch();
  practiceScreen.startPractice(validateScore(sc).score);
}
/** Escuchar una pieza incluida (sin tocarla): la misma vista de práctica en modo escucha. */
function listenPiece(pieceId, versionId) {
  const base = getPieceScore(pieceId, versionId);
  if (!base) { toast("No encontré esa versión."); return; }
  practiceScreen.startPractice(validateScore(base).score, { listen: true });
}
async function playPiece(pieceId, versionId) {
  const base = getPieceScore(pieceId, versionId);
  if (!base) { toast("No encontré esa versión."); return; }
  base.origin = "incluida";
  let sc = null;
  try { sc = await store.get(base.id); if (!sc) sc = await store.save(base); } catch (e) { toast("No se pudo guardar en tu biblioteca: " + e.message, 4500); sc = base; }
  playLocalScore(sc);
}
function importFromSearch(ed) {
  const s = srch; if (!s) return;
  openSheet({ path: "import", importFor: { title: s.title, artist: s.artist, sourceUrl: ed ? ed.url : s.sourceUrl } });
}
async function importDirect(ed) {
  const s = srch; if (!s) return;
  const token = ++importToken; const alive = () => token === importToken;
  lastImportKind = "direct";
  busy.open("Descargando la edición");
  const ctl = new AbortController(); composeAbort = ctl;
  const r = await fetchEditionFile(ed, { signal: ctl.signal });
  composeAbort = null;
  if (!alive()) return;
  busy.close();
  if (r.error) {
    s.directFail[ed.url] = ["network", "http", "format", "unsupported"].includes(r.kind) ? "No pude bajar el archivo desde la app. Abrí la partitura, descargala y usá «Importar archivo descargado»." : r.error;
    renderSearch(); return;
  }
  delete s.directFail[ed.url];
  const kind = ed.format === "musicxml" ? "xml" : ed.format === "midi" ? "midi" : "pdf";
  const file = new File([r.blob], r.filename, { type: r.blob.type });
  runImport(kind, [file], { title: s.title, artist: s.artist, sourceUrl: ed.url });
}
/** "Crear con IA" (hoja guía + partitura + verificación): si falla, no hay diálogo con sólo «Cerrar»: se vuelve a los resultados con la búsqueda intacta. */
async function doGenerate() {
  const s = srch; if (!s) return;
  s.gen = null;
  const token = ++importToken; const alive = () => token === importToken && s === srch;
  lastImportKind = "compose";
  const fail = (err, kind) => {
    const c = kind || classifyFailure(err);
    s.gen = { status: "failed", msg: genFailText(err), kind: c, retryable: c === "network" || c === "rate", compose: !!(err && err.kind === "compose"), detail: err && err.kind === "compose" && err.reason ? err.reason : "" };
    renderSearch(); $("search-body").scrollTop = 0;
    const b = $("search-body").querySelector(".srch-fail .btn"); if (b) b.focus({ preventScroll: true });
  };
  if (!hasApiKey()) { askForKey(); return; }
  busy.open("Armando la partitura");
  const ctl = new AbortController(); composeAbort = ctl;
  const m = ARRANGE_MODES[composeArrange] || ARRANGE_MODES.auto;
  try {
    const cm = await lazy("compose"), omr = await lazy("omr");
    const prov = settings.provider || "anthropic";
    const r = await cm.composeStepwise({ query: s.title, artist: s.artist, sourceUrl: s.sourceUrl, level: m.level, style: m.style, web: true, provider: prov, apiKey: settings.apiKey, model: settings.model || (omr.DEFAULT_MODELS || {})[prov], onProgress: (t) => alive() && busy.log(t), signal: ctl.signal });
    if (!alive()) return;
    const score = r.score;
    score.id = score.id || newId();
    score.origin = "ia";
    if (s.artist) score.artist = s.artist;
    busy.close();
    const rest = r.report && r.report.summary ? ` Quedó sin resolver: ${r.report.summary}.` : "";
    openReview(score, true, null, `Hecha con IA de memoria: revisala con Escuchar antes de practicar.${rest}`, { listen: true });
    if (editState) editState.fromSearch = true;
  } catch (err) {
    if (!alive()) return;
    if (!(err && err.name === "OmrError")) console.error(err);
    busy.close();
    fail(err);
  } finally { if (composeAbort === ctl) composeAbort = null; }
}
$("search-body").addEventListener("click", async (e) => {
  const sa = e.target.closest("[data-arrange]"); if (sa) { setArrange(sa.dataset.arrange); return; }
  const btn = e.target.closest("button[data-act]"); if (!btn || !srch) return;
  const s = srch, act = btn.dataset.act, li = btn.closest("li");
  try {
    if (act === "edit") { s.edit = true; s.editTitle = s.title; s.editArtist = s.artist; s.editFocused = false; renderSearch(); $("search-body").scrollTop = 0; }
    else if (act === "edit-cancel") { s.edit = false; renderSearch(); }
    else if (act === "edit-go") {
      const t = $("se-title").value.trim(); if (!t) { toast("Escribí el título de la canción."); $("se-title").focus(); return; }
      openSearch({ title: t, artist: $("se-artist").value.trim(), sourceUrl: s.sourceUrl });
    }
    else if (act === "import-mine") importFromSearch(null);
    else if (act === "tx-file") { tx.openChoose(txCtx(s)); $("file-audio").click(); }
    else if (act === "tx-mic") { tx.openChoose(txCtx(s)); $("tx-rec").click(); }
    else if (act === "take") tx.openTake(txCtx(s));
    else if (act === "import-ed") importFromSearch(s.res.editions[+li.dataset.i]);
    else if (act === "direct") await importDirect(s.res.editions[+li.dataset.i]);
    else if (act === "search-ai" || act === "retry-ai") { s.gen = s.gen && s.gen.status === "failed" ? s.gen : null; await runSearchAi(s, true); }
    else if (act === "gen") await doGenerate();
    else if (act === "settings") openSettings();
    else if (act === "need-key") askForKey();
    else if (act === "play-lib") playLocalScore(await resolveScore(li.dataset.id));
    else if (act === "play-piece") await playPiece(li.dataset.p, btn.dataset.v);
    else if (act === "listen-lib") { clearLastSearch(); practiceScreen.startPractice(await resolveScore(li.dataset.id), { listen: true }); }
    else if (act === "listen-piece") { clearLastSearch(); listenPiece(li.dataset.p, btn.dataset.v); }
  } catch (err) { toast("Error: " + err.message, 4000); }
});
$("search-back").addEventListener("click", goLibrary);
$("lib-search").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("lib-search-q").value.trim();
  if (!q) { $("lib-search-q").focus(); return; }
  $("lib-search-q").value = "";
  if (parseMusicLink(q)) { link = null; renderLink(); openSheet({ query: q }); startResolve(q); }
  else openSearch({ title: q });
});

/* ---------- arreglo: "Solo melodía" y "Agregar acompañamiento" sin IA, siempre como versión nueva ---------- */
const EST_ES = { sencilla: "Arreglo sencillo", media: "Arreglo medio", elaborada: "Arreglo elaborado" };
const SUFFIX_RE = /\s*\((solo melodía|con acompañamiento|más elaborado)\)\s*$/i;
const baseTitle = (t) => String(t || "Sin título").replace(SUFFIX_RE, "").trim() || "Sin título";
function describeEstimate(score) {
  const a = analyzeScore(score);
  const hands = a.hands === "rh" ? "sólo mano derecha" : a.hands === "lh" ? "sólo mano izquierda" : a.hands === "both" ? "ambas manos" : "sin notas";
  const range = a.range.min != null ? ` · de ${midiName(a.range.min)} a ${midiName(a.range.max)}` : "";
  return { label: EST_ES[a.estimated], text: `${EST_ES[a.estimated]} · ${hands}${range}`, a };
}
/** Versión nueva (otro id, título con sufijo, vínculo a la original). kind "melodia" | "acomp". Devuelve null si no cambia nada. */
function makeArrangement(score, kind) {
  const out = kind === "melodia" ? melodyOnly(score) : addAccompaniment(score);
  if (JSON.stringify(out.measures) === JSON.stringify(score.measures)) return null;
  out.id = newId();
  out.title = `${baseTitle(score.title)} (${kind === "melodia" ? "solo melodía" : "con acompañamiento"})`;
  out.derivedFrom = { id: score.id, title: baseTitle(score.title) };
  delete out.level; delete out.updatedAt; delete out.createdAt;
  return out;
}
let arrCtx = null, arrOpener = null;
function openArrange(score, from) {
  arrCtx = { score: clone(score), from };
  arrOpener = document.activeElement;
  $("arr-piece").textContent = score.title || "Sin título";
  $("arr-est").innerHTML = `Ahora: <b>${esc(describeEstimate(score).text)}</b>`;
  $("arr-ai").disabled = false;
  $("sheet-arrange").hidden = false;
  $("arr-melody").focus();
}
function closeArrange() { $("sheet-arrange").hidden = true; arrCtx = null; arrOpener && arrOpener.focus && arrOpener.focus({ preventScroll: true }); }
$("arr-close").addEventListener("click", closeArrange);
$("sheet-arrange").addEventListener("click", (e) => { if (e.target === $("sheet-arrange")) closeArrange(); });
async function applyArrange(kind) {
  if (!arrCtx) return;
  let base = arrCtx.score; const from = arrCtx.from;
  try {
    if (from === "review") { base = await saveReview(); if (!base) return; }   // la original (con sus correcciones) queda guardada tal cual
    const out = makeArrangement(base, kind);
    if (!out) { toast(kind === "melodia" ? "Esta partitura ya es sólo melodía." : "Ya tiene ese acompañamiento.", 3200); return; }
    out.origin = "arreglo";
    const saved = await store.save(validateScore(out).score);
    const est = describeEstimate(saved).label;
    closeArrange();
    if (from === "review") openReview(saved, false, null, `Versión nueva de «${base.title}» · ${est}. La original quedó guardada sin cambios.`);
    else { await refreshLibrary(); toast(`Creé «${saved.title}» · ${est}`, 3600); const c = document.querySelector(`#library-list .card[data-id="${CSS.escape(saved.id)}"]`); if (c) { c.classList.add("flash"); c.scrollIntoView({ block: "nearest" }); } }
  } catch (err) { toast("No se pudo crear la versión: " + err.message, 4500); }
}
$("arr-melody").addEventListener("click", () => applyArrange("melodia"));
$("arr-acc").addEventListener("click", () => applyArrange("acomp"));
$("review-arrange").addEventListener("click", () => { const v = validateScore(editState.score); if (!v.ok) { toast("Primero tiene que haber alguna nota."); return; } v.score.title = $("review-title").value.trim() || v.score.title; openArrange(v.score, "review"); });
/** Avanzado: arreglo más elaborado pedido a la IA, usando las notas de la partitura como base (sourceScore). */
$("arr-ai").addEventListener("click", async () => {
  if (!arrCtx) return;
  let base = arrCtx.score; const from = arrCtx.from;
  if (!settings.apiKey) { closeArrange(); toast("Necesitás tu API key de IA en Ajustes.", 3800); openSettings(); return; }
  if (from === "review") { base = await saveReview(); if (!base) return; }
  closeArrange();
  lastImportKind = "arrange";
  const token = ++importToken; const alive = () => token === importToken;
  busy.open("Armando un arreglo más elaborado");
  const ctl = new AbortController(); composeAbort = ctl;
  try {
    const cm = await lazy("compose"), omr = await lazy("omr");
    const prov = settings.provider || "anthropic";
    const score = await cm.composeScore({ query: baseTitle(base.title), artist: base.artist, sourceUrl: base.sourceUrl, level: "pro", style: "acompanamiento", sourceScore: base, provider: prov, apiKey: settings.apiKey, model: settings.model || (omr.DEFAULT_MODELS || {})[prov], onProgress: (t) => alive() && busy.log(t), signal: ctl.signal });
    if (!alive()) return;
    delete score.level;
    score.id = newId(); score.origin = "ia"; score.title = `${baseTitle(base.title)} (más elaborado)`; score.derivedFrom = { id: base.id, title: baseTitle(base.title) };
    if (base.artist) score.artist = base.artist;
    busy.close();
    openReview(score, true, null, `Arreglo armado por IA a partir de las notas de «${baseTitle(base.title)}». Revisalo antes de practicar.`);
  } catch (err) {
    if (!alive()) return;
    busy.close(); toast((err && err.message) || "No se pudo armar el arreglo.", 5000);
  } finally { if (composeAbort === ctl) composeAbort = null; }
});

/* ---------- revisión / edición ---------- */
const DUR_NAME = { w: "redonda", h: "blanca", q: "negra", "8": "corchea", "16": "semicorchea", "32": "fusa" };
const durText = (ev) => `${DUR_NAME[ev.d] || ev.d}${ev.dots ? " con puntillo" : ""}`;
const tiemposText = (x) => { const r = Math.round(x * 100) / 100; return `${String(r).replace(".", ",")} ${r === 1 ? "tiempo" : "tiempos"}`; };
function openReview(score, isNew, warnings, note, extra = {}) {
  editState = { score: clone(score), selected: null, hist: createHistory(60), isNew, warnings: warnings || [], tab: "pitch", issues: [], issueIdx: 0, cmMeasure: null };
  $("review-note").hidden = !note; $("review-note-t").textContent = note || "";
  $("review-note-listen").hidden = !(note && extra.listen);
  $("review-title").value = score.title || "";
  $("review-bpm").value = score.bpm || 80;
  $("cm-box").hidden = true;
  show("review");
  reviewR.clearMarks(); reviewR.setCursor(null); reviewR.setFocusMeasure(null);
  lcR.close("silent");
  reviewSteps = buildSteps(editState.score, "both");
  reviewR.draw(editState.score, reviewSteps);
  annoR.setScore(score.id, score.measures.length);
  refreshReviewPhrases();
  refreshReview();
  if (editState.issues.length) requestAnimationFrame(() => gotoIssue(0, true));
  else if (warnings && warnings.length) toast("Aviso: " + warnings[0], 4500);
  syncDraftUi();
  if (isNew) autoDraft(); else if (isDraft(score)) { editState.draft = true; syncDraftUi(); }
}
/* ----- borradores: lo que llega a Revisión se guarda solo ----- */
let draftT = 0;
function syncDraftUi() { const d = !!(editState && editState.draft); $("review-discard").hidden = !d; $("review-draft").hidden = !d; }
async function autoDraft() {
  const es = editState; if (!es) return;
  if (!es.score.id) es.score.id = newId();
  es.score.draft = true; es.draft = true; syncDraftUi();
  try { await store.save(validateScore(es.score).score); } catch (e) { toast("No pude guardar el borrador: " + e.message, 4500); }
}
/** Guarda de nuevo el borrador (con los cambios de Revisión) poco después de cada edición. */
function scheduleDraftSave() {
  if (!editState || !editState.draft) return;
  clearTimeout(draftT);
  const es = editState;
  draftT = setTimeout(() => { if (editState === es && es.draft) { es.score.draft = true; store.save(validateScore(es.score).score).catch(() => {}); } }, 700);
}
async function flushDraft() {
  clearTimeout(draftT);
  const es = editState;
  if (es && es.draft) { es.score.title = $("review-title").value.trim() || es.score.title || "Sin título"; es.score.draft = true; try { await store.save(validateScore(es.score).score); } catch (e) { /* sin guardar */ } }
}
$("review-title").addEventListener("input", scheduleDraftSave);
$("review-note-listen").addEventListener("click", () => $("review-play").click());
$("review-discard").addEventListener("click", async () => {
  if (!editState || !editState.draft) return;
  if (!(await confirmDialog({ title: "¿Descartar este borrador?", text: "La partitura se borra de tu biblioteca. No se puede deshacer.", yes: "Descartar", no: "Seguir editando" }))) return;
  const id = editState.score.id; clearTimeout(draftT); editState.draft = false;
  try { await store.del(id); } catch (e) { /* ya no estaba */ }
  toast("Borrador descartado"); goLibrary();
});
function selNote() {
  const s = editState && editState.selected; if (!s) return null;
  const m = editState.score.measures[s.measure]; const ev = m && m[s.hand][s.idx];
  return ev && ev.k[s.keyIdx] ? { ev, key: ev.k[s.keyIdx] } : null;
}
/* avisos de importación + íconos sobre los compases */
function computeIssues() {
  if (!editState || !needsImportCheck(editState.score)) return [];
  return detectIssues(editState.score, { warnings: editState.warnings });
}
function reviewBadges() {
  const out = [];
  const cm = editState.score.comments || {};
  Object.keys(cm).forEach((k) => out.push({ measure: +k, type: "comment", label: `Comentario del compás ${+k + 1}: ${cm[k]}` }));
  editState.issues.forEach((it, i) => { if (!it.reviewed) out.push({ measure: it.measure, type: "warn", current: i === editState.issueIdx, label: `Aviso: ${it.text}` }); });
  return out;
}
function renderIssueBar() {
  const list = editState.issues, bar = $("review-issues");
  bar.hidden = !list.length;
  if (!list.length) { reviewR.setFocusMeasure(null); return; }
  const it = list[editState.issueIdx], pend = list.filter((x) => !x.reviewed).length;
  $("is-count").textContent = `Aviso ${editState.issueIdx + 1} de ${list.length}${pend ? "" : " · todos revisados"}`;
  $("is-text").textContent = it.text;
  bar.classList.toggle("reviewed", it.reviewed);
  $("is-done").setAttribute("aria-pressed", String(it.reviewed));
  $("is-done-t").textContent = it.reviewed ? "Revisado (deshacer)" : "Marcar como revisado";
  $("is-prev").disabled = $("is-next").disabled = list.length < 2;
  reviewR.setFocusMeasure(it.measure);
}
function gotoIssue(i, first) {
  const n = editState.issues.length; if (!n) return;
  editState.issueIdx = ((i % n) + n) % n;
  renderIssueBar();
  reviewR.setBadges(reviewBadges());
  reviewR.scrollToMeasure(editState.issues[editState.issueIdx].measure);
  void first;
}
$("is-prev").addEventListener("click", () => gotoIssue(editState.issueIdx - 1));
$("is-next").addEventListener("click", () => gotoIssue(editState.issueIdx + 1));
$("is-done").addEventListener("click", () => {
  const it = editState.issues[editState.issueIdx]; if (!it) return;
  commit(setReviewed(editState.score, it.key, !it.reviewed), { keepSel: true });
});
/** Todo se recalcula después de cada cambio. */
function refreshReview() {
  editState.issues = computeIssues();
  editState.issueIdx = Math.max(0, Math.min(editState.issueIdx, editState.issues.length - 1));
  reviewR.setBadges(reviewBadges());
  renderIssueBar();
  updateEditUi();
}
function updateEditUi() {
  const sel = selNote(), has = !!sel;
  $("ed-bar").hidden = !has;
  $("ed-del").disabled = !has;
  $("ed-comment").disabled = !has && editState.cmMeasure == null;
  $("ed-ref").hidden = !referenceFor(editState.score);
  { const n = suggestTies(editState.score).length; $("ed-ties-all").hidden = !n; $("ed-ties-all-t").textContent = `Ligar notas repetidas (${n})`; }
  $("ed-undo").disabled = !editState.hist.canUndo; $("ed-redo").disabled = !editState.hist.canRedo;
  document.querySelectorAll("#ed-tabs button").forEach((b) => { const on = b.dataset.tab === editState.tab; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
  document.querySelectorAll("#ed-bar .ed-tools").forEach((t) => (t.hidden = t.dataset.tab !== editState.tab));
  if (sel) {
    const s = editState.selected, midi = keyToMidi(sel.key);
    $("review-sel").innerHTML = `Seleccionada: <b>${midi == null ? sel.key : midiName(midi)}</b> — compás ${s.measure + 1}, ${HANDS_ES[s.hand]} · ${durText(sel.ev)}${sel.ev.f && sel.ev.f[s.keyIdx] ? ` · dedo ${sel.ev.f[s.keyIdx]}` : ""}`;
    document.querySelectorAll("#ed-dur button").forEach((b) => { const on = b.dataset.d === sel.ev.d; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
    $("ed-dot").setAttribute("aria-pressed", String(!!sel.ev.dots));
    $("ed-tie").setAttribute("aria-pressed", String(isTied(sel.ev, sel.key)));
    const f = (sel.ev.f && sel.ev.f[s.keyIdx]) || 0;
    document.querySelectorAll("#ed-fing button").forEach((b) => { const on = +b.dataset.f === f; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
    $("ed-hand-t").textContent = s.hand === "rh" ? "Pasar a la mano izquierda" : "Pasar a la mano derecha";
    $("ins-chord").disabled = false;
  } else $("review-sel").textContent = editState.score.measures.length ? "Tocá una nota de la partitura para corregirla." : "";
  reviewR.setSelected(sel ? editState.selected : null);
}
/** Aplica el resultado de una operación de js/review.js: historial, selección, aviso si el compás se pasa. */
function commit(r, { keepSel = false } = {}) {
  if (!r || !r.ok) { toast((r && r.error) || "No se pudo hacer ese cambio.", 3800); return false; }
  const m = editState.selected ? editState.selected.measure : null;
  editState.hist.push({ score: editState.score, selected: editState.selected });
  editState.score = r.score; scheduleDraftSave();
  if (!keepSel) editState.selected = r.ref || null;
  if (r.warn && r.warn.over && m != null) toast(`El compás ${m + 1} se pasa por ${tiemposText(r.warn.over)}. Acortá otra nota o sacá un silencio.`, 5200);
  redrawReview();
  return true;
}
function redrawReview() {
  const st = $("review-score").scrollTop;
  reviewSteps = buildSteps(editState.score, "both");
  reviewR.draw(editState.score, reviewSteps);
  if (lcR.isOpen) lcR.invalidate();
  annoR.prune(editState.score.measures.length);
  $("review-score").scrollTop = st;
  refreshReviewPhrases();
  refreshReview();
}
const edSel = () => (selNote() ? editState.selected : null);
const doEdit = (op, ...args) => { const ref = edSel(); if (!ref) return; commit(op(editState.score, ref, ...args)); };
reviewR.onNoteTap((ref) => { if (!editState) return; editState.selected = ref; updateEditUi(); });
reviewR.onBadgeTap(({ measure, type }) => {
  if (!editState) return;
  if (type === "comment") openCommentBox(measure);
  else { const i = editState.issues.findIndex((x) => x.measure === measure && !x.reviewed); if (i >= 0) gotoIssue(i); }
});
$("ed-up").addEventListener("click", () => doEdit(shiftPitch, 1));
$("ed-down").addEventListener("click", () => doEdit(shiftPitch, -1));
$("ed-oct-up").addEventListener("click", () => doEdit(shiftPitch, 12));
$("ed-oct-down").addEventListener("click", () => doEdit(shiftPitch, -12));
$("ed-del").addEventListener("click", () => doEdit(deleteNote));
$("ed-tabs").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b || !editState) return; editState.tab = b.dataset.tab; updateEditUi(); });
$("ed-dur").addEventListener("click", (e) => { const b = e.target.closest("button"); const s = selNote(); if (!b || !s) return; doEdit(setDuration, b.dataset.d, s.ev.dots || 0); });
$("ed-dot").addEventListener("click", () => { const s = selNote(); if (s) doEdit(setDuration, s.ev.d, s.ev.dots ? 0 : 1); });
$("ed-tie").addEventListener("click", () => doEdit(toggleTie));
/** Partituras con una versión incluida con la que se pueden comparar (por ahora, el Preludio en Do mayor de Bach). */
function referenceFor(score) {
  const t = String((score && score.title) || "").toLowerCase();
  if (!/prel(udio|ude)|bwv ?846/.test(t) || ((score && score.measures) || []).length < 20) return null;
  return getPieceScore("bach-preludio-bwv846", "preludio");
}
$("ed-ref").addEventListener("click", () => {
  if (!editState) return;
  const ref = referenceFor(editState.score); if (!ref) return;
  const d = diffAgainst(editState.score, ref), n = editState.score.measures.length;
  const extra = n > d.compared ? ` Los compases ${d.compared + 1} en adelante no se pueden comparar (la versión incluida tiene ${d.compared}).` : "";
  if (!d.bad.length) { toast(`Los ${d.compared} compases coinciden con la versión incluida.${extra}`, 5200); return; }
  const list = d.bad.map((b) => b.measure + 1), shown = list.length > 12 ? list.slice(0, 12).join(", ") + "…" : list.join(", ");
  if (!window.confirm(`Difieren de la versión incluida ${list.length} de ${d.compared} compases: ${shown}.\n\n¿Reemplazarlos por los de la versión incluida? Los dedos que ya tengas escritos se conservan. Podés deshacerlo.${extra}`)) return;
  if (commit(repairFromReference(editState.score, ref, d.bad.map((b) => b.measure)), { keepSel: true })) toast(`Corregidos ${list.length} compases. Con «Deshacer» volvés atrás.`, 5200);
});
$("ed-ties-all").addEventListener("click", () => {
  if (!editState) return;
  const list = suggestTies(editState.score), n = list.length;
  if (!n) { toast("No encontré ligaduras que falten."); return; }
  if (commit(applySuggestedTies(editState.score, list), { keepSel: true })) toast(`Listo: ${n} ${n === 1 ? "nota ligada" : "notas ligadas"}. Con «Deshacer» volvés atrás.`, 4200);
});
$("ed-hand").addEventListener("click", () => doEdit(moveHand));
$("ed-fing").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) doEdit(setFinger, +b.dataset.f); });
$("ed-fing-0").addEventListener("click", () => doEdit(setFinger, 0));
function fillFingering() {
  const editing = screen === "review";
  const source = editing ? editState?.score : current;
  if (!source) return;
  const { score, added, skipped } = suggestFingering(source);
  if (!added) {
    toast(skipped ? "Los acordes restantes necesitan digitación manual." : "La partitura ya tiene digitación.");
    return;
  }
  if (editing) commit({ ok: true, score }, { keepSel: true });
  else {
    practiceScreen.applyFingeringSuggestion(score);
    toast(`Sugerí ${added} dedos para esta práctica. Para guardarlos, usá Revisión.`, 4500);
    return;
  }
  toast(`Sugerí ${added} dedos. ${skipped ? "Algunos acordes requieren revisión manual." : "Podés ajustarlos en Dedo."}`, 4200);
}
$("review-fingering").addEventListener("click", fillFingering);
$("practice-fingering").addEventListener("click", fillFingering);
$("ins-before").addEventListener("click", () => doEdit(insertEvent, "before"));
$("ins-after").addEventListener("click", () => doEdit(insertEvent, "after"));
$("ins-chord").addEventListener("click", () => doEdit(insertEvent, "chord"));
$("ins-rest-before").addEventListener("click", () => doEdit(insertEvent, "before", { rest: true }));
$("ins-rest-after").addEventListener("click", () => doEdit(insertEvent, "after", { rest: true }));
function undoRedo(kind) {
  const cur = { score: editState.score, selected: editState.selected };
  const h = kind === "undo" ? editState.hist.undo(cur) : editState.hist.redo(cur);
  if (!h) return;
  editState.score = h.score; editState.selected = h.selected; scheduleDraftSave(); redrawReview();
}
$("ed-undo").addEventListener("click", () => undoRedo("undo"));
$("ed-redo").addEventListener("click", () => undoRedo("redo"));
/* comentarios por compás */
function openCommentBox(m) {
  editState.cmMeasure = m;
  $("cm-label").textContent = `Comentario del compás ${m + 1}`;
  $("cm-input").value = (editState.score.comments && editState.score.comments[m]) || "";
  $("cm-box").hidden = false; $("cm-input").focus();
  $("ed-comment").disabled = false;
}
function closeCommentBox() { $("cm-box").hidden = true; }
$("ed-comment").addEventListener("click", () => { const s = edSel(); const m = s ? s.measure : editState.cmMeasure; if (m != null) openCommentBox(m); });
const saveComment = (text) => { const m = editState.cmMeasure; if (m == null) return; if (commit(setComment(editState.score, m, text), { keepSel: true })) closeCommentBox(); };
$("cm-save").addEventListener("click", () => saveComment($("cm-input").value));
$("cm-del").addEventListener("click", () => saveComment(""));
$("cm-input").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); saveComment($("cm-input").value); } });
async function saveReview() {
  const sc = editState.score;
  sc.title = $("review-title").value.trim() || "Sin título";
  clearTimeout(draftT); delete sc.draft;   // Guardar confirma el borrador (misma partitura, mismo id: no se duplica)
  sc.bpm = Math.max(30, Math.min(240, parseInt($("review-bpm").value, 10) || sc.bpm || 80));
  const v = validateScore(sc);
  v.score.id = sc.id || newId();
  try { await store.save(v.score); } catch (e) { toast("No se pudo guardar: " + e.message, 4500); return null; }
  editState.isNew = false; editState.draft = false; syncDraftUi();
  if (editState.fromSearch) clearLastSearch();   // ya conseguiste la partitura de esa búsqueda
  return v.score;
}
$("review-save").addEventListener("click", async () => { if (await saveReview()) { toast("Partitura guardada"); history.state && history.state.s ? history.back() : show("library", false); } });
$("review-save-practice").addEventListener("click", async () => { const s = await saveReview(); if (s) practiceScreen.startPractice(s); });
$("review-task").addEventListener("click", () => { const v = validateScore(editState.score); if (!v.ok) { toast("Primero tiene que haber alguna nota."); return; } v.score.title = $("review-title").value.trim() || v.score.title; openTaskSheet(v.score, { bpm: parseInt($("review-bpm").value, 10) || v.score.bpm }); });
$("review-back").addEventListener("click", async () => {
  if (editState && editState.draft) { await flushDraft(); toast("Quedó como borrador en tu biblioteca", 2800); goLibrary(); return; }
  if (editState && (editState.hist.canUndo || editState.isNew) && !(await confirmDialog({ title: "¿Salir sin guardar?", text: "Los cambios que hiciste en esta partitura se pierden.", yes: "Salir sin guardar", no: "Seguir editando" }))) return;
  goLibrary();
});

/* ---------- tareas para la clase ---------- */
const taskTemplate = (t, n) => ({ range: t.from != null ? { from: t.from, to: t.to } : null, hands: t.hands || "both", loop: t.from != null, mode: t.mode || "espera", n });
const nIntentos = (k) => `${k} ${k === 1 ? "intento" : "intentos"}`;
function taskCardHtml(sc, t, atts) {
  const n = (sc.measures || []).length, tpl = taskTemplate(t, n);
  const eq = (atts || []).filter((a) => sameKind(a, tpl, n)).sort((p, q) => p.at - q.at);
  const last = eq.length ? `Último: ${eq[eq.length - 1].accuracy}%${tpl.mode === "pulso" ? " a pulso" : ""} · ${nIntentos(eq.length)}` : "Todavía sin intentos";
  const title = esc(sc.title || "Sin título");
  return `<li class="card task-card" data-task="${esc(sc.id)}"><div class="card-top"><div><span class="task-k">Tarea</span><div class="t">${title}</div></div></div>
    ${t.text ? `<p class="task-text">${esc(t.text)}</p>` : ""}
    <div><div class="task-meta">${esc(describeTask(t, n))}</div><div class="task-meta">${esc(last)}</div></div>
    <div class="row"><button class="btn primary grow" data-tact="start" aria-label="Empezar la tarea de ${title}">${ic("play", "sm")}Empezar</button>
    <button class="btn" data-tact="share" aria-label="Compartir resumen de ${title}">${ic("share", "sm")}Compartir resumen</button>
    <button class="btn icon danger" data-tact="del" aria-label="Quitar la tarea de ${title}">${ic("trash")}</button></div></li>`;
}
async function saveTasks() { await store.saveSettings({ tasks: settings.tasks }); }
$("task-list").addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-tact]"); if (!btn) return;
  const id = btn.closest(".card").dataset.task, act = btn.dataset.tact;
  try {
    if (act === "start") await startTask(id);
    else if (act === "share") await shareTaskSummary(id);
    else if (act === "del" && await confirmDialog({ title: "¿Quitar esta tarea?", text: "Se saca de la lista de tareas. La partitura queda en tu biblioteca.", yes: "Quitar" })) {
      delete settings.tasks[id]; await saveTasks(); refreshLibrary(); toast("Tarea quitada");
    }
  } catch (err) { toast("Error: " + err.message, 4000); }
});
async function startTask(id) {
  const t = (settings.tasks || {})[id]; if (!t) throw new Error("No se encontró la tarea.");
  const sc = await resolveScore(id);
  $("toast").hidden = true;
  practiceScreen.startPractice(sc, { hands: t.hands, bpm: t.bpm, mode: t.mode, passage: t.from != null ? { from: t.from, to: t.to, loop: true } : null, task: t });
}
/** Resumen del último intento equivalente a la tarea. */
async function shareTaskSummary(id) {
  const t = (settings.tasks || {})[id]; if (!t) return;
  const sc = await resolveScore(id), n = sc.measures.length, tpl = taskTemplate(t, n);
  const atts = await store.attempts(id);
  const eq = atts.filter((a) => sameKind(a, tpl, n));
  if (!eq.length) { toast("Todavía no practicaste esta tarea. Tocá «Empezar».", 3600); return; }
  await shareText(buildSummary({ title: sc.title, n, att: eq[eq.length - 1], attempts: atts, task: t }));
}

/* Crear tarea (desde Revisión o desde una tarjeta de la biblioteca) */
let taskDraft = null, taskOpener = null;
function taskAutoText() {
  const d = taskDraft, whole = d.from === 0 && d.to === d.n - 1;
  const parts = [whole ? "Pieza entera" : `Compases ${rangeText({ from: d.from, to: d.to })}`, d.hands === "rh" ? "mano derecha" : d.hands === "lh" ? "mano izquierda" : "ambas manos", `${d.bpm} BPM`];
  return parts.join(", ") + "." + (d.mode === "pulso" ? " A pulso con el metrónomo." : "");
}
function syncTaskSheet() {
  const d = taskDraft;
  $("tk-from").textContent = d.from + 1; $("tk-to").textContent = d.to + 1; $("tk-bpm").textContent = d.bpm;
  $("tk-from-dn").disabled = d.from <= 0; $("tk-from-up").disabled = d.from >= d.to;
  $("tk-to-dn").disabled = d.to <= d.from; $("tk-to-up").disabled = d.to >= d.n - 1;
  document.querySelectorAll("#tk-hands button").forEach((b) => { const on = b.dataset.hands === d.hands; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
  document.querySelectorAll("#tk-mode button").forEach((b) => { const on = b.dataset.mode === d.mode; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
  $("tk-count").textContent = `${$("tk-text").value.length} / ${MAX_TASK_TEXT}`;
}
function openTaskSheet(score, o = {}) {
  const n = score.measures.length;
  taskDraft = { score, n, from: 0, to: n - 1, hands: "both", bpm: o.bpm || score.bpm || 80, mode: "espera" };
  taskOpener = document.activeElement;
  $("task-piece").textContent = `${score.title || "Sin título"} · ${n} ${n === 1 ? "compás" : "compases"}`;
  $("tk-text").value = "";
  syncTaskSheet();
  $("sheet-task").hidden = false; $("tk-text").focus();
}
function closeTaskSheet() { $("sheet-task").hidden = true; taskOpener && taskOpener.focus && taskOpener.focus(); taskDraft = null; }
$("task-close").addEventListener("click", closeTaskSheet);
$("sheet-task").addEventListener("click", (e) => { if (e.target === $("sheet-task")) closeTaskSheet(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("sheet-task").hidden && $("confirm").hidden) closeTaskSheet(); });
const moveTk = (k, d) => { const t = taskDraft; t[k] += d; if (t.from > t.to) { if (k === "from") t.from = t.to; else t.to = t.from; } t.from = Math.max(0, t.from); t.to = Math.min(t.n - 1, t.to); syncTaskSheet(); };
$("tk-from-dn").addEventListener("click", () => moveTk("from", -1)); $("tk-from-up").addEventListener("click", () => moveTk("from", 1));
$("tk-to-dn").addEventListener("click", () => moveTk("to", -1)); $("tk-to-up").addEventListener("click", () => moveTk("to", 1));
$("tk-bpm-dn").addEventListener("click", () => { taskDraft.bpm = Math.max(30, taskDraft.bpm - 4); syncTaskSheet(); });
$("tk-bpm-up").addEventListener("click", () => { taskDraft.bpm = Math.min(240, taskDraft.bpm + 4); syncTaskSheet(); });
$("tk-hands").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { taskDraft.hands = b.dataset.hands; syncTaskSheet(); } });
$("tk-mode").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { taskDraft.mode = b.dataset.mode; syncTaskSheet(); } });
$("tk-text").addEventListener("input", syncTaskSheet);
$("tk-auto").addEventListener("click", () => { const v = $("tk-text").value.trim(); $("tk-text").value = (taskAutoText() + (v ? " " + v : "")).slice(0, MAX_TASK_TEXT); syncTaskSheet(); });
async function currentTaskFile() {
  const d = taskDraft;
  annoP.flush(); annoR.flush();
  let annotations = null;
  try { annotations = await annoPersist.get(d.score.id); } catch (e) { /* sin anotaciones */ }
  const obj = buildTaskFile({ score: d.score, annotations, task: { from: d.from, to: d.to, hands: d.hands, bpm: d.bpm, mode: d.mode, text: $("tk-text").value } });
  const text = serializeTask(obj);
  return new File([text], taskFileName(d.score.title), { type: "application/json" });
}
$("task-share").addEventListener("click", async () => {
  try {
    const file = await currentTaskFile();
    const r = await shareFile(file, { title: `Tarea: ${taskDraft.score.title || "PianoCheck"}`, text: "Tarea de PianoCheck. Abrila en la app: Nueva partitura → Importar → Tarea del profe." });
    if (r === "downloaded") toast("Archivo guardado en Descargas. Mandalo por WhatsApp o mail.", 4200);
  } catch (e) { toast("No se pudo armar la tarea: " + e.message, 4200); }
});
$("task-download").addEventListener("click", async () => { try { const f = await currentTaskFile(); downloadFile(f, f.name); toast("Archivo guardado en Descargas.", 3200); } catch (e) { toast("No se pudo armar la tarea: " + e.message, 4200); } });

/* compartir / descargar archivos y texto */
function downloadFile(file, name) {
  const url = URL.createObjectURL(file), a = document.createElement("a");
  a.href = url; a.download = name || file.name; a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
/** "shared" | "cancel" | "downloaded". Usa el menú de compartir del sistema (WhatsApp, mail…) si acepta archivos. */
async function shareFile(file, { title, text } = {}) {
  try {
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title, text }); return "shared"; }
  } catch (e) { if (e && e.name === "AbortError") return "cancel"; }
  downloadFile(file, file.name);
  return "downloaded";
}
/** Comparte texto (y opcionalmente un archivo de audio). Sin menú del sistema: copia al portapapeles. */
async function shareText(text, file) {
  try {
    if (navigator.share) {
      const data = { title: "Resumen de práctica", text };
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) data.files = [file];
      await navigator.share(data);
      if (file && !data.files) downloadFile(file, file.name);
      return;
    }
  } catch (e) { if (e && e.name === "AbortError") return; }
  try { await navigator.clipboard.writeText(text); toast("Resumen copiado. Pegalo donde quieras.", 3600); }
  catch (e) { window.prompt("Copiá el resumen:", text); }
  if (file) downloadFile(file, file.name);
}

/* importar una tarea (.pianocheck) */
async function runImportTask(file) {
  lastImportKind = "task";
  const token = ++importToken; const alive = () => token === importToken;
  busy.open("Abriendo la tarea");
  try {
    if (file.size > MAX_TASK_BYTES) { busy.error("El archivo es demasiado grande para ser una tarea de PianoCheck."); return; }
    const text = await file.text();
    if (!alive()) return;
    const r = parseTaskFile(text);
    if (!r.ok) { busy.error(r.error); return; }
    r.score.origin = "tarea";
    const saved = await store.save(r.score);
    if (r.annotations) { try { await annoPersist.save(r.id, r.annotations); } catch (e) { /* sin anotaciones */ } }
    settings.tasks = { ...(settings.tasks || {}), [r.id]: { ...r.task, at: Date.now() } };
    const keys = Object.keys(settings.tasks).sort((p, q) => (settings.tasks[q].at || 0) - (settings.tasks[p].at || 0));
    keys.slice(30).forEach((k) => delete settings.tasks[k]);
    await saveTasks();
    busy.close();
    if (screen !== "library") show("library", false); else refreshLibrary();
    toast(`Tarea recibida: «${saved.title}». Tocá «Empezar».`, 4200);
  } catch (err) {
    if (!alive()) return;
    busy.error("No se pudo abrir el archivo: " + (err && err.message ? err.message : err));
  }
}

/* ---------- cuenta y sincronización (Google + Firebase; se carga bajo demanda) ---------- */
function paintAccount(st) {
  const on = st.status !== "off";
  $("acc-signin").hidden = on; $("acc-sync").hidden = !on; $("acc-signout").hidden = !on;
  $("acc-key").checked = !!st.syncKey;
  const el = $("acc-state"); el.hidden = !on && !st.message;
  const when = st.lastSync ? " Última sincronización: " + new Date(st.lastSync).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" }) + "." : "";
  el.textContent = !on ? st.message : st.status === "syncing" ? "Sincronizando…" : st.status === "error" ? "Sesión iniciada como " + st.email + ". " + st.message : st.status === "offline" ? "Sesión iniciada como " + st.email + ". " + st.message : "Sesión iniciada como " + st.email + "." + when;
  $("acc-intro").hidden = on;
}
async function initAccount() {
  try { const sy = await lazy("sync"); await sy.init(paintAccount); paintAccount(sy.getState()); } catch (e) { console.warn("Cuenta:", e.message); }
}
window.addEventListener("pianocheck-synced", async () => {
  try { await loadSettings(); if (screen === "library") refreshLibrary(); } catch (e) { /* la próxima apertura lo refleja */ }
});
$("acc-signin").addEventListener("click", async () => {
  const sy = await lazy("sync");
  sy.init(paintAccount); paintAccount({ ...sy.getState(), status: "syncing", email: "" });
  try { await sy.signIn(); } catch (e) { toast(sy.getState().message || e.message, 5000); paintAccount(sy.getState()); }
});
$("acc-sync").addEventListener("click", async () => { const sy = await lazy("sync"); try { await sy.syncNow(); toast("Sincronizado"); } catch (e) { toast(sy.getState().message, 5000); } });
$("acc-signout").addEventListener("click", async () => {
  if (!(await confirmDialog({ title: "Cerrar sesión", text: "Tus datos se quedan en este dispositivo; sólo se corta la sincronización con la cuenta.", yes: "Cerrar sesión", no: "Cancelar", danger: false }))) return;
  const sy = await lazy("sync"); await sy.signOut(); paintAccount(sy.getState());
});
$("acc-key").addEventListener("change", async () => { const sy = await lazy("sync"); await sy.setSyncKey($("acc-key").checked); });

/* ---------- ajustes ---------- */
async function loadSettings() {
  const s = await store.settings();
  settings = { ...DEFAULT_SETTINGS, ...s };
  settings.midiTransport = s.midiTransport !== false;
  syncKeyUi();
  applyLook();
  applyKeyboardSetting();
  player.setTimbre(settings.timbre); player.setVolume(settings.listenVolume == null ? 0.8 : settings.listenVolume);
  syncTimbreUi();
}
function syncTimbreUi() { document.querySelectorAll("#set-timbre button").forEach((b) => { const on = b.dataset.timbre === (settings.timbre || "piano"); b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }); }
$("set-timbre").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  settings.timbre = b.dataset.timbre === "suave" ? "suave" : "piano";
  store.saveSettings({ timbre: settings.timbre }).catch(() => {}); player.setTimbre(settings.timbre); syncTimbreUi();
  // pequeña muestra para comparar el timbre (sólo con el gesto de tocar el botón)
  player.unlock().then((ok) => { if (ok) player.play([60, 64, 67, 72].map((m, i) => ({ step: i, beat: i, at: i * 0.18, dur: 0.9, midi: m, hand: "rh" }))); }).catch(() => {});
});
function openSettings() {
  prevBeforeSettings = screen === "settings" ? prevBeforeSettings : screen;
  $("set-provider").value = settings.provider || "anthropic";
  $("set-key").value = settings.apiKey || ""; $("set-key").type = "password"; $("set-key-show").textContent = "Ver";
  $("set-model").value = settings.model || "";
  $("set-kb").checked = !!settings.onscreenKeyboard;
  $("set-midi-transport").checked = settings.midiTransport;
  $("set-phrases").checked = settings.showPhrases !== false;
  $("set-paid").checked = !!settings.showPaid;
  $("set-takes").checked = settings.saveTakes !== false;
  setMicSensUi(settings.micSensitivity);
  lazy("omr").then((m) => { if (m.DEFAULT_MODELS) $("set-model").placeholder = "por defecto: " + (m.DEFAULT_MODELS[$("set-provider").value] || ""); }).catch(() => {});
  show("settings");
}
/* ---------- API key: etiquetas «Necesita API key» y aviso ---------- */
const hasApiKey = () => !!String(settings.apiKey || "").trim();
/** Muestra u oculta todas las etiquetas «Necesita API key» según haya o no clave. */
function syncKeyUi() { const need = !hasApiKey(); document.querySelectorAll(".needs-key").forEach((el) => { el.hidden = !need; }); }
const keyTag = () => `<span class="tag needs-key"${hasApiKey() ? " hidden" : ""}>Necesita API key</span>`;
/** Sin API key: aviso breve con «Ir a Ajustes», que abre Ajustes con el foco en el campo de la clave. */
async function askForKey() {
  const go = await confirmDialog({ title: "Falta tu API key", text: "Esta función usa IA y necesita tu API key. Se guarda sólo en este dispositivo: cargala en Ajustes y volvé.", yes: "Ir a Ajustes", no: "Cerrar", danger: false });
  if (!go) return;
  closeSheet();
  if (tx.isOpen) tx.close();
  openSettings();
  $("set-key").focus();
}
$("set-provider").addEventListener("change", () => lazy("omr").then((m) => { if (m.DEFAULT_MODELS) $("set-model").placeholder = "por defecto: " + (m.DEFAULT_MODELS[$("set-provider").value] || ""); }).catch(() => {}));
$("set-key-show").addEventListener("click", () => { const k = $("set-key"); const show_ = k.type === "password"; k.type = show_ ? "text" : "password"; $("set-key-show").textContent = show_ ? "Ocultar" : "Ver"; });
function setMicSensUi(v) { const n = Math.round(Math.max(0, Math.min(1, Number.isFinite(+v) ? +v : 0.5)) * 100); $("set-mic-sens").value = n; $("set-mic-sens-val").textContent = n; }
function micSensFromUi() { return Math.max(0, Math.min(100, +$("set-mic-sens").value || 0)) / 100; }
$("set-mic-sens").addEventListener("input", () => { $("set-mic-sens-val").textContent = $("set-mic-sens").value; if (mic) mic.setSensitivity(micSensFromUi()); });
$("btn-open-settings").addEventListener("click", openSettings);
$("settings-back").addEventListener("click", () => (history.state && history.state.s ? history.back() : show(prevBeforeSettings, false)));
$("settings-save").addEventListener("click", async () => {
  settings = { ...settings, provider: $("set-provider").value, apiKey: $("set-key").value.trim(), model: $("set-model").value.trim(), onscreenKeyboard: $("set-kb").checked, showPhrases: $("set-phrases").checked, showPaid: $("set-paid").checked, saveTakes: $("set-takes").checked, micSensitivity: micSensFromUi() };
  settings.midiTransport = $("set-midi-transport").checked;
  try { await store.saveSettings(settings); toast("Ajustes guardados"); } catch (e) { toast("No se pudo guardar: " + e.message, 4500); return; }
  syncKeyUi();
  applyKeyboardSetting();
  practiceScreen.applyPhrases();
  if (editState) refreshReviewPhrases();
  history.state && history.state.s ? history.back() : show(prevBeforeSettings, false);
});

/* ---------- pasar ajustes a otro dispositivo ---------- */
function formCfg() {
  return { provider: $("set-provider").value, apiKey: $("set-key").value.trim(), model: $("set-model").value.trim() };
}
function shareUrlOrToast() {
  const c = formCfg();
  if (!c.apiKey) { toast("Primero cargá tu API key arriba.", 3200); return null; }
  try { return buildShareUrl(location.origin, location.pathname, c); }
  catch (e) { toast("No se pudo armar el código: " + e.message, 4000); return null; }
}
function hideShareQr() { $("share-qr-box").hidden = true; $("share-qr").innerHTML = ""; }
$("share-show").addEventListener("click", async () => {
  const url = shareUrlOrToast(); if (!url) return;
  stopScan();
  try {
    const qrcode = (await import("../vendor/qrcode-generator.mjs")).default;
    const qr = qrcode(0, "M"); qr.addData(url, "Byte"); qr.make();
    const n = qr.getModuleCount(), q = 4; let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + q} ${r + q}h1v1h-1z`;
    $("share-qr").innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 2 * q} ${n + 2 * q}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
    $("share-qr-box").hidden = false;
    $("share-qr-box").scrollIntoView({ block: "nearest", behavior: "smooth" });
  } catch (e) { console.error(e); toast("No se pudo generar el QR. Probá con «Compartir enlace».", 4500); }
});
$("share-hide").addEventListener("click", hideShareQr);
$("share-link").addEventListener("click", async () => {
  const url = shareUrlOrToast(); if (!url) return;
  try {
    if (navigator.share) { await navigator.share({ title: "PianoCheck: ajustes de IA", text: "Abrí este enlace para pasar la configuración de PianoCheck. Contiene una API key: no lo compartas.", url }); return; }
  } catch (e) { if (e && e.name === "AbortError") return; }
  try { await navigator.clipboard.writeText(url); toast("Enlace copiado. Contiene tu API key: no lo compartas.", 4200); }
  catch (e) { window.prompt("Copiá este enlace (contiene tu API key):", url); }
});
let scanStream = null, scanTimer = 0;
function stopScan() {
  clearInterval(scanTimer); scanTimer = 0;
  if (scanStream) { scanStream.getTracks().forEach((t) => t.stop()); scanStream = null; }
  const v = $("share-video"); if (v) { v.pause(); v.srcObject = null; }
  $("share-scan-box").hidden = true;
}
$("share-scan-close").addEventListener("click", stopScan);
$("share-scan").addEventListener("click", async () => {
  hideShareQr();
  const box = $("share-scan-box"), msg = $("share-scan-msg");
  if (!box.hidden) { stopScan(); return; }
  box.hidden = false;
  if (!("BarcodeDetector" in window)) {
    $("share-video").hidden = true;
    msg.textContent = "Este navegador no puede leer códigos QR desde la app. Pedile al otro dispositivo «Compartir enlace» y abrí el enlace acá, o escaneá el QR con la cámara del sistema: te abre este enlace.";
    return;
  }
  $("share-video").hidden = false; msg.textContent = "Apuntá la cámara al código QR del otro dispositivo.";
  try {
    const det = new window.BarcodeDetector({ formats: ["qr_code"] });
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
    const v = $("share-video"); v.srcObject = scanStream; await v.play();
    let busyScan = false;
    scanTimer = setInterval(async () => {
      if (busyScan || !scanStream) return; busyScan = true;
      try {
        const codes = await det.detect(v);
        for (const c of codes) {
          const tok = extractToken(c.rawValue);
          if (tok) { stopScan(); offerImport(tok); return; }
        }
      } catch (e) { /* cuadro sin imagen */ } finally { busyScan = false; }
    }, 300);
  } catch (e) {
    stopScan(); box.hidden = false; $("share-video").hidden = true;
    msg.textContent = e && e.name === "NotAllowedError" ? "No hay permiso para usar la cámara. Podés usar «Compartir enlace» en el otro dispositivo." : "No se pudo abrir la cámara: " + (e && e.message || e);
  }
});
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") { hideShareQr(); stopScan(); } });
window.addEventListener("pagehide", () => { hideShareQr(); stopScan(); });

/** Muestra el diálogo de importación (proveedor y key enmascarada). Nada se guarda sin aceptar. */
async function offerImport(token) {
  const r = decodeCfg(token);
  if (!r.ok) { toast("No se importó nada: " + r.error, 4500); return; }
  const c = r.cfg;
  const had = !!settings.apiKey;
  const text = `Proveedor: ${PROVIDER_NAMES[c.provider]}\nAPI key: ${maskKey(c.apiKey)}${c.model ? "\nModelo: " + c.model : ""}${had ? "\n\nReemplaza la configuración de IA que tenés en este dispositivo." : ""}`;
  const yes = await confirmDialog({ title: "¿Importar la configuración de IA de otro dispositivo?", text, yes: "Importar", no: "Cancelar", danger: false });
  if (!yes) return;
  try {
    settings = { ...settings, ...(await store.saveSettings({ provider: c.provider, apiKey: c.apiKey, model: c.model })) };
    syncKeyUi();
    if (screen === "settings") openSettings();
    toast("Configuración de IA importada.", 3000);
  } catch (e) { toast("No se pudo guardar: " + e.message, 4500); }
}
/** Si la URL trae #cfg=…, se borra el fragmento SIEMPRE (acepte o no) y recién después se ofrece importar. */
function handleIncomingHash() {
  const h = location.hash;
  if (!h.startsWith("#cfg=")) return;
  history.replaceState(history.state, "", location.pathname + location.search);
  const tok = extractToken(h);
  if (!tok) { toast("No se importó nada: el enlace no es válido.", 4500); return; }
  offerImport(tok);
}
window.addEventListener("hashchange", handleIncomingHash);

/** Entrada de notas (MIDI, teclado de pantalla o micrófono): despacha a Teoría o calibración antes que a Práctica
 * (practice-screen.js), porque esas dos no dependen de la sesión de práctica. */
function handleNoteOn(m, ts, src, velocity) {
  if (calibrating) { calibrating.taps.push(Number.isFinite(ts) ? ts : performance.now()); return; }
  ptTracker.activity();
  if (screen === "theory") { theory.noteOn(m); ptTracker.activity(); return; }
  practiceScreen.handleNoteOn(m, ts, src, velocity);
}

/* ---------- piano guía (teclado fijo en Práctica) ---------- */
const kb = createKeyboard($("piano"), { onKey: (m) => handleNoteOn(m), onKeyUp: (m) => practiceScreen.handleNoteOff(m) });
let kbOpen = false;   // con la Guía apagada el teclado se pliega; el usuario puede desplegarlo
function applyKeyboardSetting() {
  kb.setInteractive(!!settings.onscreenKeyboard); thKb.setInteractive(!!settings.onscreenKeyboard);
  kb.setLane(holdMode() !== "apagado"); syncHoldUi();
  const g = settings.guide !== false;
  $("guide-toggle").setAttribute("aria-pressed", String(g));
  $("kb-toggle").setAttribute("aria-pressed", String(!!settings.onscreenKeyboard));
  syncKbFold(); refreshInputPill(); updateConnectHint();
}
/** Guía apagada y sin teclado de pantalla: el teclado se pliega y queda una barra fina para desplegarlo. */
function syncKbFold() {
  const need = settings.guide === false && !settings.onscreenKeyboard;
  const folded = need && !kbOpen;
  $("kb-fold").hidden = !need;
  $("practice-panel").classList.toggle("kb-folded", folded);
  $("kb-fold").setAttribute("aria-expanded", String(!folded));
  $("kb-fold-t").textContent = folded ? "Mostrar teclado" : "Ocultar teclado";
}
$("kb-fold").addEventListener("click", () => { kbOpen = !kbOpen; syncKbFold(); if (kbOpen) requestAnimationFrame(() => practiceScreen.syncKeyboard(true)); });

/* ----- sostener las notas largas: la lógica vive en practice-screen.js, el seguimiento (createHoldTracker) y el
   ajuste «Sostener las notas» (compartido con Ajustes) quedan acá porque #set-hold también vive en Ajustes ----- */
const holds = createHoldTracker({ bpm: 80, now: () => performance.now(), onResult: (v) => practiceScreen.onHoldResult(v) });
const holdMode = () => normHoldMode(settings.holdMode);
const HOLD_HINT = { mostrar: "Anima y avisa cuánto sostener. No penaliza.", exigir: "Soltar antes marca el paso con error de duración (no corta el intento).", apagado: "Sin animación ni evaluación de duraciones." };
function syncHoldUi() {
  const m = holdMode();
  document.querySelectorAll("#hold-seg button, #set-hold button").forEach((b) => { const on = b.dataset.hold === m; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
  document.querySelectorAll(".hold-hint").forEach((e) => { e.textContent = HOLD_HINT[m]; });
}
function setHoldMode(m) {
  settings.holdMode = normHoldMode(m);
  store.saveSettings({ holdMode: settings.holdMode }).catch(() => {});
  if (settings.holdMode === "apagado") practiceScreen.resetHolds();
  kb.setLane(settings.holdMode !== "apagado"); syncHoldUi();
}
document.querySelectorAll("#hold-seg, #set-hold").forEach((g) => g.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setHoldMode(b.dataset.hold); }));

/* ---------- Teoría (escala mayor y grados) ---------- */
const thKb = createKeyboard($("th-piano"), { onKey: (m) => handleNoteOn(m), minWhite: 26 });
const theory = createTheory({
  $, kb: thKb, get player() { return player; }, toast,
  inputReady: () => midiConnected || !!(mic && mic.running) || !!settings.onscreenKeyboard,
  enableOnscreen: () => { settings.onscreenKeyboard = true; store.saveSettings({ onscreenKeyboard: true }).catch(() => {}); applyKeyboardSetting(); syncInputSheet(); toast("Teclado de pantalla activado", 2000); },
  loadProgress: () => store.theory(),
  saveResult: (...a) => store.saveTheory(...a),
  onProgress: (p) => { theoryProgress = p; refreshTheoryCard(); },
});
let theoryProgress = null;
function refreshTheoryCard() {
  const sub = $("theory-card-sub");
  if (!sub) return;
  const p = theoryProgress;
  const mastered = new Set([...masteredKeys(p, "escala"), ...masteredKeys(p, "grados")]).size;
  const days = streakDays(theoryDays(p), theoryDayKey());
  const parts = [];
  if (mastered) parts.push(`${mastered} de 12`);
  if (days) parts.push(`racha ${days} ${days === 1 ? "día" : "días"}`);
  sub.textContent = parts.length ? parts.join(" · ") : "La escala mayor y los acordes de cada grado, con tu piano.";
}
async function openTheory() {
  show("theory");
  await theory.open();
}
function leaveTheory() { theory.leave(); closePSheet(true); stopMic(); $("toast").hidden = true; }
for (const id of ["open-theory", "welcome-theory"]) {
  $(id).addEventListener("click", () => openTheory().catch((e) => toast("Error: " + e.message, 4000)));
}

$("th-back").addEventListener("click", () => goLibrary());
$("th-body").addEventListener("click", (e) => theory.onBodyClick(e));
$("th-aux").addEventListener("click", () => theory.onAux());
$("th-pill").addEventListener("click", () => openPSheet("input", $("th-pill")));
store.theory().then((p) => { theoryProgress = p; refreshTheoryCard(); }).catch(() => {});

/* ---------- frases repetidas: leyenda "Estructura" (fábrica makeStructure en practice-screen.js) ---------- */
let reviewStruct = null;   // se arma después de crear practiceScreen (usa su fábrica makeStructure, ver más abajo)
function refreshReviewPhrases() {
  const l = settings.showPhrases === false || !editState ? [] : findPhrases(editState.score);
  reviewR.setPhrases(l); reviewStruct.set(l, null);
}

/* ---------- hojas de Práctica (Conexión, Tempo, Bucle, Lectura, Sesión) ---------- */
const SHEET_TITLES = { input: "Conexión", tempo: "Tempo", loop: "Bucle", look: "Lectura", hands: "Manos y sesión", listen: "Escucha" };
const SHEET_OPENERS = { input: "input-pill", tempo: "btn-tempo", loop: "btn-loop", look: "btn-look", hands: "hands-link", listen: "lt-opts" };
let sheetName = null, sheetFrom = null;
function openPSheet(name, opener) {
  if (sheetName === name) { closePSheet(); return; }
  if (sheetName) closePSheet(true);
  sheetName = name; sheetFrom = opener || (name === "input" && screen === "theory" ? $("th-pill") : $(SHEET_OPENERS[name]));
  $("ps-title").textContent = SHEET_TITLES[name];
  document.querySelectorAll("#psheet .ps-sec").forEach((x) => (x.hidden = x.dataset.sec !== name));
  $("psheet").hidden = false;
  Object.entries(SHEET_OPENERS).forEach(([k, id]) => $(id).setAttribute("aria-expanded", String(k === name)));
  $("th-pill").setAttribute("aria-expanded", String(name === "input" && screen === "theory"));
  if (name === "loop") practiceScreen.initLoopSheet();
  if (name === "tempo") practiceScreen.syncModeUi();
  if (name === "input") syncInputSheet();
  if (name === "hands") practiceScreen.syncHandsUi();
  if (name === "listen") practiceScreen.syncListenSheet();
  $("ps-box").focus({ preventScroll: true });
}
function closePSheet(silent) {
  if (!sheetName) return;
  const was = sheetName; sheetName = null;
  if (was === "loop") practiceScreen.onCloseLoopSheet();
  $("psheet").hidden = true;
  Object.values(SHEET_OPENERS).forEach((id) => $(id).setAttribute("aria-expanded", "false")); $("th-pill").setAttribute("aria-expanded", "false");
  if (!silent && sheetFrom && sheetFrom.focus) sheetFrom.focus({ preventScroll: true });
  sheetFrom = null;
}
$("ps-close").addEventListener("click", () => closePSheet());
for (const [name, id] of Object.entries(SHEET_OPENERS)) $(id).addEventListener("click", () => openPSheet(name, $(id)));
document.addEventListener("pointerdown", (e) => {
  if (!sheetName || sheetName === "loop") return;   // el selector de bucle queda abierto para mirar la partitura
  if (e.target.closest("#psheet") || e.target.closest("#pr-head") || e.target.closest("#th-head") || e.target.closest("#confirm")) return;
  closePSheet(true);
}, true);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && sheetName && $("confirm").hidden) closePSheet(); });

/* estado de entrada: "MIDI listo" / "Micrófono" / "Teclado" / "Conectar piano" */
function refreshInputPill() {
  const pill = $("input-pill");
  let cls = "off", text = "Conectar piano", label = "Entrada: sin conectar. Tocá para conectar un piano";
  if (midiConnected) { cls = "ok"; text = "MIDI listo"; label = "Entrada: piano MIDI listo. Tocá para ver las opciones"; }
  else if (mic && mic.running) { cls = "alt"; text = "Micrófono"; label = "Entrada: micrófono activo. Tocá para ver las opciones"; }
  else if (settings.onscreenKeyboard) { cls = "alt"; text = "Teclado"; label = "Entrada: teclado de pantalla. Tocá para ver las opciones"; }
  pill.className = "input-pill " + cls;
  $("pill-t").textContent = text; pill.setAttribute("aria-label", label);
  const tp = $("th-pill");   // mismo estado compacto en Teoría
  tp.className = "input-pill " + cls; $("th-pill-t").textContent = text; tp.setAttribute("aria-label", label);
  theory.refreshInput();
}
function syncInputSheet() {
  $("input-lead").textContent = midiConnected ? "Piano MIDI conectado." : mic && mic.running ? "El micrófono está escuchando." : settings.onscreenKeyboard ? "Estás usando el teclado de pantalla." : "Elegí cómo te escucha la app.";
  $("midi-transport-hint").hidden = !midiConnected || settings.midiTransport === false;
  renderInstrumentList();
}
$("kb-toggle").addEventListener("click", () => {
  settings.onscreenKeyboard = !settings.onscreenKeyboard;
  store.saveSettings({ onscreenKeyboard: settings.onscreenKeyboard }).catch(() => {});
  applyKeyboardSetting(); syncInputSheet();
});

/* ---------- práctica (metrónomo, cuenta de entrada, entrada MIDI): el estado de la sesión vive en practice-screen.js ---------- */
const metro = createMetronome();

let currentProgram = null;
function refreshInstrumentUI() {
  const el = $("instr-status");
  if (currentProgram == null) { el.hidden = true; return; }
  el.hidden = false;
  const info = instruments.infoOf(settings.instrumentNames, settings.instrumentUsage, currentProgram, instruments.FP_30X_TONES);
  $("instr-name").textContent = instruments.labelOf(info);
  $("instr-num").textContent = String(info.display);
  $("instr-rename").setAttribute("aria-label", info.name ? `Renombrar «${info.name}»` : `Ponerle nombre al programa ${info.display}`);
}
function renderInstrumentList() {
  const list = instruments.rankedList(settings.instrumentNames, settings.instrumentUsage, instruments.FP_30X_TONES).slice(0, 8);
  const el = $("instr-list");
  el.hidden = !list.length;
  el.innerHTML = list.map((info) => `<li><button class="btn ghost sm instr-item" type="button" data-p="${info.program}">${esc(instruments.labelOf(info))}<span class="instr-n">${info.count}</span></button></li>`).join("");
}
function renameInstrument(program) {
  const info = instruments.infoOf(settings.instrumentNames, settings.instrumentUsage, program, instruments.FP_30X_TONES);
  const given = window.prompt(`Nombre para el programa ${info.display} (como lo llama tu piano):`, info.name || "");
  if (given === null) return;
  const clean = instruments.sanitizeName(given);
  const names = { ...settings.instrumentNames };
  if (clean) names[program] = clean; else delete names[program];
  settings.instrumentNames = names;
  store.saveSettings({ instrumentNames: names }).catch(() => {});
  refreshInstrumentUI(); renderInstrumentList();
}
$("instr-list").addEventListener("click", (e) => {
  const b = e.target.closest(".instr-item"); if (b) renameInstrument(Number(b.dataset.p));
});
function onMidiProgramChange(program) {
  currentProgram = program;
  settings.instrumentUsage = instruments.touchUsage(settings.instrumentUsage, program);
  store.saveSettings({ instrumentUsage: settings.instrumentUsage }).catch(() => {});
  refreshInstrumentUI(); renderInstrumentList();
}
$("instr-rename").addEventListener("click", () => { if (currentProgram != null) renameInstrument(currentProgram); });

const midi = createMidiInput({
  onNoteOn: onMidiNoteOn,
  onNoteOff: onMidiNoteOff,
  onPedal: (down, ts) => practiceScreen.holdPedal(down, ts),
  onProgramChange: onMidiProgramChange,
  onStatus: (s) => {
    midiConnected = !!s.connected;
    if (!midiConnected) { heldMidiCommands.clear(); midiChord.cancel(); currentProgram = null; refreshInstrumentUI(); }
    if (mic && mic.running) onMicStatus({ connected: true });
    $("midi-dot").classList.toggle("on", !!s.connected);
    $("midi-usb").classList.toggle("on", !!s.connected && s.via !== "ble");
    $("midi-ble").classList.toggle("on", !!s.connected && s.via === "ble");
    if (s.connected) markHintSeen();
    updateConnectHint();
    $("midi-status").textContent = s.connected ? `${s.name || "Piano"} (${s.via === "ble" ? "BT" : "USB"})` : s.error ? s.error : "Piano sin conectar";
    $("midi-status").title = $("midi-status").textContent;
    $("midi-status").classList.toggle("idle", !s.connected && !s.error);
    if (s.error) toast(s.error, 4500);
    refreshInputPill(); syncInputSheet(); tx.midiChanged();
  },
});

const heldMidiCommands = new Set();
/* La0 + Do8 juntas (dentro de 400 ms) reinician la práctica, igual que el botón Reiniciar. */
const midiChord = createMidiChord({
  onChord: () => { if (screen === "practice" && current) { practiceScreen.doRestart(); toast("Reiniciado", 2000); } },
  onSingle: (m) => practiceScreen.midiSingle(m),
});
const scoreUsesMidi = (score, midi) => score.measures.some((measure) =>
  ["rh", "lh"].some((hand) => measure[hand]?.some((ev) => ev.k.some((key) => keyToMidi(key) === midi))));
function handleMidiCommand(m) {
  if (heldMidiCommands.has(m)) return true;
  if (settings.midiTransport === false || (m !== 21 && m !== 108)) return false;
  if (screen === "review" && editState && !annoR.isActive() && !scoreUsesMidi(editState.score, m)) {
    heldMidiCommands.add(m);
    if (m === 21) lcR.pause();
    else if (lcR.isOpen) { if (!lcR.playing) lcR.play(); }
    else reviewListen();
    return true;
  }
  if (screen !== "practice" || !current || annoP.isActive() || scoreUsesMidi(current, m)) return false;
  heldMidiCommands.add(m);
  midiChord.down(m);   // la acción individual se decide al vencer la ventana (ver midiChord)
  return true;
}
function onMidiNoteOn(m, vel, ts) {
  if (tx.midiNoteOn(m, vel, ts) || handleMidiCommand(m)) return;
  handleNoteOn(m, ts, "midi", vel);
}
function onMidiNoteOff(m, ts) {
  midiChord.up(m);
  if (heldMidiCommands.delete(m) || tx.midiNoteOff(m, ts)) return;
  practiceScreen.handleNoteOff(m, ts);
}
if (!midi.supported.usb) { $("midi-usb").disabled = true; $("midi-usb").title = "Este navegador no soporta Web MIDI"; }
if (!midi.supported.ble) { $("midi-ble").disabled = true; $("midi-ble").title = "Este navegador no soporta Web Bluetooth"; }
$("midi-usb").addEventListener("click", () => {
  midi.connectUsb().catch((e) => toast("USB: " + (e && e.message || e), 4500));
  if (settings.midiTransport !== false) player.unlock().catch(() => {});
});
$("midi-ble").addEventListener("click", () => {
  midi.connectBle().catch((e) => toast("Bluetooth: " + (e && e.message || e), 4500));
  if (settings.midiTransport !== false) player.unlock().catch(() => {});
});

/* ---------- transcribir desde un audio y grabar la melodía (js/txflow.js) ---------- */
const txCtx = (s) => ({ title: s.title, artist: s.artist, sourceUrl: s.sourceUrl });
async function polishWithAi(score, c, mode) {
  if (!hasApiKey()) { askForKey(); return null; }
  const token = ++importToken; const alive = () => token === importToken;
  busy.open("Puliendo con IA");
  const ctl = new AbortController(); composeAbort = ctl;
  try {
    const cm = await lazy("compose"), omr = await lazy("omr");
    const prov = settings.provider || "anthropic";
    const out = await cm.composeScore({ query: baseTitle(score.title), artist: score.artist || (c && c.artist) || "", sourceScore: score, level: "auto", style: mode === "melodia" ? "melodia" : "acompanamiento", provider: prov, apiKey: settings.apiKey, model: settings.model || (omr.DEFAULT_MODELS || {})[prov], onProgress: (t) => alive() && busy.log(t), signal: ctl.signal });
    if (!alive()) return null;
    busy.close();
    out.id = newId(); out.origin = score.origin; out.title = score.title;
    if (score.artist) out.artist = score.artist;
    if (score.sourceUrl) out.sourceUrl = score.sourceUrl;
    return out;
  } catch (err) {
    if (alive()) { busy.close(); toast((err && err.message) || "No se pudo pulir con IA.", 5000); }
    return null;
  } finally { if (composeAbort === ctl) composeAbort = null; }
}
const tx = createTxFlow({
  $, toast, lazy,
  getSettings: () => settings,
  midi: { connected: () => midiConnected, usb: () => midi.connectUsb(), ble: () => midi.connectBle(), supported: midi.supported },
  accompany: (sc) => { const out = addAccompaniment(sc); out.id = sc.id; out.title = sc.title; out.origin = sc.origin; if (sc.artist) out.artist = sc.artist; if (sc.sourceUrl) out.sourceUrl = sc.sourceUrl; delete out.level; return out; },
  polish: polishWithAi,
  openReview: ({ score, warnings, note, ctx }) => {
    score.id = score.id || newId();
    openReview(score, true, warnings, note, { listen: true });
    if (ctx && editState) editState.fromSearch = true;
  },
});
$("new-tx-file").addEventListener("click", () => { closeSheet(); tx.openChoose(null); $("file-audio").click(); });
$("new-tx-mic").addEventListener("click", () => { closeSheet(); tx.openChoose(null); $("tx-rec").click(); });
$("new-take").addEventListener("click", () => { closeSheet(); tx.openTake(null); });

/* ---------- micrófono ---------- */
let mic = null, midiConnected = false;
function currentExpected() {
  if (screen === "theory") return theory.expected();
  const session = practiceScreen.getSession();
  if (!session) return [];
  const st = session.state;
  if (st.status !== "playing") return [];
  const step = practiceScreen.getSteps()[st.index];
  return step ? step.midi.filter((m) => !st.pressed.includes(m)) : [];
}
function updateConnectHint() {
  const nothing = !midiConnected && !(mic && mic.running) && !settings.onscreenKeyboard;
  $("connect-hint").hidden = !(nothing && !settings.seenConnectHint && screen === "practice");
}
function markHintSeen() {
  if (settings.seenConnectHint) return;
  settings.seenConnectHint = true;
  store.saveSettings({ seenConnectHint: true }).catch(() => {});
}
$("connect-hint-ok").addEventListener("click", () => { markHintSeen(); updateConnectHint(); });
function updateMicNote() { $("mic-note").hidden = !(mic && mic.running && metro.isRunning); }
function onMicStatus(s) {
  const on = !!s.connected;
  $("mic-toggle").setAttribute("aria-pressed", String(on));
  $("mic-line").hidden = !on && !s.error;
  $("mic-dot").classList.toggle("on", on);
  if (on) markHintSeen();
  updateConnectHint();
  $("mic-dot").classList.toggle("err", !on && !!s.error);
  const st = $("mic-status");
  st.classList.toggle("err", !on && !!s.error);
  st.textContent = on ? (midiConnected ? "Micrófono en pausa: hay un piano MIDI conectado" : "Escuchando…") : s.error ? s.error : "Micrófono apagado";
  st.title = st.textContent;
  if (typeof s.level === "number") $("mic-meter").style.width = Math.round(s.level * 100) + "%";
  if (!on) $("mic-meter").style.width = "0";
  if (s.error) toast(s.error, 5000);
  updateMicNote(); refreshInputPill(); syncInputSheet();
}
async function startMic() {
  if (!mic) {
    const m = await lazy("mic");
    mic = m.createMicInput({ onNoteOn: (n) => { if (!midiConnected) handleNoteOn(n, undefined, "mic"); }, onStatus: onMicStatus, getExpected: currentExpected, sensitivity: settings.micSensitivity });
  }
  mic.setSensitivity(settings.micSensitivity);
  if (practiceScreen.isPulso()) { toast("A pulso todavía no funciona con micrófono. Pasamos a «Te espero».", 4800); practiceScreen.setMode("espera"); }
  await mic.start();
}
function stopMic() { if (mic) mic.stop(); }
if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) { $("mic-toggle").disabled = true; $("mic-toggle").title = "Este navegador no permite usar el micrófono (¿página sin HTTPS?)"; }
$("mic-toggle").addEventListener("click", () => {
  if (mic && mic.running) { stopMic(); return; }
  startMic().catch(() => { /* el estado ya muestra el error */ });
});
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && mic && mic.running) { stopMic(); } });
window.addEventListener("pagehide", stopMic);

async function requestWake() {
  try { if (navigator.wakeLock && screen === "practice" && !wakeLock) { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release", () => (wakeLock = null)); } } catch (e) { wakeLock = null; }
}
function releaseWake() { try { wakeLock && wakeLock.release(); } catch (e) { /* nada */ } wakeLock = null; }
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && screen === "practice") requestWake(); });

/* ---------- Mi biblioteca (pantalla propia con todas las partituras, ver library-screen.js) ---------- */

/* ----- exportar / importar la biblioteca (Ajustes) ----- */
const libMsg = (t, bad) => { const el = $("lib-msg"); el.textContent = t || ""; el.classList.toggle("bad", !!bad); };
$("lib-export").addEventListener("click", async () => {
  try {
    const st = await lazy("store");
    const scores = (await st.listScores()) || [];
    if (!scores.length) { libMsg("Todavía no hay partituras para exportar.", true); return; }
    const attempts = (await st.listAttempts()) || [], annotations = {};
    for (const sc of scores) { try { const a = await st.getAnnotations(sc.id); if (a) annotations[sc.id] = a; } catch (e) { /* sin anotaciones */ } }
    const idsOut = new Set(scores.map((x) => x.id));
    const takesAll = ((await st.listTakes()) || []).filter((t) => idsOut.has(t.scoreId)), pt = await st.getPracticeLog();   // sólo las de partituras exportadas
    let audios = null, audioN = 0;
    if ($("lib-incl-audio").checked) {
      audios = {};
      for (const t of takesAll) if (t.hasAudio) { try { const a = await st.getTakeAudio(t.id); if (a && a.blob) { audios[t.id] = { mime: a.mime, data: await blobToBase64(a.blob) }; audioN++; } } catch (e) { /* sin audio */ } }
    }
    const data = buildLibraryExport({ scores, attempts, annotations, tasks: settings.tasks || {}, takes: takesAll, practiceTime: pt, audios });
    const name = libraryFileName();
    downloadFile(new File([serializeLibrary(data)], name, { type: "application/json" }), name);
    settings.lastLibExport = Date.now();
    store.saveSettings({ lastLibExport: settings.lastLibExport }).catch(() => {});
    refreshMyLib();
    libMsg(`Exporté ${scores.length} ${scores.length === 1 ? "partitura" : "partituras"}, ${attempts.length} ${attempts.length === 1 ? "intento" : "intentos"} y ${Object.keys(annotations).length} con anotaciones.${takesAll.length ? ` ${takesAll.length} ${takesAll.length === 1 ? "toma" : "tomas"}${audioN ? ` (${audioN} con audio)` : ""}.` : ""} Sin tu API key.`);
  } catch (err) { libMsg("No se pudo exportar: " + (err && err.message || err), true); }
});
$("lib-import").addEventListener("click", () => $("lib-file").click());
$("lib-file").addEventListener("change", async (e) => {
  const f = e.target.files && e.target.files[0]; e.target.value = "";
  if (!f) return;
  try {
    if (f.size > LIB_LIMITS.maxBytes) { libMsg("El archivo es demasiado grande para importarlo.", true); return; }
    const r = parseLibraryExport(await f.text());
    if (!r.ok) { libMsg(r.error, true); return; }
    const st = await lazy("store");
    const scoreIds = new Set(((await st.listScores()) || []).map((x) => x.id)), attemptIds = new Set(((await st.listAttempts()) || []).map((x) => x.id));
    const takeIds = new Set(((await st.listTakes()) || []).map((x) => x.id));
    const plan = planMerge({ scoreIds, attemptIds, takeIds }, r);
    for (const sc of plan.addScores) await st.putScoreRaw(sc);
    for (const a of plan.addAttempts) await st.putAttemptRaw(a);
    for (const t of plan.addTakes) { await st.saveTake({ ...t, hasAudio: false }); const au = plan.addTakeAudio[t.id]; if (au) { try { await st.putTakeAudio(t.id, base64ToBlob(au.data, au.mime), au.mime); } catch (e) { /* audio dañado: la toma queda sin audio */ } } }
    if (plan.addPracticeTime) await st.mergePracticeLog(plan.addPracticeTime);
    for (const id of Object.keys(plan.addAnnotations)) await st.saveAnnotations(id, plan.addAnnotations[id]);
    if (Object.keys(plan.addTasks).length) { settings.tasks = { ...plan.addTasks, ...(settings.tasks || {}) }; await saveTasks(); }
    const sk = r.skipped.scores + r.skipped.attempts + r.skipped.annotations;
    libMsg(`Importé ${plan.counts.scores} ${plan.counts.scores === 1 ? "partitura" : "partituras"} nuevas${plan.counts.takes ? `, ${plan.counts.takes} ${plan.counts.takes === 1 ? "toma" : "tomas"}` : ""}${plan.addPracticeTime ? " y tu tiempo de práctica" : ""}${plan.counts.existing ? ` (${plan.counts.existing} ya estaban y no se tocaron)` : ""}${sk ? `. Se descartaron ${sk} datos dañados o fuera de límite` : ""}.`);
    refreshLibrary();
  } catch (err) { libMsg("No se pudo importar: " + (err && err.message || err), true); }
});

$("set-takes-clear").addEventListener("click", async () => {
  if (!(await confirmDialog({ title: "¿Borrar todas las tomas?", text: "Se borran todas las tomas guardadas y sus audios. El tiempo de práctica no se toca.", yes: "Borrar todas" }))) return;
  try { await (await lazy("store")).deleteAllTakes(); practiceScreen.clearLastTake(); toast("Tomas borradas.", 2800); } catch (e) { toast("No se pudieron borrar: " + e.message, 4200); }
});

/* ---------- tiempo de práctica (contador) y tomas (cada intento como ejecución) ---------- */
const DBG_PARAMS = new URLSearchParams(location.search);
const PT_IDLE_MS = DBG_PARAMS.has("debug") && Number(DBG_PARAMS.get("idle")) > 0 ? Number(DBG_PARAMS.get("idle")) : DEFAULT_IDLE_MS;   // idle de prueba sólo en ?debug
let ptScoreId = null, ptPending = {}, ptByScore = {}, ptWrite = Promise.resolve();
const ptTracker = createTimeTracker({ idleMs: PT_IDLE_MS, onSpan: (a, b) => {
  const id = ptScoreId || TEORIA_ID;
  for (const p of splitByDay(a, b)) { const row = (ptPending[p.day] ||= {}); row[id] = (row[id] || 0) + p.seconds; }
} });
/** Escribe lo acumulado (una transacción por día y partitura, en orden). */
function ptFlush() {
  const pend = ptPending; ptPending = {};
  const jobs = [];
  for (const day of Object.keys(pend)) for (const id of Object.keys(pend[day])) if (pend[day][id] > 0) jobs.push([day, id, pend[day][id]]);
  if (!jobs.length) return;
  ptWrite = ptWrite.then(async () => { const st = await lazy("store"); for (const [d, id, sec] of jobs) await st.addPracticeTime(d, id, sec); }).catch((e) => console.warn("Tiempo de práctica:", e && e.message));
}
/** Registro de tiempo listo (espera las escrituras pendientes). */
async function loadPracticeLog() {
  await ptWrite;
  try { return await (await lazy("store")).getPracticeLog(); } catch (e) { return normalizeLog(null); }
}
/** ¿Puede contar el tiempo ahora? Sólo con la app a la vista. El contador suma únicamente mientras se tocan notas (actividad en los últimos segundos): practicando, en pausa, tocando encima de la escucha, en Teoría o con el piano libre fuera de una partitura. */
function ptWanted() { return !document.hidden; }
/** Pone el contador en el estado que corresponde (llamarla al cambiar de pantalla, pausa, escucha, etc.). */
function ptSync() {
  const want = ptWanted();
  const id = screen === "theory" ? TEORIA_ID : screen === "practice" && current && current.id ? current.id : LIBRE_ID;
  if (ptTracker.running && (!want || id !== ptScoreId)) { ptTracker.pause(); ptFlush(); }
  ptScoreId = id;
  if (want && id && !ptTracker.running) ptTracker.start();
}
setInterval(ptSync, 1000);
setInterval(() => { ptTracker.checkpoint(); ptFlush(); }, 30000);   // parciales cada ~30 s: no se pierde tiempo si se cierra la app
document.addEventListener("visibilitychange", () => { ptSync(); if (document.hidden) ptFlush(); });
window.addEventListener("pagehide", () => { ptTracker.checkpoint(); ptSync(); ptFlush(); });

/** Tarjeta "Tu práctica" de la pantalla inicial y etiquetas por partitura. */
function renderPracticeCard(log, nScores) {
  const card = $("practice-card");
  const t = ptTotals(log, { now: Date.now() });
  ptByScore = Object.fromEntries(t.byScore.map((x) => [x.scoreId, x.seconds]));
  card.hidden = !(t.total > 0 || nScores > 0);
  if (card.hidden) return;
  const none = "—";
  $("pc-total").textContent = t.total > 0 ? formatDuration(t.total) : "Sin registrar";
  $("pc-today").textContent = t.today > 0 ? formatDuration(t.today) : none;
  $("pc-week").textContent = t.week > 0 ? formatDuration(t.week) : none;
  $("pc-streak").textContent = t.streakDays > 0 ? `${t.streakDays} ${t.streakDays === 1 ? "día" : "días"}` : none;
  const days = t.byDay.slice(-14), max = Math.max(60, ...days.map((d) => d.seconds));
  const todayKey = days[days.length - 1].day;
  // viewBox de 14 unidades (una por día): se estira al ancho sin distorsionar; los números van en HTML debajo
  const bars = days.map((d, k) => {
    const h = d.seconds > 0 ? Math.max(0.06, (d.seconds / max) * 0.9) : 0.02;
    const [yy, mm, dd] = d.day.split("-").map(Number);
    const label = new Date(yy, mm - 1, dd).toLocaleDateString("es-AR", { day: "numeric", month: "short" }).replace(".", "");
    const txt = d.seconds > 0 ? formatDuration(d.seconds) : "sin práctica";
    return `<rect class="${d.day === todayKey ? "today" : d.seconds > 0 ? "" : "zero"}" x="${(k + 0.16).toFixed(2)}" y="${(1 - h).toFixed(3)}" width="0.68" height="${h.toFixed(3)}" role="img" aria-label="${esc(label)}: ${esc(txt)}"><title>${esc(label)}: ${esc(txt)}</title></rect>`;
  }).join("");
  const nums = days.map((d) => `<span>${Number(d.day.slice(8))}</span>`).join("");
  const hits = days.map((d) => { const [yy, mm, dd] = d.day.split("-").map(Number); const lb = new Date(yy, mm - 1, dd).toLocaleDateString("es-AR", { day: "numeric", month: "long" }); return `<button type="button" data-day="${d.day}" data-secs="${d.seconds}" aria-label="${esc(lb)}: ${esc(d.seconds > 0 ? formatDuration(d.seconds) : "sin práctica")}. Tocá para ver el tiempo, otra vez para ver el detalle"></button>`; }).join("");
  pcLog = log;
  $("pc-chart").innerHTML = `<output class="pc-read" id="pc-read" aria-live="polite"></output><div class="pc-plot"><svg viewBox="0 0 14 1" preserveAspectRatio="none" role="group" aria-label="Tiempo de práctica por día, últimos 14 días">${bars}</svg><div class="pc-hit">${hits}</div></div><div class="pc-days" aria-hidden="true">${nums}</div>`;
  pcSel = null;
}
let pcLog = null, pcSel = null;
const dayLabel = (day, long) => { const [yy, mm, dd] = day.split("-").map(Number); return new Date(yy, mm - 1, dd).toLocaleDateString("es-AR", long ? { weekday: "long", day: "numeric", month: "long" } : { day: "numeric", month: "short" }).replace(".", ""); };
/** Un toque en una barra: muestra cuánto practicaste ese día. Otro toque en la misma: abre el detalle del día. */
$("pc-chart").addEventListener("click", (e) => {
  const b = e.target.closest && e.target.closest("button[data-day]"); if (!b) return;
  const day = b.dataset.day, secs = Number(b.dataset.secs);
  if (pcSel === day) { openDayDetail(day); return; }
  pcSel = day;
  $("pc-chart").querySelectorAll(".pc-hit button").forEach((x) => x.classList.toggle("sel", x === b));
  $("pc-read").textContent = `${dayLabel(day)}: ${secs > 0 ? formatDuration(secs) : "sin práctica"}${secs > 0 ? " · tocá otra vez para el detalle" : ""}`;
});
async function openDayDetail(day) {
  const dlg = $("day-detail"), body = $("dd-body");
  $("dd-title").textContent = dayLabel(day, true);
  body.innerHTML = '<p class="hint">Cargando…</p>';
  if (!dlg.open) dlg.showModal();
  const L = normalizeLog(pcLog), row = L.days[day] || {};
  let scores = [], takes = [];
  try {
    const st = await lazy("store"); scores = await st.listScores();
    for (const id of Object.keys(row)) if (id !== TEORIA_ID && id !== LIBRE_ID) takes.push(...(await st.listTakes(id)).filter((t) => t.day === day).map((t) => ({ ...t, scoreId: id })));
  } catch (e) { /* sin detalle de tomas */ }
  const name = (id) => id === TEORIA_ID ? "Teoría" : id === LIBRE_ID ? "Piano libre" : (scores.find((x) => x.id === id) || {}).title || "Partitura borrada";
  const ids = Object.keys(row).sort((a, b) => row[b] - row[a]);
  const total = ids.reduce((a, id) => a + row[id], 0);
  if (!ids.length) { body.innerHTML = '<p class="hint">Ese día no registraste práctica.</p>'; return; }
  body.innerHTML = `<p class="dd-total"><b>${esc(formatDuration(total))}</b> en total</p><ul class="dd-list">${ids.map((id) => {
    const tk = takes.filter((t) => t.scoreId === id);
    return `<li><span class="dd-n">${esc(name(id))}</span><span class="dd-t">${esc(formatDuration(row[id]))}${tk.length ? ` · ${tk.length} ${tk.length === 1 ? "toma" : "tomas"}` : ""}</span></li>`;
  }).join("")}</ul>`;
}
$("dd-close").addEventListener("click", () => $("day-detail").close());
$("day-detail").addEventListener("click", (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

/* ---------- práctica + resultado: pantalla propia (practice-screen.js); acá sólo se instancia con lo compartido ---------- */
const practiceScreen = createPracticeScreen({
  kb, practiceR, annoP, lcP, metro, player, holds, store,
  getSettings: () => settings,
  toast, confirmDialog, downloadFile, shareText,
  show, goLibrary, closePSheet,
  getSheetName: () => sheetName,
  syncKbFold,
  getMic: () => mic, startMic, stopMic,
  holdMode, setHoldMode,
  ptTracker,
  onScoreChange: (s) => { current = s; },
  updateConnectHint, refreshInputPill, requestWake, releaseWake,
});
reviewStruct = practiceScreen.makeStructure($("review-struct"), reviewR);

/* ---- progreso de una partitura: pantalla propia (evolución, comparación, piano-roll, escucha y lista de tomas) ---- */
let takePlayer = null, takeAudioUrl = "";
let lastPlayPlan = [];   // gancho de verificación: notas programadas en la última reproducción
let progressFrom = "result";
const progressUI = createProgressScreen({
  loadStore: () => lazy("store"),
  resolveScore: (id) => resolveScore(id),
  startPractice: (score, o) => practiceScreen.startPractice(score, o),
  playTake: (take, o) => playTake(take, o),
  stopPlay: () => stopTakePlay(),
  confirm: (o) => confirmDialog(o),
  toast: (m, ms) => toast(m, ms),
});
/** Abre el progreso de una partitura; «Volver» regresa a la pantalla de origen. */
function openProgress(scoreId) {
  progressFrom = ["result", "mylib", "library"].includes(screen) ? screen : "library";
  show("progress");
  progressUI.open(scoreId, progressFrom);
}
$("progress-back").addEventListener("click", () => show(progressFrom, false));
$("result-progress").addEventListener("click", () => { if (current) openProgress(current.id); });
$("pc-progress").addEventListener("click", () => { if (libraryScreen.progressInfo) openProgress(libraryScreen.progressInfo.id); });
function stopTakePlay() {
  if (takePlayer) { takePlayer.stop(); takePlayer = null; }
  if (takeAudioUrl) { URL.revokeObjectURL(takeAudioUrl); takeAudioUrl = ""; }
}
/** Reproduce las notas de una toma con sus tiempos reales (sintetizador del piano). `onEnd` se llama al terminar (para encadenar). */
async function playTake(take, { onEnd = null, tailMs = 1500 } = {}) {
  stopTakePlay();
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) { toast("Este navegador no puede reproducir audio.", 3600); return; }
  const ctx = new AC();
  try { await ctx.resume(); } catch (e) { /* sin gesto: igual intenta */ }
  const synth = createSynth(ctx, { timbre: settings.timbre || "piano", volume: 0.8 });
  const t0 = ctx.currentTime + 0.25;
  lastPlayPlan = take.events.map(([t, midi, vel, dur]) => ({ at: +ctxTimeOf(t, t0).toFixed(3), midi, vel, dur: dur == null ? 250 : dur }));
  for (const p of lastPlayPlan) synth.note({ midi: p.midi, vel: clampN(p.vel / 90, 0.2, 1.4) }, p.at, Math.max(0.12, p.dur / 1000));
  const endS = take.events.reduce((x, [t, , , d]) => Math.max(x, t + (d == null ? 250 : d)), 0) / 1000;
  const timer = setTimeout(() => { stopTakePlay(); if (onEnd) onEnd(); }, (endS + tailMs / 1000) * 1000);
  takePlayer = { stop: () => { clearTimeout(timer); try { synth.allOff(ctx.currentTime); } catch (e) { /* ya parado */ } ctx.close().catch(() => {}); } };
}
const clampN = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
/** Reproduce el audio grabado de una toma (si lo tiene). */
async function playTakeAudio(id) {
  stopTakePlay();
  const a = await (await lazy("store")).getTakeAudio(id);
  if (!a || !a.blob) { toast("Esta toma no tiene audio.", 3000); return; }
  takeAudioUrl = URL.createObjectURL(a.blob);
  const el = new Audio(takeAudioUrl);
  el.onended = () => stopTakePlay();
  el.play().catch(() => toast("No se pudo reproducir el audio.", 3200));
  takePlayer = { stop: () => { try { el.pause(); } catch (e) { /* */ } } };
}
function blobToBase64(blob) {
  return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => { const s = String(fr.result); res(s.slice(s.indexOf(",") + 1)); }; fr.onerror = () => rej(fr.error); fr.readAsDataURL(blob); });
}
function base64ToBlob(b64, mime) {
  const bin = atob(b64), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type: mime || "audio/webm" });
}

/* ---------- arranque ---------- */
(async function init() {
  await loadSettings();
  initAccount();
  show("library", false);
  handleIncomingHash();
  handleIncomingShare();
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    // Actualización: buscar versión nueva al abrir y al volver a la app; cuando toma el control, ofrecer recargar.
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).then((reg) => {
      reg.update().catch(() => {});
      document.addEventListener("visibilitychange", () => { if (!document.hidden) reg.update().catch(() => {}); });
    }).catch((e) => console.warn("SW:", e.message));
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadController) showUpdateBanner(); });
  }
  showAppVersion();
})();

function showUpdateBanner() {
  if (document.getElementById("update-banner")) return;
  const el = document.createElement("div");
  el.id = "update-banner"; el.setAttribute("role", "status");
  el.innerHTML = '<span>Hay una versión nueva de PianoCheck.</span><button class="btn primary" type="button">Actualizar</button>';
  el.querySelector("button").addEventListener("click", () => location.reload());
  document.body.appendChild(el);
}
async function showAppVersion() {
  try {
    const keys = typeof caches !== "undefined" ? await caches.keys() : [];
    const v = keys.map((k) => /^pianocheck-v(\d+)$/.exec(k)).filter(Boolean).map((m) => Number(m[1])).sort((x, y) => y - x)[0];
    const host = document.querySelector("#screen-settings .content");
    if (!host || !v) return;
    let p = document.getElementById("app-version");
    if (!p) { p = document.createElement("p"); p.id = "app-version"; p.className = "hint"; host.appendChild(p); }
    p.textContent = "Versión " + v;
  } catch (e) { /* sin caché: no se muestra */ }
}

/* Atajos de teclado (escritorio): espacio = Play/Pausa; flechas = compás anterior / siguiente mientras se escucha. */
document.addEventListener("keydown", (e) => {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target, tag = t && t.tagName;
  if (tag === "INPUT" && t.type !== "range" && t.type !== "checkbox" || tag === "TEXTAREA" || tag === "SELECT" || (t && t.isContentEditable)) return;
  if (!$("confirm").hidden || !$("busy").hidden || !$("sheet-new").hidden) return;
  const lc = screen === "practice" ? lcP : screen === "review" ? lcR : null;
  if (!lc) return;
  if (e.key === " " || e.code === "Space") {
    if (tag === "BUTTON" || tag === "A" || (tag === "INPUT" && t.type === "checkbox")) return;   // el espacio activa el botón enfocado
    e.preventDefault();
    if (lc.isOpen) lc.toggle();
    else if (screen === "practice") { if (current && !annoP.isActive()) practiceScreen.openListen(); }
    else reviewListen();
  } else if (lc.isOpen && tag !== "INPUT" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); lc.step(e.key === "ArrowLeft" ? -1 : 1); }
});

/** Mide fps reales durante `ms` con requestAnimationFrame (para medir antes de optimizar el render, no para producción). */
function sampleFps(ms = 4000) {
  return new Promise((resolve) => {
    const deltas = [];
    const t0 = performance.now();
    let last = t0;
    function frame(t) {
      deltas.push(t - last); last = t;
      if (t - t0 < ms) requestAnimationFrame(frame); else resolve(summarizeFrames(deltas));
    }
    requestAnimationFrame(frame);
  });
}

/* Gancho de verificación: sólo existe con ?debug en la URL (no altera nada en uso normal). */
if (new URLSearchParams(location.search).has("debug")) {
  const pd = practiceScreen.debug;
  window.__pc = {
    fps: (ms) => sampleFps(ms),
    take0: () => (pd.pulseRun() ? pd.pulseRun().take0 : null),
    phase: () => (pd.pulseRun() ? pd.pulseRun().phase : null),
    inject: (m, rel) => pd.pulseNote(m, pd.pulseRun().take0 + rel),
    handle: (m) => handleNoteOn(m, performance.now()),
    noteOn: (m, src) => handleNoteOn(m, performance.now(), src), noteOff: (m) => practiceScreen.handleNoteOff(m, performance.now()), pedal: (d) => practiceScreen.holdPedal(d, performance.now()),
    holds: () => ({ results: pd.holds().results, active: pd.holds().tick(performance.now()), mode: pd.holdMode(), wait: pd.holdWait(), dur: [...pd.durSteps()] }), setHoldMode, setBpm: (n) => pd.setBpm(n),
    demo: (o) => { settings.onscreenKeyboard = true; applyKeyboardSetting(); practiceScreen.startPractice(clone(demoScore), o || { hands: "both" }); },
    practice: (sc, o) => { settings.onscreenKeyboard = true; applyKeyboardSetting(); practiceScreen.startPractice(validateScore(sc).score, o || {}); },
    search: (t, a) => openSearch({ title: t, artist: a || "" }),
    settingsNow: () => settings, setSetting: (k, v) => { settings[k] = v; },
    fakeMidi: (on) => { midiConnected = !!on; tx.midiChanged(); }, midiOn: (m, vel, ts) => onMidiNoteOn(m, vel || 80, ts || performance.now()), midiOff: (m, ts) => onMidiNoteOff(m, ts || performance.now()),
    midiProgram: (p) => onMidiProgramChange(p), instrument: () => ({ program: currentProgram, names: settings.instrumentNames, usage: settings.instrumentUsage }),
    tx: () => ({ stage: tx.stage, open: tx.isOpen, notes: tx.notes }),
    openReview: (sc, isNew) => openReview(validateScore(sc).score, isNew), refreshLibrary,
    holdAt: (i) => pd.holdAll()[i] || [], nextStep: () => (pd.session() ? pd.steps()[pd.session().state.index] : null),
    state: () => ({ screen, mode: pd.practiceMode(), bpm: pd.metroBpm(), steps: pd.steps().length, next: $("next-title") ? $("next-title").textContent : "" }),
    show: (n) => show(n),
    tap: (ref) => { if (editState) { editState.selected = ref; updateEditUi(); } },
    review: () => (editState ? { score: editState.score, sel: editState.selected, issues: editState.issues, idx: editState.issueIdx } : null),
    anno: () => ({ layout: pd.practiceR.getLayout(), marks: pd.annoP.store.marks(), active: pd.annoP.isActive() }),
    scroll: () => pd.practiceR.scrollPos(),
    pruneReview: (n) => annoR.prune(n),
    annoReview: () => ({ layout: reviewR.getLayout(), marks: annoR.store.marks(), active: annoR.isActive() }),
    lc: lcP, lcR, player, listen: (sc) => practiceScreen.startPractice(validateScore(sc).score, { listen: true }),
    practiceStep: () => pd.curStep(),
    pt: () => ({ running: ptTracker.running, seconds: ptTracker.seconds(), scoreId: ptScoreId, pending: ptPending, idleMs: PT_IDLE_MS }), ptFlush, ptSync,
    ptCheckpoint: () => { ptTracker.checkpoint(); ptFlush(); },
    takes: () => { const t = pd.takeRec(), i = pd.lastTakeInfo(); return { rec: t ? { events: t.events.length, steps: t.steps.length } : null, last: i ? { id: i.take.id, metrics: i.metrics, hasAudio: i.take.hasAudio, saved: i.saved } : null, plan: lastPlayPlan }; },
    playTakeById: async (id) => playTake(await (await lazy("store")).getTake(id)), playTakeAudio, stopTakePlay,
    openProgress, progress: () => progressUI.debug(), startPracticeAudio: pd.startPracticeAudio, stopPracticeAudio: pd.stopPracticeAudio, pRecOn: pd.pRecOn, takesFor: async (id) => (await lazy("store")).listTakes(id),
    practiceCard: () => ({ hidden: $("practice-card").hidden, total: $("pc-total").textContent, today: $("pc-today").textContent, week: $("pc-week").textContent, streak: $("pc-streak").textContent }),
  };
}
