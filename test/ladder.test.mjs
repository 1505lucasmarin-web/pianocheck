import test from "node:test";
import assert from "node:assert/strict";
import { ladderStep, ladderBpm, LADDER_STAGES, LADDER_CLEAN_STREAK } from "../js/ladder.js";

test("LADDER_STAGES: mano derecha, mano izquierda, juntas lento, juntas más rápido, tempo objetivo", () => {
  assert.deepEqual(LADDER_STAGES.map((s) => s.hands), ["rh", "lh", "both", "both", "both"]);
  assert.deepEqual(LADDER_STAGES.map((s) => s.pct), [0.7, 0.7, 0.7, 0.85, 1]);
});

test("ladderBpm: fracción del tempo objetivo, redondeado de a 2 y con límites", () => {
  assert.equal(ladderBpm(100, { pct: 0.7 }), 70);
  assert.equal(ladderBpm(100, { pct: 1 }), 100);
  assert.equal(ladderBpm(81, { pct: 0.7 }), 56);   // 56.7 → par más cercano
  assert.equal(ladderBpm(10, { pct: 0.7 }), 20);   // piso
  assert.equal(ladderBpm(300, { pct: 1 }), 240);   // techo
});

test("ladderStep: sube de etapa tras LADDER_CLEAN_STREAK vueltas limpias seguidas y corta la racha", () => {
  assert.equal(LADDER_CLEAN_STREAK, 3);
  let s = { stageIdx: 0, streak: 0 };
  let r = ladderStep(s, true); assert.deepEqual(r, { stageIdx: 0, streak: 1, advanced: false, done: false }); s = r;
  r = ladderStep(s, true); assert.deepEqual(r, { stageIdx: 0, streak: 2, advanced: false, done: false }); s = r;
  r = ladderStep(s, true); assert.deepEqual(r, { stageIdx: 1, streak: 0, advanced: true, done: false });
});

test("ladderStep: un error no retrocede de etapa, sólo corta la racha", () => {
  const r = ladderStep({ stageIdx: 2, streak: 2 }, false);
  assert.deepEqual(r, { stageIdx: 2, streak: 0, advanced: false, done: false });
});

test("ladderStep: en la última etapa, cumplir el criterio marca done y no sigue subiendo", () => {
  const last = LADDER_STAGES.length - 1;
  let s = { stageIdx: last, streak: LADDER_CLEAN_STREAK - 1 };
  const r = ladderStep(s, true);
  assert.deepEqual(r, { stageIdx: last, streak: 0, advanced: false, done: true });
});
