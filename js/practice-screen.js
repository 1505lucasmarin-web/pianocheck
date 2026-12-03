// Pantalla de práctica (y su resultado): la máquina de estados de "Te espero"/"A pulso", bucle, escalera, metrónomo
// inteligente, sostener notas largas, tomas y resultado. Mismo patrón de dependencias inyectadas que
// library-screen.js/progress-screen.js. Las instancias compartidas (teclado guía, renderer, anotar, Play, metrónomo,
// store, etc.) viven en app.js y llegan acá por referencia estable (deps); `screen` y `current` son estado
// compartido con el resto de la app: esta pantalla guarda su propia copia y la sincroniza (ver setScreen/onScoreChange)
// en vez de leer el `let` de app.js directamente, igual que `getSettings()` evita una referencia vieja si los
// ajustes se reemplazan (setLookPref).
import { validateScore, buildSteps, midiName, keyToMidi } from "./model.js";
import { createSession } from "./engine.js";
import { fingeringMatters } from "./fingering.js";
import { errorHand, handMarks } from "./step-feedback.js";
import { msUntil, secUntil, pulseElapsed } from "./clock.js";
import { phraseColor } from "./render.js";
import { describeMove, nearestMissing, computeRange } from "./keyboard.js";
import { findPhrases, phraseAt, repeatNotice, measureRangeText } from "./phrases.js";
import { normRange, isWholeRange, rangeText, passageSteps, currentPair, hardestMeasures, coverage, measureSummary, harderHand, handsWithNotes, equivalentAttempts, bestEquivalent, nextAction, mergePractice, rememberedMode } from "./passage.js";
import { clickUnit } from "./playback.js";
import { windowFor, DEFAULT_WINDOW, measureStarts, measureStates, createPulse, beatMs, normMode, TIMING_ES, devText, trendText, timingAction, smartMetroStep } from "./timing.js";
import { summarizeMistakes, measuresToPractice, groupRanges } from "./mistakes.js";
import { ladderStep, ladderBpm, LADDER_STAGES } from "./ladder.js";
import { generateSightExercise, nextSightLevel, SIGHT_LEVELS } from "./sightread.js";
import { buildTake, takeMetrics, dynamicsMetrics, MAX_TAKE_MS, MAX_TAKE_EVENTS } from "./takes.js";
import { createRecorder, recorderSupported, extFor, clock as clockFmt, MAX_RECORD_MS } from "./recorder.js";
import { drawGoat, isGoatTake } from "./goat-reward.js";
import { buildSummary } from "./summary.js";
import { taskFileName, describeTask } from "./task.js";
import { holdInfo, summarizeHolds, holdLine, holdWeakText, beatsText, endRefOf } from "./hold.js";

const MAX_STREAK = 5;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "&": "&amp;" }[c]));
const clone = (o) => JSON.parse(JSON.stringify(o));
const lazy = (() => { const c = {}; return (n) => (c[n] ||= import(`./${n}.js`)); })();

/**
 * Crea la pantalla de práctica. `deps`:
 *  kb, practiceR, annoP, lcP, metro, player, holds, store (save/get/saveSettings/attempts/addAttempt)
 *  getSettings() · getMic() · getSheetName() · toast(msg,ms) · confirmDialog(o) · downloadFile(file,name) · shareText(text,file)
 *  show(name,push) · goLibrary() · closePSheet(silent) · syncKbFold() · startMic() · stopMic() · holdMode()
 *  ptTracker (activity()) · onScoreChange(score) — se llama cuando cambia `current` (startPractice, digitación sugerida)
 */
