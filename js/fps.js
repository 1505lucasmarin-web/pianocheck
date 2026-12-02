// Resumen de fps a partir de los intervalos entre frames (ms). Puro: no lee requestAnimationFrame por su cuenta;
// eso lo hace quien llame (ver window.__pc.fps en app.js, sólo con ?debug). Sirve para medir antes de optimizar
// el render de una pieza densa, en vez de adivinar.

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * p)))];

/**
 * @param {number[]} deltasMs ms entre un frame y el siguiente (deltasMs.length = frames − 1)
 * @returns {{frames:number, avgFps:number, minFps:number, p1LowFps:number|null, maxFrameMs:number}|null} null si hay menos de 2 frames
 */
export function summarizeFrames(deltasMs) {
  const ds = (deltasMs || []).filter((d) => Number.isFinite(d) && d > 0);
  if (ds.length < 1) return null;
  const totalMs = ds.reduce((a, d) => a + d, 0);
  const fpsEach = ds.map((d) => 1000 / d).sort((a, b) => a - b);
  return {
    frames: ds.length + 1,
    avgFps: Math.round((ds.length / totalMs) * 1000 * 10) / 10,
    minFps: Math.round(fpsEach[0] * 10) / 10,
    p1LowFps: ds.length >= 20 ? Math.round(percentile(fpsEach, 0.01) * 10) / 10 : null,   // "1% low": hace falta una muestra grande para que tenga sentido
    maxFrameMs: Math.round(Math.max(...ds) * 10) / 10,
  };
}
