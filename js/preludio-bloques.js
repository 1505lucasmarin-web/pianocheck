// Lección "El Preludio en bloques" (clase del 30/11): el Preludio BWV 846 se estudia primero como una sucesión de
// acordes (todas las notas del compás juntas) y se mira qué se mueve y qué se queda quieto al pasar de uno a otro.
// Todo puro: sale de la partitura incluida, sin datos nuevos.
import { keyToMidi, midiToKey } from './model.js';

const NAMES = ['Do', 'Do♯', 'Re', 'Mi♭', 'Mi', 'Fa', 'Fa♯', 'Sol', 'La♭', 'La', 'Si♭', 'Si'];
export const pcLabel = (midi) => NAMES[((midi % 12) + 12) % 12];
export const noteLabel = (midi) => `${pcLabel(midi)}${Math.floor(midi / 12) - 1}`;

// Plantillas por intervalos desde la fundamental (clases de altura).
const TEMPLATES = [
  [[0, 4, 7], ''], [[0, 3, 7], 'm'], [[0, 3, 6], ' dim'],
  [[0, 4, 7, 10], '7'], [[0, 3, 7, 10], 'm7'], [[0, 3, 6, 10], 'm7(♭5)'], [[0, 3, 6, 9], ' dim7'], [[0, 4, 7, 11], 'M7'],
  [[0, 2, 4, 7], 'add9'], [[0, 2, 3, 7], 'madd9'], [[0, 4, 7, 9], '6'], [[0, 3, 7, 9], 'm6'], [[0, 4, 7, 10, 2], '9'],
];

/** Nombre del acorde con la nota más grave como bajo ("Do", "Re m7/Do", "Sol7/Si"). Si no reconoce la forma, devuelve el bajo solo. */
export function chordName(midis) {
  const ms = [...new Set(midis)].sort((a, b) => a - b);
  if (!ms.length) return '';
  const bass = ms[0];
  const pcs = [...new Set(ms.map((m) => ((m % 12) + 12) % 12))];
  let best = null;
  for (const root of pcs) {
    const rel = new Set(pcs.map((p) => (p - root + 12) % 12));
    for (const [iv, suf] of TEMPLATES) {
      if (iv.length !== rel.size || !iv.every((x) => rel.has(x))) continue;
      const score = (root === bass % 12 ? 10 : 0) - iv.length;
      if (!best || score > best.score) best = { root, suf, score };
    }
  }
  if (!best) return `${pcLabel(bass)} (bajo)`;
  const base = NAMES[best.root] + best.suf;
  return best.root === ((bass % 12) + 12) % 12 ? base : `${base}/${pcLabel(bass)}`;
}

/** Notas (midi, sin repetir, de grave a agudo) que suenan en cada compás de la partitura. */
export function chordsOf(score) {
  return (score.measures || []).map((m) => {
    const set = new Set();
    for (const h of ['rh', 'lh']) for (const ev of m[h] || []) for (const k of ev.k || []) set.add(keyToMidi(k));
    return [...set].sort((a, b) => a - b);
  });
}

const MAX_STEP = 4;   // más que una tercera mayor ya no es 'moverse', es otra nota
/** Qué se queda y qué se mueve al pasar de un acorde a otro: cada nota que sale se empareja con la entrante más cercana. */
export function movement(prev, next) {
  const stay = prev.filter((m) => next.includes(m));
  const out = prev.filter((m) => !next.includes(m));
  const inn = next.filter((m) => !prev.includes(m));
  const moves = [];
  const free = inn.slice();
  const left = [];
  for (const f of out) {
    let bi = -1;
    free.forEach((t, i) => { if (Math.abs(t - f) <= MAX_STEP && (bi < 0 || Math.abs(t - f) < Math.abs(free[bi] - f))) bi = i; });
    if (bi < 0) { left.push(f); continue; }
    const t = free.splice(bi, 1)[0];
    moves.push({ from: f, to: t, semis: t - f });
  }
  for (const f of left) moves.push({ from: f, to: null, semis: 0 });
  for (const t of free) moves.push({ from: null, to: t, semis: 0 });
  return { stay, moves };
}

