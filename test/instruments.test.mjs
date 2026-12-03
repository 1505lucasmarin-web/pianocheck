import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeName, touchUsage, infoOf, labelOf, rankedList, FP_30X_TONES } from "../js/instruments.js";

test("sanitizeName: colapsa espacios, recorta y null si queda vacío", () => {
  assert.equal(sanitizeName("  Grand   Piano 1  "), "Grand Piano 1");
  assert.equal(sanitizeName(""), null);
  assert.equal(sanitizeName("   "), null);
  assert.equal(sanitizeName("x".repeat(60)).length, 40);
});

test("touchUsage: suma de a uno, no pisa otros programas, ignora valores inválidos", () => {
  let u = touchUsage({}, 3, 100);
  assert.deepEqual(u, { 3: { count: 1, lastUsed: 100 } });
  u = touchUsage(u, 3, 200);
  assert.deepEqual(u[3], { count: 2, lastUsed: 200 });
  u = touchUsage(u, 5, 300);
  assert.deepEqual(u[3], { count: 2, lastUsed: 200 });
  assert.deepEqual(u[5], { count: 1, lastUsed: 300 });
  assert.equal(touchUsage(u, -1), u);
  assert.equal(touchUsage(u, 128), u);
  assert.equal(touchUsage(u, 1.5), u);
});

test("infoOf y labelOf: display = programa + 1; sin nombre usa 'Programa N'", () => {
  const names = { 3: "Grand Piano 2" };
  const usage = { 3: { count: 5, lastUsed: 999 } };
  const named = infoOf(names, usage, 3);
  assert.deepEqual(named, { program: 3, display: 4, name: "Grand Piano 2", isDefault: false, count: 5, lastUsed: 999 });
  assert.equal(labelOf(named), "Grand Piano 2");
  const unnamed = infoOf(names, usage, 7);
  assert.deepEqual(unnamed, { program: 7, display: 8, name: null, isDefault: false, count: 0, lastUsed: 0 });
  assert.equal(labelOf(unnamed), "Programa 8");
});

test("infoOf con `defaults`: se usa sólo si el usuario no puso nombre propio", () => {
  const defaults = { 0: "Grand Piano 1", 3: "Ragtime Piano" };
  const own = infoOf({ 3: "Mi piano de jazz" }, {}, 3, defaults);
  assert.equal(own.name, "Mi piano de jazz"); assert.equal(own.isDefault, false);
  const fallback = infoOf({}, {}, 0, defaults);
  assert.equal(fallback.name, "Grand Piano 1"); assert.equal(fallback.isDefault, true);
  const neither = infoOf({}, {}, 50, defaults);
  assert.equal(neither.name, null); assert.equal(neither.isDefault, false);
});

test("FP_30X_TONES: 35 voces (6 piano + 7 e.piano + 22 other), en orden del panel", () => {
  assert.equal(FP_30X_TONES.length, 35);
  assert.equal(FP_30X_TONES[0], "Grand Piano 1");
  assert.equal(FP_30X_TONES[6], "E.Piano 1");
  assert.equal(FP_30X_TONES[13], "Strings 1");
  assert.equal(FP_30X_TONES[34], "Thum Voice");
});

test("rankedList: más usado primero; empate por más reciente; sin uso ni nombre no aparece", () => {
  const names = { 2: "Jazz" };
  const usage = { 0: { count: 3, lastUsed: 10 }, 5: { count: 3, lastUsed: 20 }, 9: { count: 1, lastUsed: 5 } };
  const list = rankedList(names, usage);
  assert.deepEqual(list.map((x) => x.program), [5, 0, 9, 2]);
  assert.equal(list[3].name, "Jazz");
  assert.equal(list[3].count, 0);
});
