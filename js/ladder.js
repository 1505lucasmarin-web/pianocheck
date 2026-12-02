// Escalera de práctica por pasaje: manos separadas → juntas lento → tempo objetivo. Puro: no toca DOM ni el
// metrónomo; eso lo hace app.js reusando pasaje, bucle y bpm que ya existen (ver completeLap/setHands).
export const LADDER_STAGES = [
  { hands: "rh", pct: 0.7, label: "Mano derecha, lento" },
  { hands: "lh", pct: 0.7, label: "Mano izquierda, lento" },
  { hands: "both", pct: 0.7, label: "Ambas manos, lento (70 %)" },
  { hands: "both", pct: 0.85, label: "Ambas manos (85 %)" },
  { hands: "both", pct: 1, label: "Tempo objetivo" },
];

/** Vueltas limpias seguidas para subir de etapa. */
export const LADDER_CLEAN_STREAK = 3;

/** bpm de una etapa a partir del tempo objetivo (el bpm con el que se arrancó la escalera), redondeado de a 2. */
export function ladderBpm(targetBpm, stage) {
  const bpm = Math.round(((targetBpm || 80) * stage.pct) / 2) * 2;
  return Math.max(20, Math.min(240, bpm));
}

/**
 * Pura: estado de la escalera tras una vuelta del bucle. `state` = { stageIdx, streak } (stageIdx 0 al empezar).
 * Con error no se retrocede de etapa (ya cuesta bastante): sólo se corta la racha. Sube de etapa tras
 * LADDER_CLEAN_STREAK vueltas limpias seguidas; en la última etapa, cumplir el criterio de nuevo marca `done`.
 * @returns {{stageIdx:number, streak:number, advanced:boolean, done:boolean}}
 */
export function ladderStep(state, clean) {
  const stageIdx = (state && state.stageIdx) || 0;
  if (!clean) return { stageIdx, streak: 0, advanced: false, done: false };
  const streak = ((state && state.streak) || 0) + 1;
  if (streak < LADDER_CLEAN_STREAK) return { stageIdx, streak, advanced: false, done: false };
  if (stageIdx >= LADDER_STAGES.length - 1) return { stageIdx, streak: 0, advanced: false, done: true };
  return { stageIdx: stageIdx + 1, streak: 0, advanced: true, done: false };
}