/** Texto corto: "Se quedan 2 notas · Re4 baja 2 semitonos → Do4". */
export function movementText(prev, next) {
  if (!prev) return 'Es el acorde de partida: la tónica.';
  const { stay, moves } = movement(prev, next);
  const parts = [stay.length ? `Se ${stay.length === 1 ? 'queda' : 'quedan'} ${stay.length} ${stay.length === 1 ? 'nota' : 'notas'} quieta${stay.length === 1 ? '' : 's'}` : 'No queda ninguna nota quieta'];
  for (const m of moves) {
    if (m.from == null) parts.push(`entra ${noteLabel(m.to)}`);
    else if (m.to == null) parts.push(`sale ${noteLabel(m.from)}`);
    else {
      const n = Math.abs(m.semis);
      parts.push(`${noteLabel(m.from)} ${m.semis < 0 ? 'baja' : 'sube'} ${n} ${n === 1 ? 'semitono' : 'semitonos'} → ${noteLabel(m.to)}`);
    }
  }
  return parts.join(' · ');
}

/** Partitura "en bloque": un acorde por compás (redonda), mano izquierda por debajo de Do central, derecha por encima. */
export function blockScore(score) {
  const chords = chordsOf(score);
  const rest = [{ k: [], d: 'w' }];
  const measures = chords.map((c) => {
    const lh = c.filter((m) => m < 60).map(midiToKey), rh = c.filter((m) => m >= 60).map(midiToKey);
    return { rh: rh.length ? [{ k: rh, d: 'w' }] : rest, lh: lh.length ? [{ k: lh, d: 'w' }] : rest };
  });
  return { ...score, id: `${score.id}-bloques`, title: `${score.title} · en bloques`, measures };
}

/** Las tres ideas de la clase, para la pantalla "Mirar". */
export const IDEAS = [
  { t: 'La tónica es el hogar', p: 'El acorde de tónica (el I, Do en Do mayor) es el que se siente resolutivo, sin tensión. La obra empieza y termina ahí. En el medio sale a otros lados (modulación) y vuelve a casa.' },
  { t: 'Primero los acordes, después el arpegio', p: 'Antes de tocar las notas sueltas, tocá todas las notas del compás juntas. Así ves el mapa armónico y aprendés dónde van los dedos.' },
  { t: 'Se mueve lo mínimo', p: 'Al pasar de un acorde al siguiente casi todo se queda quieto; cambia una o dos notas, y por saltos chicos. Si estás saltando mucho, algo está mal.' },
  { t: 'Dedos como columnas', p: 'Muñeca suelta, dedos firmes como columnas. Si te pasás del eje central, mové la mano entera en vez de doblar la muñeca. Suena mejor y cansa menos.' },
];

/** Plan de práctica en paralelo con la clase: de los acordes al arpegio. */
export const PLAN = [
  'Mirar: recorré los compases 1–4 y fijate qué notas se quedan y cuáles se mueven.',
  'Tocá el acorde: los 35 compases en bloque, mano derecha sola y después izquierda sola.',
  'Los dos compases siguientes a la vez: acorde en bloque, y después el mismo compás en arpegio, lento.',
  'Práctica con la partitura incluida: de a 4 compases, con metrónomo lento y sin mirar el teclado.',
];
export const SOURCES = [
  { t: 'Piano Street: tips para el Preludio BWV 846', u: 'https://www.pianostreet.com/bach-sheet-music/wtc-1/prelude-fugue-bwv-846-1.htm' },
  { t: 'Informance: estudiar por bloques (Preludio en Do)', u: 'https://www.informance.biz/store/piano-teachers-course/33-anyone-can-improvise' },
  { t: 'Robert Estrin: practicar con acordes primero', u: 'https://virtualsheetmusic.com/experts/robert/chords-practice' },
];
