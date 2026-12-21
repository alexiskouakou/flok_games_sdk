import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, writeFile, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateGame } from '../tools/validate.js';
import { startSimulator } from '../simulator/server.js';

const template = fileURLToPath(new URL('../templates/batonnets', import.meta.url));

async function copy() {
  const dir = await mkdtemp(join(tmpdir(), 'flok-'));
  await cp(template, dir, { recursive: true });
  return dir;
}

test('le gabarit est conforme', async () => {
  assert.deepEqual(await validateGame(template), []);
});

test('réseau externe et hasard direct sont refusés', async () => {
  const net = await copy();
  await appendFile(join(net, 'game.js'), "\nfetch('https://exemple.test/x');\n");
  assert.match((await validateGame(net)).join(), /adresse externe/);
  const dice = await copy();
  await appendFile(join(dice, 'rules.js'), '\nconst d = Math.random();\n');
  assert.match((await validateGame(dice)).join(), /Math\.random/);
});

test('une illustration du pack commun absente du pack est refusée, une présente passe', async () => {
  const bad = await copy();
  await appendFile(join(bad, 'game.js'), "\nconst a = '/games/_shared/1.0/shared/results/trophee_inconnu.webp';\n");
  assert.match((await validateGame(bad)).join(), /trophee_inconnu/);
  const good = await copy();
  await appendFile(join(good, 'game.js'), "\nconst a = '/games/_shared/1.0/shared/results/victory_trophy.webp';\nconst t = '/games/_shared/1.0/theme.css';\n");
  assert.deepEqual(await validateGame(good), []);
});

test('seules les formes d’export comprises par le serveur passent', async () => {
  const dir = await copy();
  await appendFile(join(dir, 'rules.js'), '\nexport default {};\n');
  assert.match((await validateGame(dir)).join(), /forme d’export/);
});

test('manifeste incomplet refusé', async () => {
  const dir = await copy();
  const manifest = JSON.parse(await readFile(join(dir, 'flok.game.json'), 'utf8'));
  await writeFile(join(dir, 'flok.game.json'), JSON.stringify({ ...manifest, maxPlayers: 9, turnSeconds: 1 }));
  assert.equal((await validateGame(dir)).length, 2);
});

test('genre et durée : facultatifs, contrôlés quand ils sont là', async () => {
  const dir = await copy();
  const manifest = JSON.parse(await readFile(join(dir, 'flok.game.json'), 'utf8'));
  const write = (extra) => writeFile(join(dir, 'flok.game.json'), JSON.stringify({ ...manifest, ...extra }));
  await write({ category: 'reflexion', durationMinutes: [2, 5] });
  assert.deepEqual(await validateGame(dir), []);
  await write({ category: 'populaire', durationMinutes: [5, 2] });
  assert.equal((await validateGame(dir)).length, 2);
});

test('simulateur : partie, CSP sans réseau, sortie du dossier interdite', async (t) => {
  const sim = await startSimulator({ gameDir: template, port: 0 });
  t.after(() => sim.close());
  const rpc = async (seat, method, params) => (await fetch(`${sim.url}api/rpc`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seat, method, params }),
  })).json();

  const hello = await rpc(0, 'ready');
  assert.equal(hello.result.player.name, 'Awa');
  const played = await rpc(0, 'match.play', { action: { type: 'take', count: 3 }, clientActionId: 'coup-numero-1', expectedVersion: 1 });
  assert.equal(played.result.snapshot.view.sticks, 12);
  assert.equal((await rpc(1, 'match.sync')).result.snapshot.view.sticks, 12);

  const { gamePort } = await (await fetch(`${sim.url}api/config`)).json();
  const game = `http://127.0.0.1:${gamePort}`;
  assert.notEqual(`${game}/`, sim.url);
  const page = await fetch(`${game}/index.html`);
  assert.match(page.headers.get('content-security-policy'), /connect-src 'none'/);
  assert.equal((await fetch(`${game}/flok-games.js`)).status, 200);
  assert.notEqual((await fetch(`${game}/..%2f..%2fpackage.json`)).status, 200);
  assert.equal((await fetch(`${game}/api/config`)).status, 404);
});
