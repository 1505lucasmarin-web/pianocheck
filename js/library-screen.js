// Pantalla de biblioteca (inicio + "Mi biblioteca"): tarjetas de partitura, bienvenida sin partituras, continuar
// práctica, borrador pendiente y la lista completa con búsqueda/filtro/orden. El DOM vive acá; lo que no es de
// esta pantalla (práctica, revisión, progreso, tareas, arreglo, teoría, lectura a primera vista, tiempo
// practicado) llega como dependencia desde app.js, igual que progress-screen.js y teoria.js.
import { demoScore } from "./demo.js";
import { PIECES } from "./pieces.js";
import { latestPractice, rangeText } from "./passage.js";
import { dueMeasures } from "./spaced.js";
import { groupRanges } from "./mistakes.js";
import { dayKey, formatDuration } from "./practice-time.js";
import { originKind, ORIGIN_NAMES, FILTERS, queryLibrary, filterCounts, draftsOf, isDraft, shouldRemindBackup, BACKUP_EVERY_DAYS } from "./mylib.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ic = (name, cls = "") => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const clone = (o) => JSON.parse(JSON.stringify(o));
const LEVEL_ES = { principiante: "Principiante", intermedio: "Intermedio", pro: "Pro" };

/**
 * Crea la pantalla. `deps`:
 *  store (list/get/save/del/summaries/attempts/reviews/saveSettings) · getSettings() · getScreen()
 *  resolveScore(id) · toast(msg,ms) · confirmDialog(o) · show(name,push) · goLibrary()
 *  startPractice(score,opts) · applyKeyboardSetting() · openPSheet(name) · enterAnnotate()
 *  getMidiConnected() · getMic() · openReview(score,isNew,warn,note) · openProgress(id) · openTaskSheet(score)
 *  openArrange(score,from) · openSheet(o) · playPiece(id,vid) · listenPiece(id,vid) · saveTasks()
 *  renderPracticeCard(log,n) · loadPracticeLog() · getPtByScore() · renderSearchCard() · refreshTheoryCard()
 *  refreshSightCard() · refreshPendingPdf() · taskCardHtml(score,task,attempts)
 */
