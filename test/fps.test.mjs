import test from "node:test";
import assert from "node:assert/strict";
import { summarizeFrames } from "../js/fps.js";

test("summarizeFrames: null sin frames", () => {
  assert.equal(summarizeFrames([]), null);
  assert.equal(summarizeFrames(undefined), null);
});

test("summarizeFrames: 60 fps parejos", () => {
  const deltas = Array.from({ length: 119 }, () => 1000 / 60);   // 120 frames
  const s = summarizeFrames(deltas);
  assert.equal(s.frames, 120);
  assert.equal(s.avgFps, 60);
  assert.equal(s.minFps, 60);
  assert.equal(s.maxFrameMs, Math.round((1000 / 60) * 10) / 10);
});

test("summarizeFrames: una pausa larga (jank) baja el mínimo sin arrastrar el promedio", () => {
  const deltas = [...Array.from({ length: 59 }, () => 1000 / 60), 300];   // un frame tardó 300 ms
  const s = summarizeFrames(deltas);
  assert.equal(s.minFps, Math.round((1000 / 300) * 10) / 10);
  assert.ok(s.avgFps > 30, `avgFps ${s.avgFps} debería seguir cerca de 60`);
  assert.equal(s.maxFrameMs, 300);
});

test("summarizeFrames: p1LowFps sólo con muestra grande (>= 20 deltas)", () => {
  assert.equal(summarizeFrames(Array.from({ length: 10 }, () => 16.7)).p1LowFps, null);
  assert.ok(summarizeFrames(Array.from({ length: 30 }, () => 16.7)).p1LowFps > 0);
});

test("summarizeFrames: ignora valores no finitos o no positivos", () => {
  const s = summarizeFrames([16.7, 0, -5, NaN, 16.7]);
  assert.equal(s.frames, 3);
});
