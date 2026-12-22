import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, createRng, LIMITS } from '../runtime/match.js';
import * as rules from '../templates/batonnets/rules.js';

const manifest = { minPlayers: 2, maxPlayers: 2, turnSeconds: 30 };
const players = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
const make = (over = {}) => createMatch({ id: 'm', manifest, rules, players, seed: 's', now: 0, ...over });
let n = 0;
const move = (match, seat, count, now = 0, extra = {}) =>
  match.play(seat, { action: { type: 'take', count }, clientActionId: `action-${++n}`, expectedVersion: match.version, ...extra }, now);

test('les joueurs alternent jusqu’à la victoire', () => {
  const match = make();
  [3, 3, 3, 3, 3].forEach((count, i) => assert.equal(move(match, i % 2, count, i * 1000).ok, true));
  assert.deepEqual(match.outcome, { winners: [0], draw: false });
  assert.equal(move(match, 1, 1, 9000).error, 'match_over');
});

test('refus : hors tour, coup illégal, version périmée, inconnu', () => {
  const match = make();
  assert.equal(move(match, 1, 1).error, 'not_your_turn');
  assert.equal(move(match, 0, 9).error, 'illegal_action');
  assert.equal(move(match, 0, 1, 0, { expectedVersion: 0 }).error, 'version_conflict');
  assert.equal(move(match, 7, 1).error, 'not_a_player');
  assert.equal(match.version, 1);
});

test('un coup renvoyé n’est appliqué qu’une fois', () => {
  const match = make();
  const params = { action: { type: 'take', count: 2 }, clientActionId: 'meme-action', expectedVersion: 1 };
  assert.deepEqual(match.play(0, params, 0), match.play(0, params, 5000));
  assert.equal(match.snapshot(0, 0).view.sticks, 13);
});

test('limites de débit et de taille', () => {
  const match = make();
  for (let i = 0; i < LIMITS.actionsPerSecond; i++) move(match, 1, 1);
  assert.equal(move(match, 1, 1).error, 'rate_limited');
  const big = { action: 'x'.repeat(LIMITS.actionBytes), clientActionId: 'trop-gros-1', expectedVersion: 1 };
  assert.equal(match.play(0, big, 0).error, 'too_large');
});

test('temps écoulé : la règle joue ; sans règle, forfait', () => {
  const match = make();
  assert.equal(match.tick(29_999), false);
  assert.equal(match.tick(30_000), true);
  assert.equal(match.snapshot(0, 0).view.sticks, 14);
  const strict = make({ rules: { ...rules, timeout: undefined } });
  strict.tick(30_000);
  assert.deepEqual(strict.outcome, { winners: [1], draw: false, reason: 'forfeit' });
});

test('coupure : la reconnexion dans le délai sauve la partie, sinon forfait', () => {
  const slow = { ...manifest, turnSeconds: 300 };
  const match = make({ manifest: slow });
  match.setConnected(1, false, 0);
  assert.equal(match.snapshot(0, 0).players[1].connected, false);
  match.setConnected(1, true, 10_000);
  match.tick(70_000);
  assert.equal(match.outcome, null);
  // Les absences s'additionnent : il reste 170 des 180 secondes.
  match.setConnected(1, false, 80_000);
  match.tick(249_000);
  assert.equal(match.outcome, null);
  match.tick(250_000);
  assert.deepEqual(match.outcome.winners, [0]);
});

test('une règle qui plante ou modifie l’état puis refuse ne change rien', () => {
  const broken = { ...rules, apply: (state) => { state.sticks = 0; return { refuse: 'non' }; } };
  const match = make({ rules: broken });
  assert.equal(move(match, 0, 1).error, 'illegal_action');
  assert.equal(match.snapshot(0, 0).view.sticks, 15);
  const crash = make({ rules: { ...rules, apply: () => { throw new Error('x'); } } });
  assert.equal(move(crash, 0, 1).error, 'rules_error');
});

test('chaque joueur ne voit que sa vue ; la graine ne sort pas', () => {
  const hidden = { ...rules, setup: (s, rng) => ({ ...rules.setup(), hands: s.map(() => rng.die()) }), view: (st, seat) => ({ mine: st.hands[seat] }) };
  const match = make({ rules: hidden, seed: 'secret-seed' });
  assert.deepEqual(Object.keys(match.snapshot(0, 0).view), ['mine']);
  assert.doesNotMatch(JSON.stringify(match.snapshot(0, 0)), /secret-seed|hands/);
});

test('tirages : reproductibles et dans les bornes', () => {
  const a = createRng('g'), b = createRng('g');
  const rolls = Array.from({ length: 200 }, () => a.die());
  assert.deepEqual(rolls, Array.from({ length: 200 }, () => b.die()));
  assert.equal(new Set(rolls).size, 6);
  assert.ok(rolls.every((r) => r >= 1 && r <= 6));
  assert.deepEqual([...a.shuffle([1, 2, 3, 4])].sort(), [1, 2, 3, 4]);
});