export function createLibraryScreen(deps) {
  const { store } = deps;
  const getSettings = deps.getSettings;

  function fmtDate(ts) {
    if (!ts) return "";
    const d = new Date(ts), now = new Date();
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((day(now) - day(d)) / 86400000);
    if (diff === 0) return "Hoy"; if (diff === 1) return "Ayer";
    return d.toLocaleDateString("es-AR", { day: "numeric", month: "short" }).replace(".", "");
  }
  function cardHtml(s, demo, sum) {
    const n = (s.measures || []).length;
    const ver = s.derivedFrom ? `<span class="tag ver">Versión de «${esc(s.derivedFrom.title || "otra partitura")}»</span>` : "";
    const tags = s.measures ? [`${n} ${n === 1 ? "compás" : "compases"}`, `♩ ${s.bpm || 80}`, (s.timeSig || [4, 4]).join("/"), demo ? "" : fmtDate(s.updatedAt || s.createdAt)].filter(Boolean).map((t) => `<span class="tag">${esc(t)}</span>`).join("") + ver : ver;
    const lvl = LEVEL_ES[s.level] ? `<span class="tag level">${LEVEL_ES[s.level]}</span>` : "";   // sólo partituras viejas: las nuevas (modo auto) no llevan nivel
    const kind = demo ? null : originKind(s, { bundledIds: bundledIds() });
    const orig = kind ? `<span class="tag origin ${kind}">${ORIGIN_NAMES[kind]}</span>` : "";
    const draftTag = isDraft(s) ? `<span class="tag draft">Borrador</span>` : "";
    const art = s.artist ? `<div class="art">${esc(s.artist)}</div>` : "";
    const res = sum && sum.count
      ? `<div class="scores"><div class="sc best"><span>Mejor</span><b>${sum.best == null ? "—" : sum.best + "%"}</b></div><div class="sc"><span>Último</span><b>${sum.last}%</b></div></div><div class="mini" aria-hidden="true"><i style="width:${sum.best || 0}%"></i></div>`
      : `<div class="sc-none">Sin intentos todavía</div>`;
    const title = esc(s.title || "Sin título");
    const ptByScore = deps.getPtByScore();
    const ptTag = !demo && ptByScore[s.id] ? `<span class="tag time" aria-label="Tiempo practicado en esta partitura: ${esc(formatDuration(ptByScore[s.id]))}">${esc(formatDuration(ptByScore[s.id]))}</span>` : "";
    return `<li class="card${isDraft(s) ? " is-draft" : ""}" data-id="${esc(s.id)}"><div class="card-info"><div class="card-top"><div class="t">${title}</div>${draftTag}${lvl}</div>${art}<div class="tags">${orig}${tags}${ptTag}</div>${res}</div>
      <div class="row card-acts"><button class="btn primary grow" data-act="practice" aria-label="Practicar ${title}">${ic("hand", "sm")}Practicar</button>
      <button class="btn listen-btn" data-act="listen" aria-label="Escuchar ${title}">${ic("play", "sm")}Escuchar</button>
      ${demo ? "" : `<button class="btn btn-sec" data-act="progress" aria-label="Progreso de ${title}" title="Progreso de esta partitura">${ic("trophy", "sm")}<span class="card-lbl">Progreso</span></button>`}
      ${!demo && /^https?:\/\//i.test(s.sourceUrl || "") ? `<a class="btn btn-sec" href="${esc(s.sourceUrl)}" target="_blank" rel="noopener noreferrer" aria-label="Abrir el original de ${title} (se abre en otra pestaña)" title="Abrir el original">${ic("ext", "sm")}<span class="card-lbl">Abrir original</span></a>` : ""}
      ${demo ? `<button class="btn" data-act="adddemo">${ic("plus", "sm")}Agregar a mi biblioteca</button><button class="btn" data-act="demokb" aria-label="Probar la demo con el teclado de pantalla">${ic("midi", "sm")}Probar con el teclado de pantalla</button>` : `<button class="btn btn-sec" data-act="edit" aria-label="Editar ${title}" title="Editar">${ic("pencil", "sm")}<span class="card-lbl">Editar</span></button><button class="btn icon btn-sec" data-act="arrange" aria-label="Arreglo de ${title}: solo melodía o acompañamiento" title="Arreglo">${ic("sliders")}</button><button class="btn icon btn-sec" data-act="task" aria-label="Crear tarea con ${title}" title="Crear tarea">${ic("clip")}</button><button class="btn icon danger btn-sec" data-act="del" aria-label="Eliminar ${title}" title="Eliminar">${ic("trash")}</button>`}</div></li>`;
  }
  /** Tarjeta «Repaso de hoy»: compases con error o titubeo a los que ya les toca repasar (Leitner, ver spaced.js). */
  async function renderReviewCard(list) {
    const card = $("review-card");
    let reviews = [];
    try { reviews = await store.reviews(); } catch (e) { card.hidden = true; return; }
    const today = dayKey();
    const lines = [];
    for (const r of reviews) {
      const sc = list.find((x) => x.id === r.scoreId);
      if (!sc) continue;
      const due = dueMeasures(r.measures, today);
      for (const rg of groupRanges(due)) lines.push({ id: sc.id, title: sc.title || "Sin título", ...rg });
    }
    card.hidden = !lines.length;
    if (!lines.length) { $("review-list").innerHTML = ""; return; }
    $("review-list").innerHTML = lines.slice(0, 6).map((l) => {
      const where = l.from === l.to ? `Compás ${l.from + 1}` : `Compases ${rangeText(l)}`;
      return `<li><b>${esc(l.title)}</b><span>${esc(where)}</span><button class="btn sm primary" type="button" data-id="${esc(l.id)}" data-from="${l.from}" data-to="${l.to}">Practicar</button></li>`;
    }).join("");
  }
  $("review-list").addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-id]"); if (!b) return;
    try {
      const sc = await deps.resolveScore(b.dataset.id);
      deps.startPractice(sc, { passage: { from: +b.dataset.from, to: +b.dataset.to, loop: true } });
    } catch (err) { deps.toast("Error: " + err.message, 4000); }
  });
  let _bundled = null;
  const bundledIds = () => (_bundled ||= new Set([demoScore.id, ...PIECES.flatMap((p) => p.versions.map((v) => v.score.id))]));
  let continueInfo = null;
  let progressInfo = null;   // pieza practicada más recientemente (enlace «Ver mi progreso» de la tarjeta «Tu práctica»)
  const id2score = (id, list) => (id === demoScore.id ? demoScore : (list || []).find((x) => x.id === id));
  async function refreshLibrary() {
    deps.refreshPendingPdf().catch(() => {});
    const settings = getSettings();
    let list = [], sums = {};
    try { list = (await store.list()) || []; sums = await store.summaries(); } catch (e) { $("library-list").innerHTML = `<li class="empty">No se pudo leer la biblioteca: ${esc(e.message)}</li>`; return; }
    list = list.slice().sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
    deps.renderPracticeCard(await deps.loadPracticeLog(), list.length);   // antes de armar las tarjetas: usa getPtByScore()
    const isEmpty = list.length === 0;
    $("empty-state").hidden = !isEmpty;
    $("welcome-nav").hidden = !isEmpty;
    $("theory-card").hidden = isEmpty;
    const searchSlot = $(isEmpty ? "welcome-search-slot" : "library-search-slot");
    const searchForm = $("lib-search");
    if (searchForm.parentElement !== searchSlot) searchSlot.append(searchForm);
    $("library-section").hidden = list.length === 0;
    $("demo-section").hidden = list.length === 0;
    const libMain = document.querySelector("#screen-library .content");   // tablet: disposición en grilla sólo con partituras guardadas
    libMain.classList.toggle("has-lib", !isEmpty);
    $("library-list").classList.toggle("single", list.length === 1);
    $("mylib-n").textContent = String(list.length); $("mylib-n").hidden = !list.length; $("open-mylib").setAttribute("aria-label", `Mi biblioteca: ${list.length} ${list.length === 1 ? "partitura" : "partituras"}`);
    const HOME_MAX = 4;
    $("lib-all").hidden = list.length <= HOME_MAX; $("lib-all-t").textContent = `Ver todas (${list.length})`;
    const dr = draftsOf(list), dc = $("draft-card");
    dc.hidden = !dr.length;
    if (dr.length) { $("draft-title").textContent = dr[0].title || "Sin título"; $("draft-sub").textContent = `${(dr[0].measures || []).length} compases · sin confirmar${dr.length > 1 ? ` · ${dr.length} borradores en total` : ""}`; dc.dataset.id = dr[0].id; }
    const ids = new Set(list.map((x) => x.id)); ids.add(demoScore.id);
    continueInfo = latestPractice(settings.lastPractice, (id) => ids.has(id));
    progressInfo = latestPractice(settings.lastPractice, (id) => ids.has(id));
    $("pc-progress").hidden = !progressInfo;
    const cc = $("continue-card");
    cc.hidden = !continueInfo;
    document.querySelector("#screen-library .content").classList.toggle("no-cont", !continueInfo);
    if (continueInfo) {
      const sc = id2score(continueInfo.id, list), c = continueInfo, n = ((sc && sc.measures) || []).length;
      $("continue-title").textContent = (sc && sc.title) || "Sin título";
      const where = c.loop && c.from != null ? `Bucle ${rangeText({ from: c.from, to: c.to })}` : c.measure > 0 ? `Compás ${c.measure + 1}${n ? " de " + n : ""}` : "Desde el inicio";
      $("continue-sub").textContent = [where, c.hands === "rh" ? "Mano derecha" : c.hands === "lh" ? "Mano izquierda" : "Ambas manos", c.bpm ? `♩ ${c.bpm}` : ""].filter(Boolean).join(" · ");
      $("continue-go").setAttribute("aria-label", `Continuar práctica de ${(sc && sc.title) || "la pieza"}: ${$("continue-sub").textContent}`);
    }
    renderReviewCard(list).catch(() => {});
    deps.renderSearchCard();
    deps.refreshTheoryCard();
    deps.refreshSightCard();
    const tk = settings.tasks || {}, tIds = Object.keys(tk).filter((id) => list.some((x) => x.id === id)).sort((p, q) => (tk[q].at || 0) - (tk[p].at || 0));
    const tHtml = [];
    for (const id of tIds) tHtml.push(deps.taskCardHtml(list.find((x) => x.id === id), tk[id], await store.attempts(id)));
    $("tasks-section").hidden = !tHtml.length;
    $("task-list").innerHTML = tHtml.join("");
    $("demo-list").innerHTML = cardHtml(demoScore, true, sums[demoScore.id]);
    $("library-list").innerHTML = list.slice(0, HOME_MAX).map((s) => cardHtml(s, false, sums[s.id])).join("");
  }
  async function addDemo() {
    const s = clone(demoScore); s.id = newId(); s.title = "Oda a la Alegría"; s.origin = "incluida";
    return store.save(s);
  }
  function newId() { return (crypto.randomUUID ? crypto.randomUUID() : "s" + Date.now() + Math.random().toString(36).slice(2)); }
  async function onCardClick(e) {
    const btn = e.target.closest("button[data-act]"); if (!btn) return;
    const card = btn.closest(".card"), id = card.dataset.id, act = btn.dataset.act;
    const settings = getSettings();
    try {
      if (act === "practice") deps.startPractice(await deps.resolveScore(id));
      else if (act === "listen") deps.startPractice(await deps.resolveScore(id), { listen: true });
      else if (act === "progress") deps.openProgress(id);
      else if (act === "demokb") await startOnscreen(await deps.resolveScore(id));
      else if (act === "edit") deps.openReview(await deps.resolveScore(id), false);
      else if (act === "task") deps.openTaskSheet(await deps.resolveScore(id));
      else if (act === "arrange") deps.openArrange(await deps.resolveScore(id), "library");
      else if (act === "del") {
        const name = card.querySelector(".t").textContent;
        if (await deps.confirmDialog({ title: "¿Eliminar esta partitura?", text: `«${name}» se borra de tu biblioteca junto con su historial de resultados. No se puede deshacer.`, yes: "Eliminar" })) { await store.del(id); if (settings.tasks && settings.tasks[id]) { delete settings.tasks[id]; await deps.saveTasks(); } deps.getScreen() === "mylib" ? refreshMyLib() : refreshLibrary(); deps.toast("Partitura eliminada"); }
      } else if (act === "adddemo") {
        await addDemo(); refreshLibrary(); deps.toast("Agregada a tu biblioteca");
      }
    } catch (err) { deps.toast("Error: " + err.message, 4000); }
  }
  $("library-list").addEventListener("click", onCardClick);
  $("ml-list").addEventListener("click", onCardClick);
  $("demo-list").addEventListener("click", onCardClick);
  function startWelcomePractice(options = {}) {
    deps.startPractice(clone(demoScore), { hands: "rh", ...options });
  }
  $("welcome-full").addEventListener("click", async () => {
    try {
      if (deps.getMidiConnected() || deps.getMic()?.running || getSettings().onscreenKeyboard) startWelcomePractice();
      else await startOnscreen(clone(demoScore), { hands: "rh" });
    } catch (err) { deps.toast("Error: " + err.message, 4000); }
  });
  $("welcome-listen").addEventListener("click", () => startWelcomePractice({ hands: "both", listen: true }));
  $("welcome-connect").addEventListener("click", () => {
    startWelcomePractice();
    deps.openPSheet("input");
  });
  $("welcome-pulse").addEventListener("click", () => {
    startWelcomePractice();
    deps.openPSheet("tempo");
  });
  $("welcome-annotate").addEventListener("click", () => {
    startWelcomePractice();
    deps.enterAnnotate();
  });
  /** Entra a Práctica con el teclado de pantalla ya activado (sin pasar por Ajustes). Queda guardado en el ajuste. */
  async function startOnscreen(score, options) {
    const settings = getSettings();
    settings.onscreenKeyboard = true;
    store.saveSettings({ onscreenKeyboard: true }).catch(() => {});
    deps.applyKeyboardSetting();
    deps.startPractice(score, options);
    deps.toast("Teclado de pantalla activado", 2200);
  }
  $("continue-go").addEventListener("click", async () => {
    const c = continueInfo; if (!c) return;
    try { deps.startPractice(await deps.resolveScore(c.id), { resume: c }); } catch (err) { deps.toast("Error: " + err.message, 4000); }
  });

  /* ---------- Mi biblioteca (pantalla propia con todas las partituras) ---------- */
  const ml = { q: "", filter: "todas", sort: "recientes", hideMelody: getSettings().hideMelodyOnly !== false };
  $("ml-hide-melody").checked = ml.hideMelody;
  $("ml-hide-melody").addEventListener("change", (e) => {
    ml.hideMelody = e.target.checked;
    store.saveSettings({ hideMelodyOnly: ml.hideMelody }).catch(() => {});
    refreshMyLib();
  });
  async function refreshMyLib() {
    let list = [], sums = {};
    try { list = (await store.list()) || []; sums = await store.summaries(); } catch (e) { $("ml-list").innerHTML = `<li class="empty">No se pudo leer la biblioteca: ${esc(e.message)}</li>`; return; }
    const total = list.length, opts = { bundledIds: bundledIds(), hideMelody: ml.hideMelody };
    $("mylib-count").textContent = total ? `(${total})` : "";
    $("mylib-n").textContent = String(total); $("mylib-n").hidden = !total;
    const counts = filterCounts(list, opts);
    $("ml-filters").innerHTML = FILTERS.filter(([k]) => k === "todas" || k === ml.filter || counts[k] > 0).map(([k, name]) => `<button type="button" class="chip${k === ml.filter ? " on" : ""}" data-f="${k}" aria-pressed="${k === ml.filter}">${name}<b class="chip-n">${counts[k] || 0}</b></button>`).join("");
    $("ml-form").hidden = !total; $("ml-filters").hidden = !total;
    $("ml-empty").hidden = total > 0;
    renderMlStart(total); renderBackupRemind(total);
    const res = queryLibrary(list, { ...ml, sums, ...opts });
    $("ml-list").innerHTML = total && !res.length ? `<li class="empty">Ninguna partitura coincide con esa búsqueda, filtro${ml.hideMelody ? " o el filtro de «solo melodía»" : ""}.</li>` : res.map((s) => cardHtml(s, false, sums[s.id])).join("");
    $("ml-live").textContent = total ? `${res.length} de ${total} ${total === 1 ? "partitura" : "partituras"}` : "";
  }
  /* Mi biblioteca vacía: «Para empezar» con las piezas incluidas. */
  const ML_START_N = 4;
  let mlStartAll = false;
  function renderMlStart(total) {
    $("ml-start").hidden = total > 0;
    if (total > 0) return;
    const list = mlStartAll ? PIECES : PIECES.slice(0, ML_START_N);
    $("ml-start-list").innerHTML = list.map((p) => `<li class="card" data-p="${esc(p.id)}" data-v="${esc(p.versions[0].id)}">
      <div class="card-top"><b class="t">${esc(p.title)}</b></div><p class="hint">${esc(p.composer)}</p>
      <div class="row wrap"><button class="btn primary" data-act="start-play" aria-label="Tocar ${esc(p.title)}">${ic("hand", "sm")}Tocar</button><button class="btn" data-act="start-listen" aria-label="Escuchar ${esc(p.title)}">${ic("play", "sm")}Escuchar</button></div></li>`).join("");
    const more = $("ml-start-all");
    more.hidden = PIECES.length <= ML_START_N;
    more.textContent = mlStartAll ? "Ver menos" : `Ver todas (${PIECES.length})`;
  }
  $("ml-start-list").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-act]"); if (!b) return;
    const li = b.closest("li");
    if (b.dataset.act === "start-play") deps.playPiece(li.dataset.p, li.dataset.v).catch((err) => deps.toast("Error: " + err.message, 4000));
    else deps.listenPiece(li.dataset.p, li.dataset.v);
  });
  $("ml-start-all").addEventListener("click", () => { mlStartAll = !mlStartAll; refreshMyLib(); });

  /* Recordatorio de copia (sólo en Mi biblioteca). */
  function renderBackupRemind(total) {
    const settings = getSettings();
    $("backup-remind").hidden = !shouldRemindBackup({ count: total, lastExport: settings.lastLibExport || 0, snoozeUntil: settings.backupSnoozeUntil || 0, now: Date.now() });
  }
  $("backup-now").addEventListener("click", () => $("lib-export").click());
  $("backup-later").addEventListener("click", () => {
    const settings = getSettings();
    settings.backupSnoozeUntil = Date.now() + BACKUP_EVERY_DAYS * 86400000;
    store.saveSettings({ backupSnoozeUntil: settings.backupSnoozeUntil }).catch(() => {});
    refreshMyLib();
  });

  const goMyLib = () => { if (deps.getScreen() !== "mylib") deps.show("mylib"); };
  $("open-mylib").addEventListener("click", goMyLib);
  $("lib-all").addEventListener("click", goMyLib);
  document.querySelectorAll("[data-go-mylib]").forEach((b) => b.addEventListener("click", goMyLib));
  $("menu-lib").addEventListener("click", () => { deps.closePSheet(true); goMyLib(); });
  $("mylib-back").addEventListener("click", deps.goLibrary);
  $("mylib-new").addEventListener("click", () => deps.openSheet());
  $("ml-form").addEventListener("submit", (e) => e.preventDefault());
  $("ml-q").addEventListener("input", (e) => { ml.q = e.target.value; refreshMyLib(); });
  $("ml-sort").addEventListener("change", (e) => { ml.sort = e.target.value; refreshMyLib(); });
  $("ml-filters").addEventListener("click", (e) => { const b = e.target.closest("button[data-f]"); if (b) { ml.filter = b.dataset.f; refreshMyLib(); } });
  $("mlE-search").addEventListener("click", () => { deps.show("library", false); requestAnimationFrame(() => { const q = $("lib-search-q"); q && q.focus(); }); });
  $("mlE-import").addEventListener("click", () => deps.openSheet({ path: "import" }));
  $("mlE-demo").addEventListener("click", async () => { try { await startOnscreen(clone(demoScore), { hands: "rh" }); } catch (err) { deps.toast("Error: " + err.message, 4000); } });
  /* borrador en la pantalla inicial */
  $("draft-go").addEventListener("click", async () => { const id = $("draft-card").dataset.id; try { deps.openReview(await deps.resolveScore(id), false, null, "Borrador sin confirmar: tocá Guardar para dejarlo en tu biblioteca."); } catch (err) { deps.toast("Error: " + err.message, 4000); } });
  $("draft-x").addEventListener("click", async () => {
    const id = $("draft-card").dataset.id; if (!id) return;
    if (!(await deps.confirmDialog({ title: "¿Descartar este borrador?", text: "La partitura se borra de tu biblioteca. No se puede deshacer.", yes: "Descartar", no: "Cancelar" }))) return;
    try { await store.del(id); } catch (e) { /* ya no estaba */ }
    refreshLibrary(); deps.toast("Borrador descartado");
  });

  return { refreshLibrary, refreshMyLib, get progressInfo() { return progressInfo; } };
}
