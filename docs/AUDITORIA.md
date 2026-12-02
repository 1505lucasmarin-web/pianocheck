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
- **Partir `app.js` por pantallas** (practice, library, review, theory, progress), cada una con su estado local y un bus de eventos chico.
  **Paso 1 hecho (2026-12-01): `library-screen.js`.** Se sacó la pantalla de biblioteca (inicio + "Mi biblioteca") a `js/library-screen.js`, mismo patrón de dependencias inyectadas que `progress-screen.js`/`teoria.js`. `app.js` bajó de 4.209 a 3.980 líneas. Probado en vivo a fondo (tarjetas, acciones, Mi biblioteca, biblioteca vacía): sin errores. Se eligió empezar por library (no por practice, como decía la sugerencia original) justamente porque no toca la máquina de estados de la práctica — un primer ejemplo más chico y seguro para validar el patrón en este código antes de ir a por lo grande.
  **Result y practice, sin resolver: quedaron para otra sesión, y resultaron más atados entre sí de lo que parecía leyendo el código.** Al mirar `showResult`/`showPulseResult` de cerca para planear el paso 2, se vio que leen y escriben directo el estado vivo de la práctica (`session`, `pulse`, `steps`, `current`, `hands`, `passage`, `metroBpm`, `lastRun`, `attemptSaved`, `lastTakeInfo`, `mistakes`, `errLog`…) y llaman de vuelta a funciones de práctica (`returnToPractice`, `runAction`, `resetSession`): no es un corte más chico y aparte de practice, es la MISMA máquina de estados. Conclusión: result y practice conviene sacarlos juntos, como una sola pantalla "practice" (que incluye su resultado), no en dos pasos separados.
  Plan para esa sesión (nombres y rangos de línea de `app.js` tal como quedaron después del paso 1; van a correrse un poco con cualquier cambio intermedio, conviene re-ubicarlos con grep antes de empezar):
  1. Mapear primero TODO lo que toca `session`/`pulse`/`pulseRun`/`steps`/`current`/`hands`/`passage`: es el núcleo real de la pantalla. Las secciones "práctica" (~1900–3200), "A pulso" (~2300–2500), "bucle" (~2800–2900), "resultado" (~3200–3500) y el "piano guía"/"hold" que dependen de la misma sesión. Son ~1.900 líneas en total.
  2. Armar la interfaz de dependencias ANTES de mover nada (como se hizo acá con el fork que catalogó library-screen.js): todas las funciones de otras pantallas que `practice` llama (`openReview`, `openProgress`, `openTaskSheet`, etc.) y los getters que hacen falta para estado mutable que vive afuera (`settings`, `screen`, `metro`, `midiConnected`, `mic`...).
  3. Mover todo junto a `js/practice-screen.js` de una vez (no en dos tandas): dado que result y practice comparten estado, dividirlos en dos commits dejaría un estado intermedio roto.
  4. Antes de mover: correr toda la suite (`node --test test/*.test.mjs`). Después de mover: probar en el navegador con el mismo rigor que esta sesión (`window.__pc`, sin service worker viejo en caché) — "Te espero" y "A pulso" completos, bucle, escalera, metrónomo inteligente, lectura a primera vista, tomas, cola de repaso, ya que todos cuelgan de este mismo estado.
