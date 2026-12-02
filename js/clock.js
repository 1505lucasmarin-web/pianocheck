// Conversión de tiempos entre relojes: performance.now() (práctica, MIDI), AudioContext.currentTime (audio agendado)
// y "ms desde que arrancó una toma". Puro: nunca lee el reloj por su cuenta, salvo el default de `now`.

/** ms que faltan hasta un instante dado (escala de performance.now()); nunca negativo. */
export function msUntil(deadline, now = performance.now()) {
  return Math.max(0, deadline - now);
}

/** Segundos que faltan hasta un instante dado (escala de performance.now()), con un piso (p.ej. para agendar el metrónomo con un margen mínimo). */
export function secUntil(deadline, now = performance.now(), floorSec = 0) {
  return Math.max(floorSec, (deadline - now) / 1000);
}

/** Instante de AudioContext (ctx.currentTime) correspondiente a `relMs` ms desde el origen `t0` (ctx.currentTime en que arrancó esa reproducción). */
export function ctxTimeOf(relMs, t0) {
  return t0 + relMs / 1000;
}

/** Sanea un timestamp externo (MIDI u otra fuente): si no es un número finito o está lejos de `now` (viene de otro reloj, o de un evento ya viejo), se lo reemplaza por `now`. */
export function sanitizeTs(ts, now = performance.now(), maxDriftMs = 2000) {
  return Number.isFinite(ts) && Math.abs(ts - now) < maxDriftMs ? ts : now;
}

/** ms transcurridos desde `take0` para un toque de «A pulso», descontando el desfase de audio calibrado (0 si no se calibró). */
export function pulseElapsed(ts, take0, latencyMs = 0) {
  return ts - take0 - latencyMs;
}
