import test from "node:test";
import assert from "node:assert/strict";
import { reviewStep, applyTakeToReview, dueMeasures, BOX_DAYS } from "../js/spaced.js";

const TODAY = "2026-12-01";

test("reviewStep: un compás que nunca falló y sale limpio no entra a la cola", () => {
  assert.equal(reviewStep(null, true, TODAY), null);
  assert.equal(reviewStep(undefined, true, TODAY), null);
});

test("reviewStep: con error cae a la caja 0 y el próximo repaso es mañana", () => {
  const r = reviewStep(null, false, TODAY);
  assert.equal(r.box, 0);
  assert.equal(r.dueDay, "2026-12-02");
  assert.equal(r.lastErrorDay, TODAY);
  assert.equal(r.lastCleanDay, null);
});

test("reviewStep: limpio estando en la cola sube de caja y aleja el próximo repaso", () => {
  const box0 = reviewStep(null, false, TODAY);   // cae a la caja 0
  const box1 = reviewStep(box0, true, "2026-12-02");
  assert.equal(box1.box, 1);
  assert.equal(box1.dueDay, "2026-12-05");   // +3 días (BOX_DAYS[1])
  assert.equal(box1.lastCleanDay, "2026-12-02");
  assert.equal(box1.lastErrorDay, TODAY);   // se conserva
  const box2 = reviewStep(box1, true, "2026-12-05");
  assert.equal(box2.box, 2);
  assert.equal(box2.dueDay, "2026-12-12");   // +7 días (BOX_DAYS[2])
  const stillBox2 = reviewStep(box2, true, "2026-12-12");   // ya en la última caja: no sigue subiendo
  assert.equal(stillBox2.box, 2);
});

test("reviewStep: un error después de ir bien vuelve a la caja 0 (se resetea el avance)", () => {
  const box2 = { box: 2, dueDay: "2026-12-12", lastCleanDay: "2026-12-05", lastErrorDay: "2026-11-20" };
  const r = reviewStep(box2, false, TODAY);
  assert.equal(r.box, 0);
  assert.equal(r.dueDay, "2026-12-02");
  assert.equal(r.lastCleanDay, "2026-12-05");   // se conserva
  assert.equal(r.lastErrorDay, TODAY);
});

test("applyTakeToReview: sólo toca los compases de la toma, agrega y saca según corresponda", () => {
  const existing = { 2: { box: 1, dueDay: "2026-12-01", lastCleanDay: "2026-11-30", lastErrorDay: "2026-11-25" }, 9: { box: 0, dueDay: "2026-12-05", lastCleanDay: null, lastErrorDay: "2026-11-29" } };
  const perMeasure = [
    { measure: 0, errors: 0, hesitated: false },      // nunca tuvo problemas, sale limpio: no entra
    { measure: 2, errors: 0, hesitated: false },      // ya estaba: sube de caja
    { measure: 5, errors: 2, hesitated: false },      // nuevo, con error: entra a la caja 0
  ];
  const next = applyTakeToReview(existing, perMeasure, TODAY);
  assert.ok(!(0 in next));
  assert.equal(next[2].box, 2);
  assert.equal(next[5].box, 0);
  assert.deepEqual(next[9], existing[9]);   // no tocado: no aparecía en esta toma
});

test("applyTakeToReview: una toma puede sacar un compás de la cola (limpio y nunca había entrado) sin tocar el resto", () => {
  const next = applyTakeToReview({}, [{ measure: 3, errors: 0, hesitated: false }], TODAY);
  assert.deepEqual(next, {});
});

test("dueMeasures: sólo lo vencido hoy o antes, ordenado por antigüedad y después por compás", () => {
  const measures = {
    1: { dueDay: "2026-12-03" },     // todavía no
    4: { dueDay: "2026-11-28" },     // el más vencido
    7: { dueDay: "2026-12-01" },     // vence justo hoy
    2: { dueDay: "2026-11-28" },     // empata en fecha con el 4, pero compás menor
  };
  assert.deepEqual(dueMeasures(measures, TODAY), [2, 4, 7]);
  assert.deepEqual(dueMeasures({}, TODAY), []);
  assert.deepEqual(dueMeasures(null, TODAY), []);
});

test("BOX_DAYS: 1, 3 y 7 días (Leitner simple)", () => {
  assert.deepEqual(BOX_DAYS, [1, 3, 7]);
});
