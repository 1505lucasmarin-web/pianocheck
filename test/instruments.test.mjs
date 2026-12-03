import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeName, touchUsage, infoOf, labelOf, rankedList } from "../js/instruments.js";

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
  assert.deepEqual(named, { program: 3, display: 4, name: "Grand Piano 2", count: 5, lastUsed: 999 });
  assert.equal(labelOf(named), "Grand Piano 2");
  const unnamed = infoOf(names, usage, 7);
  assert.deepEqual(unnamed, { program: 7, display: 8, name: null, count: 0, lastUsed: 0 });
  assert.equal(labelOf(unnamed), "Programa 8");
});

test("rankedList: más usado primero; empate por más reciente; sin uso ni nombre no aparece", () => {
  const names = { 2: "Jazz" };
  const usage = { 0: { count: 3, lastUsed: 10 }, 5: { count: 3, lastUsed: 20 }, 9: { count: 1, lastUsed: 5 } };
  const list = rankedList(names, usage);
  assert.deepEqual(list.map((x) => x.program), [5, 0, 9, 2]);
  assert.equal(list[3].name, "Jazz");
  assert.equal(list[3].count, 0);
});
