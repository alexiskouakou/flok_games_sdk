// L'« application » : relaie les messages entre chaque jeu et le serveur.
const config = await (await fetch('/api/config')).json();
const log = document.getElementById('log');
const note = (text) => { log.textContent = `${new Date().toLocaleTimeString()}  ${text}\n${log.textContent}`.slice(0, 6000); };
const post = async (path, data) => (await fetch(path, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
})).json();

// Le jeu vit sur sa propre origine : il ne peut ni lire ni appeler l'application.
const gameOrigin = `${location.protocol}//${location.hostname}:${config.gamePort}`;

document.getElementById('title').textContent = `Simulateur Flok — ${config.title}`;
document.getElementById('new').onclick = () => post('/api/control', { command: 'new' });
let theme = 'light';
document.getElementById('theme').onclick = async () => {
  theme = theme === 'light' ? 'dark' : 'light';
  await post('/api/control', { command: 'theme' });
  for (const phone of phones) phone.send({ kind: 'event', event: 'theme', data: theme });
};

const phones = config.players.map((player, seat) => {
  const section = document.createElement('section');
  const heading = Object.assign(document.createElement('h2'), { textContent: player.name });
  const info = Object.assign(document.createElement('p'), { className: 'info' });
  const frame = document.createElement('iframe');
  frame.title = `Jeu de ${player.name}`;
  frame.sandbox = 'allow-scripts allow-same-origin';
  const phone = { seat, frame, online: true, stream: null };
  const send = (message) => frame.contentWindow.postMessage(JSON.stringify({ v: 1, ...message }), gameOrigin);
  const button = (label, action) => {
    const b = Object.assign(document.createElement('button'), { textContent: label });
    b.onclick = () => action(b);
    return b;
  };

  function listen() {
    phone.stream = new EventSource(`/api/events?seat=${seat}`);
    phone.stream.onmessage = (event) => {
      const state = JSON.parse(event.data);
      const names = state.turn.map((s) => config.players[s].name).join(', ');
      info.textContent = state.outcome
        ? (state.outcome.draw ? 'Match nul' : `Gagnant : ${state.outcome.winners.map((s) => config.players[s].name).join(', ')}`)
        : `Au tour de : ${names} — version ${state.version}`;
      if (state.status === 'cancelled') info.textContent = 'Partie annulée';
      else if (state.pause) info.textContent = `En pause : ${config.players[state.pause.by].name} est absent`;
      send({ kind: 'event', event: 'state', data: state });
    };
  }

  section.append(heading, info,
    button('Couper le réseau', async (b) => {
      phone.online = !phone.online;
      b.textContent = phone.online ? 'Couper le réseau' : 'Rétablir le réseau';
      if (phone.online) listen(); else phone.stream.close();
      await post('/api/control', { command: phone.online ? 'online' : 'offline', seat });
      note(`${player.name} : ${phone.online ? 'reconnecté' : 'hors ligne'}`);
    }),
    button('Abandonner', () => post('/api/control', { command: 'forfeit', seat })),
    button('Mettre en arrière-plan', (b) => {
      const pause = b.textContent === 'Mettre en arrière-plan';
      b.textContent = pause ? 'Revenir au jeu' : 'Mettre en arrière-plan';
      send({ kind: 'event', event: pause ? 'pause' : 'resume' });
    }),
    frame);
  document.getElementById('phones').append(section);

  phone.send = send;
  phone.start = () => { frame.src = `${gameOrigin}/index.html`; listen(); };
  return phone;
});

window.addEventListener('message', async (event) => {
  const phone = phones.find((p) => p.frame.contentWindow === event.source);
  if (!phone || event.origin !== gameOrigin) return;
  let message;
  try { message = JSON.parse(event.data); } catch { return; }
  if (message.v !== 1 || message.kind !== 'request') return;
  const reply = (body) => phone.send({ kind: 'response', id: message.id, ...body });
  if (!phone.online) return reply({ ok: false, error: { code: 'offline' } });
  // La discussion de partie n'existe que dans l'application Flok.
  if (message.method === 'ui.openChat') return reply({ ok: false, error: { code: 'chat_unavailable' } });
  const answer = await post('/api/rpc', { seat: phone.seat, method: message.method, params: message.params });
  if (message.method === 'match.play') {
    note(`${config.players[phone.seat].name} joue ${JSON.stringify(message.params.action)} → ${answer.ok ? 'accepté' : answer.error.code}`);
  }
  reply(answer);
});

phones.forEach((phone) => phone.start());
