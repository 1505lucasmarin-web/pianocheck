# Auditoría de PianoCheck (2026-12-01)

Basada en la lectura del código (≈18.800 líneas de JS, 41 archivos de test). Lo que afirma sobre fps, latencia o sensación en el teclado es **hipótesis**: no se midió en el equipo real. No se leyeron `render.js` ni `listen.js` línea por línea.

## 1. Diagnóstico: Top 5

1. **Se evalúa solo qué nota y cuándo.** La velocity solo existe en `capture.js` y en la transcripción; no evalúa nada. Articulación: `hold.js` y `takes.js` cubren algo, sin evaluación por frase. La digitación se sugiere (`fingering.js`) pero no se puede verificar por MIDI. El pedal CC64 solo decide cuándo termina una nota sostenida.
2. **"Te espero" enseña notas sueltas, no música.** `engine.js` es una máquina de estados que espera. "A pulso" y Pro existen pero son opcionales y "Te espero" es el default.
3. **Registro, no práctica deliberada.** Hay tomas, comparador, racha y tiempo. No hay repetición espaciada, cola de compases a repasar ni escalera manos separadas → juntas → tempo. `mistakes.js` agrupa errores solo dentro de una toma.
4. **Todo importación, poco currículo.** OMR, transcripción, IA, PDF y links pesan mucho; la enseñanza son tres lecciones de teoría. No hay lectura a primera vista.
5. **`app.js` es un monolito de ~4.000 líneas con estado global** (`practiceMode`, `session`, `pulseRun`, `takeRec`, `holds`, `listenSnap`, `pendingStartT`, `countTimer`, `holdRaf`…). El núcleo (`engine`, `timing`, `takes`, `theory`) está bien separado y testeado; lo frágil es el pegamento.

## 2. Mejoras pedagógicas

- **Velocity y legato como métrica post-toma**: desvío de velocity por compás respecto de una marca (`p/mf/f`) y solapamiento entre notas consecutivas. Mostrarlo después, no durante. Tocar `takes.js` y `progress-screen.js`.
- **Cola de repaso entre sesiones**: guardar por compás errores, titubeos y fecha del último limpio; Leitner simple (1, 3, 7 días) → "Hoy: compases 12–14 de X". Tocar `store.js` y `practice-time.js` / `progress.js`.
- **Escalera de práctica por pasaje con criterio de ascenso**: manos separadas → juntas lento → tempo objetivo; p. ej. 3 limpias seguidas al 70%, luego 80%. Conectar pasajes, loop y `lastBpm`, que ya existen.
- **Metrónomo inteligente**: sube el BPM tras N pasadas limpias y baja ante errores (`metronome.js` + `timing.js`).
- **Lectura a primera vista**: ejercicios de 2 compases, tonalidad y posición fijas, clave de sol y fa, sin ensayo previo y con pulso obligatorio; nivel según rendimiento. Reutilizar `theory.js` y `compose.js`.
- **Pulso como meta**: "Te espero" = descubrir, "A pulso" = objetivo de cada pieza, Pro = examen. Que sean etapas, no modos hermanos.
- **Feedback sin frustrar**: una sola cosa para mejorar por toma (el patrón más caro de `mistakes.js`).
- **Digitación honesta**: declarativa ("¿usaste esta digitación?") y solo en pasajes donde importa; no fingir verificación.

## 3. Refactoring y mejoras técnicas

- **Calibración de latencia**: test "tocá al clic" y restar el desfase mediano en `timing.js`. Hipótesis: la salida Web Audio en Android puede sumar 40–150 ms y sesgar todas las métricas de ritmo.
- **Reloj único**: mezcla de `performance.now()` y `ctx.currentTime`. Centralizar la conversión en `clock.js` (hoy en línea en `app.js` ~1994, ~2809, ~3876; `metronome.js` ya traduce bien).
- **Partir `app.js` por pantallas** (practice, library, review, theory, progress), cada una con su estado local y un bus de eventos chico. Empezar por practice.
- ~~**Micrófono (`pitch.js`, `mic.js`)**: no confiable en polifonía densa. Decidir: declarar "micrófono = melodía" o invertir en un modelo en tiempo real.~~ Decidido (2026-12-01): se declara el límite en vez de invertir en un modelo nuevo. La hoja de "Conectar piano" ahora avisa que el micrófono sigue bien una voz sola y puede confundirse con acordes; A pulso ya avisaba y pasa solo a "Te espero" con micrófono.
- ~~**Render (`render.js`, SVG propio)**: medir fps con una pieza densa antes de optimizar; si cae, separar capa estática de la partitura y capa de cursor/resaltados.~~ Medido (2026-12-01): `render.js` usa VexFlow, no SVG propio. Con `window.__pc.fps()` y el Preludio BWV 846 completo (35 compases, ambas manos) tocando rápido y sostenido, ~60 fps en una laptop (1% low ~57). No hace falta separar capas por ahora; falta remedir en el dispositivo real (tablet/celular).
- **Legibilidad a distancia**: modo "atril" con compases más grandes y menos por pantalla (a ~60–80 cm).
- ~~**Sobre-ingeniería**: el pipeline de importación es ~40% del código y no enseña; congelarlo hasta tener la parte pedagógica.~~ Decidido y congelado (2026-12-01, ver nota en `txflow.js`): no se agregan features nuevas a OMR, transcripción, IA, PDF ni links hasta que la parte pedagógica esté más resuelta (arreglar bugs ahí sigue bien). Esta auditoría ya resolvió gran parte de esa parte pedagógica (velocity/legato, feedback de una sola cosa, digitación declarativa, cola de repaso espaciada, escalera de práctica): tiene sentido revisar este congelamiento más adelante.
- ~~**Datos**: esquema versionado con migraciones explícitas en `store.js` (IndexedDB + Firebase).~~ Hecho (2026-12-01): `store.js` arma los stores versión por versión según `oldVersion` (v1 a v4 documentadas), con un lugar explícito para un backfill real si algún día hace falta uno (hasta ahora todos los cambios de forma se resolvieron con valores por defecto al leer). Probado migrando una base real de v3 a v4: no se pierden datos. Firebase/Firestore (`sync-core.js`) queda documentado con el mismo criterio, sin cambios de código: un campo nuevo se lee con su default en el dispositivo que todavía no lo tiene.

## 4. Quick wins vs. apuestas grandes

| | Esta semana | Reestructura |
|---|---|---|
| Pedagogía | Velocity/legato post-toma; "una sola cosa para mejorar"; pulso como default; digitación declarativa | Cola de repaso espaciada; escalera de práctica guiada; módulo de lectura a primera vista |
| Técnica | Calibración de latencia; `clock.js`; medir fps | Partir `app.js`; decisión sobre micrófono polifónico; esquema versionado |

**Prioridad sugerida**: la cola de repaso con criterios de ascenso.
