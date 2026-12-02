// Cola de repaso espaciada (Leitner simple) por compás: se arma sola a partir de los errores y titubeos de cada
// toma (no hay que marcar nada a mano). Puro: recibe y devuelve datos, no toca IndexedDB (eso es store.js).
import { shiftDay } from "./practice-time.js";

/** Días hasta el próximo repaso según la "caja" (0, 1 o 2): recién falló, va mejorando, ya sale bien seguido. */
export const BOX_DAYS = [1, 3, 7];

/** "AAAA-MM-DD" + `days` días, sin pelearse con husos horarios: se ancla al mediodía local de ese mismo día. */
const dueIn = (today, days) => shiftDay(new Date(`${today}T12:00:00`).getTime(), -days);

/**
 * Pura: registro de repaso de UN compás tras una toma. `rec` es el registro anterior ({box, dueDay, lastCleanDay,
 * lastErrorDay}) o null/undefined si el compás nunca tuvo problemas. `clean` = ese compás salió sin errores y sin
 * titubeos en esta toma (ver takeMetrics().perMeasure). `today` = "AAAA-MM-DD".
 * - Si sale limpio y nunca había tenido problemas: no entra a la cola (null): no hace falta repasar lo que nunca falló.
 * - Si sale limpio y ya estaba en la cola: sube de caja (máximo la última) y el próximo repaso se aleja.
 * - Si sale con error o titubeo: cae a la caja 0 (si venía de una caja alta, se nota que hizo falta "recordar antes").
 * @returns {{box:number, dueDay:string, lastCleanDay:string|null, lastErrorDay:string|null}|null}
 */
export function reviewStep(rec, clean, today) {
  if (clean) {
    if (!rec) return null;
    const box = Math.min((rec.box || 0) + 1, BOX_DAYS.length - 1);
    return { box, dueDay: dueIn(today, BOX_DAYS[box]), lastCleanDay: today, lastErrorDay: rec.lastErrorDay || null };
  }
  return { box: 0, dueDay: dueIn(today, BOX_DAYS[0]), lastCleanDay: (rec && rec.lastCleanDay) || null, lastErrorDay: today };
}

/**
 * Pura: aplica una toma entera a la cola de una partitura. `measures` es el mapa guardado ({ [compás]: rec }).
 * `perMeasure` es takeMetrics(take, steps).perMeasure: [{ measure, errors, hesitated }]. `today` = "AAAA-MM-DD".
 * Sólo toca los compases que aparecen en `perMeasure` (los demás quedan igual). Devuelve un mapa nuevo.
 * @returns {object} mapa actualizado
 */
export function applyTakeToReview(measures, perMeasure, today) {
  const next = { ...(measures || {}) };
  for (const m of perMeasure || []) {
    if (!m || !Number.isInteger(m.measure)) continue;
    const clean = !m.errors && !m.hesitated;
    const rec = reviewStep(next[m.measure], clean, today);
    if (rec) next[m.measure] = rec; else delete next[m.measure];
  }
  return next;
}

/**
 * Pura: compases vencidos hoy o antes (dueDay <= today), ordenados (el más vencido primero, de empate el de compás menor).
 * @param {object} measures mapa { [compás]: rec }
 * @param {string} today "AAAA-MM-DD"
 * @returns {number[]} compases (base 0)
 */
export function dueMeasures(measures, today) {
  return Object.entries(measures || {})
    .filter(([, r]) => r && r.dueDay <= today)
    .map(([m, r]) => ({ m: Number(m), dueDay: r.dueDay }))
    .sort((a, b) => (a.dueDay < b.dueDay ? -1 : a.dueDay > b.dueDay ? 1 : a.m - b.m))
    .map((x) => x.m);
}
