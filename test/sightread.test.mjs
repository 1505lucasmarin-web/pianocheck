import test from "node:test";
import assert from "node:assert/strict";
import { generateSightExercise, nextSightLevel, SIGHT_LEVELS, SIGHT_UP, SIGHT_DOWN } from "../js/sightread.js";
import { validateScore, durBeats, buildSteps, keyToMidi } from "../js/model.js";

// rng determinístico: distintas semillas para no depender de Math.random en los tests.
function makeRng(seed) {
  let s = seed;
  return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
}

test("generateSightExercise: 2 compases de 4/4 que suman exacto en cada mano, para todos los niveles", () => {
  for (const lvl of SIGHT_LEVELS) {
    for (let seed = 1; seed <= 5; seed++) {
      const sc = generateSightExercise(lvl, makeRng(seed * 17));
      assert.equal(sc.measures.length, 2);
      assert.deepEqual(sc.timeSig, [4, 4]);
      for (const m of sc.measures) {
        assert.equal(m.rh.reduce((a, e) => a + durBeats(e), 0), 4, `rh del nivel "${lvl.name}" no suma 4`);
        if (lvl.hands === "both") assert.equal(m.lh.reduce((a, e) => a + durBeats(e), 0), 4, `lh del nivel "${lvl.name}" no suma 4`);
        else assert.deepEqual(m.lh, []);
      }
    }
  }
});

test("generateSightExercise: partitura válida para model.js (validateScore y buildSteps no fallan)", () => {
  for (const lvl of SIGHT_LEVELS) {
    const sc = generateSightExercise(lvl, makeRng(99));
    const v = validateScore(sc);
    assert.equal(v.ok, true, `nivel "${lvl.name}": ${v.errors.join("; ")}`);
    assert.ok(buildSteps(v.score, lvl.hands).length > 0);
  }
});

test("generateSightExercise: la mano derecha no sale de la ventana de posición fija (sin saltos de mano)", () => {
  for (const lvl of SIGHT_LEVELS) {
    const midis = [];
    for (let seed = 1; seed <= 8; seed++) {
      const sc = generateSightExercise(lvl, makeRng(seed * 31));
      for (const m of sc.measures) for (const e of m.rh) midis.push(keyToMidi(e.k[0]));
    }
    const span = Math.max(...midis) - Math.min(...midis);
    assert.ok(span <= 11, `nivel "${lvl.name}": rango de ${span} semitonos, demasiado para una posición fija`);
  }
});

test("generateSightExercise: «Posición de Fa» escribe Sib, no La#  (ortografía de la tonalidad)", () => {
  const lvl = SIGHT_LEVELS.find((l) => l.key === "F");
  let sawFlat = false, sawSharp = false;
  for (let seed = 1; seed <= 20; seed++) {
    const sc = generateSightExercise(lvl, makeRng(seed * 13));
    for (const m of sc.measures) for (const e of [...m.rh, ...m.lh]) {
      if (/^bb\b|^bb\//.test(e.k[0])) sawFlat = true;
      if (/a#/.test(e.k[0])) sawSharp = true;
    }
  }
  assert.ok(sawFlat, "en 20 ejercicios de Fa mayor debería aparecer el Sib al menos una vez");
  assert.equal(sawSharp, false);
});

test("nextSightLevel: sube con buen rendimiento, baja con mal rendimiento, se queda en el medio", () => {
  assert.equal(nextSightLevel(2, { pctCorrect: SIGHT_UP.pctCorrect, pctOnTime: SIGHT_UP.pctOnTime }), 3);
  assert.equal(nextSightLevel(2, { pctCorrect: 100, pctOnTime: 100 }), 3);
  assert.equal(nextSightLevel(2, { pctCorrect: SIGHT_DOWN.pctCorrect - 1, pctOnTime: 100 }), 1);
  assert.equal(nextSightLevel(2, { pctCorrect: 100, pctOnTime: SIGHT_DOWN.pctOnTime - 1 }), 1);
  assert.equal(nextSightLevel(2, { pctCorrect: 70, pctOnTime: 70 }), 2);   // en el medio: no cambia
});

test("nextSightLevel: nunca sale de rango (no baja de 0 ni sube del último nivel)", () => {
  assert.equal(nextSightLevel(0, { pctCorrect: 0, pctOnTime: 0 }), 0);
  assert.equal(nextSightLevel(SIGHT_LEVELS.length - 1, { pctCorrect: 100, pctOnTime: 100 }), SIGHT_LEVELS.length - 1);
});

test("nextSightLevel: sin pctOnTime (p. ej. toma incompleta), sólo importa pctCorrect", () => {
  assert.equal(nextSightLevel(2, { pctCorrect: 100, pctOnTime: null }), 3);
  assert.equal(nextSightLevel(2, { pctCorrect: 10, pctOnTime: null }), 1);
});
