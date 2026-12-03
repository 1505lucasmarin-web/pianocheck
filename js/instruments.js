// Registro de instrumentos/voces del piano MIDI (mensaje Program Change, 0xC0). Lógica pura, sin DOM ni almacenamiento.
// names: { "<programa 0-127>": "nombre puesto por el usuario" }. usage: { "<programa>": { count, lastUsed } }.
// La mayoría de los teclados numeran sus voces desde 1 en la pantalla pero mandan el programa MIDI desde 0;
// por eso `display` (lo que se le muestra al usuario) es siempre `program + 1`.

export const MAX_NAME = 40;

/** Nombre saneado (espacios colapsados, recortado) o null si quedó vacío. */
export function sanitizeName(s) {
  const t = String(s || "").replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
  return t || null;
}

/** Suma un uso del programa (0-127). Devuelve un objeto `usage` nuevo; el original no se toca. */
export function touchUsage(usage, program, now = Date.now()) {
  if (!Number.isInteger(program) || program < 0 || program > 127) return usage || {};
  const cur = (usage && usage[program]) || { count: 0, lastUsed: 0 };
  return { ...(usage || {}), [program]: { count: cur.count + 1, lastUsed: now } };
}

/** Todo lo que se conoce de un programa (0-127): nombre, veces usado, última vez.
 * `defaults` (opcional): nombres de fábrica por programa (p.ej. FP_30X_TONES), usados sólo si el usuario no puso uno propio. */
export function infoOf(names, usage, program, defaults) {
  const u = (usage && usage[program]) || null;
  const own = names && names[program];
  const name = own || (defaults && defaults[program]) || null;
  return { program, display: program + 1, name, isDefault: !own && !!name, count: (u && u.count) || 0, lastUsed: (u && u.lastUsed) || 0 };
}

/** Texto a mostrar: el nombre (propio o de fábrica), o "Programa N" si todavía no se sabe nada. */
export const labelOf = (info) => (info && info.name) || `Programa ${info ? info.display : "?"}`;

/** Lista de todos los programas con nombre o uso registrado, el más usado primero. */
export function rankedList(names, usage, defaults) {
  const progs = new Set([...Object.keys(names || {}), ...Object.keys(usage || {})].map(Number));
  return [...progs].filter((p) => Number.isInteger(p) && p >= 0 && p <= 127)
    .map((p) => infoOf(names, usage, p, defaults))
    .sort((a, b) => b.count - a.count || b.lastUsed - a.lastUsed || a.program - b.program);
}

/**
 * Lista de sonidos de fábrica del Roland FP-30X, en el mismo orden del panel (Piano, E.Piano, Other), según
 * el manual del usuario (tabla "Selecting a Sound"). El Program Change real de cada uno no está confirmado
 * (el "MIDI Implementation" de Roland, que sí lo tendría, no es de acceso público): se asume que coinciden
 * con este orden (programa 1 a 35), que es la convención más común en los teclados Roland. Si un nombre no
 * coincide con lo que de verdad suena, renombralo desde la app: lo tuyo manda y queda guardado igual.
 */
export const FP_30X_TONES = [
  "Grand Piano 1", "Grand Piano 2", "Grand Piano 3", "Ragtime Piano", "Harpsichord 1", "Harpsichord 2",
  "E.Piano 1", "E.Piano 2", "E.Piano 3", "Clav.", "Vibraphone", "Celesta", "Synth Bell",
  "Strings 1", "Strings 2", "Harp", "Jazz Organ 1", "Jazz Organ 2", "Church Organ 1", "Church Organ 2",
  "Accordion", "Choir 1", "Choir 2", "Choir 3", "Jazz Scat", "Synth Pad", "Nylon-str.Gt", "Steel-str.Gt",
  "Decay Strings", "Decay Choir", "Decay Choir Pad", "Acoustic Bass", "A.Bass + Cymbal", "Fingered Bass", "Thum Voice",
];
