import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMatch } from '../runtime/match.js';
import * as rules from '../games/morpion-1.0.3/rules.js';

const manifest = JSON.parse(readFileSync(new URL('../games/morpion-1.0.3/flok.game.json', import.meta.url), 'utf8'));
const players = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
const make = () => createMatch({ id: 'm', manifest, rules, players, seed: 's', now: 0 });
let n = 0;
let t = 0;
const act = (match, seat, action) => match.play(seat, { action, clientActionId: `act-${String(++n).padStart(6, '0')}`, expectedVersion: match.version }, (t += 1000));
const place = (match, seat, cell) => act(match, seat, { type: 'place', cell });
const view = (match, seat = 0) => match.snapshot(seat, t).view;

/** Une manche gagnée par `seat` (le premier joueur de la manche gagne en 3 coups). */
function wonRound(match, first) {
  const other = 1 - first;
  const cells = first === 0 ? [0, 1, 2] : [0, 1, 2];
  const foes = [3, 4];
  for (let i = 0; i < 3; i++) {
    assert.equal(place(match, first, cells[i]).ok, true);
    if (i < 2) assert.equal(place(match, other, foes[i]).ok, true);
  }
}

test('le paquet est conforme : trois manches, deux joueurs, 45 s', () => {
  assert.equal(manifest.gameId, 'morpion');
  assert.deepEqual([manifest.minPlayers, manifest.maxPlayers, manifest.turnSeconds], [2, 2, 45]);
});

test('manche gagnée : ligne, score, entre-manches, puis le joueur suivant ouvre la manche', () => {
  const match = make();
  wonRound(match, 0);
  const v = view(match);
  assert.equal(v.phase, 'between');
  assert.deepEqual(v.winningLine, [0, 1, 2]);
  assert.deepEqual(v.scores, [1, 0]);
  assert.equal(act(match, 0, { type: 'next_round' }).error, 'not_your_turn'); // c'est au siège 1 d'ouvrir
  assert.equal(act(match, 1, { type: 'next_round' }).ok, true);
  assert.equal(view(match).round, 2);
  assert.deepEqual(view(match).board, Array(9).fill(null));
  assert.deepEqual(match.snapshot(0, t).turn, [1]);
});

test('partie complète : 3 manches, le premier alterne 0, 1, 0, victoire au total des manches', () => {
  const match = make();
  wonRound(match, 0);                     // manche 1 : siège 0 gagne
  act(match, 1, { type: 'next_round' });
  wonRound(match, 1);                     // manche 2 : siège 1 gagne
  act(match, 0, { type: 'next_round' });
  wonRound(match, 0);                     // manche 3 : siège 0 gagne
  assert.deepEqual(match.outcome.winners, [0]);
  assert.equal(match.outcome.draw, false);
  assert.deepEqual(match.outcome.scores, { 0: 2, 1: 1 });
  assert.deepEqual(match.snapshot(1, t).turn, []);
  assert.equal(place(match, 0, 8).error, 'match_over');
});

test('égalité sur les manches = match nul', () => {
  const match = make();
  wonRound(match, 0);
  act(match, 1, { type: 'next_round' });
  wonRound(match, 1);
  act(match, 0, { type: 'next_round' });
  // manche 3 nulle : X O X / X O O / O X X
  const order = [[0, 0], [1, 1], [0, 2], [1, 4], [0, 3], [1, 5], [0, 7], [1, 6], [0, 8]];
  // 0:X 1:O 2:X 3:X 4:O 5:O 6:O 7:X 8:X
  for (const [seat, cell] of order) assert.equal(place(match, seat, cell).ok, true, `siège ${seat} case ${cell}`);
  assert.equal(match.outcome.draw, true);
  assert.deepEqual(match.outcome.winners, []);
});

test('refus : case occupée, case hors plateau, coup inconnu, hors tour, action pendant l’entre-manches', () => {
  const match = make();
  assert.equal(place(match, 0, 4).ok, true);
  assert.equal(place(match, 1, 4).error, 'illegal_action');
  assert.equal(place(match, 1, 9).error, 'illegal_action');
  assert.equal(place(match, 1, 1.5).error, 'illegal_action');
  assert.equal(act(match, 1, { type: 'tricher' }).error, 'illegal_action');
  assert.equal(place(match, 0, 5).error, 'not_your_turn');
  const b = make();
  wonRound(b, 0);
  assert.equal(place(b, 1, 5).error, 'illegal_action'); // entre-manches : seul « next_round » est permis
});

test('un coup renvoyé après coupure n’est appliqué qu’une fois', () => {
  const match = make();
  const params = { action: { type: 'place', cell: 4 }, clientActionId: 'meme-coup-1', expectedVersion: match.version };
  const first = match.play(0, params, 1000);
  assert.deepEqual(match.play(0, params, 9000), first);
  assert.deepEqual(view(match).board.filter((c) => c !== null), [0]);
});

test('délai de tour dépassé en jeu : forfait ; entre les manches : la manche suivante démarre', () => {
  const m1 = make();
  place(m1, 0, 0);
  assert.equal(m1.tick(t + 44_999), false);
  assert.equal(m1.tick(t + 45_000), true);
  assert.equal(m1.outcome.reason, 'forfeit');
  assert.deepEqual(m1.outcome.winners, [0]);

  const m2 = make();
  wonRound(m2, 0);
  const at = t + 45_000;
  m2.tick(at);
  assert.equal(view(m2).round, 2);
  assert.equal(m2.outcome, null);
});

test('coupure > 3 min : l’adversaire gagne', () => {
  const m2 = make();
  m2.setConnected(1, false, 0);
  m2.tick(181_000);
  assert.deepEqual(m2.outcome.winners, [0]);
});

test('setup refuse un autre nombre de sièges', () => {
  assert.throws(() => rules.setup([0]));
  assert.throws(() => rules.setup([0, 1, 2]));
});

test('1.0.3 : le coup s’affiche tout de suite, sans message de validation visible', () => {
  const source = readFileSync(new URL('../games/morpion-1.0.3/game.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /Validation du serveur/);
  assert.match(source, /applyRules\(/); // projection locale par les mêmes règles que le serveur
});
