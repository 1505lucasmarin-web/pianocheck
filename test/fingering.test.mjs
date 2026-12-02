import test from "node:test";
import assert from "node:assert/strict";
import { suggestFingering, fingeringCoverage, fingeringMatters, FINGERING_MATTERS_MIN_NOTES } from "../js/fingering.js";
import { getPieceScore } from "../js/pieces.js";
import { buildSchedule } from "../js/playback.js";

test("digitación: las manos espejan los acordes y se conservan los dedos impresos", () => {
  const score = { measures: [{
    rh: [{ k: ["c/4", "e/4", "g/4"], d: "h", f: [1, 0, 5] }, { k: ["a/4"], d: "h" }],
    lh: [{ k: ["c/3", "e/3", "g/3"], d: "w", f: [5, 0, 1] }],
  }] };
  const result = suggestFingering(score);
  assert.equal(result.added, 3);
  assert.deepEqual(score.measures[0].rh[0].f, [1, 0, 5]);
  const { rh, lh } = result.score.measures[0];
  assert.equal(rh[0].f[0], 1);
  assert.equal(rh[0].f[2], 5);
  assert.equal(lh[0].f[0], 5);
  assert.equal(lh[0].f[2], 1);
  assert.ok(rh[0].f[1] > 1 && rh[0].f[1] < 5 && lh[0].f[1] > 1 && lh[0].f[1] < 5);
});

const covScore = {
  measures: [
    {
      rh: [{ k: ["c/4"], d: "q", f: [1] }, { k: ["d/4"], d: "q", f: [2] }, { k: ["e/4"], d: "q", f: [3] }, { k: ["f/4"], d: "q" }],
      lh: [{ k: ["c/3"], d: "q" }, { k: ["d/3"], d: "q" }, { k: ["e/3"], d: "q" }, { k: ["f/3"], d: "q" }],
    },
    {
      rh: [{ k: ["g/4"], d: "q", f: [4], tie: true }, { k: [], d: "q" }, { k: ["a/4"], d: "q", f: [5] }, { k: ["b/4"], d: "q", f: [1] }],
      lh: [],
    },
  ],
};

test("fingeringCoverage: cuenta notas con dedo escrito, sin las ligadas ni los silencios", () => {
  assert.deepEqual(fingeringCoverage(covScore, "rh", null), { total: 6, marked: 5 });   // la ligada y el silencio no cuentan
  assert.deepEqual(fingeringCoverage(covScore, "lh", null), { total: 4, marked: 0 });
  assert.deepEqual(fingeringCoverage(covScore, "both", null), { total: 10, marked: 5 });
  assert.deepEqual(fingeringCoverage(covScore, "rh", { from: 1, to: 1 }), { total: 2, marked: 2 });   // sólo ese compás
});

test("fingeringMatters: no alcanza con pocas notas aunque estén todas marcadas", () => {
  assert.ok(FINGERING_MATTERS_MIN_NOTES > 6);
  assert.equal(fingeringMatters(covScore, "rh", null), false);        // 6 notas: menos que el mínimo
  assert.equal(fingeringMatters(covScore, "rh", { from: 1, to: 1 }), false);   // 2 notas, 100% marcadas: igual muy pocas
});

test("fingeringMatters: alcanza el mínimo de notas con la mitad o más marcadas (ambas manos)", () => {
  assert.equal(fingeringMatters(covScore, "both", null), true);   // 10 notas, 5 marcadas: exactamente la mitad
  const sinDigitacion = { measures: covScore.measures.map((m) => ({ rh: m.rh.map((e) => ({ ...e, f: undefined })), lh: m.lh })) };
  assert.equal(fingeringMatters(sinDigitacion, "both", null), false);
});

test("Preludio BWV 846: 35 compases y el Do y el Mi iniciales se sostienen juntos", () => {
  const score = getPieceScore("bach-preludio-bwv846", "preludio");
  assert.equal(score.measures.length, 35);
  const events = buildSchedule(score).events.filter((e) => e.measure === 0);
  assert.deepEqual(events.slice(0, 3).map((e) => [e.midi, e.beat, e.dur]), [[60, 0, 2], [64, .25, 1.75], [67, .5, .25]]);
  const result = suggestFingering(score);
  assert.ok(result.added > 200);
  assert.deepEqual(buildSchedule(result.score).events, buildSchedule(score).events);
});
