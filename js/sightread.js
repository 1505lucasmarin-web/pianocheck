// Lectura a primera vista: ejercicios cortos (2 compases), tonalidad y posición de mano fijas (sin saltos),
// clave de sol y fa, pensados para leerse sin ensayo previo y con pulso obligatorio (A pulso): se entrena
// leyendo AL tempo, no esperando nota por nota como en "Te espero". Puro: arma partituras (compatibles con
// model.js) y decide el próximo nivel según el rendimiento; no toca DOM ni el motor de práctica (eso es app.js,
// reusando startPractice/A pulso que ya existen).
import { majorScale, scaleMidi } from "./theory.js";

/**
 * Niveles fijos, de más fácil a más difícil. `rhFrom`/`rhSpan`: ventana de grados de la escala para la mano
 * derecha (posición fija: nunca hay que mover la mano dentro del ejercicio). `lh`: "tonic" (una nota grave por
 * compás) o "fifth" (tónica y quinta alternadas). `eighths`: si se permiten corcheas además de negras.
 */
export const SIGHT_LEVELS = [
  { name: "Posición de Do, sólo negras (mano derecha)", key: "C", hands: "rh", rhOctave: 4, rhSpan: 5, lh: null, eighths: false, bpm: 60 },
  { name: "Posición de Do, ambas manos", key: "C", hands: "both", rhOctave: 4, rhSpan: 5, lh: "tonic", eighths: false, bpm: 60 },
  { name: "Posición de Do, con corcheas", key: "C", hands: "both", rhOctave: 4, rhSpan: 5, lh: "tonic", eighths: true, bpm: 66 },
  { name: "Posición de Sol", key: "G", hands: "both", rhOctave: 4, rhSpan: 5, lh: "tonic", eighths: true, bpm: 66 },
  { name: "Posición de Fa", key: "F", hands: "both", rhOctave: 4, rhSpan: 5, lh: "fifth", eighths: true, bpm: 70 },
  { name: "Posición de Sol, con quinta en la izquierda", key: "G", hands: "both", rhOctave: 4, rhSpan: 6, lh: "fifth", eighths: true, bpm: 76 },
  { name: "Posición de Do, más rápido", key: "C", hands: "both", rhOctave: 4, rhSpan: 6, lh: "fifth", eighths: true, bpm: 84 },
];

const ACC_SUF = (acc) => (acc === 0 ? "" : acc > 0 ? "#".repeat(acc) : "b".repeat(-acc));
/** Nota MIDI (diatónica de `scale`) a formato VexFlow ("c/4"), con la ortografía correcta de la tonalidad. */
function spellMidi(scale, midi) {
  const pc = ((midi % 12) + 12) % 12;
  const d = scale.find((x) => x.pc === pc) || scale[0];
  const nat = midi - d.accidental;
  const octave = Math.floor(nat / 12) - 1;
  return `${d.letter.toLowerCase()}${ACC_SUF(d.accidental)}/${octave}`;
}

/** Figuras de un compás de 4/4 en negras: "q" sueltas o pares de "8", sin pasarse del compás. */
function rhythmFigures(beats, allowEighths, rng) {
  const out = [];
  let left = beats;
  while (left > 0) {
    if (allowEighths && left >= 1 && rng() < 0.35) { out.push("8"); out.push("8"); left -= 1; }
    else { out.push("q"); left -= 1; }
  }
  return out;
}

/**
 * Pura: arma un ejercicio de 2 compases (4/4) para el nivel dado.
 * @param {object} level uno de SIGHT_LEVELS
 * @param {() => number} [rng=Math.random]
 * @returns {object} Score (ver model.js): title, bpm, timeSig, keySig, measures
 */
export function generateSightExercise(level, rng = Math.random) {
  const scale = majorScale(level.key);
  const window = scaleMidi(level.key, { octave: level.rhOctave, octaves: 1, direction: "up" }).slice(0, level.rhSpan);
  const measures = [];
  for (let m = 0; m < 2; m++) {
    const figs = rhythmFigures(4, level.eighths, rng);
    const rh = figs.map((d) => ({ k: [spellMidi(scale, window[Math.floor(rng() * window.length)])], d }));
    let lh = [];
    if (level.hands === "both") {
      const lhOctave = level.rhOctave - 1;   // una octava debajo de la mano derecha: posición simétrica alrededor del Do central
      const tonic = scaleMidi(level.key, { octave: lhOctave, octaves: 0 })[0];
      if (level.lh === "tonic") lh = [{ k: [spellMidi(scale, tonic)], d: "w" }];
      else if (level.lh === "fifth") {
        const fifth = scaleMidi(level.key, { octave: lhOctave, octaves: 1 })[4];   // 5º grado, misma octava
        lh = [{ k: [spellMidi(scale, m % 2 === 0 ? tonic : fifth)], d: "w" }];
      }
    }
    measures.push({ rh, lh });
  }
  return { title: `Lectura a primera vista · ${level.name}`, bpm: level.bpm, timeSig: [4, 4], keySig: level.key, measures };
}

/** Umbrales de rendimiento para subir o bajar de nivel (sobre el resumen de A pulso: pctCorrect, pctOnTime). */
export const SIGHT_UP = { pctCorrect: 85, pctOnTime: 80 };
export const SIGHT_DOWN = { pctCorrect: 60, pctOnTime: 45 };

/**
 * Pura: próximo nivel según el rendimiento del ejercicio anterior (sube, baja o se queda; nunca sale de rango).
 * @param {number} levelIdx índice actual en SIGHT_LEVELS
 * @param {{pctCorrect:number, pctOnTime:number|null}} summary resumen de A pulso (ver timing.js summarize())
 * @returns {number}
 */
export function nextSightLevel(levelIdx, summary) {
  const max = SIGHT_LEVELS.length - 1;
  const acc = summary ? summary.pctCorrect : 0;
  const onTime = summary && Number.isFinite(summary.pctOnTime) ? summary.pctOnTime : null;
  if (acc >= SIGHT_UP.pctCorrect && (onTime == null || onTime >= SIGHT_UP.pctOnTime)) return Math.min(max, levelIdx + 1);
  if (acc < SIGHT_DOWN.pctCorrect || (onTime != null && onTime < SIGHT_DOWN.pctOnTime)) return Math.max(0, levelIdx - 1);
  return levelIdx;
}
