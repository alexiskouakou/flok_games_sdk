/**
 * Flok Games SDK — côté jeu. Protocole 1.
 *
 * Le jeu ne parle jamais au réseau : il échange des messages avec l'hôte
 * (l'application Flok, ou le simulateur), qui tient le compte et la connexion.
 * Voir docs/PROTOCOLE.md.
 */
export const PROTOCOL_VERSION = 1;

const RETRYABLE = new Set(['offline', 'timeout']);

export class FlokError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'FlokError';
    this.code = code;
  }
}

/** Canal par défaut : canal natif dans l'application, sinon cadre parent. */
function defaultTransport() {
  const native = globalThis.FlokHost;
  if (native?.postMessage) {
    return {
      send: (text) => native.postMessage(text),
      listen: (receive) => { globalThis.__flokReceive = receive; },
    };
  }
  if (!globalThis.parent || globalThis.parent === globalThis) {
    throw new FlokError('no_host', 'Ce jeu doit être ouvert par Flok ou par le simulateur.');
  }
  return {
    send: (text) => globalThis.parent.postMessage(text, '*'),
    listen: (receive) => globalThis.addEventListener('message', (event) => {
      if (event.source === globalThis.parent) receive(event.data);
    }),
  };
}

function randomId() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function emitter() {
  const listeners = new Map();
  return {
    on(name, callback) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(callback);
      return () => listeners.get(name).delete(callback);
    },
    emit(name, data) {
      for (const callback of listeners.get(name) ?? []) {
        try { callback(data); } catch (error) { console.error(error); }
      }
    },
  };
}


/**
 * Habillage Flok, appliqué par le kit : le jeu n'a rien à coder.
 * - Thème : celui de l'application (pas celui du téléphone). Le kit pose `data-theme` et `color-scheme`,
 *   et force les règles `@media (prefers-color-scheme: dark)` de la feuille de style du jeu à suivre ce thème.
 * - En-tête : l'application dessine déjà le sien (fermer, titre, discussion). Tout élément marqué
 *   `data-flok-header` (et, par compatibilité, `header.topbar`) est masqué dans Flok.
 */
const originalMedia = new WeakMap();

export function applyHostChrome(theme, doc = globalThis.document) {
  if (!doc?.documentElement) return;
  if (theme === 'light' || theme === 'dark') {
    doc.documentElement.dataset.theme = theme;
    doc.documentElement.style.colorScheme = theme;
    for (const sheet of Array.from(doc.styleSheets ?? [])) {
      let rules;
      try { rules = Array.from(sheet.cssRules ?? []); } catch { continue; }
      for (const rule of rules) {
        if (!rule.media) continue;
        // On garde la condition d'origine : le thème peut changer plusieurs fois.
        if (!originalMedia.has(rule)) originalMedia.set(rule, rule.media.mediaText ?? '');
        const text = originalMedia.get(rule);
        if (!/prefers-color-scheme/.test(text)) continue;
        const wantsDark = /dark/.test(text);
        rule.media.mediaText = wantsDark === (theme === 'dark') ? 'all' : 'not all';
      }
    }
  }
  if (!doc.getElementById('flok-host-chrome')) {
    const style = doc.createElement('style');
    style.id = 'flok-host-chrome';
    style.textContent = '[data-flok-header], header.topbar { display: none !important; }';
    doc.head.appendChild(style);
  }
}

export async function connect({ transport = defaultTransport(), timeoutMs = 8000, retryDelayMs = 1000, retries = 3 } = {}) {
  const pending = new Map();
  const appEvents = emitter();
  const matchEvents = emitter();
  let snapshot = null;
  let endedMatch = null;
  let playing = false;

  function applySnapshot(next) {
    if (!next) return;
    // Un état plus ancien de la même partie (arrivé en retard) est ignoré.
    if (snapshot && snapshot.matchId === next.matchId && next.version < snapshot.version) return;
    snapshot = next;
    matchEvents.emit('state', snapshot);
    if (snapshot.outcome && endedMatch !== snapshot.matchId) {
      endedMatch = snapshot.matchId;
      matchEvents.emit('end', snapshot.outcome);
    }
  }

  transport.listen((raw) => {
    let message;
    try { message = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return; }
    if (!message || message.v !== PROTOCOL_VERSION) return;

    if (message.kind === 'response') {
      const waiter = pending.get(message.id);
      if (!waiter) return;
      pending.delete(message.id);
      clearTimeout(waiter.timer);
      if (message.ok) waiter.resolve(message.result);
      else waiter.reject(new FlokError(message.error?.code ?? 'unknown', message.error?.message));
    } else if (message.kind === 'event') {
      if (message.event === 'state') applySnapshot(message.data);
      else if (message.event === 'pause' || message.event === 'resume') appEvents.emit(message.event);
      else if (message.event === 'theme') { applyHostChrome(message.data); appEvents.emit('theme', message.data); }
      else if (message.event === 'chatUnread') appEvents.emit('chatUnread', Number(message.data) || 0);
    }
  });

  function request(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = randomId();
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new FlokError('timeout'));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      transport.send(JSON.stringify({ v: PROTOCOL_VERSION, kind: 'request', id, method, params }));
    });
  }

  const hello = await request('ready');
  applyHostChrome(hello.theme);
  // Feuilles de style encore en chargement : on réapplique à la fin du chargement.
  if (globalThis.document?.readyState === 'loading') {
    globalThis.addEventListener?.('load', () => applyHostChrome(hello.theme), { once: true });
  }
  applySnapshot(hello.snapshot);

  async function sync() {
    const result = await request('match.sync');
    applySnapshot(result.snapshot);
    return snapshot;
  }

  async function play(action) {
    if (!snapshot || snapshot.status !== 'active') throw new FlokError('match_over');
    if (playing) throw new FlokError('busy', 'Le coup précédent est encore en cours.');
    playing = true;
    // Le même identifiant sert à tous les essais : le serveur n'applique le coup qu'une fois.
    const params = { action, clientActionId: randomId(), expectedVersion: snapshot.version };
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          const result = await request('match.play', params);
          applySnapshot(result.snapshot);
          return snapshot;
        } catch (error) {
          if (error.code === 'version_conflict') await sync().catch(() => {});
          if (!RETRYABLE.has(error.code) || attempt >= retries) throw error;
          await new Promise((done) => setTimeout(done, retryDelayMs * (attempt + 1)));
        }
      }
    } finally {
      playing = false;
    }
  }

  return {
    protocol: PROTOCOL_VERSION,
    player: hello.player,
    locale: hello.locale,
    insets: hello.insets,
    on: (name, callback) => appEvents.on(name, callback),
    exit: () => request('ui.requestExit'),
    /** Interface sociale de Flok : la discussion de partie est dessinée par l'application, jamais par le jeu. */
    ui: { openChat: () => request('ui.openChat') },
    match: {
      get snapshot() { return snapshot; },
      play,
      sync,
      /** Revanche en fin de partie : 'request' (défaut), 'cancel' ou 'decline'. Disponible dans l'application Flok. */
      async rematch(action = 'request') {
        const result = await request('match.rematch', { action });
        applySnapshot(result.snapshot);
        return snapshot;
      },
      /** 'state' et 'end' rejouent aussitôt la valeur courante au nouvel abonné. */
      on(name, callback) {
        const off = matchEvents.on(name, callback);
        if (name === 'state' && snapshot) callback(snapshot);
        if (name === 'end' && snapshot?.outcome) callback(snapshot.outcome);
        return off;
      },
    },
  };
}