- ~~**Micrófono (`pitch.js`, `mic.js`)**: no confiable en polifonía densa. Decidir: declarar "micrófono = melodía" o invertir en un modelo en tiempo real.~~ Decidido (2026-12-01): se declara el límite en vez de invertir en un modelo nuevo. La hoja de "Conectar piano" ahora avisa que el micrófono sigue bien una voz sola y puede confundirse con acordes; A pulso ya avisaba y pasa solo a "Te espero" con micrófono.
- ~~**Render (`render.js`, SVG propio)**: medir fps con una pieza densa antes de optimizar; si cae, separar capa estática de la partitura y capa de cursor/resaltados.~~ Medido (2026-12-01): `render.js` usa VexFlow, no SVG propio. Con `window.__pc.fps()` y el Preludio BWV 846 completo (35 compases, ambas manos) tocando rápido y sostenido, ~60 fps en una laptop (1% low ~57). No hace falta separar capas por ahora; falta remedir en el dispositivo real (tablet/celular).
- **Legibilidad a distancia**: modo "atril" con compases más grandes y menos por pantalla (a ~60–80 cm).
- ~~**Sobre-ingeniería**: el pipeline de importación es ~40% del código y no enseña; congelarlo hasta tener la parte pedagógica.~~ Decidido y congelado (2026-12-01, ver nota en `txflow.js`): no se agregan features nuevas a OMR, transcripción, IA, PDF ni links hasta que la parte pedagógica esté más resuelta (arreglar bugs ahí sigue bien). Esta auditoría ya resolvió gran parte de esa parte pedagógica (velocity/legato, feedback de una sola cosa, digitación declarativa, cola de repaso espaciada, escalera de práctica): tiene sentido revisar este congelamiento más adelante.
- ~~**Datos**: esquema versionado con migraciones explícitas en `store.js` (IndexedDB + Firebase).~~ Hecho (2026-12-01): `store.js` arma los stores versión por versión según `oldVersion` (v1 a v4 documentadas), con un lugar explícito para un backfill real si algún día hace falta uno (hasta ahora todos los cambios de forma se resolvieron con valores por defecto al leer). Probado migrando una base real de v3 a v4: no se pierden datos. Firebase/Firestore (`sync-core.js`) queda documentado con el mismo criterio, sin cambios de código: un campo nuevo se lee con su default en el dispositivo que todavía no lo tiene.

## 4. Quick wins vs. apuestas grandes

| | Esta semana | Reestructura |
|---|---|---|
| Pedagogía | ~~Velocity/legato post-toma~~ · ~~"una sola cosa para mejorar"~~ · ~~pulso como default~~ · ~~digitación declarativa~~ (todo hecho 2026-12-01) | ~~Cola de repaso espaciada~~ · ~~escalera de práctica guiada~~ · ~~módulo de lectura a primera vista~~ (todo hecho 2026-12-01) |
| Técnica | ~~Calibración de latencia~~ · ~~`clock.js`~~ · ~~medir fps~~ (todo hecho 2026-12-01) | ~~Decisión sobre micrófono polifónico~~ · ~~esquema versionado~~ · ~~Partir `app.js`: library-screen.js~~ (hechos 2026-12-01) · **Partir `app.js`: practice + result, juntos (pendiente, ver plan arriba)** |

**Prioridad sugerida**: la cola de repaso con criterios de ascenso. — Hecha (2026-12-01). De esta auditoría sólo queda la segunda mitad de partir `app.js` (practice + result); ver el plan de la sección 3.

## 5. Catálogo de piezas incluidas: ampliado con copyright vigente (2026-12-02)

A pedido explícito del usuario, se borró la restricción original de este documento ("No incluir partituras con
copyright en el repo público. Solo la obra incluida, el Preludio BWV 846 de Bach") y se sumaron 18 temas más al
catálogo de `js/pieces.js` (antes sólo dominio público), a partir de los PDF en `Codex/2026-12-02/des/outputs/Partituras`:
Gymnopédie n.1 (Satie, dominio público), y 17 temas con copyright vigente (Adele, Piazzolla, Billie Eilish, 3 de
Coldplay, Conan Gray, Daft Punk, Hans Zimmer, John Legend, John Lennon, Justin Hurwitz, Leonard Cohen, Patrick Watson,
The Beatles, Yann Tiersen, Yiruma). Tres PDF de la carpeta (Für Elise x2, Canon en Re) ya estaban cubiertos por piezas
existentes y no se duplicaron. Cada tema nuevo es el tema principal simplificado (8 compases, progresión de acordes
principal con una línea melódica orientativa en arpegios), escrito con el mismo `piece()`/DSL que el resto del
catálogo — ver la nota de honestidad en el encabezado de `pieces.js` sobre qué se cotejó contra el PDF de origen
(tonalidad/compás/tempo) y qué queda a confianza de memoria.
