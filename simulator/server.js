/**
 * Simulateur Flok : joue le rôle de l'application ET du serveur, à deux (ou
 * quatre) joueurs dans un navigateur. Développement local uniquement.
 *
 *   node simulator/server.js <dossier-du-jeu> [--port 8150] [--players 2]
 *
 * Le jeu est servi sur le port suivant : une origine à part, comme dans l'application.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMatch } from '../runtime/match.js';
import { loadRules } from '../runtime/load.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.woff2': 'font/woff2',
};
const NAMES = ['Awa', 'Koffi', 'Mariam', 'Yao'];

export async function startSimulator({ gameDir, port = 8150, playerCount }) {
  const root = resolve(gameDir);
  const manifest = JSON.parse(await readFile(join(root, 'flok.game.json'), 'utf8'));
  const rules = await loadRules(join(root, manifest.rules));
  const count = playerCount ?? manifest.minPlayers;
  const players = NAMES.slice(0, count).map((name, i) => ({ id: `joueur-${i + 1}`, name }));
  const streams = new Map();
  let match;
  let rounds = 0;
  let theme = 'light';
  // La revanche appartient à la partie finie ; la suivante la remplace.
  let rematch = { requestedBy: [], declinedBy: null };

  function newMatch() {
    rounds += 1;
    rematch = { requestedBy: [], declinedBy: null };
    match = createMatch({
      id: `partie-${rounds}-${randomBytes(4).toString('hex')}`,
      manifest, rules, players, seed: randomBytes(32).toString('hex'), now: Date.now(),
    });
  }

  /** L'instantané comme l'envoie Flok : la revanche s'y ajoute une fois la partie finie. */
  function snapshot(seat) {
    const state = match.snapshot(seat, Date.now());
    if (state.status !== 'finished') return state;
    const { requestedBy, declinedBy } = rematch;
    const status = declinedBy !== null ? 'declined' : requestedBy.length ? 'pending' : 'none';
    return { ...state, rematch: { status, requestedBy, declinedBy, nextMatchId: null } };
  }

  function askRematch(seat, action) {
    const state = match.snapshot(seat, Date.now());
    if (state.status !== 'finished') return { ok: false, error: { code: 'match_not_finished' } };
    if (action === 'request') {
      if (rematch.declinedBy !== null) return { ok: false, error: { code: 'rematch_declined' } };
      if (!rematch.requestedBy.includes(seat)) rematch.requestedBy.push(seat);
    } else if (action === 'cancel') rematch.requestedBy = rematch.requestedBy.filter((s) => s !== seat);
    else if (action === 'decline') rematch.declinedBy = seat;
    else return { ok: false, error: { code: 'bad_request' } };
    if (rematch.requestedBy.length < count) {
      broadcast();
      return { ok: true, result: { snapshot: snapshot(seat) } };
    }
    // Tout le monde a accepté : la partie finie annonce la suivante, puis le jeu l'ouvre.
    const previous = snapshot(seat);
    const asked = [...rematch.requestedBy];
    newMatch();
    const done = { ...previous, rematch: { status: 'accepted', requestedBy: asked, declinedBy: null, nextMatchId: snapshot(seat).matchId } };
    broadcast();
    return { ok: true, result: { snapshot: done } };
  }

  function broadcast() {
    for (const [seat, set] of streams) {
      const line = `data: ${JSON.stringify(snapshot(seat))}\n\n`;
      for (const res of set) res.write(line);
    }
  }

  const seatOf = (value) => {
    const seat = Number(value);
    return Number.isInteger(seat) && seat >= 0 && seat < count ? seat : null;
  };

  function rpc(seat, method, params) {
    const now = Date.now();
    if (method === 'ready') {
      return { ok: true, result: {
        player: { id: players[seat].id, name: players[seat].name }, locale: 'fr', theme,
        insets: { top: 0, right: 0, bottom: 0, left: 0 }, snapshot: snapshot(seat),
      } };
    }
    if (method === 'match.sync') return { ok: true, result: { snapshot: snapshot(seat) } };
    if (method === 'match.rematch') return askRematch(seat, params?.action);
    if (method === 'match.play') {
      const played = match.play(seat, params, now);
      if (!played.ok) return { ok: false, error: { code: played.error, message: played.reason } };
      broadcast();
      return { ok: true, result: { snapshot: snapshot(seat) } };
    }
    if (method === 'ui.requestExit') return { ok: true, result: {} };
    return { ok: false, error: { code: 'unknown_method' } };
  }

  function control(command, seat) {
    const now = Date.now();
    if (command === 'theme') { theme = theme === 'light' ? 'dark' : 'light'; return true; }
    if (command === 'new') newMatch();
    else if (command === 'forfeit' && seat !== null) match.forfeit(seat, now);
    else if ((command === 'offline' || command === 'online') && seat !== null) match.setConnected(seat, command === 'online', now);
    else return false;
    broadcast();
    return true;
  }

  async function body(req) {
    let text = '';
    for await (const chunk of req) {
      text += chunk;
      if (text.length > 16_384) throw new Error('trop grand');
    }
    return JSON.parse(text);
  }

  function json(res, status, value) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(value));
  }

  async function file(res, path, headers = {}) {
    try {
      const data = await readFile(path);
      res.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream', 'Cache-Control': 'no-store', ...headers });
      res.end(data);
    } catch {
      res.writeHead(404).end('introuvable');
    }
  }

  // Seul cet ordinateur : un autre nom d'hôte est refusé.
  const local = (req) => /^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host ?? '');

  // Le pack commun, à la même adresse qu'en production (en PNG ici, en WebP chez Flok).
  const pack = resolve(here, '..', 'assets', 'v1.0');
  const sharedFile = (name) => {
    if (name === 'theme.css' || name === 'manifest.json') return join(pack, name);
    const path = resolve(pack, 'assets', name.replace(/\.webp$/, '.png'));
    return path.startsWith(join(pack, 'assets') + sep) ? path : null;
  };

  const gameServer = createServer((req, res) => {
    if (!local(req)) return res.writeHead(403).end();
    const origin = `http://${req.headers.host}`;
    // Mêmes interdits que dans l'application : aucun réseau pour le jeu.
    const headers = {
      'Content-Security-Policy': `default-src 'none'; script-src ${origin}; style-src ${origin} 'unsafe-inline'; `
        + `img-src ${origin} data: blob:; media-src ${origin}; font-src ${origin}; connect-src 'none'; form-action 'none'; base-uri 'none'`,
    };
    let name;
    try { name = decodeURIComponent(new URL(req.url, origin).pathname.slice(1)) || manifest.entry; } catch { return res.writeHead(400).end(); }
    if (name.startsWith('games/_shared/1.0/')) {
      const path = sharedFile(name.slice('games/_shared/1.0/'.length));
      if (!path) return res.writeHead(404).end('introuvable');
      return file(res, path, { ...headers, ...(path.endsWith('.png') ? { 'Content-Type': 'image/png' } : {}) });
    }
    if (name === 'flok-games.js') return file(res, join(here, '..', 'sdk', 'flok-games.js'), headers);
    const path = resolve(root, name);
    if (!path.startsWith(root + sep)) return res.writeHead(403).end();
    return file(res, path, headers);
  });

  const server = createServer(async (req, res) => {
    try {
      if (!local(req)) return res.writeHead(403).end();
      const url = new URL(req.url, `http://${req.headers.host}`);

      if (req.method === 'POST') {
        if (!String(req.headers['content-type']).startsWith('application/json')) return res.writeHead(415).end();
        const data = await body(req);
        const seat = seatOf(data.seat);
        if (url.pathname === '/api/rpc' && seat !== null) return json(res, 200, rpc(seat, data.method, data.params));
        if (url.pathname === '/api/control' && control(data.command, seat)) return json(res, 200, { ok: true });
        return json(res, 400, { ok: false });
      }

      if (url.pathname === '/') return file(res, join(here, 'host.html'));
      if (url.pathname === '/host.js') return file(res, join(here, 'host.js'));
      if (url.pathname === '/api/config') return json(res, 200, { players, title: manifest.title, gamePort: gameServer.address().port });
      if (url.pathname === '/api/events') {
        const seat = seatOf(url.searchParams.get('seat'));
        if (seat === null) return res.writeHead(400).end();
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
        if (!streams.has(seat)) streams.set(seat, new Set());
        streams.get(seat).add(res);
        res.write(`data: ${JSON.stringify(snapshot(seat))}\n\n`);
        req.on('close', () => streams.get(seat).delete(res));
        return;
      }
      res.writeHead(404).end('introuvable');
    } catch {
      if (!res.headersSent) res.writeHead(400);
      res.end();
    }
  });

  newMatch();
  const clock = setInterval(() => { if (match.tick(Date.now())) broadcast(); }, 500);
  const listen = (s, at) => new Promise((done, fail) => s.once('error', fail).listen(at, '127.0.0.1', done));
  await listen(server, port);
  await listen(gameServer, port === 0 ? 0 : port + 1);

  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    close() {
      clearInterval(clock);
      return Promise.all([server, gameServer].map((s) => {
        s.closeAllConnections();
        return new Promise((done) => s.close(done));
      }));
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (name) => { const i = args.indexOf(name); return i >= 0 ? Number(args.splice(i, 2)[1]) : undefined; };
  const port = option('--port') ?? (Number(process.env.PORT) || 8150);
  const playerCount = option('--players');
  const sim = await startSimulator({ gameDir: args[0] ?? '.', port, playerCount });
  console.log(`Simulateur Flok : ${sim.url}`);
}