export function createPracticeScreen(deps) {
  const { kb, practiceR, annoP, lcP, metro, player, holds, store, getSettings, toast, confirmDialog, downloadFile,
    shareText, show, goLibrary, closePSheet, getSheetName, syncKbFold, getMic, startMic, stopMic, holdMode,
    ptTracker, onScoreChange } = deps;
  const stopOnMiss = () => getSettings().stopOnMiss === true;

  let screen = "library";   // mirror de app.js: sincronizado desde afuera con setScreen() (ver show() en app.js)
  let current = null;       // partitura en práctica: la cambia esta pantalla (startPractice, digitación sugerida)
  let hands = "both";
  let session = null, steps = [], allSteps = [];
  let passage = null;
  let paused = false, listening = false, missView = null, attemptSaved = false, finishTimer = 0, lapTimer = 0;
  let laps = [];
  let smartStreak = 0;
  let ladder = null;
  let agg = { clean: 0, dirty: 0, wrong: 0 };
  let trace = { clean: [], dirty: [], errors: [] };
  let handMiss = { rh: 0, lh: 0 };
  let lastRun = null;
  let saveMemT = 0;
  let practiceMode = "espera";
  let pulse = null, pulseRun = null, pulseTimer = 0, pulseRestartT = 0, pulseInfo = null, markedLap = -1;
  let pulsePausedAt = null;
  let metroBpm = 80;
  let countingIn = false, countBeats = 0, countWasOn = false, countTimer = 0, countStart = null, countWasPaused = false;
  let bpmSaveT = 0;
  const practiceHandMarks = new Map();
  let lcLastCursor = -2;
  let holdAll = [];
  const holdMeta = new Map();
  let holdSrc = "practice", holdRaf = 0, holdWait = null, durSteps = new Set();
  let listenSnap = null, listenSig = "";
  const endRefCache = new Map();
  let micPaused = false;
  let lastNoteMeasure = -1, mNoteTimer = 0;
  let activeTask = null, taskBannerOff = false;
  let nextOverride = null;
  let errDetail = null, errDetailT = 0;
  let errLog = [];
  let mistakes = [];
  let resultMeasure = null;
  let mistakeRanges = [];
  let lastResult = null;
  let draft = null, listenSlow = false;
  let mnTarget = null;
  let sightActive = false, sightIdx = 0;
  let phrases = [], curPhrase = "-", noteTimer = 0;
  let pendingStartT = null;
  let annoPaused = false;
  function practiceAnnoMode(on, silent) {
    $("btn-anno").setAttribute("aria-pressed", String(on)); $("practice-pause").disabled = on;
    if (on) {
      stopListening(true); closePSheet(true); hideStuck();
      const live = isPulso() ? !!pulse : !!(session && session.state.status === "playing");
      annoPaused = live && !paused;
      if (annoPaused) setPaused(true);
    } else if (annoPaused) { annoPaused = false; if (!silent) setPaused(false); }
    if (!silent) refreshNext(); else $("practice-pause").disabled = false;
  }
  let takeRec = null;
  let lastTakeInfo = null;
  let pRec = null, pAudioReady = null;
  let recorder = null, takeBlob = null, takeUrl = "";
  const MAX_AUDIO_MS = 5 * 60 * 1000;

  /* ---------- piano guía (teclado fijo en Práctica) ---------- */
  function scoreRange(sc) {
    let lo = Infinity, hi = -Infinity;
    for (const m of sc.measures || []) for (const h of ["rh", "lh"]) for (const ev of m[h] || []) for (const k of ev.k || []) { const x = keyToMidi(k); if (x != null) { lo = Math.min(lo, x); hi = Math.max(hi, x); } }
    return Number.isFinite(lo) ? computeRange(lo, hi) : computeRange(60, 71);
  }
  function stepFingers(step) {
    const map = new Map();
    for (const r of (step && step.refs) || []) {
      const ev = current && current.measures[r.measure] && (current.measures[r.measure][r.hand] || [])[r.idx];
      const m = ev && keyToMidi(ev.k[r.keyIdx]), f = ev && ev.f && ev.f[r.keyIdx];
      if (m != null && f) map.set(m, f);
    }
    return map;
  }
  function stepHands(step) {
    const map = new Map();
    for (const r of (step && step.refs) || []) {
      const ev = current && current.measures[r.measure] && (current.measures[r.measure][r.hand] || [])[r.idx];
      const m = ev && keyToMidi(ev.k[r.keyIdx]);
      if (m != null && (r.hand === "rh" || !map.has(m))) map.set(m, r.hand);
    }
    return map;
  }
  function stepHandNotes(step) {
    const targets = { rh: [], lh: [] };
    for (const ref of step?.refs || allSteps[step?.i]?.refs || []) {
      const ev = current.measures[ref.measure][ref.hand][ref.idx];
      const midi = keyToMidi(ev.k[ref.keyIdx]);
      if (midi != null) targets[ref.hand].push(midi);
    }
    return targets;
  }
  const hasTwoHands = (target) => target.rh.length > 0 && target.lh.length > 0;
  const handText = (hand) => hand === "rh" ? "Mano derecha" : hand === "lh" ? "Mano izquierda" : "";
  const withHand = (text, hand) => hand ? `${handText(hand)} · ${text}` : text;
  function showHandFeedback(step, hit, wrongHand, kind) {
    const target = stepHandNotes(step);
    const dirty = practiceHandMarks.get(step.i) || new Set();
    if (wrongHand) dirty.add(wrongHand);
    practiceHandMarks.set(step.i, dirty);
    const states = handMarks(target, hit, dirty, kind);
    practiceR.markStep(step.i, states);
    return states;
  }
  /** Con Guía: ilumina el paso actual (las ya tocadas en verde). Sin Guía: no anticipa nada. */
  function syncKeyboard(focus = true) {
    const st = session && session.state;
    const step = isPulso() ? (pulseRun ? steps[pulseRun.k] : null) : st && st.status === "playing" ? steps[st.index] : null;
    if (!step || getSettings().guide === false || listening) { if (!listening) kb.setTargets([]); return; }
    const hm = stepHands(step), fm = stepFingers(step), pressed = st && !isPulso() ? st.pressed : [];
    kb.setTargets(step.midi.map((m) => ({ midi: m, hand: hm.get(m) || "rh", done: pressed.includes(m), finger: fm.get(m) || 0 })));
    if (focus) kb.focus(step.midi);
  }
  $("guide-toggle").addEventListener("click", () => {
    const s = getSettings();
    s.guide = s.guide === false;
    store.saveSettings({ guide: s.guide }).catch(() => {});
    $("guide-toggle").setAttribute("aria-pressed", String(s.guide));
    kb.setHint(null); syncKbFold(); syncKeyboard(true); refreshNext();
  });

  /* ----- Lectura a primera vista ----- */
  function refreshSightCard() {
    const idx = clampN(Math.round(getSettings().sightLevel || 0), 0, SIGHT_LEVELS.length - 1);
    $("sight-card-sub").textContent = `Nivel ${idx + 1} de ${SIGHT_LEVELS.length} · ${SIGHT_LEVELS[idx].name}`;
  }
  const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  function startSightExercise() {
    const idx = clampN(Math.round(getSettings().sightLevel || 0), 0, SIGHT_LEVELS.length - 1);
    const lvl = SIGHT_LEVELS[idx];
    const sc = validateScore(generateSightExercise(lvl)).score;
    sc.id = "sight-temp";
    startPractice(sc, { hands: lvl.hands, mode: "pulso" });
    sightActive = true; sightIdx = idx;
    toast("Sin ensayo: tocá directamente al pulso, sin escuchar antes.", 3800);
  }
  $("sight-go-card").addEventListener("click", () => startSightExercise());
  $("sight-next").addEventListener("click", () => startSightExercise());
  $("sight-exit").addEventListener("click", () => { sightActive = false; goLibrary(); });
  function renderSightResult(sum) {
    $("result-action").hidden = true; $("result-compare").hidden = true; $("result-badge").hidden = true;
    $("result-retry").hidden = true;
    const lvl = SIGHT_LEVELS[sightIdx];
    const nextIdx = nextSightLevel(sightIdx, sum);
    const verdict = nextIdx > sightIdx ? "¡Subís de nivel!" : nextIdx < sightIdx ? "Bajamos un nivel para afianzar." : "Seguís en este nivel.";
    $("sight-result").hidden = false;
    $("sight-result-t").textContent = verdict;
    $("sight-result-sub").textContent = `${lvl.name} · ${sum.pctCorrect}% correctas${sum.pctOnTime != null ? `, ${sum.pctOnTime}% a tiempo` : ""}`;
    getSettings().sightLevel = nextIdx;
    store.saveSettings({ sightLevel: nextIdx }).catch(() => {});
  }

  /* ---------- frases repetidas: leyenda "Estructura" ---------- */
  function makeStructure(el, renderer, o = {}) {
    let list = [], cur = null, collapsed = false, picked = null;
    function render() {
      el.hidden = !list.length;
      if (!list.length) { el.innerHTML = ""; return; }
      const coll = o.inSheet ? false : collapsed;
      const chips = list.map((p, i) => {
        const gap = i > 0 ? `<span class="struct-dot" aria-hidden="true">${list[i - 1].endMeasure + 1 === p.startMeasure ? "·" : "…"}</span>` : "";
        return gap + `<button class="sc-chip${p.id === cur ? " cur" : ""}" data-id="${p.id}" style="--c:${phraseColor(p.label)}" aria-label="Frase ${esc(p.label)}, compases ${measureRangeText(p)}${p.id === cur ? " (la que tocás ahora)" : ""}${p.id === picked ? " (elegida)" : ""}">${esc(p.label)}</button>`;
      }).join("");
      const pk = picked && list.find((x) => x.id === picked);
      const go = pk && o.onPractice ? `<button class="btn primary sm struct-go" data-go="${pk.id}">Practicar esta frase (${measureRangeText(pk)})</button>` : "";
      el.innerHTML = `<button class="struct-t" aria-expanded="${!coll}" aria-label="Estructura de la pieza, ${coll ? "mostrar" : "ocultar"}">Estructura${coll ? "" : ":"}<svg class="ic sm chev ${coll ? "down" : ""}"><use href="#i-chev"/></svg></button>` + (coll ? "" : `<div class="struct-chips">${chips}</div>${go}`);
    }
    el.addEventListener("click", (e) => {
      if (e.target.closest(".struct-t")) { collapsed = !collapsed; render(); requestAnimationFrame(() => renderer.redraw()); return; }
      const g = e.target.closest(".struct-go");
      if (g) { const p = list.find((x) => x.id === g.dataset.go); if (p && o.onPractice) o.onPractice(p); return; }
      const c = e.target.closest(".sc-chip"); if (!c) return;
      const p = list.find((x) => x.id === c.dataset.id); if (!p) return;
      renderer.scrollToMeasure(p.startMeasure);
      if (o.onPractice) { picked = p.id; render(); const b = el.querySelector(`.sc-chip[data-id="${p.id}"]`); b && b.focus(); }
    });
    return { set(l, c) { list = l || []; cur = c || null; picked = null; render(); }, setCurrent(c) { if (c === cur) return; cur = c || null; if (!el.hidden && !(collapsed && !o.inSheet)) el.querySelectorAll(".sc-chip").forEach((b) => { b.classList.toggle("cur", b.dataset.id === cur); }); } };
  }
  const practiceStructs = [
    makeStructure($("practice-struct"), practiceR, { onPractice: (p) => startLoop({ from: p.startMeasure, to: p.endMeasure }) }),
    makeStructure($("practice-struct-sheet"), practiceR, { inSheet: true, onPractice: (p) => { closePSheet(true); startLoop({ from: p.startMeasure, to: p.endMeasure }); } }),
  ];
  const practiceStruct = { set(l, c) { practiceStructs.forEach((x) => x.set(l, c)); $("look-struct-box").hidden = !(l && l.length); }, setCurrent(c) { practiceStructs.forEach((x) => x.setCurrent(c)); } };
  function applyPhrases() {
    phrases = getSettings().showPhrases === false || !current ? [] : findPhrases(current);
    practiceR.setPhrases(phrases); practiceStruct.set(phrases, null); curPhrase = "-"; hidePhraseNote();
    requestAnimationFrame(() => practiceR.redraw());
    trackPhrase();
  }
  function showPhraseNote(t) {
    const n = $("phrase-note"); n.textContent = t; n.hidden = false;
    clearTimeout(noteTimer); noteTimer = setTimeout(hidePhraseNote, 5200);
  }
  function hidePhraseNote() { clearTimeout(noteTimer); $("phrase-note").hidden = true; }
  $("phrase-note").addEventListener("click", hidePhraseNote);
  function trackPhrase() {
    if (!(session || pulseRun) || !phrases.length) { practiceStruct.setCurrent(null); return; }
    const step = curStep();
    const p = step ? phraseAt(phrases, step.measure) : null;
    const id = p ? p.id : null;
    if (id === curPhrase) return;
    curPhrase = id; practiceStruct.setCurrent(id);
    const msg = p && repeatNotice(p, phrases);
    if (msg) showPhraseNote(msg); else hidePhraseNote();
  }

  /* ----- hojas de Práctica: inicialización de cada una (abiertas por openPSheet en app.js) ----- */
  function initLoopSheet() {
    const n = N();
    draft = isLoop() ? { from: passage.from, to: passage.to } : currentPair(curMeasure(), n);
    $("lp-ladder").checked = false;
    syncLoopSheet();
  }
  function syncLoopSheet() {
    const n = N();
    $("lp-from").textContent = draft.from + 1; $("lp-to").textContent = draft.to + 1;
    $("lp-from-dn").disabled = draft.from <= 0; $("lp-from-up").disabled = draft.from >= draft.to;
    $("lp-to-dn").disabled = draft.to <= draft.from; $("lp-to-up").disabled = draft.to >= n - 1;
    const cnt = passageSteps(allSteps, draft).length;
    $("lp-sum").textContent = `Compases ${rangeText(draft)} de ${n} · ${cnt} ${cnt === 1 ? "paso" : "pasos"}`;
    $("lp-off").hidden = !isLoop();
    $("lp-apply-t").textContent = isLoop() ? "Aplicar este pasaje" : "Practicar este pasaje";
    $("lp-slow").setAttribute("aria-pressed", String(listenSlow));
    syncHandsSeg();
    $("lp-listen-t").textContent = listening ? "Detener" : "Escuchar";
    $("lp-listen").querySelector("use").setAttribute("href", listening ? "#i-stop" : "#i-ear");
    practiceR.setRange(draft);
  }
  const moveDraft = (k, d) => { draft[k] += d; if (draft.from > draft.to) { if (k === "from") draft.from = draft.to; else draft.to = draft.from; } draft.from = Math.max(0, draft.from); draft.to = Math.min(N() - 1, draft.to); if (listening) stopListening(); syncLoopSheet(); };
  $("lp-from-dn").addEventListener("click", () => moveDraft("from", -1));
  $("lp-from-up").addEventListener("click", () => moveDraft("from", 1));
  $("lp-to-dn").addEventListener("click", () => moveDraft("to", -1));
  $("lp-to-up").addEventListener("click", () => moveDraft("to", 1));
  $("lp-pair").addEventListener("click", () => { draft = currentPair(curMeasure(), N()); if (listening) stopListening(); syncLoopSheet(); });
  $("lp-off").addEventListener("click", () => { closePSheet(true); stopListening(true); passage = null; ladder = null; resetSession(); rememberPractice(); });
  $("lp-apply").addEventListener("click", () => {
    const d = { ...draft }, useLadder = $("lp-ladder").checked;
    closePSheet(true);
    if (useLadder) startLadder(d); else startLoop(d);
  });
  $("lp-slow").addEventListener("click", () => { listenSlow = !listenSlow; if (listening) stopListening(); syncLoopSheet(); });
  document.querySelectorAll("#lp-hands button").forEach((b) => b.addEventListener("click", () => { setHands(b.dataset.hands); syncLoopSheet(); }));
  $("lp-listen").addEventListener("click", () => { if (listening) stopListening(); else { startListening({ range: draft, hands, slow: listenSlow }); syncLoopSheet(); } });
  function startLoop(range) {
    const r = normRange(range, N()); if (!r || !current) return;
    passage = { ...r, loop: true };
    if (screen !== "practice") show("practice");
    resetSession(); rememberPractice();
  }
  const MODE_HINT = {
    espera: "Aprendé las notas: la app espera a que toques cada una.",
    pulso: "Tocá con el metrónomo: el cursor avanza solo y te marca si vas adelantado o atrasado.",
    pro: "Como A pulso, pero sin ver aciertos ni errores mientras tocás: el resultado y los errores aparecen recién al terminar.",
  };
  function syncModeUi() {
    const p = isPulso(), mic = getMic();
    document.querySelectorAll("#mode-seg button").forEach((b) => { const on = b.dataset.mode === (isPro() ? "pro" : practiceMode); b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
    $("mode-hint").textContent = MODE_HINT[isPro() ? "pro" : practiceMode] + (mic && mic.running && !p ? " A pulso todavía no funciona con micrófono." : "");
    $("btn-tempo").classList.toggle("pulso", p);
    document.body.classList.toggle("pro-blind", isPro());
    $("btn-tempo").setAttribute("aria-label", `Tempo: ${metroBpm} negras por minuto${p ? ", modo A pulso" : ""}. Tocá para cambiarlo o elegir el modo`);
    $("metro-toggle").disabled = p;
    $("metro-toggle").closest(".switch").classList.toggle("locked", p);
    document.querySelectorAll("#practice-start button").forEach((b) => {
      const on = b.dataset.start === startMode();
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on));
    });
    $("countin-sub").textContent = startMode() === "first"
      ? "Tocá la primera nota indicada para arrancar."
      : "Escuchá un compás de clics y empezá en el siguiente tiempo fuerte.";
    $("practice-streak").hidden = p || !stopOnMiss() || isLoop();
    $("stop-miss").checked = stopOnMiss();
    $("lp-smart").checked = !!getSettings().smartMetro;
    syncMetroUi();
  }
  function syncHandsUi() {
    $("menu-whole").hidden = !(passage && !passage.loop);
    syncHandsSeg(); updateHeader();
  }
  function syncListenSheet() {
    const o = lcP.options, bpm = lcP.bpm || (current && current.bpm) || 80;
    document.querySelectorAll("#ls-speed button").forEach((b) => { const v = +b.dataset.speed, on = v === o.speed; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); b.innerHTML = `${Math.round(v * 100)} %<small>♩ ${Math.round(bpm * v)}</small>`; });
    $("ls-bpm").textContent = `Tempo de la pieza: ♩ ${bpm} · ahora ♩ ${Math.round(bpm * o.speed)} BPM`;
    syncHandsSeg();
    const both = hands === "both";
    $("ls-mute").checked = !!o.muteMine && !both; $("ls-mute").disabled = both;
    $("ls-mute-sub").textContent = both ? "Para tocarla vos encima. Disponible cuando practicás con una sola mano." : `Deja de sonar la ${hands === "rh" ? "derecha" : "izquierda"} para que la toques vos encima.`;
    $("ls-metro").checked = !!o.metro; $("ls-count").checked = !!o.countIn; $("ls-along").checked = !!o.along;
    $("ls-vol").value = Math.round(o.volume * 100);
    $("ls-range").textContent = lcP.range ? `Suena: compases ${rangeText(lcP.range)}${o.repeat ? " (en bucle)" : ""}.` : `Suena: toda la pieza${o.repeat ? " (en bucle)" : ""}.`;
  }
  $("ls-speed").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { lcP.setSpeed(+b.dataset.speed); syncListenSheet(); } });
  $("ls-hands").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; setHands(b.dataset.hands); if (getSheetName() === "listen") closePSheet(true); });
  $("ls-mute").addEventListener("change", (e) => lcP.setMuteMine(e.target.checked));
  $("ls-metro").addEventListener("change", (e) => lcP.setMetro(e.target.checked));
  $("ls-count").addEventListener("change", (e) => lcP.setCountIn(e.target.checked));
  $("ls-along").addEventListener("change", (e) => { lcP.setAlong(e.target.checked); if (e.target.checked) toast("Tocar encima: tus notas se ven en el piano guía y no se puntúan.", 3600); });
  $("ls-vol").addEventListener("input", (e) => lcP.setVolume(+e.target.value / 100));

  /* ---------- práctica: metrónomo, cuenta de entrada ---------- */
  function buildPips(n) { $("beat-pips").innerHTML = Array.from({ length: n }, () => "<i></i>").join(""); }
  metro.onBeat((i, info) => {
    const d = $("beat-dot"); d.className = "beat-dot on" + (i === 0 ? " accent" : "");
    const pips = $("beat-pips").children;
    for (let k = 0; k < pips.length; k++) pips[k].className = k === i ? "on" + (i === 0 ? " first" : "") : "";
    setTimeout(() => { d.className = "beat-dot"; for (const p of pips) p.className = ""; }, 140);
    if (countingIn && info) {
      if (countStart == null && i === 0) countStart = info.n;
      if (countStart == null) return;
      countBeats = info.n - countStart + 1;
      if (countBeats > entryBeats()) {
        clearTimeout(countTimer);
        countTimer = setTimeout(endCountIn, msUntil(info.perf));
      } else refreshNext();
    }
  });
  function syncMetroUi() {
    $("metro-toggle").checked = metro.isRunning;
    $("btn-tempo").classList.toggle("metro-on", metro.isRunning);
    updateMicNote();
  }
  function setMetroBpm(n, silent) {
    metroBpm = Math.max(10, Math.min(240, Math.round(n))); syncMetroRate(); holds.setBpm(metroBpm, performance.now());
    $("bpm-val").textContent = metroBpm; $("tempo-t").textContent = `♩ ${metroBpm} BPM`;
    if (current) { const orig = current.bpm || 80; $("bpm-original-n").textContent = orig; $("bpm-original").disabled = metroBpm === orig; }
    $("btn-tempo").setAttribute("aria-label", `Tempo: ${metroBpm} negras por minuto${isPulso() ? ", modo A pulso" : ""}. Tocá para cambiarlo o elegir el modo`);
    if (!silent) {
      const s = getSettings();
      s.lastBpm = metroBpm; clearTimeout(bpmSaveT); bpmSaveT = setTimeout(() => store.saveSettings({ lastBpm: metroBpm }).catch(() => {}), 500);
      rememberPractice();
      if (isPulso() && pulse && screen === "practice") { clearTimeout(pulseRestartT); pulseRestartT = setTimeout(() => { if (screen === "practice" && isPulso()) resetSession(); }, 600); }
    }
  }
  function holdRepeat(el, { onTap, onTick, onEnd }) {
    let t = 0, n = 0, fired = false, skipClick = false;
    const stop = () => { clearTimeout(t); t = 0; if (fired) { skipClick = true; setTimeout(() => { skipClick = false; }, 350); onEnd && onEnd(); } fired = false; n = 0; };
    const tick = () => { fired = true; n++; onTick(n); t = setTimeout(tick, n < 4 ? 220 : n < 10 ? 110 : 55); };
    el.addEventListener("pointerdown", (e) => { if (e.button > 0 || el.disabled) return; fired = false; n = 0; clearTimeout(t); t = setTimeout(tick, 420); });
    ["pointerup", "pointercancel", "pointerleave"].forEach((ev) => el.addEventListener(ev, stop));
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    el.addEventListener("click", () => { if (skipClick) return; onTap(); });
  }
  holdRepeat($("bpm-down"), { onTap: () => setMetroBpm(metroBpm - 4), onTick: (n) => setMetroBpm(metroBpm - (n < 10 ? 2 : 5)), onEnd: () => {} });
  holdRepeat($("bpm-up"), { onTap: () => setMetroBpm(metroBpm + 4), onTick: (n) => setMetroBpm(metroBpm + (n < 10 ? 2 : 5)), onEnd: () => {} });
  $("bpm-original").addEventListener("click", () => { if (current) setMetroBpm(current.bpm || 80); });
  $("stop-miss").addEventListener("change", (e) => {
    const s = getSettings(); s.stopOnMiss = e.target.checked; store.saveSettings({ stopOnMiss: s.stopOnMiss }).catch(() => {});
    if (session && session.setMaxStreak) session.setMaxStreak(isLoop() || !stopOnMiss() ? 999 : MAX_STREAK);
    updatePracticeUi();
  });
  $("metro-toggle").addEventListener("change", (e) => { if (e.target.checked) metro.start(); else metro.stop(); syncMetroUi(); });
  $("lp-smart").addEventListener("change", (e) => { const s = getSettings(); s.smartMetro = e.target.checked; store.saveSettings({ smartMetro: s.smartMetro }).catch(() => {}); });
  const startMode = () => getSettings().practiceStart || ((getSettings().countIn || isPulso()) ? "count" : "first");
  const entryUnit = () => clickUnit(current?.timeSig);
  const entryBeats = () => Math.max(1, Math.round(measureStarts(current).barLen / entryUnit()));
  function syncMetroRate() { metro.setBpm(metroBpm); metro.setUnit(entryUnit()); }
  $("practice-start").addEventListener("click", (e) => {
    const mode = e.target.closest("button[data-start]")?.dataset.start;
    if (!mode || mode === startMode()) return;
    const s = getSettings(); s.practiceStart = mode;
    store.saveSettings({ practiceStart: mode }).catch(() => {});
    if (current && screen === "practice") resetSession();
    syncModeUi();
  });
  function beginCountIn() {
    if (isPulso() || startMode() !== "count" || !current || !session) return;
    countWasOn = metro.isRunning;
    if (!metro.isRunning) { metro.start(); syncMetroUi(); }
    if (!metro.isRunning) return;
    countingIn = true; countBeats = 0; countStart = null;
    clearTimeout(countTimer); countTimer = setTimeout(endCountIn, 60000 / metroBpm * 12 + 800);
    refreshNext();
  }
  function endCountIn() {
    if (!countingIn) return;
    countingIn = false; clearTimeout(countTimer);
    if (!countWasOn) { metro.stop(); syncMetroUi(); }
    refreshNext();
  }
  function updateMicNote() { const mic = getMic(); $("mic-note").hidden = !(mic && mic.running && metro.isRunning); }

  /* ----- estado de la sesión de práctica ----- */
  const isLoop = () => !!(passage && passage.loop);
  const N = () => (current && current.measures ? current.measures.length : 0);
  const handsText = () => (hands === "rh" ? "Mano derecha" : hands === "lh" ? "Mano izquierda" : "Ambas manos");
  function curStep() {
    if (isPulso()) return pulseRun ? steps[Math.min(pulseRun.k, steps.length - 1)] || null : null;
    const st = session && session.state; return st ? steps[Math.min(st.index, steps.length - 1)] : null;
  }
  function curMeasure() { const s = curStep(); return s ? s.measure : passage ? passage.from : 0; }
  function startPractice(score, o = {}) {
    const r = o.resume || null;
    current = score; onScoreChange(score);
    ladder = null; sightActive = false;
    hands = o.hands || (r && r.hands) || "both";
    const n = (score.measures || []).length;
    passage = null;
    if (o.passage) passage = { ...normRange(o.passage, n), loop: !!o.passage.loop };
    else if (r && r.loop && r.from != null) { const nr = normRange({ from: r.from, to: r.to }, n); if (nr) passage = { ...nr, loop: true }; }
    else if (r && r.measure > 0 && r.measure < n) passage = { from: r.measure, to: n - 1, loop: false };
    if (passage && !passage.loop && passage.from === 0) passage = null;
    syncHandsSeg();
    $("practice-title").textContent = score.title || "Práctica";
    const settings = getSettings();
    let md = normMode(o.mode || (r && r.mode) || rememberedMode(settings.lastPractice, score.id));
    const mic = getMic();
    if (md === "pulso" && mic && mic.running) { toast("A pulso todavía no funciona con micrófono. Seguís en «Te espero».", 4800); md = "espera"; }
    practiceMode = md;
    activeTask = o.task || null; taskBannerOff = false;
    setMetroBpm(o.bpm || (r && r.bpm) || settings.lastBpm || score.bpm || 80, true);
    metro.setBeats(entryBeats());
    buildPips(entryBeats());
    kb.setRange(...Object.values(scoreRange(score)));
    if (lcP.isOpen) lcP.close("silent");
    paused = false; listening = false; closePSheet(true);
    session = null; pulse = null; pulseRun = null;
    practiceR.setBadges(commentBadges(score));
    annoP.setScore(score.id, n);
    applyPhrases();
    renderTaskBanner(); syncModeUi();
    if (screen !== "practice") show("practice");
    resetSession();
    syncKbFold(); updateConnectHintSafe(); refreshInputPillSafe(); syncMetroUi();
    requestWakeSafe();
    if (passage && !passage.loop && !o.listen) toast(`Seguís desde el compás ${passage.from + 1}`, 2400);
    if (o.listen) openListen();
  }
  // app.js todavía controla el hint de conexión, la pastilla de entrada y el wake lock (se usan desde otras
  // pantallas también); si no llegaron como deps no pasa nada (guardas silenciosas, ver createPracticeScreen abajo).
  function updateConnectHintSafe() { if (deps.updateConnectHint) deps.updateConnectHint(); }
  function refreshInputPillSafe() { if (deps.refreshInputPill) deps.refreshInputPill(); }
  function requestWakeSafe() { if (deps.requestWake) deps.requestWake(); }
  function resetSession() {
    attemptSaved = false; kb.setHint(null); curPhrase = "-"; hidePhraseNote(); hideStuck(); missView = null;
    clearTimeout(finishTimer); clearTimeout(lapTimer); stopPulse(); stopListening(true); endCountIn(); setPaused(false, true);
    lastNoteMeasure = -1; hideMeasureNote(); pulseRun = null; pulse = null; session = null;
    errLog = []; mistakes = []; errDetail = null; clearTimeout(errDetailT);
    resetHolds();
    laps = []; smartStreak = 0; agg = { clean: 0, dirty: 0, wrong: 0 }; trace = { clean: [], dirty: [], errors: [] }; handMiss = { rh: 0, lh: 0 };
    allSteps = buildSteps(current, hands);
    practiceHandMarks.clear();
    holdAll = holdInfo(current, allSteps);
    steps = passage ? passageSteps(allSteps, passage) : allSteps;
    takeBegin();
    practiceR.clearMarks(); practiceR.setCursor(null);
    practiceR.draw(current, allSteps);
    practiceR.setRange(isLoop() ? passage : null);
    syncLoopButton(); renderLapLine();
    if (!steps.length) { session = null; refreshNext(); updatePracticeUi(); syncKeyboard(); return; }
    if (isPulso()) { startPulseTake(); return; }
    let k0 = 0;
    if (pendingStartT != null) { const k = steps.findIndex((x) => x.t >= pendingStartT - 1e-6); if (k > 0) k0 = k; }
    pendingStartT = null;
    newSession(true, k0);
    trackPhrase(); trackMeasureNote(steps[k0].measure);
    beginCountIn();
  }
  function newSession(first, k0 = 0) {
    if (!first) takeBegin();
    session = createSession(steps, { maxStreak: isLoop() || !stopOnMiss() ? 999 : MAX_STREAK, startIndex: k0 });
    missView = null;
    if (!first) practiceR.clearMarks();
    practiceHandMarks.clear();
    practiceR.setCursor(steps[k0].i);
    lastNoteMeasure = -1; trackMeasureNote(steps[k0].measure);
    updatePracticeUi(); syncKeyboard(true); refreshNext();
  }
  function leavePractice() {
    annoP.exit(true);
    if (pRec) stopPracticeAudio(true);
    takeRec = null; pAudioReady = null; $("practice-rec").hidden = true;
    stopPulse(); hideMeasureNote();
    rememberPractice(true);
    metro.stop(); syncMetroUi(); releaseWakeSafe(); stopMic(); updateMicNote();
    clearTimeout(finishTimer); clearTimeout(lapTimer); hidePhraseNote(); stopListening(true); endCountIn(); closePSheet(true); hideStuck(); $("toast").hidden = true;
  }
  function releaseWakeSafe() { if (deps.releaseWake) deps.releaseWake(); }
  function rememberPractice(now) {
    if (!current || !current.id) return;
    const settings = getSettings();
    const entry = { from: passage ? passage.from : null, to: passage ? passage.to : null, loop: isLoop(), hands, bpm: metroBpm, mode: practiceMode, measure: curMeasure(), at: Date.now() };
    settings.lastPractice = mergePractice(settings.lastPractice, current.id, entry);
    clearTimeout(saveMemT);
    const save = () => store.saveSettings({ lastPractice: settings.lastPractice }).catch(() => {});
    if (now) save(); else saveMemT = setTimeout(save, 700);
  }

  /* ----- modo "A pulso" ----- */
  const pulseWin = () => windowFor(metroBpm, getSettings().pulseWindow || DEFAULT_WINDOW);
  const latencyMs = () => Number.isFinite(getSettings().latencyMs) ? getSettings().latencyMs : 0;
  const isPulso = () => practiceMode === "pulso";
  const isPro = () => practiceMode === "pulso" && getSettings().proMode === true;
  metro.onBeat((i, info) => {
    if (!pulseRun || !info) return;
    if (pulseRun.phase === "count" && pulseRun.take0 == null && info.n === 0) pulseRun.take0 = info.perf + pulseRun.nBeats * entryUnit() * beatMs(metroBpm);
    if (pulseRun.phase === "count") { pulseRun.countN = Math.min(pulseRun.nBeats, info.n + 1); refreshNext(); }
  });
  function setMode(m) {
    const pro = m === "pro";
    if (pro) m = "pulso";
    m = normMode(m);
    const mic = getMic(), settings = getSettings();
    if (m === "pulso" && mic && mic.running) { toast("A pulso todavía no funciona con micrófono. Seguís en «Te espero».", 4800); syncModeUi(); return false; }
    if (m === practiceMode && pro === (settings.proMode === true)) { syncModeUi(); return true; }
    settings.proMode = pro; store.saveSettings({ proMode: pro }).catch(() => {});
    practiceMode = m;
    if (current && screen === "practice") { clearTimeout(finishTimer); closePSheet(true); resetSession(); rememberPractice(); }
    syncModeUi();
    return true;
  }
  $("mode-seg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setMode(b.dataset.mode); });
  function stopPulse() { clearInterval(pulseTimer); pulseTimer = 0; clearTimeout(pulseRestartT); pulseRestartT = 0; }
  function startPulseTake() {
    stopPulse();
    pulsePausedAt = null;
    const ms = measureStarts(current);
    const from = passage ? passage.from : 0, to = passage ? passage.to : N() - 1;
    const origin = ms.starts[from] || 0, lapBeats = (to + 1 < ms.starts.length ? ms.starts[to + 1] : ms.total) - origin;
    const nBeats = entryBeats();
    pulse = createPulse(steps, { bpm: metroBpm, win: pulseWin(), origin, lapBeats: lapBeats > 0 ? lapBeats : ms.barLen, loop: isLoop() });
    const first = startMode() === "first";
    pulseRun = { phase: first ? "armed" : "count", take0: null, nBeats, countN: 0, k: 0, lap: -1, laps: [] };
    pulseInfo = null; markedLap = -1; missView = null;
    metro.stop(); syncMetroRate(); metro.setBeats(nBeats);
    if (!first) metro.start();
    if (!first && !metro.isRunning) {
      pulse = null; pulseRun = null; practiceMode = "espera"; syncModeUi();
      toast("Este navegador no puede reproducir el metrónomo: seguís en «Te espero».", 4800);
      resetSession(); return;
    }
    syncMetroUi();
    practiceR.setCursor(steps[0].i);
    pulseTimer = setInterval(pulseTick, 30);
    trackPhrase(); lastNoteMeasure = -1; trackMeasureNote(steps[0].measure);
    updatePracticeUi(); syncKeyboard(true); refreshNext();
  }
  function markPulse(entry, kind) {
    if (entry.lap < markedLap) return;
    if (entry.lap > markedLap) { practiceR.clearMarks(); practiceHandMarks.clear(); markedLap = entry.lap; }
    practiceR.markStep(entry.i, kind);
  }
  function pulseTick() {
    if (!pulse || !pulseRun || screen !== "practice" || paused || listening || pulseRun.take0 == null) return;
    const now = pulseElapsed(performance.now(), pulseRun.take0, latencyMs());
    if (now < 0) return;
    if (pulseRun.phase !== "play") { pulseRun.phase = "play"; refreshNext(); }
    const lap = isLoop() ? Math.floor(now / pulse.lapMs) : 0;
    let k = 0;
    for (let q = 0; q < steps.length; q++) { if (pulse.idealAt(q, lap) <= now + 20) k = q; else break; }
    if (lap !== pulseRun.lap || k !== pulseRun.k) {
      pulseRun.lap = lap; pulseRun.k = k;
      practiceR.setCursor(steps[k].i); practiceR.follow();
      trackPhrase(); trackMeasureNote(steps[k].measure); syncKeyboard(true); updatePracticeUi(); refreshNext();
    }
    let changed = false;
    for (const c of pulse.tick(now)) {
      changed = true;
      const target = stepHandNotes(c.entry);
      if (hasTwoHands(target)) {
        if (c.entry.lap < markedLap) continue;
        markPulse(c.entry, null);
        for (const hand of ["rh", "lh"]) {
          const missing = target[hand].filter((m) => c.missing.includes(m));
          if (!missing.length || practiceR.hasError(c.entry.i, hand)) continue;
          const text = withHand(`Faltó ${names(missing)}`, hand);
          pulseError(c.entry, "omit", null, text, hand, missing);
        }
        showHandFeedback(c.entry, c.hit, null, c.timing === "ontime" ? "clean" : (c.timing || "clean"));
        if (c.lapDone && isLoop()) pulseLapDone(c.entry.lap);
        continue;
      }
      if (c.status !== "hit") {
        markPulse(c.entry, "dirty");
        if (c.status === "missed" && c.entry.lap >= markedLap) {
          practiceR.setTag(c.entry.i, "omitida", "miss"); pulseInfo = { cls: "miss", sub: "Omitiste una nota" }; refreshNext();
          pulseError(c.entry, "omit", null, `No tocaste nada · Se esperaba ${names(c.entry.midi)}`);
        } else if (c.status === "wrong" && c.entry.lap >= markedLap && !practiceR.hasError(c.entry.i)) pulseError(c.entry, "wrong", null, `Faltaron notas · Se esperaba ${names(c.entry.midi)}`);
      }
      if (c.lapDone && isLoop()) pulseLapDone(c.entry.lap);
    }
    if (changed) updatePracticeUi();
    if (pulse.finished) finishPulse();
  }
  function pulseError(entry, kind, played, text, hand, expected = entry.midi) {
    if (entry.lap < markedLap) return;
    if (!hand) markPulse(entry, "dirty");
    if (kind === "wrong") { const t = nearestMissing(played, Array.isArray(expected) ? expected : [expected]); if (t != null) recordMistake(entry.measure, t, played); }
    practiceR.markError(entry.i, { kind, played, expected, text, hand });
    logError({ measure: entry.measure, kind, text });
    announceError(text, entry.measure);
  }
  function pulseLapDone(lap) {
    const r = pulse.lapResult(lap).summary;
    pulseRun.laps.push({ clean: r.pctCorrect === 100 && r.pctOnTime === 100 && r.wrongNotes === 0, pct: r.pctCorrect });
    laps = pulseRun.laps; renderLapLine();
  }
  function finishPulse() {
    stopPulse(); metro.stop(); syncMetroUi();
    clearTimeout(finishTimer); finishTimer = setTimeout(showResult, 500);
  }
  const FB_CLS = { ontime: "ontime", early: "early", late: "late" };
  function pulseNote(m, ts, src, velocity) {
    if (!pulse || !pulseRun || paused || listening) return;
    takeNote(m, ts, src, velocity);
    if (pulseRun.phase === "armed") {
      if (!steps[0].midi.includes(m)) return;
      const firstAt = pulse.idealAt(0, 0);
      pulseRun.take0 = ts - firstAt;
      pulseRun.phase = "play";
      resumePulseClock(ts);
    }
    if (pulseRun.take0 == null) return;
    const r = pulse.noteOn(m, pulseElapsed(ts, pulseRun.take0, latencyMs()));
    if (r.kind === "ignored") return;
    practiceR.follow();
    if (r.kind === "hit") {
      kb.flash(m, "ok"); startHold(m, r.entry.i, src, ts);
      const target = stepHandNotes(r.entry), split = hasTwoHands(target);
      if (split && r.entry.lap >= markedLap) {
        markPulse(r.entry, null);
        const status = r.meanTiming === "ontime" ? "clean" : r.meanTiming;
        const marks = showHandFeedback(r.entry, r.hit, null, status);
        for (const hand of ["rh", "lh"]) if (marks[hand] && target[hand].every((n) => r.hit.includes(n))) practiceR.resolveError(r.entry.i, hand);
      }
      if (r.done) {
        const tm = r.meanTiming;
        takeStep(r.entry.i, r.entry.measure, !(takeRec && takeRec.wrong), ts);
        if (!split) markPulse(r.entry, tm === "ontime" ? "clean" : tm);
        practiceR.setTag(r.entry.i, TIMING_ES[tm], FB_CLS[tm]);
        pulseInfo = { cls: FB_CLS[tm], sub: `${TIMING_ES[tm][0].toUpperCase()}${TIMING_ES[tm].slice(1)} ${devText(r.meanDev)}` };
      }
    } else {
      kb.flash(m, "bad"); takeWrong();
      const where = r.entry || (steps[pulseRun.k] ? { ...steps[pulseRun.k], lap: Math.max(0, pulseRun.lap) } : null);
      if (where && where.lap >= markedLap) {
        const target = stepHandNotes(where);
        if (hasTwoHands(target)) {
          const hit = r.hit || [];
          const missing = where.midi.filter((n) => !hit.includes(n));
          const hand = errorHand(target, m, missing);
          if (hand) {
            markPulse(where, null);
            const expected = target[hand].filter((n) => missing.includes(n));
            showHandFeedback(where, hit, hand);
            pulseError(where, "wrong", m, withHand(errMsg(m, expected), hand), hand, expected);
          } else {
            const t = nearestMissing(m, missing.length ? missing : where.midi);
            if (t != null) recordMistake(where.measure, t, m);
            if (!practiceR.hasError(where.i)) logError({ measure: where.measure, kind: "wrong", text: errMsg(m, missing.length ? missing : where.midi) });
          }
        } else {
          if (r.entry) { markPulse(r.entry, "dirty"); practiceR.setTag(r.entry.i, "otra nota", "miss"); }
          pulseError(where, "wrong", m, errMsg(m, where.midi));
        }
      }
      pulseInfo = { cls: "miss", sub: `Tocaste ${midiName(m)}` };
    }
    refreshNext(); updatePracticeUi();
  }
  function pulseNext() {
    const settings = getSettings();
    if (!pulseRun) { setNext("Sin notas", "No hay notas para esta selección de manos", "", ""); return; }
    if (paused) { setNext("En pausa", "Tocá Continuar", "", ""); return; }
    if (isPro() && pulseRun.phase !== "count") { setNext("Práctica pro", pulseRun.phase === "armed" ? "Tocá la primera nota para arrancar" : "Sin ayudas hasta el final", "", pulseRun.phase === "armed" ? "El resultado aparece al terminar" : ""); return; }
    if (pulseRun.phase === "armed") { setNext("Primera nota", settings.guide === false ? "Tocá para arrancar" : names(steps[0].midi), "", "La primera nota correcta activa el pulso"); return; }
    if (pulseRun.phase === "count") { setNext("Cuenta de entrada", String(Math.max(1, pulseRun.countN || 1)), "", "Empezá en el primer tiempo fuerte"); return; }
    const guide = settings.guide !== false, st = steps[pulseRun.k];
    setNext("A pulso", guide && st ? names(st.midi) : "Seguí el pulso", pulseInfo ? pulseInfo.cls : "", pulseInfo ? pulseInfo.sub : "");
  }

  /* ----- sostener las notas largas ----- */
  const say = (t) => { if (isPro()) return; const el = $("hold-live"); el.textContent = ""; requestAnimationFrame(() => { el.textContent = t; }); };
  const timeNow = (ts) => (Number.isFinite(ts) ? ts : performance.now());
  function resetHolds() {
    holds.reset(); holdMeta.clear(); durSteps = new Set(); holdWait = null;
    kb.setHolds([]); kb.setHoldMsg(""); practiceR.setHolds([]); practiceR.setCursorWait(false);
  }
  function startHold(m, stepI, src, ts) {
    if (holdMode() === "apagado" || screen !== "practice") return;
    const n = (holdAll[stepI] || []).find((x) => x.midi === m);
    const t = timeNow(ts), guided = src === "mic";
    if (!n) return;
    holds.press(m, { hand: n.hand, beats: n.beats, measure: n.measure, step: n.step, guided }, t);
    if (n.beats >= 1) {
      holdMeta.set(m, n); holdSrc = "practice";
      const b = Math.round(n.beats * 2) / 2;
      say(`Sostené ${String(b).replace(".", ",")} ${b <= 1 ? "tiempo" : "tiempos"}`);
      if (guided) kb.setHoldMsg("Con micrófono no mido cuánto sostenés: es sólo una guía", "info", 3200);
      holdKick();
    }
  }
  function handleNoteOff(m, ts) {
    if (screen !== "practice") return;
    takeOff(m, ts);
    holds.release(m, timeNow(ts)); holdKick();
  }
  function holdPedal(down, ts) { if (screen !== "practice") return; holds.pedal(down, timeNow(ts)); holdKick(); }
  function onHoldResult(v) {
    if (isPro() && v.state === "done") return;
    if (v.state === "done") {
      if (v.total >= 2) kb.setHoldMsg("¡Bien!", "ok", 900);
      say(`Completaste los ${Math.round(v.total * 2) / 2} ${v.total <= 1 ? "tiempo" : "tiempos"}`.replace("Completaste los 1 tiempo", "Completaste el tiempo"));
      return;
    }
    const msg = `Soltaste antes · ${beatsText(v.short)}`;
    kb.setHoldMsg(msg, "bad", 2800); say(msg);
    if (holdMode() === "exigir" && !v.excused && v.step != null) {
      const text = `Soltaste antes ${midiName(v.midi)} · ${beatsText(v.short)}`;
      durSteps.add(v.step);
      if (!practiceR.hasError(v.step)) practiceR.markStep(v.step, "dur");
      errLog.push({ measure: v.measure != null ? v.measure : 0, kind: "dur", text });
      if (errLog.length > 60) errLog.shift();
      updatePracticeUi();
    }
  }
  function holdKick() { if (!holdRaf) holdRaf = requestAnimationFrame(holdFrame); }
  function holdFrame() {
    holdRaf = 0;
    if (holdMode() === "apagado") { kb.setHolds([]); practiceR.setHolds([]); return; }
    const now = performance.now(), kbL = [], scL = [];
    let keep = false;
    if (holdSrc === "listen") {
      if (!listenSnap) { kb.setHolds([]); practiceR.setHolds([]); return; }
      const b = listenSnap.beat + (now - listenSnap.t) * listenSnap.rate;
      for (const e of listenSnap.events) {
        const el = Math.max(0, Math.min(e.dur, b - e.beat)); if (el >= e.dur) continue;
        const st = { total: e.dur, remaining: e.dur - el, fraction: el / e.dur, state: "holding", hand: e.hand };
        if (e.dur >= 1 - 1e-9) kbL.push({ midi: e.midi, ...st });
        let er = endRefCache.get(e.id);
        if (er === undefined && current) { er = endRefOf(current, { measure: e.measure, hand: e.hand, idx: e.idx, keyIdx: e.keyIdx }); endRefCache.set(e.id, er); }
        scL.push({ id: "L" + e.id, ref: { measure: e.measure, hand: e.hand, idx: e.idx, keyIdx: e.keyIdx }, endRef: er, hand: e.hand, fraction: st.fraction, state: "holding" });
      }
      keep = listenSnap.rate > 0 && listening;
    } else {
      let wait = null;
      const views = holds.tick(now), nxt = !isPulso() && session && session.state.status === "playing" ? steps[session.state.index] : null;
      for (const v of views) {
        kbL.push(v);
        const meta = holdMeta.get(v.midi);
        if (meta && meta.ref) scL.push({ id: v.id, ref: meta.ref, endRef: meta.endRef, hand: v.hand, fraction: v.fraction, state: v.state });
        if (v.state === "holding" && nxt && meta && nxt.t >= meta.end - 1e-6 && v.remaining > 0.05 && (!wait || v.remaining > wait.remaining)) wait = { remaining: v.remaining, midi: v.midi };
      }
      keep = views.length > 0;
      const k0 = holdWait ? Math.ceil(holdWait.remaining - 1e-6) : 0, k1 = wait ? Math.ceil(wait.remaining - 1e-6) : 0;
      holdWait = wait;
      practiceR.setCursorWait(!!wait);
      if (k0 !== k1) refreshNext();
    }
    kb.setHolds(kbL); practiceR.setHolds(scL);
    if (keep) holdRaf = requestAnimationFrame(holdFrame);
  }
  function listenSound(f) {
    holdSrc = "listen";
    listenSnap = { beat: f.beat, t: performance.now(), rate: f.playing ? f.rate / 1000 : 0, events: f.events };
    const sig = f.events.map((e) => e.id).join(",");
    if (sig !== listenSig) {
      listenSig = sig;
      if (getSettings().guide !== false) kb.setTargets(f.events.map((e) => ({ midi: e.midi, hand: e.hand })));
    }
    holdKick();
  }
  function holdRec() {
    const sum = summarizeHolds(holds.results);
    if (!sum.total) return {};
    return { holdTotal: sum.total, holdOk: sum.ok, holdWeak: sum.byMeasure.slice(0, 3).map((w) => ({ measure: w.measure, errors: w.early })), holdMode: holdMode(), holdDurSteps: holdMode() === "exigir" ? durSteps.size : 0 };
  }
  function renderHoldLine(rec) {
    const el = $("result-holds"); if (!el) return;
    const line = rec && rec.holdTotal ? holdLine({ total: rec.holdTotal, ok: rec.holdOk }) : null;
    el.hidden = !line;
    if (!line) { el.textContent = ""; return; }
    const weak = holdWeakText({ byMeasure: (rec.holdWeak || []).map((w) => ({ measure: w.measure, early: w.errors })) });
    const extra = rec.holdDurSteps ? ` · ${rec.holdDurSteps} ${rec.holdDurSteps === 1 ? "paso marcado" : "pasos marcados"} con error de duración` : "";
    el.innerHTML = `${esc(line)}${extra}${weak ? `<br><span>${esc(weak)}</span>` : ""}`;
  }

  /* ----- comentarios por compás, en Práctica ----- */
  function commentBadges(sc) {
    return Object.keys((sc && sc.comments) || {}).map((k) => ({ measure: +k, type: "comment", label: `Comentario del compás ${+k + 1}: ${sc.comments[k]}` }));
  }
  function showMeasureNote(m, text) {
    const n = $("measure-note");
    n.innerHTML = `<b>Compás ${m + 1}</b><span>${esc(text)}</span>`; n.hidden = false;
    clearTimeout(mNoteTimer); mNoteTimer = setTimeout(hideMeasureNote, 6000);
  }
  function hideMeasureNote() { clearTimeout(mNoteTimer); $("measure-note").hidden = true; }
  $("measure-note").addEventListener("click", hideMeasureNote);
  function trackMeasureNote(m) {
    if (m === lastNoteMeasure) return;
    lastNoteMeasure = m;
    const c = current && current.comments && current.comments[m];
    if (c) showMeasureNote(m, c); else hideMeasureNote();
  }
  practiceR.onBadgeTap(({ measure, type }) => { if (type === "comment" && current && current.comments && current.comments[measure]) showMeasureNote(measure, current.comments[measure]); });

  /* ----- consigna de la tarea ----- */
  function renderTaskBanner() {
    const t = activeTask;
    $("task-banner").hidden = !t || taskBannerOff;
    if (!t) return;
    $("task-banner-h").textContent = "Tarea · " + describeTask(t, N());
    $("task-banner-t").textContent = t.text || "";
    $("task-banner-t").hidden = !t.text;
  }
  $("task-banner-x").addEventListener("click", () => { taskBannerOff = true; renderTaskBanner(); requestAnimationFrame(() => practiceR.redraw()); });

  /* ----- texto de "Próxima nota" ----- */
  const names = (arr) => (arr || []).map(midiName).join(" + ");
  function expectedNow() {
    const st = session && session.state;
    const step = st && st.status === "playing" ? steps[st.index] : null;
    return step ? step.midi.filter((m) => !st.pressed.includes(m)) : [];
  }
  function recordMistake(measure, expected, played) {
    if (!Number.isInteger(expected) || !Number.isInteger(played) || !Number.isInteger(measure)) return;
    mistakes.push({ measure, expected, played });
    if (mistakes.length > 300) mistakes.shift();
  }
  const errMsg = (played, expected) => `Tocaste ${played == null ? "otra nota" : midiName(played)} · Se esperaba ${names(expected)}`;
  function announceError(text, measure) {
    if (isPro()) return;
    const el = $("err-live"); el.textContent = "";
    requestAnimationFrame(() => { el.textContent = `${text}. Compás ${measure + 1}.`; });
  }
  function logError(e) {
    const l = errLog[errLog.length - 1];
    if (l && l.measure === e.measure && l.text === e.text && l.kind === e.kind) return;
    errLog.push(e);
    if (errLog.length > 60) errLog.shift();
  }
  function showErrDetail(d) {
    errDetail = d; clearTimeout(errDetailT);
    errDetailT = setTimeout(() => { errDetail = null; refreshNext(); }, 6000);
    announceError(d.text, d.measure); refreshNext();
  }
  practiceR.onErrorTap((d) => showErrDetail({ kind: d.kind, measure: d.measure, text: d.text }));
  function setNext(labelHtml, name, cls, sub) {
    const box = $("next-info");
    box.className = "next-info" + (cls ? " " + cls : "");
    $("next-label").innerHTML = labelHtml; $("next-name").textContent = name;
    $("next-sub").textContent = sub || "";
  }
  function refreshNext() {
    const settings = getSettings();
    const guide = settings.guide !== false;
    if (listening) return;
    if (annoP.isActive() && screen === "practice") { setNext("Anotando", "En pausa", "", "La evaluación sigue al tocar «Listo»"); return; }
    if (errDetail) { setNext(`<span class="n-bad">${errDetail.kind === "omit" ? "○" : "✕"} Compás ${errDetail.measure + 1}</span>`, errDetail.text, "bad err", ""); return; }
    if (isPulso()) { pulseNext(); return; }
    if (!session) { setNext("Sin notas", "No hay notas para esta selección de manos", "", ""); return; }
    const st = session.state;
    if (countingIn) { setNext("Cuenta de entrada", String(Math.max(1, Math.min(entryBeats(), countBeats))), "", "Empezá en el próximo tiempo fuerte"); return; }
    if (paused) { setNext("En pausa", "Tocá Continuar", "", ""); return; }
    if (nextOverride) { setNext(nextOverride.label, nextOverride.name, nextOverride.cls || "", nextOverride.sub); return; }
    if (st.status === "finished") { setNext("", "¡Terminaste!", "", ""); return; }
    if (missView) { setNext(`<span class="n-bad">✕ Nota equivocada · compás ${missView.measure + 1}</span>`, missView.msg, "bad err", guide ? missView.sub : "Probá de nuevo"); return; }
    if (holdWait) { setNext("Seguí sosteniendo…", beatsText(Math.ceil(holdWait.remaining - 1e-6), false), "hold", "Todavía no toca la próxima nota"); return; }
    if (!guide) { setNext("Guía apagada", "Seguí la partitura", "", ""); return; }
    const exp = expectedNow();
    const partial = st.pressed.length > 0;
    setNext(partial ? "Falta" : "Próxima nota", names(exp) || "—", "", "");
  }
  function setPaused(v, silent) {
    paused = !!v;
    const b = $("practice-pause");
    b.setAttribute("aria-pressed", String(paused));
    b.querySelector("use").setAttribute("href", paused ? "#i-play" : "#i-pause");
    $("pause-t").textContent = paused ? "Continuar" : "Pausar";
    if (paused) holds.clearActive();
    if (silent) return;
    if (isPulso()) {
      const now = performance.now();
      if (paused) {
        pulsePausedAt = pulseRun?.phase === "play" ? now : null;
        stopPulse(); metro.stop(); syncMetroUi(); refreshNext();
      } else if (pulsePausedAt != null && pulseRun?.take0 != null) {
        pulseRun.take0 += now - pulsePausedAt;
        pulsePausedAt = null;
        resumePulseClock(now);
        pulseTimer = setInterval(pulseTick, 30);
        refreshNext();
      } else resetSession();
      return;
    }
    if (paused) { countWasPaused = metro.isRunning; endCountIn(); metro.stop(); }
    else { if (countWasPaused) metro.start(); beginCountIn(); }
    syncMetroUi(); refreshNext();
  }
  function resumePulseClock(now) {
    const origin = pulseRun.take0;
    const unitMs = entryUnit() * beatMs(metroBpm);
    const beat = Math.max(1, Math.floor((now - origin) / unitMs) + 1);
    metro.start({ delay: secUntil(origin + beat * unitMs, performance.now(), 0.05), beat });
    syncMetroUi();
  }
  $("practice-pause").addEventListener("click", () => {
    if (listening) { stopListening(); return; }
    if (isPulso()) { if (pulse) setPaused(!paused); return; }
    if (!session || session.state.status !== "playing") return;
    setPaused(!paused);
  });
  function updateHeader() {
    const n = N();
    const m = curMeasure();
    $("hands-t").textContent = handsText();
    $("measure-now").textContent = `Compás ${Math.min(n, m + 1)} de ${n}`;
    syncMeasureNav();
    $("hands-link").setAttribute("aria-label", `${handsText()}, compás ${Math.min(n, m + 1)} de ${n}. Tocá para cambiar la mano, reiniciar o terminar`);
  }
  function updatePracticeUi() {
    if (isPulso()) {
      const total = steps.length, closed = pulse ? (isLoop() ? (pulseRun ? pulseRun.k + 1 : 0) : Math.min(pulse.closed, total)) : 0;
      $("practice-progress-txt").textContent = `${closed} / ${total}`;
      $("practice-progress").style.width = (total ? (closed / total) * 100 : 0) + "%";
      updateHeader(); return;
    }
    const st = session ? session.state : { index: 0, total: steps.length, streak: 0 };
    const sk = $("practice-streak");
    sk.setAttribute("aria-label", `Errores seguidos: ${st.streak} de ${MAX_STREAK}`);
    sk.querySelectorAll(".dots i").forEach((d, i) => d.classList.toggle("f", i < st.streak));
    sk.querySelector(".streak-n").textContent = `${Math.min(st.streak, MAX_STREAK)}/${MAX_STREAK}`;
    sk.className = "streak" + (st.streak >= MAX_STREAK ? " danger" : st.streak >= 3 ? " warn" : "");
    const done = st.status === "finished" ? st.total : st.index;
    $("practice-progress-txt").textContent = `${done} / ${st.total}`;
    $("practice-progress").style.width = (st.total ? (done / st.total) * 100 : 0) + "%";
    updateHeader();
  }

  /* ----- bucle: botón, vueltas, metrónomo inteligente, escalera ----- */
  function syncLoopButton() {
    const on = isLoop();
    $("loop-t").textContent = on ? `Bucle ${rangeText(passage)}` : "Bucle";
    $("btn-loop").setAttribute("aria-pressed", String(on));
    $("btn-loop").setAttribute("aria-label", on ? `Bucle activo, compases ${rangeText(passage)}. Tocá para cambiarlo o quitarlo` : "Bucle: elegir compases para repetir");
  }
  function renderLapLine() {
    const el = $("lap-line");
    if (isPulso() && !isLoop()) { el.hidden = false; el.setAttribute("aria-label", `A pulso, margen más o menos ${pulseWin()} milisegundos`); el.innerHTML = `<b>A pulso</b><span>a tiempo = ±${pulseWin()} ms</span>`; return; }
    if (!isLoop()) { el.hidden = true; el.innerHTML = ""; return; }
    const chips = laps.slice(-6).map((l, i, arr) => { const no = laps.length - arr.length + i + 1; return `<span class="lap ${l.clean ? "clean" : "dirty"}" aria-label="Vuelta ${no}: ${l.clean ? "limpia" : "con errores"}">${l.clean ? "✓" : "✕"} ${no}</span>`; }).join("");
    const clean = laps.filter((l) => l.clean).length;
    el.hidden = false;
    el.setAttribute("aria-label", `Vuelta ${laps.length + 1}. ${laps.length ? `${clean} de ${laps.length} vueltas limpias` : "Todavía no completaste ninguna vuelta"}`);
    el.innerHTML = `<b>Vuelta ${laps.length + 1}</b>${chips}${isPulso() ? `<span>a tiempo = ±${pulseWin()} ms</span>` : ""}`;
  }
  function applySmartMetro(clean) {
    if (!getSettings().smartMetro || !isLoop()) return;
    const r = smartMetroStep({ bpm: metroBpm, streak: smartStreak }, clean);
    smartStreak = r.streak;
    if (!r.changed) return;
    setMetroBpm(r.bpm, true);
    toast(r.changed === "up" ? `Metrónomo inteligente: subió a ♩ ${r.bpm} (3 vueltas limpias seguidas).` : `Metrónomo inteligente: bajó a ♩ ${r.bpm}.`, 3200);
  }
  function nextLadderStage(clean) {
    const r = ladderStep(ladder, clean);
    ladder.stageIdx = r.stageIdx; ladder.streak = r.streak;
    if (r.done) { toast("¡Completaste la escalera! Seguís al tempo objetivo.", 3600); ladder = null; return null; }
    if (!r.advanced) return null;
    const stage = LADDER_STAGES[r.stageIdx], bpm = ladderBpm(ladder.targetBpm, stage);
    return { hands: stage.hands, bpm, toast: `Escalera: ${stage.label} (♩ ${bpm}).` };
  }
  function startLadder(range) {
    const stage0 = LADDER_STAGES[0], bpm0 = ladderBpm(metroBpm, stage0);
    ladder = { targetBpm: metroBpm, stageIdx: 0, streak: 0 };
    hands = stage0.hands; syncHandsUi(); setMetroBpm(bpm0, true);
    startLoop(range);
    toast(`Escalera: ${stage0.label} (♩ ${bpm0}).`, 3600);
  }

  /* ----- ayuda al trabarse (bucle) ----- */
  function showStuck() {
    const both = hands === "both" && handsWithNotes(steps);
    const canHand = both.rh && both.lh;
    const h = harderHand(handMiss) || "rh";
    $("st-hand").hidden = !canHand;
    $("st-hand").dataset.hand = h;
    $("st-hand-t").textContent = `Probar con ${h === "lh" ? "la mano izquierda" : "la mano derecha"}`;
    $("stuck-help").hidden = false;
  }
  function hideStuck() { $("stuck-help").hidden = true; }
  $("st-go").addEventListener("click", hideStuck);
  $("st-listen").addEventListener("click", () => { hideStuck(); listenSlow = true; startListening({ range: isLoop() ? passage : currentPair(curMeasure(), N()), hands, slow: true }); });
  $("st-hand").addEventListener("click", () => { const h = $("st-hand").dataset.hand || "rh"; hideStuck(); setHands(h); });
  function rewindTo(k0) {
    if (!session || k0 < 0 || k0 >= steps.length) return false;
    const from = session.state.index;
    if (!session.jumpTo(k0)) return false;
    for (let k = k0; k <= from && k < steps.length; k++) {
      practiceR.markStep(steps[k].i, null);
      practiceR.clearStepErrors(steps[k].i);
      practiceHandMarks.delete(steps[k].i);
    }
    missView = null; kb.setHint(null);
    practiceR.setCursor(steps[k0].i); updatePracticeUi(); syncKeyboard(true); refreshNext(); trackPhrase();
    return true;
  }
  $("st-measure").addEventListener("click", () => {
    hideStuck();
    const s = curStep(); if (!s || !session) return;
    rewindTo(steps.findIndex((x) => x.measure === s.measure));
  });

  /* ----- moverse entre compases ----- */
  function gotoMeasure(m) {
    const n = N(); if (!current || !n) return;
    m = Math.max(0, Math.min(n - 1, Math.floor(m)));
    if (isLoop()) { toast("Con el bucle activo, los compases se cambian desde «Bucle».", 3200); return; }
    if (listening) stopListening(true);
    hideStuck(); closePSheet(true); clearTimeout(finishTimer);
    const cur = curMeasure();
    if (!isPulso() && session && session.state.status === "playing" && m <= cur) {
      const k0 = steps.findIndex((x) => x.measure === m);
      if (k0 >= 0 && rewindTo(k0)) { toast(`Compás ${m + 1}`, 1200); return; }
    }
    passage = m > 0 ? { from: m, to: n - 1, loop: false } : null;
    resetSession(); rememberPractice();
    toast(`Compás ${m + 1}`, 1200);
  }
  function mnStep(d) {
    if (!current) return;
    const m = curMeasure() + d;
    if (m < 0 || m > N() - 1) { toast(d < 0 ? "Ya estás en el primer compás." : "Es el último compás.", 1600); return; }
    gotoMeasure(m);
  }
  function mnPicking(on) {
    $("measure-nav").classList.toggle("picking", on);
    $("mn-pick").hidden = !on;
    if (on) { const i = $("mn-input"); i.max = String(N()); i.value = String(curMeasure() + 1); i.focus(); i.select(); }
  }
  $("mn-first").addEventListener("click", () => gotoMeasure(0));
  holdRepeat($("mn-prev"), { onTap: () => mnStep(-1), onTick: (n) => mnHold(n, -1), onEnd: () => mnHoldEnd() });
  holdRepeat($("mn-next"), { onTap: () => mnStep(1), onTick: (n) => mnHold(n, 1), onEnd: () => mnHoldEnd() });
  function mnHold(n, d) {
    if (!current || isLoop()) return;
    if (mnTarget == null) mnTarget = curMeasure();
    mnTarget = Math.max(0, Math.min(N() - 1, mnTarget + d * (n < 8 ? 1 : n < 16 ? 2 : 4)));
    $("mn-now").textContent = `Compás ${mnTarget + 1} de ${N()}`;
  }
  function mnHoldEnd() { const t = mnTarget; mnTarget = null; if (t != null && t !== curMeasure()) gotoMeasure(t); else syncMeasureNav(); }
  $("mn-now").addEventListener("click", () => mnPicking(true));
  $("mn-cancel").addEventListener("click", () => mnPicking(false));
  $("mn-pick").addEventListener("submit", (e) => {
    e.preventDefault();
    const v = parseInt($("mn-input").value, 10);
    if (!Number.isFinite(v) || v < 1 || v > N()) { toast(`Elegí un compás entre 1 y ${N()}.`, 2200); return; }
    mnPicking(false); gotoMeasure(v - 1);
  });
  function syncMeasureNav() {
    const n = N(), m = Math.min(n, curMeasure() + 1);
    $("mn-now").textContent = `Compás ${m} de ${n}`;
    $("mn-now").setAttribute("aria-label", `Compás ${m} de ${n}. Tocá para elegir otro`);
    $("mn-prev").disabled = m <= 1; $("mn-next").disabled = m >= n; $("mn-first").disabled = m <= 1;
    $("measure-nav").hidden = !current || isLoop();
  }

  /* ----- modo escucha en Práctica ----- */
  function listenEnter() {
    listening = true; lcLastCursor = -2; resetHolds(); holdSrc = "listen";
    $("screen-practice").classList.add("listening");
    hideStuck(); setPaused(false, true); kb.setHint(null); missView = null;
    if (isPulso()) { stopPulse(); metro.stop(); syncMetroUi(); }
    const mic = getMic();
    if (mic && mic.running) { micPaused = true; stopMic(); }
    endCountIn();
    if (metro.isRunning) { metro.stop(); syncMetroUi(); }
  }
  function listenFrame(f) {
    if (f.step && f.step.i !== lcLastCursor) { lcLastCursor = f.step.i; practiceR.setCursor(f.step.i); }
    if (getSettings().guide !== false && f.notes.length) kb.focus(f.notes.map((x) => x.midi));
    $("measure-now").textContent = `Compás ${f.measure + 1} de ${N()}`;
    $("hands-t").textContent = "Escuchando";
  }
  function listenPlaying(p) {
    const b = $("btn-listen");
    b.querySelector("use").setAttribute("href", p ? "#i-pause" : "#i-play");
    b.setAttribute("aria-label", p ? "Pausar la escucha" : "Escuchar la partitura (Play)");
    b.setAttribute("aria-pressed", String(!!p));
    b.querySelector(".lbl").textContent = p ? "Pausar" : "Escuchar";
    if (p) requestWakeSafe();
  }
  function listenLeave(reason) {
    listening = false; lcLastCursor = -2; listenSnap = null; listenSig = ""; holdSrc = "practice"; kb.setHolds([]); practiceR.setHolds([]);
    $("screen-practice").classList.remove("listening");
    listenPlaying(false);
    if (micPaused) { micPaused = false; startMic().catch(() => {}); }
    const s = curStep();
    if (s && session) practiceR.setCursor(s.i);
    kb.setTargets([]); syncKeyboard(true); updatePracticeUi(); refreshNext();
    if (getSheetName() === "loop" && reason !== "silent") syncLoopSheet();
    if (isPulso() && reason !== "silent" && screen === "practice") resetSession();
  }
  function openListen(o = {}) {
    if (!current) return;
    if (sightActive) { toast("Lectura a primera vista: sin ensayo previo, no se puede escuchar antes de tocar.", 3600); return; }
    closePSheet(true);
    const r = passage ? { from: passage.from, to: passage.to } : null;
    lcP.open({ range: r, bpm: current.bpm || 80, repeat: isLoop() ? true : undefined, autoplay: true, ...o });
  }
  function startListening({ range, hands: hs, slow }) {
    if (!current) return;
    const r = range ? normRange(range, N()) : null;
    lcP.open({ range: r, bpm: metroBpm, speed: slow ? 0.6 : 1, hands: hs || hands, repeat: false, autoplay: true, autoExit: true, temp: true });
  }
  function stopListening(silent) {
    if (!listening) return;
    lcP.close(silent ? "silent" : "stop");
  }
  $("btn-listen").addEventListener("click", () => {
    if (!current) return;
    if (lcP.isOpen) { lcP.toggle(); return; }
    if (annoP.isActive()) annoP.exit();
    openListen();
  });
  practiceR.onMeasureTap((m, frac) => {
    if (lcP.isOpen) { lcP.seekMeasure(m); return; }
    if (screen !== "practice" || !current || isLoop() || countingIn || annoP.isActive()) return;
    if (isPulso()) { gotoMeasure(m); return; }
    startFromTap(m, frac);
  });
  function startFromTap(m, frac) {
    const all = allSteps && allSteps.length ? allSteps : buildSteps(current, hands);
    const inM = all.filter((x) => x.measure === m);
    if (!inM.length) { toast("Ese compás no tiene notas para tocar.", 1800); return; }
    const t0 = inM[0].t, nxt = all.find((x) => x.measure > m), t1 = nxt ? nxt.t : inM[inM.length - 1].t + 1, span = Math.max(1e-6, t1 - t0);
    let best = inM[0], bd = Infinity;
    for (const x of inM) { const d = Math.abs((x.t - t0) / span - (frac || 0)); if (d < bd) { bd = d; best = x; } }
    if (listening) stopListening(true);
    hideStuck(); closePSheet(true); clearTimeout(finishTimer);
    const n = N();
    passage = m > 0 ? { from: m, to: n - 1, loop: false } : null;
    pendingStartT = best.t;
    resetSession(); rememberPractice();
    const k = inM.indexOf(best);
    toast(k === 0 ? `Compás ${m + 1}` : `Compás ${m + 1}, nota ${k + 1}`, 1400);
  }

  /* ----- cambiar de mano / reiniciar / terminar ----- */
  function syncHandsSeg() {
    document.querySelectorAll("#hands-seg button, #lp-hands button, #ls-hands button, #pr-hands button").forEach((x) => {
      const on = x.dataset.hands === hands; x.classList.toggle("on", on); x.setAttribute("aria-pressed", String(on));
    });
  }
  function setHands(h) {
    if (!["both", "rh", "lh"].includes(h)) return;
    if (h === hands) { syncHandsUi(); return; }
    hands = h; syncHandsUi();
    clearTimeout(finishTimer);
    if (current) { resetSession(); rememberPractice(); }
    if (h !== "both") toast(h === "rh" ? "Probá con la mano derecha" : "Probá con la mano izquierda", 2000);
  }
  document.querySelectorAll("#hands-seg button").forEach((b) => b.addEventListener("click", () => { setHands(b.dataset.hands); closePSheet(); }));
  document.querySelectorAll("#pr-hands button").forEach((b) => b.addEventListener("click", () => setHands(b.dataset.hands)));
  const doRestart = () => { clearTimeout(finishTimer); closePSheet(true); resetSession(); };
  const doStop = () => {
    clearTimeout(finishTimer); closePSheet(true); stopListening(true);
    if (isPulso()) {
      stopPulse(); metro.stop(); syncMetroUi();
      if (pulse && pulseRun && pulseRun.take0 != null) pulse.tick(pulseElapsed(performance.now(), pulseRun.take0, latencyMs()));
      if (!pulse || (!pulse.events.length && !pulse.closed)) { goLibrary(); return; }
      showResult(); return;
    }
    const st = session && session.state;
    const idle = !st || (!laps.length && st.status === "playing" && st.cleanSteps + st.dirtySteps === 0 && st.wrongNotes === 0);
    if (idle) { goLibrary(); return; }
    showResult();
  };
  $("menu-whole").addEventListener("click", () => { closePSheet(true); clearTimeout(finishTimer); passage = null; resetSession(); rememberPractice(); });
  $("practice-restart").addEventListener("click", doRestart); $("menu-restart").addEventListener("click", doRestart);
  $("practice-stop").addEventListener("click", doStop); $("menu-stop").addEventListener("click", doStop);
  $("practice-back").addEventListener("click", () => goLibrary());

  /* ----- entrada de notas (cuerpo de práctica; el despacho de teoría/calibración vive en app.js) ----- */
  function handleNoteOn(m, ts, src, velocity) {
    if (screen === "practice") ptTracker.activity();
    if (screen === "practice" && annoP.isActive()) return;
    if (screen === "practice" && listening) { if (lcP.along && lcP.isOpen) { kb.flash(m, "ok"); ptTracker.activity(); } return; }
    if (screen === "practice" && isPulso()) { pulseNote(m, timeNow(ts), src, velocity); return; }
    if (screen !== "practice" || !session || paused || listening || countingIn) return;
    takeNote(m, ts, src, velocity);
    const ev = session.noteOn(m);
    if (ev.type === "ignored") return;
    if (ev.type === "partial" || ev.type === "step" || ev.type === "finished") startHold(m, steps[ev.step].i, src, ts);
    practiceR.follow();
    const gi = steps[ev.step] ? steps[ev.step].i : null;
    const step = steps[ev.step];
    const target = stepHandNotes(step);
    const split = hasTwoHands(target);
    const settings = getSettings();
    const completeMarks = () => {
      if (split) showHandFeedback(step, step.midi);
      else practiceR.markStep(gi, ev.result);
      practiceR.resolveError(gi);
    };
    switch (ev.type) {
      case "partial":
        kb.setHint(null); kb.flash(m, "ok"); missView = null;
        if (split) {
          const marks = showHandFeedback(step, session.state.pressed);
          for (const hand of ["rh", "lh"]) {
            if (marks[hand] && target[hand].every((n) => !ev.expected.includes(n))) practiceR.resolveError(gi, hand);
          }
        }
        syncKeyboard(false); break;
      case "step":
        kb.setHint(null); kb.flash(m, "ok"); missView = null; hideStuck();
        takeStep(steps[ev.step].i, steps[ev.step].measure, ev.result === "clean", ts);
        completeMarks(); practiceR.setCursor(steps[session.state.index].i);
        syncKeyboard(true); if (settings.guide === false) kb.focus([m]); trackPhrase(); trackMeasureNote(steps[session.state.index] ? steps[session.state.index].measure : steps[ev.step].measure); rememberPractice(); break;
      case "miss": case "stopped": {
        takeWrong();
        const hand = split ? errorHand(target, m, ev.expected) : null;
        const expected = hand ? target[hand].filter((n) => ev.expected.includes(n)) : ev.expected;
        if (split) showHandFeedback(step, session.state.pressed, hand);
        else practiceR.markStep(gi, "dirty");
        const t = nearestMissing(m, expected);
        kb.flash(m, "bad");
        const guide = settings.guide !== false;
        if (guide && t != null) kb.setHint({ fromMidi: m, toMidi: t });
        if (!guide) kb.focus([m]);
        const mv = t == null ? null : describeMove(m, t);
        const msg = withHand(errMsg(m, expected), hand), meas = step.measure;
        missView = { played: midiName(m), next: names(expected), sub: guide && mv ? mv.text : "", msg, measure: meas };
        if (!split || hand) practiceR.markError(gi, { kind: "wrong", played: m, expected, text: msg, hand });
        logError({ measure: meas, kind: "wrong", text: msg });
        if (t != null) recordMistake(meas, t, m);
        announceError(msg, meas);
        if (hand) handMiss[hand]++;
        else if (!split) handMiss[target.rh.length ? "rh" : "lh"]++;
        if (isLoop() && stopOnMiss() && ev.type === "miss" && ev.streak > MAX_STREAK) { session.resetStreak(); showStuck(); }
        break;
      }
      case "finished":
        kb.setHint(null); kb.flash(m, "ok"); missView = null; takeStep(steps[ev.step].i, steps[ev.step].measure, ev.result === "clean", ts); completeMarks(); syncKeyboard(false);
        if (isLoop()) completeLap(); else { setNext("", "¡Terminaste!", "", ""); }
        break;
    }
    if (ev.type !== "finished" || !isLoop()) refreshNext();
    updatePracticeUi();
    if (ev.type === "finished" && !isLoop()) { clearTimeout(finishTimer); finishTimer = setTimeout(showResult, 700); }
    if (ev.type === "stopped") { clearTimeout(finishTimer); finishTimer = setTimeout(showResult, 1100); }
  }
  function completeLap() {
    const st = session.state, res = session.stepResults, err = session.stepErrors;
    const clean = st.dirtySteps === 0 && st.wrongNotes === 0;
    { const trav = st.cleanSteps + st.dirtySteps; takeEnd({ accuracy: trav ? Math.round((st.cleanSteps / trav) * 100) : 0, status: "finished", clean: st.cleanSteps, dirty: st.dirtySteps, wrong: st.wrongNotes }).catch((e) => console.warn("Toma:", e && e.message)); }
    laps.push({ clean, wrong: st.wrongNotes });
    const ladderChange = ladder ? nextLadderStage(clean) : null;
    if (!ladder) applySmartMetro(clean);
    agg.clean += st.cleanSteps; agg.dirty += st.dirtySteps; agg.wrong += st.wrongNotes;
    res.forEach((x, k) => { trace.clean[k] = (trace.clean[k] || 0) + (x === "clean" ? 1 : 0); trace.dirty[k] = (trace.dirty[k] || 0) + (x === "dirty" ? 1 : 0); trace.errors[k] = (trace.errors[k] || 0) + err[k]; });
    renderLapLine(); hideStuck();
    nextOverride = { label: `Vuelta ${laps.length}`, name: clean ? "Salió limpia" : "Con errores", sub: "Seguimos con la vuelta " + (laps.length + 1), cls: clean ? "" : "bad" };
    refreshNext(); updatePracticeUi(); rememberPractice();
    clearTimeout(lapTimer);
    lapTimer = setTimeout(() => {
      nextOverride = null;
      if (screen !== "practice" || !isLoop()) return;
      if (ladderChange) { hands = ladderChange.hands; syncHandsUi(); setMetroBpm(ladderChange.bpm, true); toast(ladderChange.toast, 3600); resetSession(); }
      else { newSession(false); beginCountIn(); }
    }, 900);
  }

  /* ---------- resultado ---------- */
  function celebratePerfectTake(rec) {
    if (!isGoatTake(rec, current)) return;
    const dialog = $("goat-reward");
    $("goat-song").textContent = `«${current.title}»`;
    drawGoat($("goat-art").getContext("2d"));
    dialog.showModal();
  }
  function collectRun() {
    const st = session.state, res = session.stepResults, err = session.stepErrors;
    const results = steps.map((_, k) => ((trace.dirty[k] || 0) + (res[k] === "dirty" ? 1 : 0) > 0 ? "dirty" : (trace.clean[k] || 0) + (res[k] === "clean" ? 1 : 0) > 0 ? "clean" : null));
    const errors = steps.map((_, k) => (trace.errors[k] || 0) + err[k]);
    const clean = agg.clean + st.cleanSteps, dirty = agg.dirty + st.dirtySteps, wrong = agg.wrong + st.wrongNotes;
    const traversed = clean + dirty;
    const fin = isLoop() ? laps.length > 0 : st.status === "finished";
    const done = fin ? steps.length : st.index;
    return { st, results, errors, clean, dirty, wrong, traversed, accuracy: traversed ? Math.round((clean / traversed) * 100) : 0, fin, done, status: fin ? "finished" : st.status };
  }
  async function showResult() {
    if (isPulso()) { await showPulseResult(); return; }
    if (!session || screen !== "practice") return;
    $("result-retry").hidden = false; $("sight-result").hidden = true;
    const run = collectRun();
    const n = N(), range = passage && !isWholeRange(passage, n) ? { from: passage.from, to: passage.to } : null;
    const cov = coverage(steps, run.done);
    const mist = summarizeMistakes(mistakes, { limit: 1 });
    const rec = { scoreId: current && current.id, accuracy: run.accuracy, status: run.status, total: steps.length, index: run.done, clean: run.clean, dirty: run.dirty, wrong: run.wrong, hands, range, loop: isLoop(), bpm: metroBpm, laps: laps.length, measuresDone: cov.measuresDone, measuresTotal: cov.measuresTotal, mode: "espera", weak: hardestMeasures(run.results, steps, run.errors).slice(0, 3).map((h) => ({ measure: h.measure, errors: h.errors })), mistakes: mist.map((i) => i.text), ...holdRec() };
    const { prev, saved } = await saveAttempt(rec);
    if (screen !== "practice") return;
    lastRun = { passage: passage ? { ...passage } : null, hands, bpm: metroBpm, mode: "espera" };
    renderMistakes(mist);
    show("result"); setResultMode("espera");
    lastResult = { rec: saved, attempts: [...prev, saved], n, title: current && current.title };
    const fin = run.status === "finished", stp = run.st.status === "stopped" && !isLoop();
    const acc = run.accuracy, cls = acc >= 90 ? "good" : acc >= 60 ? "mid" : "low";
    $("result-head").textContent = isLoop() ? (laps.length ? `${laps.length} ${laps.length === 1 ? "vuelta" : "vueltas"} del bucle` : "Bucle sin completar")
      : fin ? (acc === 100 ? "¡Perfecto!" : "¡Terminaste la partitura!") : stp ? "Se detuvo por errores seguidos" : "Sesión terminada antes de completar";
    $("result-sub").textContent = isLoop() ? (laps.length ? `${laps.filter((l) => l.clean).length} de ${laps.length} salieron limpias.` : "Terminaste antes de completar una vuelta.")
      : stp ? `Pasaron ${MAX_STREAK + 1} errores seguidos. Probá más despacio o con una sola mano.`
      : fin ? (acc >= 90 ? "Llegaste al final casi sin errores." : "Llegaste al final. Con otra pasada va a salir más limpio.") : "Podés retomarla cuando quieras.";
    $("res-acc").textContent = run.traversed ? acc + "%" : "—"; $("res-acc").className = run.traversed ? cls : "";
    $("res-acc-sub").textContent = `${run.clean} ${run.clean === 1 ? "paso limpio" : "pasos limpios"} de ${run.traversed} ${run.traversed === 1 ? "recorrido" : "recorridos"}`;
    $("res-cov").innerHTML = `${cov.measuresDone} de ${cov.measuresTotal}<small> ${cov.measuresTotal === 1 ? "compás" : "compases"}</small>`;
    $("res-prog-sub").textContent = isLoop() && laps.length ? `${run.traversed} pasos tocados en ${laps.length} ${laps.length === 1 ? "vuelta" : "vueltas"}` : `${run.done} de ${steps.length} pasos`;
    const bar = animBar;
    bar("res-acc-bar", run.traversed ? acc : 0); bar("res-cov-bar", cov.measuresTotal ? (cov.measuresDone / cov.measuresTotal) * 100 : 0);
    $("res-cov-bar").parentNode.setAttribute("aria-hidden", "true");
    const sc = $("result-scope");
    sc.hidden = !range;
    if (range) sc.textContent = `${isLoop() ? "Bucle" : "Desde el compás " + (range.from + 1)}: compases ${rangeText(range)} de ${n} · ${handsText().toLowerCase()}`;
    $("res-clean").textContent = run.clean; $("res-dirty").textContent = run.dirty; $("res-wrong").textContent = run.wrong;
    $("res-laps").textContent = laps.length;
    renderCompare(rec, prev, fin, acc, range, n); renderHoldLine(rec); renderTakeLine(); renderFingeringAsk();
    const act = nextAction({ stepResults: run.results, steps, stepErrors: run.errors, done: run.done, status: run.status, hands, bpm: metroBpm, measures: n, range, loop: isLoop() });
    const box = $("result-action"), btn = $("result-action-btn");
    box.hidden = act.type === "none";
    $("result-retry").classList.toggle("primary", act.type === "none");
    $("result-retry-t").textContent = isLoop() ? "Repetir el bucle" : "Reintentar";
    if (act.type !== "none") {
      $("result-action-t").textContent = act.title; btn.textContent = act.cta; btn.dataset.type = act.type;
      btn.onclick = () => runAction(act);
    }
    resultMeasure = null; $("strip-offer").hidden = true;
    renderErrList(); renderMistakes(mist);
    renderStrip(measureSummary(run.results, steps, n), run.errors);
    $((act.type === "none" ? "result-retry" : "result-action-btn")).focus();
    celebratePerfectTake(rec);
  }
  function renderErrList() {
    const box = $("res-errors"); box.hidden = !errLog.length; box.open = false;
    $("res-errors-t").textContent = `Errores de esta toma (${errLog.length})`;
    $("res-errors-list").innerHTML = errLog.map((e) => `<li><span class="sym" aria-hidden="true">${e.kind === "omit" ? "○" : e.kind === "dur" ? "⊢" : "✕"}</span><b>Compás ${e.measure + 1}</b><span>${esc(e.text)}</span></li>`).join("");
  }
  function renderMistakes(items) {
    const box = $("res-mistakes");
    box.hidden = !items.length;
    mistakeRanges = items.length ? groupRanges(measuresToPractice(items)) : [];
    $("res-mistakes-list").innerHTML = items.map((i) => `<li><span>${esc(i.text)}</span>${i.hint ? `<span class="rm-hint">${esc(i.hint)}</span>` : ""}</li>`).join("");
    const more = mistakeRanges.slice(1).map((r, k) => `<button type="button" class="btn" data-k="${k + 1}">${r.from === r.to ? `Compás ${r.from + 1}` : `Compases ${rangeText(r)}`}</button>`).join("");
    $("res-mistakes-more").innerHTML = more;
    $("res-mistakes-more").hidden = !more;
  }
  function practiceMistakeRange(r) { if (r) returnToPractice({ passage: { from: r.from, to: r.to, loop: true } }); }
  $("res-mistakes-go").addEventListener("click", () => practiceMistakeRange(mistakeRanges[0]));
  $("res-mistakes-more").addEventListener("click", (e) => { const b = e.target.closest("button[data-k]"); if (b) practiceMistakeRange(mistakeRanges[Number(b.dataset.k)]); });
  function setResultMode(mode) {
    const p = mode === "pulso";
    $("res-acc-l").textContent = p ? "Notas correctas" : "Precisión";
    $("res-cov-l").textContent = p ? "A tiempo" : "Avance";
    $("st-l1").textContent = p ? "A tiempo" : "Pasos limpios";
    $("st-l2").textContent = p ? "Adelantados" : "Pasos con error";
    $("st-l3").textContent = p ? "Atrasados" : "Notas erradas";
    $("st-l4").textContent = p ? "Omitidos" : "Vueltas";
    $("legend-espera").hidden = p; $("legend-pulso").hidden = !p;
    $("result-trend").hidden = true;
    $("res-laps-box").hidden = !p && !isLoop();
    $("screen-result").style.setProperty("--cols", (p || isLoop()) ? 4 : 3);
    discardTake();
    $("share-summary-t").textContent = "Compartir resumen";
    $("rec-start").hidden = !recorderSupported();
    $("rec-hint").hidden = !recorderSupported();
  }
  function renderCompare(rec, prev, fin, acc, range, n) {
    const eq = equivalentAttempts(prev, rec, n);
    const bestPrev = bestEquivalent(prev, rec, n);
    const record = fin && bestPrev !== null && acc > bestPrev;
    const first = fin && eq.length === 0 && acc > 0;
    $("result-badge").hidden = !(record || first);
    $("result-badge-t").textContent = record ? "¡Nuevo récord!" : "Primer resultado guardado";
    const cmp = $("result-compare");
    const kind = [range ? `compases ${rangeText(range)}` : "pieza entera", handsText().toLowerCase(), isLoop() ? "en bucle" : "", isPulso() ? "a pulso" : ""].filter(Boolean).join(" · ");
    cmp.hidden = !rec.scoreId || (!eq.length && !prev.length);
    if (!cmp.hidden) cmp.textContent = bestPrev !== null ? (record ? `Superaste tu mejor intento anterior de este tipo (${bestPrev}%).` : acc === bestPrev && fin ? `Igualaste tu mejor intento de este tipo (${bestPrev}%).` : `Tu mejor intento completo de este tipo es ${bestPrev}%.`)
      : eq.length ? "Todavía no completaste un intento de este tipo para compararlo." : `Es tu primer intento de este tipo (${kind}): no se compara con los anteriores.`;
  }
  async function saveAttempt(rec) {
    let prev = [], saved = rec;
    if (rec.scoreId && !attemptSaved && !sightActive) {
      attemptSaved = true;
      try { prev = await store.attempts(rec.scoreId); saved = await store.addAttempt(rec); } catch (e) { console.warn("Historial:", e.message); }
      lastTakeInfo = null;
      if (!isLoop()) { try { lastTakeInfo = await takeEnd(rec); } catch (e) { console.warn("Toma:", e.message); } }
    }
    return { prev, saved };
  }
  const animBar = (id, v) => { const e = $(id); e.style.transition = "none"; e.style.width = "0"; void e.offsetWidth; e.style.transition = ""; requestAnimationFrame(() => requestAnimationFrame(() => { e.style.width = v + "%"; })); };
  async function showPulseResult() {
    if (!pulse || screen !== "practice") return;
    $("result-retry").hidden = false; $("sight-result").hidden = true;
    stopPulse(); metro.stop(); syncMetroUi();
    if (pulseRun && pulseRun.take0 != null) pulse.tick(pulseElapsed(performance.now(), pulseRun.take0, latencyMs()));
    const res = pulse.result(), sum = res.summary, n = N(), loop = isLoop();
    const fin = loop ? res.laps > 0 : sum.total >= steps.length && steps.length > 0;
    const range = passage && !isWholeRange(passage, n) ? { from: passage.from, to: passage.to } : null;
    const cov = coverage(steps, loop ? (res.laps > 0 ? steps.length : sum.total) : sum.total);
    const mist = summarizeMistakes(mistakes, { limit: 1 });
    const rec = {
      scoreId: current && current.id, accuracy: sum.pctCorrect, status: fin ? "finished" : "playing", total: steps.length, index: Math.min(steps.length, sum.total),
      clean: sum.ontime, dirty: sum.total - sum.ontime, wrong: sum.wrongNotes, hands, range, loop, bpm: metroBpm, laps: res.laps, measuresDone: cov.measuresDone, measuresTotal: cov.measuresTotal,
      mode: "pulso", onTimePct: sum.pctOnTime, trendMs: sum.trendMs, hits: sum.hit, omitted: sum.missed, winMs: sum.win, weak: sum.weak.map((w) => ({ measure: w.measure, errors: w.bad })), mistakes: mist.map((i) => i.text), ...holdRec(),
    };
    const { prev, saved } = await saveAttempt(rec);
    if (screen !== "practice") return;
    lastRun = { passage: passage ? { ...passage } : null, hands, bpm: metroBpm, mode: "pulso" };
    show("result"); setResultMode("pulso");
    lastResult = { rec: saved, attempts: [...prev, saved], n, title: current && current.title };
    const acc = sum.pctCorrect, cls = acc >= 90 ? "good" : acc >= 60 ? "mid" : "low";
    $("result-head").textContent = loop ? (res.laps ? `${res.laps} ${res.laps === 1 ? "vuelta" : "vueltas"} a pulso` : "Bucle sin completar") : fin ? (sum.pctCorrect === 100 && sum.pctOnTime === 100 ? "¡Pulso perfecto!" : "¡Terminaste a pulso!") : "Toma terminada antes del final";
    $("result-sub").textContent = sum.total === 0 ? "Todavía no se cerró ningún paso."
      : sum.pctCorrect === 100 && sum.pctOnTime === 100 ? "Tocaste todo a tiempo con el metrónomo."
      : sum.pctOnTime != null && sum.pctOnTime < 60 ? "Las notas están: ahora hay que ajustar el pulso." : "Seguí el metrónomo y se va afinando.";
    $("res-acc").textContent = sum.total ? acc + "%" : "—"; $("res-acc").className = sum.total ? cls : "";
    $("res-acc-sub").textContent = `${sum.hit} de ${sum.total} ${sum.total === 1 ? "paso" : "pasos"}${sum.missed ? ` · ${sum.missed} ${sum.missed === 1 ? "omitido" : "omitidos"}` : ""}${sum.wrongNotes ? ` · ${sum.wrongNotes} ${sum.wrongNotes === 1 ? "nota de más" : "notas de más"}` : ""}`;
    $("res-cov").textContent = sum.pctOnTime == null ? "—" : sum.pctOnTime + "%"; $("res-cov").className = sum.pctOnTime == null ? "" : sum.pctOnTime >= 85 ? "good" : sum.pctOnTime >= 55 ? "mid" : "low";
    $("res-prog-sub").textContent = `de los pasos correctos · margen ±${sum.win} ms`;
    animBar("res-acc-bar", sum.total ? acc : 0); animBar("res-cov-bar", sum.pctOnTime || 0);
    const tt = trendText(sum);
    $("result-trend").hidden = !tt; $("result-trend").textContent = tt || "";
    const sc = $("result-scope");
    sc.hidden = !range;
    if (range) sc.textContent = `${loop ? "Bucle" : "Desde el compás " + (range.from + 1)}: compases ${rangeText(range)} de ${n} · ${handsText().toLowerCase()}`;
    $("res-clean").textContent = sum.ontime; $("res-dirty").textContent = sum.early; $("res-wrong").textContent = sum.late; $("res-laps").textContent = sum.missed + sum.wrong;
    $("st-l4").textContent = sum.wrong ? "Omitidos o errados" : "Omitidos";
    renderCompare(rec, prev, fin, acc, range, n); renderHoldLine(rec); renderTakeLine(); renderFingeringAsk();
    const act = timingAction(sum, { bpm: metroBpm, measures: n });
    const box = $("result-action"), btn = $("result-action-btn");
    box.hidden = sum.total === 0;
    $("result-retry").classList.toggle("primary", sum.total === 0);
    $("result-retry-t").textContent = loop ? "Repetir el bucle" : "Reintentar";
    if (sum.total) { $("result-action-t").textContent = act.title; btn.textContent = act.cta; btn.dataset.type = act.type; btn.onclick = () => runAction(act); }
    resultMeasure = null; $("strip-offer").hidden = true;
    renderErrList(); renderMistakes(mist);
    renderStrip(measureStates(res.scored, steps, n));
    $((sum.total === 0 ? "result-retry" : "result-action-btn")).focus();
    celebratePerfectTake(rec);
    if (sightActive) renderSightResult(sum);
  }

  /* compartir resumen */
  $("share-summary").addEventListener("click", async () => {
    if (!lastResult) return;
    const { rec, attempts, n, title } = lastResult;
    const text = buildSummary({ title, n, att: rec, attempts, task: activeTask });
    let file = null;
    if (takeBlob) file = new File([takeBlob.blob], `toma-${taskFileName(title).replace(/^Tarea-|\.pianocheck$/g, "")}.${extFor(takeBlob.mime)}`, { type: takeBlob.mime.split(";")[0] || "audio/webm" });
    await shareText(text, file);
  });

  /* toma de audio voluntaria */
  function showRec(state) {
    $("rec-live").hidden = state !== "live"; $("rec-done").hidden = state !== "done";
    $("rec-start").disabled = state === "live";
    $("share-summary-t").textContent = state === "done" ? "Compartir resumen y toma" : "Compartir resumen";
  }
  function discardTake() {
    if (recorder) { recorder.cancel(); recorder = null; }
    if (takeUrl) { URL.revokeObjectURL(takeUrl); takeUrl = ""; }
    takeBlob = null;
    const a = $("rec-audio"); if (a) { a.pause(); a.removeAttribute("src"); a.load && a.load(); }
    showRec("idle");
  }
  function takeFinished(out) {
    recorder = null;
    if (!out || !out.blob.size) { showRec("idle"); toast("No se grabó nada.", 3000); return; }
    takeBlob = out; takeUrl = URL.createObjectURL(out.blob);
    $("rec-audio").src = takeUrl;
    showRec("done"); toast(`Toma de ${clockFmt(out.ms)} lista para escuchar.`, 3200);
  }
  $("rec-start").addEventListener("click", async () => {
    if (recorder) return;
    if (!(await confirmDialog({ title: "¿Grabar una toma?", text: "Se usa el micrófono hasta 1 minuto. La grabación queda sólo en este dispositivo: se comparte o se descarga únicamente si vos lo decidís.", yes: "Grabar", no: "Ahora no", danger: false }))) return;
    discardTake();
    recorder = createRecorder({ maxMs: MAX_RECORD_MS, onTick: (ms) => { $("rec-time").textContent = `${clockFmt(ms)} / ${clockFmt(MAX_RECORD_MS)}`; }, onAutoStop: takeFinished });
    try { await recorder.start(); }
    catch (e) { recorder = null; showRec("idle"); toast(e && e.name === "NotAllowedError" ? "No hay permiso para usar el micrófono." : "No se pudo usar el micrófono: " + (e && e.message || e), 4600); return; }
    $("rec-time").textContent = `0:00 / ${clockFmt(MAX_RECORD_MS)}`; showRec("live"); $("rec-stop").focus();
  });
  $("rec-stop").addEventListener("click", async () => { if (recorder) takeFinished(await recorder.stop()); });
  $("rec-discard").addEventListener("click", () => { discardTake(); toast("Toma descartada.", 2200); });
  $("rec-save").addEventListener("click", () => { if (takeBlob) downloadFile(new File([takeBlob.blob], `toma.${extFor(takeBlob.mime)}`, { type: takeBlob.mime }), `toma.${extFor(takeBlob.mime)}`); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && recorder && recorder.recording) recorder.stop().then(takeFinished); });

  function renderStrip(sum, errors) {
    const el = $("measure-strip");
    el.innerHTML = sum.map((s, m) => {
      const lbl = s === "clean" ? (isPulso() ? "a tiempo" : "limpio") : s === "dirty" ? (isPulso() ? "errado u omitido" : "con error") : s === "off" ? "fuera de tiempo" : s === "none" ? "no tocado" : "sin notas";
      const glyph = s === "clean" ? "✓" : s === "dirty" ? "✕" : s === "off" ? "≈" : s === "none" ? "·" : "–";
      return `<button class="ms ${s}" data-m="${m}" ${s === "empty" ? "disabled" : ""} aria-label="Compás ${m + 1}: ${lbl}${s === "empty" ? "" : ". Tocá para practicarlo"}"><span>${m + 1}</span><i aria-hidden="true">${glyph}</i></button>`;
    }).join("");
    el.setAttribute("aria-label", `Resumen por compás: ${sum.filter((s) => s === "clean").length} limpios, ${sum.filter((s) => s === "dirty").length} con error, ${sum.filter((s) => s === "none").length} sin tocar${sum.some((s) => s === "off") ? `, ${sum.filter((s) => s === "off").length} fuera de tiempo` : ""}`);
  }
  $("measure-strip").addEventListener("click", (e) => {
    const b = e.target.closest(".ms"); if (!b || b.disabled) return;
    const m = +b.dataset.m; resultMeasure = m;
    const st = b.classList.contains("dirty") ? "tuvo errores" : b.classList.contains("clean") ? (isPulso() ? "salió a tiempo" : "salió limpio") : b.classList.contains("off") ? "salió fuera de tiempo" : "no lo tocaste completo";
    $("strip-offer-t").textContent = `Compás ${m + 1}: ${st}.`;
    $("strip-offer-go").textContent = `Practicar compás ${m + 1}`;
    $("strip-offer").hidden = false;
  });
  $("strip-offer-go").addEventListener("click", () => { if (resultMeasure != null) returnToPractice({ passage: { from: resultMeasure, to: resultMeasure, loop: true } }); });
  function returnToPractice(o = {}) {
    if (!current) return;
    const base = lastRun || { passage: null, hands, bpm: metroBpm, mode: practiceMode };
    practiceMode = normMode(base.mode || practiceMode);
    passage = "passage" in o ? (o.passage ? normalizePassage(o.passage) : null) : base.passage;
    hands = o.hands || base.hands || hands;
    if (o.bpm) setMetroBpm(o.bpm, true);
    show("practice", false); history.replaceState({ s: "practice" }, "");
    syncHandsUi(); resetSession(); rememberPractice(); requestWakeSafe();
  }
  const normalizePassage = (p) => { const r = normRange(p, N()); return r ? { ...r, loop: !!p.loop } : null; };
  function runAction(act) {
    if (act.type === "fix") returnToPractice({ passage: { ...act.range, loop: true } });
    else if (act.type === "continue" && act.loop) returnToPractice();
    else if (act.type === "continue") returnToPractice({ passage: { from: act.measure, to: N() - 1, loop: false } });
    else if (act.type === "both-hands") returnToPractice({ hands: "both" });
    else if (act.type === "faster" || act.type === "slower") returnToPractice({ bpm: act.bpm });
  }
  $("result-retry").addEventListener("click", () => returnToPractice());
  $("result-lib").addEventListener("click", () => { show("mylib"); });

  /* ---- tomas: se arman durante la práctica y se guardan al llegar al Resultado ---- */
  function takeBegin() {
    if (pRec) stopPracticeAudio(true);
    pAudioReady = null;
    if (!current) { takeRec = null; return; }
    const n = N();
    takeRec = { scoreId: current.id, mode: practiceMode, hands, range: passage && !isWholeRange(passage, n) ? { from: passage.from, to: passage.to } : null, loop: isLoop(), bpm: metroBpm, t0: performance.now(), at: Date.now(), events: [], open: new Map(), steps: [], wrong: 0, src: new Set(), full: false };
    $("practice-rec").hidden = !(recorderSupported() && (getSettings().saveTakes !== false));
  }
  const takeT = (ts) => timeNow(ts) - takeRec.t0;
  function takeNote(m, ts, src, velocity = 80) {
    if (!takeRec) return;
    const t = takeT(ts);
    if (t < 0 || t > MAX_TAKE_MS || takeRec.events.length >= MAX_TAKE_EVENTS) { takeRec.full = true; return; }
    const e = [Math.round(t), m, velocity, null];
    takeRec.events.push(e); takeRec.open.set(m, e); takeRec.src.add(src || "teclado");
  }
  function takeOff(m, ts) {
    if (!takeRec) return;
    const e = takeRec.open.get(m);
    if (e) { e[3] = Math.max(0, Math.round(takeT(ts) - e[0])); takeRec.open.delete(m); }
  }
  function takeWrong() { if (takeRec) takeRec.wrong++; }
  function takeStep(stepI, measure, clean, ts) {
    if (!takeRec) return;
    takeRec.steps.push({ i: stepI, measure, tOn: Math.max(0, Math.round(takeT(ts))), clean: !!clean, wrong: takeRec.wrong });
    takeRec.wrong = 0;
  }
  async function takeEnd(rec) {
    const r = takeRec; takeRec = null;
    if (pRec) await stopPracticeAudio(false);
    const audio = pAudioReady; pAudioReady = null;
    if (!r) return null;
    const src = r.src.has("mic") ? "mic" : r.src.has("midi") ? "midi" : "teclado";
    const take = buildTake({
      scoreId: r.scoreId, at: r.at, mode: r.mode, hands: r.hands, range: r.range, loop: r.loop, bpm: r.bpm,
      durationSec: (performance.now() - r.t0) / 1000, events: r.events, steps: r.steps, source: src,
      summary: { accuracy: rec.accuracy, status: rec.status, clean: rec.clean, dirty: rec.dirty, wrong: rec.wrong },
    });
    if (!take) return null;
    const st = await lazy("store");
    const saveOn = !sightActive && getSettings().saveTakes !== false;
    if (saveOn) {
      await st.saveTake(take);
      if (audio && audio.blob && audio.blob.size) { try { await st.putTakeAudio(take.id, audio.blob, audio.mime); take.hasAudio = true; } catch (e) { console.warn("Audio:", e.message); } }
      st.pruneTakesNow().catch(() => {});
    }
    const stps = buildSteps(current, take.hands);
    const metrics = takeMetrics(take, stps);
    if (!sightActive) st.recordTakeForReview(take.scoreId, metrics.perMeasure).catch((e) => console.warn("Cola de repaso:", e.message));
    return { take, saved: saveOn, metrics, dynamics: dynamicsMetrics(take, stps) };
  }
  function renderTakeLine() {
    const el = $("take-line"), info = lastTakeInfo;
    $("result-progress").hidden = !current || screen !== "result";
    if (!info || !current || info.take.scoreId !== current.id) { el.hidden = true; el.textContent = ""; return; }
    const { take, saved, metrics: m, dynamics: dyn } = info;
    el.hidden = false;
    if (!saved) { el.textContent = "Toma no guardada: «Guardar mis tomas» está apagado en Ajustes."; return; }
    const sec = Math.round(take.durationSec), mins = Math.floor(sec / 60);
    const dur = mins ? `${mins} min ${sec % 60} s` : `${sec} s`;
    const tempo = m.tempoBpm ? `♩ ${m.tempoBpm} efectivo` : "tempo sin estimar";
    const pulseT = m.evenness != null ? `pulso ${m.evenness}/100` : "pulso sin estimar";
    const extra = [dyn && dyn.velocity ? `velocity ${dyn.velocity.avg} (±${dyn.velocity.spread})` : "", dyn && dyn.legato ? `legato ${dyn.legato.pct} %` : ""].filter(Boolean);
    el.textContent = `Toma guardada · ${dur} · ${tempo} · ${pulseT}${extra.length ? " · " + extra.join(" · ") : ""}`;
  }
  function renderFingeringAsk() {
    const box = $("fing-ask"), info = lastTakeInfo;
    box.hidden = !(info && info.saved && current && info.take.scoreId === current.id && info.take.fingeringUsed == null
      && fingeringMatters(current, info.take.hands, info.take.range));
  }
  async function answerFingeringAsk(used) {
    const info = lastTakeInfo;
    if (!info) return;
    $("fing-ask").hidden = true;
    const take = { ...info.take, fingeringUsed: used };
    try { const st = await lazy("store"); await st.saveTake(take); info.take = take; }
    catch (e) { console.warn("Digitación:", e.message); }
    toast("Gracias, queda anotado para esta toma.", 2800);
  }
  $("fing-ask-yes").addEventListener("click", () => answerFingeringAsk(true));
  $("fing-ask-no").addEventListener("click", () => answerFingeringAsk(false));

  /* ---- grabar audio de la toma en curso ---- */
  function setPracticeRecUi() {
    const b = $("practice-rec");
    b.classList.toggle("on", !!pRec);
    b.setAttribute("aria-pressed", String(!!pRec));
    $("practice-rec-t").textContent = pRec ? `Grabando ${pRec.label}` : "Grabar audio";
    b.setAttribute("aria-label", pRec ? `Dejar de grabar audio (${pRec.label})` : "Grabar audio de esta toma");
  }
  async function startPracticeAudio() {
    if (pRec || !takeRec) return;
    if (!(await confirmDialog({ title: "¿Grabar audio de esta toma?", text: "Se usa el micrófono hasta 5 minutos. El audio queda sólo en este dispositivo y se adjunta a la toma cuando termina el intento (pesa unos 200 KB por minuto).", yes: "Grabar", no: "Ahora no", danger: false }))) return;
    const rec = createRecorder({ maxMs: MAX_AUDIO_MS, onTick: (ms) => { if (pRec) { pRec.label = clockFmt(ms); setPracticeRecUi(); } }, onAutoStop: (out) => { if (pRec) pRec.done = out; toast("Se llegó al máximo de 5 minutos: el audio queda con la toma.", 3600); } });
    try { await rec.start(); }
    catch (e) { toast(e && e.name === "NotAllowedError" ? "No hay permiso para usar el micrófono." : "No se pudo usar el micrófono: " + (e && e.message || e), 4600); return; }
    pRec = { rec, label: "0:00", done: null };
    setPracticeRecUi();
  }
  async function stopPracticeAudio(discard) {
    const cur = pRec; pRec = null;
    setPracticeRecUi();
    if (!cur) return null;
    if (discard) { await cur.rec.cancel(); return null; }
    const out = cur.done || (await cur.rec.stop());
    if (out && out.blob && out.blob.size) {
      pAudioReady = out;
      toast(`Audio listo: ${(out.blob.size / 1024 / 1024).toFixed(2).replace(".", ",")} MB, se adjunta a la toma al terminar el intento.`, 3600);
    }
    return out;
  }
  $("practice-rec").addEventListener("click", () => { if (pRec) stopPracticeAudio(false).then(() => toast("Audio de la toma en curso listo.", 2400)); else startPracticeAudio(); });

  return {
    setScreen: (s) => { screen = s; },
    getHands: () => hands,
    getCurrent: () => current,
    getSession: () => session,
    getSteps: () => steps,
    getAllSteps: () => allSteps,
    isPulso, isPro, setMode,
    listenEnter, listenLeave, listenFrame, listenSound, listenPlaying,
    startPractice, leavePractice, applyPhrases, makeStructure, refreshSightCard,
    handleNoteOff, holdPedal, onHoldResult, updateMicNote, syncKeyboard, resetHolds, discardTake,
    clearLastTake() { lastTakeInfo = null; },
    applyFingeringSuggestion(score) { current = score; onScoreChange(score); practiceR.setFingerScore(score); syncKeyboard(false); },
    handleNoteOn,
    initLoopSheet, syncModeUi, syncHandsUi, syncListenSheet,
    onCloseLoopSheet() { stopListening(); practiceR.setRange(passage && passage.loop ? passage : null); },
    doRestart, openListen, stopListening, practiceAnnoMode,
    midiSingle(m) {
      if (screen !== "practice" || !current || annoP.isActive()) return;
      if (m === 21) {
        if (lcP.isOpen) lcP.pause();
        else if (!paused && (isPulso() ? pulse && !pulse.finished : session?.state.status === "playing")) setPaused(true);
      } else if (lcP.isOpen) { if (!lcP.playing) lcP.play(); }
      else if (paused) setPaused(false);
      else openListen();
    },
    // gancho de verificación (?debug en app.js)
    debug: {
      pulseRun: () => pulseRun, pulseNote, holds: () => holds, holdMode: () => holdMode(), setHoldMode: (m) => deps.setHoldMode && deps.setHoldMode(m),
      setBpm: (n) => setMetroBpm(n), startPractice, steps: () => steps, session: () => session, practiceMode: () => practiceMode,
      metroBpm: () => metroBpm, takeRec: () => takeRec, lastTakeInfo: () => lastTakeInfo, durSteps: () => durSteps, holdWait: () => holdWait,
      curStep, holdAll: () => holdAll, lcP, practiceR, annoP,
      ptTracker: () => ptTracker,
      startPracticeAudio, stopPracticeAudio, pRecOn: () => !!pRec,
    },
  };
}
