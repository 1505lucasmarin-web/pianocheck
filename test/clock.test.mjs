import test from "node:test";
import assert from "node:assert/strict";
import { msUntil, secUntil, ctxTimeOf, sanitizeTs, pulseElapsed } from "../js/clock.js";

test("msUntil: diferencia hasta el instante, nunca negativa", () => {
  assert.equal(msUntil(1500, 1000), 500);
  assert.equal(msUntil(1000, 1500), 0);   // ya pasó: 0, no negativo
  assert.equal(msUntil(1000, 1000), 0);
});

test("secUntil: lo mismo en segundos, con un piso configurable", () => {
  assert.equal(secUntil(2000, 1000), 1);
  assert.equal(secUntil(1000, 1000, 0.05), 0.05);   // ya pasó: el piso, no 0 ni negativo
  assert.equal(secUntil(1500, 1000, 0.05), 0.5);    // por encima del piso: no se toca
});

test("ctxTimeOf: ms relativos al origen de una reproducción, en la escala de AudioContext", () => {
  assert.equal(ctxTimeOf(0, 2.5), 2.5);
  assert.equal(ctxTimeOf(250, 2.5), 2.75);
  assert.equal(ctxTimeOf(1000, 0), 1);
});

test("sanitizeTs: un timestamp plausible se conserva; uno ausente o de otro reloj se reemplaza por `now`", () => {
  assert.equal(sanitizeTs(1050, 1000), 1050);                 // cerca de now: se conserva
  assert.equal(sanitizeTs(1000 + 2000, 1000), 1000);          // justo en el borde (no < maxDrift): se reemplaza
  assert.equal(sanitizeTs(1000 + 1999, 1000), 2999);          // adentro del borde: se conserva
  assert.equal(sanitizeTs(undefined, 1000), 1000);
  assert.equal(sanitizeTs(NaN, 1000), 1000);
  assert.equal(sanitizeTs(50000, 1000, 500), 1000);           // maxDriftMs propio
});

test("pulseElapsed: resta el origen de la toma y el desfase calibrado", () => {
  assert.equal(pulseElapsed(5000, 1000), 4000);               // sin desfase (default 0)
  assert.equal(pulseElapsed(5000, 1000, 70), 3930);
  assert.equal(pulseElapsed(5000, 1000, -30), 4030);           // desfase "adelantado": se suma
});
