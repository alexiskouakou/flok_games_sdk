/** Ce que Flok fait, le kit doit le faire : un jeu qui passe ici passe en production. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, appendFile, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { validateGame } from '../tools/validate.js';
import { startSimulator } from '../simulator/server.js';
import { packageGame } from '../tools/package.js';
import { createMatch } from '../runtime/match.js';
import { loadRules } from '../runtime/load.js';

const template = fileURLToPath(new URL('../templates/batonnets', import.meta.url));
const manifest = JSON.parse(await readFile(join(template, 'flok.game.json'), 'utf8'));

async function copy() {
  const dir = await mkdtemp(join(tmpdir(), 'flok-'));
  await cp(template, dir, { recursive: true });
  return dir;
}

const start = async () => createMatch({
  id: 'm', manifest, rules: await loadRules(join(template, 'rules.js')),
  players: [{ id: 'a', name: 'Awa' }, { id: 'b', name: 'Koffi' }], seed: 's', now: 0,
});

test('les règles ne voient que ce que le serveur leur donne', async () => {
  const dir = await copy();
  await appendFile(join(dir, 'rules.js'), '\nstructuredClone({});\n');
  assert.match((await validateGame(dir)).join(), /structuredClone/);
});

test('absence : pause après 10 s, temps de tour gelé, forfait après 3 minutes cumulées', async () => {
  const match = await start();
  match.setConnected(1, false, 1_000);
  match.tick(5_000);
  assert.equal(match.snapshot(0, 5_000).pause, undefined);
  match.tick(11_000);
  const paused = match.snapshot(0, 11_000);
  assert.equal(paused.pause.by, 1);
  assert.equal(paused.deadline, null);
  assert.equal(paused.pause.remainingMs, 29_000);
  assert.deepEqual(match.play(0, { action: { type: 'take', count: 1 }, clientActionId: 'coup-en-pause', expectedVersion: paused.version }, 12_000), { ok: false, error: 'match_paused' });

  match.setConnected(1, true, 101_000);
  const back = match.snapshot(0, 101_000);
  assert.equal(back.pause, undefined);
  assert.equal(back.deadline, 101_000 + 29_000);

  // Il reste 80 secondes d'absence à ce joueur.
  match.setConnected(1, false, 102_000);
  match.tick(180_000);
  assert.equal(match.outcome, null);
  match.tick(183_000);
  assert.deepEqual(match.outcome, { winners: [0], draw: false, reason: 'forfeit' });
});

test('plus personne : partie annulée, sans vainqueur', async () => {
  const match = await start();
  match.setConnected(0, false, 0);
  match.setConnected(1, false, 0);
  match.tick(181_000);
  const snapshot = match.snapshot(0, 181_000);
  assert.equal(snapshot.status, 'cancelled');
  assert.equal(snapshot.outcome, null);
});

test('partir quand l’autre a disparu ne coûte rien', async () => {
  const match = await start();
  match.setConnected(1, false, 0);
  match.tick(20_000);
  match.forfeit(0, 20_000);
  assert.equal(match.snapshot(0, 20_000).status, 'cancelled');
});

test('simulateur : thème, revanche, pack commun et aucun script en ligne', async (t) => {
  const sim = await startSimulator({ gameDir: template, port: 0 });
  t.after(() => sim.close());
  const rpc = async (seat, method, params) => (await fetch(`${sim.url}api/rpc`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seat, method, params }),
  })).json();

  assert.equal((await rpc(0, 'ready')).result.theme, 'light');
  assert.equal((await rpc(0, 'match.rematch', { action: 'request' })).error.code, 'match_not_finished');
  await fetch(`${sim.url}api/control`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command: 'forfeit', seat: 1 }) });
  const first = (await rpc(0, 'match.rematch', { action: 'request' })).result.snapshot;
  assert.deepEqual([first.rematch.status, first.rematch.requestedBy], ['pending', [0]]);
  const accepted = (await rpc(1, 'match.rematch', { action: 'request' })).result.snapshot;
  assert.equal(accepted.rematch.status, 'accepted');
  assert.notEqual(accepted.rematch.nextMatchId, accepted.matchId);
  assert.equal((await rpc(0, 'match.sync')).result.snapshot.matchId, accepted.rematch.nextMatchId);

  const { gamePort } = await (await fetch(`${sim.url}api/config`)).json();
  const game = `http://127.0.0.1:${gamePort}`;
  const image = await fetch(`${game}/games/_shared/1.0/shared/results/victory_trophy.webp`);
  assert.equal(image.status, 200);
  assert.equal((await fetch(`${game}/games/_shared/1.0/theme.css`)).status, 200);
  assert.equal((await fetch(`${game}/games/_shared/1.0/%2e%2e/%2e%2e/package.json`)).status, 404);
  const csp = (await fetch(`${game}/index.html`)).headers.get('content-security-policy');
  assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/);
});

test('contrôles de la console : type de fichier interdit', async () => {
  const dir = await copy();
  await writeFile(join(dir, 'notes.pdf'), 'x');
  assert.match((await validateGame(dir)).join(), /notes\.pdf/);
});

/** Relit les entrées d'une archive : de quoi vérifier ce que la console recevra. */
function unzip(buffer) {
  const files = {};
  for (let at = 0; buffer.readUInt32LE(at) === 0x04034b50;) {
    const size = buffer.readUInt32LE(at + 18);
    const name = buffer.toString('utf8', at + 30, at + 30 + buffer.readUInt16LE(at + 26));
    const data = buffer.subarray(at + 30 + name.length, at + 30 + name.length + size);
    files[name] = inflateRawSync(data).toString('utf8');
    at += 30 + name.length + size;
  }
  return files;
}

test('le paquet livré contient le jeu, sans le SDK ni les fichiers cachés', async () => {
  const dir = await copy();
  await writeFile(join(dir, '.DS_Store'), 'x');
  await writeFile(join(dir, 'flok-games.js'), 'copie locale');
  const out = await mkdtemp(join(tmpdir(), 'flok-zip-'));
  const path = await packageGame(dir, out);
  assert.match(path, /batonnets-1\.0\.0\.zip$/);
  const files = unzip(await readFile(path));
  assert.deepEqual(Object.keys(files).sort(), ['flok.game.json', 'game.js', 'index.html', 'rules.js', 'style.css']);
  assert.equal(files['rules.js'], await readFile(join(template, 'rules.js'), 'utf8'));
});

test('un jeu non conforme n’est pas empaqueté', async () => {
  const dir = await copy();
  await appendFile(join(dir, 'game.js'), "\nfetch('https://exemple.test');\n");
  await assert.rejects(packageGame(dir, dir), /adresse externe/);
});
