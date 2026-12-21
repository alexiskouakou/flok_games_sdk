import test from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../sdk/flok-games.js';

function host(handlers) {
  let receive;
  const sent = [];
  const push = (message) => receive(JSON.stringify({ v: 1, ...message }));
  return {
    sent,
    push,
    transport: {
      listen: (cb) => { receive = cb; },
      send(text) {
        const request = JSON.parse(text);
        sent.push(request);
        queueMicrotask(() => {
          const answer = handlers[request.method]?.(request);
          if (answer) push({ kind: 'response', id: request.id, ...answer });
        });
      },
    },
  };
}
const snap = (version, extra = {}) => ({ matchId: 'm', version, status: 'active', outcome: null, ...extra });
const ready = () => ({ ok: true, result: { player: { id: 'a', name: 'A' }, snapshot: snap(1) } });
const options = (h) => ({ transport: h.transport, timeoutMs: 30, retryDelayMs: 1 });

test('un état en retard est ignoré ; la fin n’est annoncée qu’une fois', async () => {
  const h = host({ ready });
  const flok = await connect(options(h));
  const versions = [];
  let ends = 0;
  flok.match.on('state', (s) => versions.push(s.version));
  flok.match.on('end', () => ends++);
  h.push({ kind: 'event', event: 'state', data: snap(3) });
  h.push({ kind: 'event', event: 'state', data: snap(2) });
  const done = snap(4, { status: 'finished', outcome: { winners: [0] } });
  h.push({ kind: 'event', event: 'state', data: done });
  h.push({ kind: 'event', event: 'state', data: done });
  assert.deepEqual(versions, [1, 3, 4, 4]);
  assert.equal(ends, 1);
});

test('après coupure, le même identifiant de coup est renvoyé', async () => {
  let calls = 0;
  const h = host({ ready, 'match.play': () => (++calls < 3 ? { ok: false, error: { code: 'offline' } } : { ok: true, result: { snapshot: snap(2) } }) });
  const flok = await connect(options(h));
  assert.equal((await flok.match.play({ type: 'x' })).version, 2);
  const ids = h.sent.filter((r) => r.method === 'match.play').map((r) => r.params.clientActionId);
  assert.equal(ids.length, 3);
  assert.equal(new Set(ids).size, 1);
});

test('un refus n’est pas réessayé ; un conflit resynchronise', async () => {
  const h = host({ ready, 'match.play': () => ({ ok: false, error: { code: 'version_conflict' } }), 'match.sync': () => ({ ok: true, result: { snapshot: snap(5) } }) });
  const flok = await connect(options(h));
  await assert.rejects(flok.match.play({}), { code: 'version_conflict' });
  assert.equal(flok.match.snapshot.version, 5);
  assert.equal(h.sent.filter((r) => r.method === 'match.play').length, 1);
});

test('hôte muet : délai dépassé ; un seul coup à la fois', async () => {
  const h = host({ ready });
  const flok = await connect({ ...options(h), retries: 0 });
  const first = flok.match.play({});
  await assert.rejects(flok.match.play({}), { code: 'busy' });
  await assert.rejects(first, { code: 'timeout' });
});

test('discussion : le jeu demande à l’application de l’ouvrir et reçoit le nombre de non lus', async () => {
  const h = host({ ready, 'ui.openChat': () => ({ ok: true, result: {} }) });
  const flok = await connect(options(h));
  const counts = [];
  flok.on('chatUnread', (n) => counts.push(n));
  h.push({ kind: 'event', event: 'chatUnread', data: 3 });
  h.push({ kind: 'event', event: 'chatUnread', data: 0 });
  await flok.ui.openChat();
  assert.deepEqual(counts, [3, 0]);
  assert.equal(h.sent.at(-1).method, 'ui.openChat');
});

test('revanche : la demande part au pont et le nouvel état est appliqué', async () => {
  const h = host({
    ready,
    'match.rematch': (r) => ({ ok: true, result: { snapshot: snap(5, { status: 'finished', outcome: { winners: [0] }, rematch: { status: r.params.action === 'request' ? 'pending' : 'none' } }) } }),
  });
  const flok = await connect(options(h));
  const after = await flok.match.rematch();
  assert.equal(after.rematch.status, 'pending');
  assert.equal(h.sent.at(-1).params.action, 'request');
});

test('le kit applique le thème de Flok et masque l’en-tête du jeu', async () => {
  const { applyHostChrome } = await import('../sdk/flok-games.js');
  const appended = [];
  const rule = (mediaText) => ({ media: { mediaText } });
  const rules = [rule('(prefers-color-scheme: dark)'), rule('(prefers-color-scheme: light)'), rule('(min-width: 600px)')];
  const doc = {
    documentElement: { dataset: {}, style: {} },
    styleSheets: [{ cssRules: rules }],
    head: { appendChild: (el) => appended.push(el) },
    getElementById: (id) => appended.find((el) => el.id === id) ?? null,
    createElement: () => ({}),
  };

  applyHostChrome('light', doc);
  assert.equal(doc.documentElement.dataset.theme, 'light');
  assert.equal(rules[0].media.mediaText, 'not all'); // la règle « sombre » du jeu ne s'applique plus
  assert.equal(rules[1].media.mediaText, 'all');
  assert.equal(rules[2].media.mediaText, '(min-width: 600px)'); // les autres règles ne bougent pas
  assert.match(appended[0].textContent, /data-flok-header/);

  applyHostChrome('dark', doc);
  assert.equal(rules[0].media.mediaText, 'all');
  assert.equal(rules[1].media.mediaText, 'not all');
  assert.equal(appended.length, 1); // la feuille d'habillage n'est posée qu'une fois

  applyHostChrome('rose', doc); // thème inconnu : rien ne change
  assert.equal(doc.documentElement.dataset.theme, 'dark');
  applyHostChrome('light', undefined); // hors navigateur : sans effet
});
