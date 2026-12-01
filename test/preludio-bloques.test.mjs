import test from 'node:test';
import assert from 'node:assert/strict';
import { chordsOf, chordName, movement, movementText, blockScore, IDEAS } from '../js/preludio-bloques.js';
import { bachPrelude } from '../js/bach-prelude.js';
import { validateScore } from '../js/model.js';

const score = bachPrelude.versions[0].score;
const chords = chordsOf(score);

test('un acorde por compás y arranca/termina en Do', () => {
  assert.equal(chords.length, 35);
  assert.equal(chordName(chords[0]), 'Do');
  assert.equal(chordName(chords[34]), 'Do');
});
test('los cuatro primeros compases son I – ii7 – V7 – I', () => {
  assert.deepEqual([0, 1, 2, 3].map((i) => chordName(chords[i])), ['Do', 'Rem7/Do', 'Sol7/Si', 'Do']);
});
test('movement: lo que no cambia se queda y los pasos son chicos', () => {
  const m = movement(chords[0], chords[1]);
  assert.ok(m.stay.length >= 1);
  assert.ok(m.moves.every((x) => x.from == null || x.to == null || Math.abs(x.semis) <= 4));
  const m3 = movement(chords[1], chords[2]);
  assert.equal(m3.stay.length, 3);
});
test('movementText del primer compás y de un cambio', () => {
  assert.match(movementText(null, chords[0]), /tónica/);
  assert.match(movementText(chords[1], chords[2]), /quedan 3 notas quietas/);
});
test('blockScore es una partitura válida con un acorde por compás', () => {
  const b = blockScore(score);
  assert.equal(b.measures.length, 35);
  assert.deepEqual(validateScore(b).ok !== false, true);
  assert.equal(b.measures[0].rh[0].d, 'w');
});
test('hay ideas de la clase', () => { assert.ok(IDEAS.length >= 4); });
