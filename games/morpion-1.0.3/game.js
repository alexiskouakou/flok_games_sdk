// Client HTML5 autonome côté affichage. Le SDK est injecté par l'hôte Flok.
// Les règles locales ne servent qu'à la projection graphique. Le serveur reste seul juge.
import { apply as applyRules, turn as ruleTurn, outcome as ruleOutcome } from './rules.js';
const TURN_MS = 45_000; // estimation d'affichage, remplacée par l'échéance du serveur.
const $ = (id) => document.getElementById(id);
const cells = [...document.querySelectorAll('.cell')];
const parts = [0, 1].map((seat) => ({
  card: $('player-' + seat), name: $('name-' + seat), avatar: $('avatar-' + seat),
  score: $('score-' + seat), note: $('note-' + seat),
}));
const status = $('status');
const statusText = $('status-text');
const statusMark = $('status-mark');
const timer = $('timer');
const feedback = $('feedback');
const nextButton = $('next');
const rematchButton = $('rematch');
const rematchAlt = $('rematch-alt');
const rematchNote = $('rematch-note');
const chatButton = $('chat');
const quitButton = $('quit');
let socialPending = false;
let chatPending = false;
let exitPending = false;
let flok = null;
let paused = false;
let inFlight = null; // verrou interne ; jamais un état visuel de validation
let needsSync = false;
let errorTimer = null;
let resumePending = false;
let errorMessage = '';
let timerHandle = null;
let officialClockSnapshot = null;
let officialTimerEnd = null;
let lastMatchId = null;
let timerEnd = null;
let timerPrefix = '';

function initials(name) {
  return String(name || '?').trim().split(/\s+/u).slice(0, 2)
    .map((word) => Array.from(word)[0] || '').join('').toLocaleUpperCase() || '?';
}

function badge(text, tone = 'neutral', mark = null) {
  status.className = 'status' + (tone === 'purple' ? '' : ' ' + tone);
  statusText.textContent = text;
  statusMark.className = 'status-mark' + (mark === 0 ? ' mark-x' : mark === 1 ? ' mark-o' : '');
}

function remaining() {
  if (timerHandle !== null) clearTimeout(timerHandle);
  timerHandle = null;
  if (paused || timerEnd === null || document.hidden) {
    timer.textContent = '';
    timer.classList.remove('urgent');
    return;
  }
  const seconds = Math.max(0, Math.ceil((timerEnd - performance.now()) / 1000));
  if (seconds === 0) {
    timer.textContent = 'Temps écoulé';
    timer.classList.remove('urgent');
    return;
  }
  timer.textContent = timerPrefix + ' · ' + seconds + ' s';
  timer.classList.toggle('urgent', seconds <= 5);
  timerHandle = setTimeout(remaining, Math.min(1000, Math.max(40, timerEnd - performance.now() - (seconds - 1) * 1000 + 8)));
}

function updateClock(official, projection = null, force = false) {
  if (official !== officialClockSnapshot || force) {
    officialClockSnapshot = official;
    officialTimerEnd = official.deadline == null ? null
      : performance.now() + Math.max(0, official.deadline - official.serverTime);
  }
  // Le temps de tour officiel reste ancré à sa réception, y compris en cas de rollback.
  timerEnd = projection
    ? (projection.outcome ? null : projection.startedAt + TURN_MS)
    : officialTimerEnd;
  timerPrefix = (projection?.view || official.view).phase === 'between' ? 'Manche suivante' : 'Temps restant';
  if (official.pause && !paused && !document.hidden) {
    if (timerHandle !== null) clearTimeout(timerHandle);
    timerHandle = null;
    timer.textContent = 'Temps suspendu · ' + Math.ceil(official.pause.remainingMs / 1000) + ' s';
    timer.classList.remove('urgent');
  } else {
    remaining();
  }
}

function visibleProjection(official) {
  const pending = inFlight;
  // Une notification de présence à version égale ne doit pas effacer un coup en vol.
  if (!pending?.projection || official.matchId !== pending.matchId ||
      official.version !== pending.baseVersion || official.status !== 'active' || official.pause) return null;
  return pending.projection;
}

function render(official = flok?.match.snapshot) {
  if (!official) return;
  const projection = visibleProjection(official);
  const s = projection ? {
    ...official, view: projection.view, turn: projection.turn,
    status: projection.outcome ? 'finished' : 'active', outcome: projection.outcome,
  } : official;
  const v = s.view;
  const seatOnTurn = s.turn[0];
  const mine = s.turn.includes(s.me);
  const playable = s.status === 'active' && !s.pause && !paused && !resumePending && !needsSync && mine;
  const finished = s.status === 'finished';
  $('game').classList.toggle('finished', finished);
  $('round').textContent = v.round + '/' + v.totalRounds;
  for (const p of s.players) {
    const card = parts[p.seat];
    if (!card) continue;
    const score = v.scores[p.seat];
    card.name.textContent = p.name;
    card.name.title = p.name;
    card.avatar.textContent = initials(p.name);
    if (card.score.textContent !== String(score)) card.score.textContent = score;
    card.score.setAttribute('aria-label', score + (score === 1 ? ' point' : ' points'));
    card.card.classList.toggle('active', !finished && !s.pause && seatOnTurn === p.seat);
    card.card.classList.toggle('disconnected', !p.connected);
    card.note.textContent = !p.connected ? 'Déconnecté' : p.seat === s.me ? 'Vous' : '';
  }

  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    const value = v.board[i];
    const symbol = value === 0 ? 'X' : value === 1 ? 'O' : 'vide';
    const markValue = value === null ? '' : String(value);
    const markClass = 'mark' + (value === 0 ? ' mark-x' : value === 1 ? ' mark-o' : '');
    if (cell.dataset.mark !== markValue) cell.dataset.mark = markValue;
    if (cell.firstElementChild.className !== markClass) cell.firstElementChild.className = markClass;
    cell.classList.toggle('winning', v.winningLine.includes(i));
    cell.disabled = !playable || v.phase !== 'playing' || value !== null;
    cell.setAttribute('aria-label', 'Ligne ' + (Math.floor(i / 3) + 1) + ', colonne ' + (i % 3 + 1) + ', ' + symbol);
  }

  nextButton.hidden = finished || v.phase !== 'between';
  nextButton.disabled = !playable || nextButton.hidden || Boolean(projection);
  nextButton.firstChild.textContent = mine ? 'Manche suivante ' : 'En attente de l’adversaire ';
  let note = '';
  if (finished) {
    const won = s.outcome.winners.includes(s.me);
    if (s.outcome.draw) badge('Match nul');
    else if (won) badge('Victoire !', 'purple', s.me);
    else badge('Défaite', 'neutral');
    note = s.outcome.reason === 'forfeit'
      ? (won ? 'L’adversaire a quitté la partie ou dépassé son délai.' : 'Partie perdue par forfait.')
      : 'Résultat final : ' + v.scores[0] + ' – ' + v.scores[1];
  } else if (s.pause) {
    const owner = s.players.find((p) => p.seat === s.pause.by);
    badge('Partie en pause');
    note = s.pause.by === s.me
      ? 'Tu as mis la partie en pause. Reprends depuis Flok.'
      : (owner?.name || 'Ton adversaire') + ' a mis la partie en pause. En attente de la reprise.';
  } else if (paused) {
    badge('Partie en pause');
    note = 'Reprenez pour continuer.';
  } else if (resumePending) {
    badge('Synchronisation…');
  } else if (v.phase === 'between') {
    if (v.roundDraw) badge('Manche nulle');
    else if (v.roundWinner === s.me) badge('Manche gagnée !', 'purple', s.me);
    else badge('Manche perdue', 'neutral');
    if (!mine) note = 'L’adversaire lance la prochaine manche.';
  } else if (mine) {
    badge('À ton tour', s.me === 0 ? 'purple' : 'coral', s.me);
  } else {
    const player = s.players.find((p) => p.seat === seatOnTurn);
    badge('Au tour de ' + (player?.name || 'l’adversaire'), 'neutral', seatOnTurn);
    if (!player?.connected) note = 'En attente de sa reconnexion.';
  }
  feedback.textContent = s.pause ? note : errorMessage || note;
  feedback.classList.toggle('error', !s.pause && Boolean(errorMessage));
  updateClock(official, projection);
  // Les commandes sociales de fin dépendent uniquement du résultat officiel.
  renderActions(official, official.status === 'finished');
  $('retry-sync').hidden = !needsSync;
  $('retry-sync').disabled = resumePending;
}

function renderActions(s, finished) {
  const canChat = typeof flok?.ui?.openChat === 'function';
  const canRematch = typeof flok?.match?.rematch === 'function' && Boolean(s.rematch);
  chatButton.hidden = !canChat;
  chatButton.disabled = !canChat || chatPending;
  chatButton.classList.toggle('secondary', finished || !nextButton.hidden);
  quitButton.hidden = !finished;
  quitButton.disabled = exitPending;
  $('actions').hidden = chatButton.hidden && quitButton.hidden;
  rematchButton.hidden = !finished || !canRematch || s.rematch?.status === 'declined';
  rematchButton.disabled = socialPending || rematchButton.hidden;
  rematchAlt.hidden = true;
  rematchAlt.disabled = true;
  rematchNote.hidden = true;
  rematchNote.textContent = '';
  if (!finished || !canRematch) return;
  const r = s.rematch;
  const opponent = s.players.find(p => p.seat !== s.me);
  const name = opponent?.name || 'Ton adversaire';
  if (r.status === 'declined') {
    rematchNote.hidden = false;
    rematchNote.textContent = r.declinedBy === s.me ? 'Revanche refusée.' : name + ' ne souhaite pas rejouer.';
  } else if (r.status === 'pending') {
    rematchNote.hidden = false;
    const requested = r.requestedBy.includes(s.me);
    rematchNote.textContent = requested ? 'Demande envoyée à ' + name + '.' : name + ' te propose une revanche !';
    rematchButton.textContent = requested ? 'En attente de réponse…' : 'Accepter la revanche';
    rematchButton.disabled = socialPending || requested || !opponent?.connected;
    rematchAlt.hidden = false;
    rematchAlt.disabled = socialPending;
    rematchAlt.textContent = requested ? 'Annuler la demande' : 'Refuser';
    rematchAlt.dataset.action = requested ? 'cancel' : 'decline';
  } else {
    rematchButton.textContent = 'Revanche';
    rematchButton.disabled = socialPending || !opponent?.connected;
    if (!opponent?.connected) {
      rematchNote.hidden = false;
      rematchNote.textContent = name + ' est déconnecté.';
    }
  }
}

const messages = {
  offline: 'Connexion interrompue. Réessayez après reconnexion.',
  timeout: 'Le serveur ne répond pas. Reconnexion nécessaire.',
  version_conflict: 'La partie a changé. État resynchronisé.',
  illegal_action: 'Coup non autorisé.',
  not_your_turn: 'Ce n’est plus votre tour.',
  match_over: 'Cette partie est terminée.',
  rate_limited: 'Trop d’actions. Patientez un instant.',
  busy: 'Un coup est déjà en cours.',
  match_paused: 'La partie est en pause.',
  opponent_unavailable: 'Ton adversaire n’est plus disponible.',
  match_changed: 'La partie a changé. Réessaie.',
  rematch_declined: 'La revanche a été refusée.',
  chat_unavailable: 'Discussion indisponible pour le moment.',
};

function clearError() {
  if (errorTimer !== null) clearTimeout(errorTimer);
  errorTimer = null;
  errorMessage = '';
}

function showMoveError(text, persistent = false) {
  clearError();
  errorMessage = text;
  if (!persistent) errorTimer = setTimeout(() => {
    errorTimer = null;
    errorMessage = '';
    render();
  }, 2600);
}

function confirmsAction(pending, official) {
  if (!official || official.matchId !== pending.matchId || official.version <= pending.baseVersion) return false;
  const view = official.view;
  if (pending.action.type === 'place') {
    // Si la version a progressé jusqu'à une nouvelle manche, le plateau précédent est déjà tranché.
    return view.round > pending.baseRound ||
      (view.round === pending.baseRound && view.board[pending.action.cell] === pending.seat);
  }
  return pending.action.type === 'next_round' && view.round > pending.baseRound;
}

async function play(action) {
  const s = flok?.match.snapshot;
  if (!s || s.pause || inFlight || paused || resumePending || needsSync ||
      s.status !== 'active' || !s.turn.includes(s.me)) return;
  // Même fonction déterministe qu'au serveur, sur une copie isolée de la vue.
  const predicted = applyRules(JSON.parse(JSON.stringify(s.view)), action, s.me);
  if (!predicted?.state) {
    showMoveError('Coup refusé');
    render();
    return;
  }
  const view = predicted.state;
  const outcome = ruleOutcome(view);
  const next = outcome ? [] : ruleTurn(view);
  const pending = {
    matchId: s.matchId, baseVersion: s.version, baseRound: s.view.round,
    seat: s.me, action, confirmed: false,
    projection: action.type === 'place' ? { view, outcome, turn: Array.isArray(next) ? next : [next], startedAt: performance.now() } : null,
  };
  clearError();
  inFlight = pending;
  // Pour un placement : dessin synchrone AVANT l'envoi. La transition de manche reste confirmée par le serveur.
  render(s);
  try {
    // Une seule invocation : le SDK gère ses retries avec le même clientActionId.
    await flok.match.play(action);
  } catch (error) {
    const current = flok.match.snapshot;
    if (current?.matchId !== pending.matchId) return; // réponse d'une partie déjà remplacée
    const networkError = ['offline', 'timeout'].includes(error?.code);
    const alreadyConfirmed = pending.confirmed || confirmsAction(pending, current);
    pending.projection = null; // retour immédiat au dernier instantané réellement reçu
    if (networkError && alreadyConfirmed) {
      // Un événement serveur a déjà confirmé le coup ; ne jamais effacer un coup officiel.
      render();
      return;
    }
    const refused = ['illegal_action', 'not_your_turn', 'version_conflict', 'match_paused', 'match_over', 'rate_limited', 'busy'].includes(error?.code);
    showMoveError(networkError ? 'Connexion interrompue. Coup non confirmé.' : 'Coup refusé');
    render();
    try {
      await flok.match.sync();
      if (flok.match.snapshot?.matchId !== pending.matchId) return;
      needsSync = false;
      // Si la réponse avait été perdue, le snapshot de sync peut confirmer le coup.
      const confirmedAfterSync = networkError && confirmsAction(pending, flok.match.snapshot);
      if (confirmedAfterSync) clearError();
      else showMoveError(networkError ? 'Connexion interrompue. Réessaie.' : 'Coup refusé');
    } catch {
      if (flok.match.snapshot?.matchId !== pending.matchId) return;
      // Aucune nouvelle vérité serveur disponible : garder le dernier état vérifié.
      // Une nouvelle action est interdite tant qu'on n'a pas resynchronisé.
      needsSync = true;
      showMoveError(refused ? 'Coup refusé. Resynchronise la partie.' : 'Connexion interrompue. Resynchronise la partie.', true);
    }
  } finally {
    if (inFlight === pending) inFlight = null;
    render();
  }
}

for (const cell of cells) cell.addEventListener('click', () => {
  if (!cell.disabled) play({ type: 'place', cell: Number(cell.dataset.cell) });
});
nextButton.addEventListener('click', () => { if (!nextButton.disabled) play({ type: 'next_round' }); });
async function exitGame() {
  if (!flok || exitPending) return;
  exitPending = true;
  render();
  try { await flok.exit(); } catch { errorMessage = 'Impossible de quitter pour le moment.'; }
  finally { exitPending = false; render(); }
}
$('exit').addEventListener('click', exitGame);
quitButton.addEventListener('click', exitGame);

async function requestRematch(action) {
  if (!flok?.match?.rematch || socialPending || flok.match.snapshot?.status !== 'finished') return;
  socialPending = true;
  clearError();
  render();
  try { await flok.match.rematch(action); }
  catch (error) {
    await flok.match.sync().catch(() => {});
    errorMessage = messages[error.code] || 'Impossible de traiter la revanche.';
  } finally { socialPending = false; render(); }
}
rematchButton.addEventListener('click', () => {
  if (!rematchButton.disabled) requestRematch('request');
});
rematchAlt.addEventListener('click', () => {
  if (!rematchAlt.disabled) requestRematch(rematchAlt.dataset.action);
});
chatButton.addEventListener('click', async () => {
  if (!flok?.ui?.openChat || chatPending) return;
  chatPending = true;
  clearError();
  render();
  try { await flok.ui.openChat(); }
  catch (error) { errorMessage = messages[error.code] || 'Impossible d’ouvrir la discussion.'; }
  finally { chatPending = false; render(); }
});
$('retry').addEventListener('click', () => location.reload());
$('retry-sync').addEventListener('click', () => resume());

async function resume() {
  paused = false;
  if (resumePending) return;
  resumePending = true;
  render();
  try {
    await flok.match.sync();
    needsSync = false;
    clearError();
    updateClock(flok.match.snapshot, visibleProjection(flok.match.snapshot), true);
  } catch {
    needsSync = true;
    showMoveError('Connexion indisponible. Resynchronise la partie.', true);
  }
  finally { resumePending = false; render(); }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (timerHandle !== null) clearTimeout(timerHandle);
    timerHandle = null;
  } else if (flok && !paused) {
    // Les navigateurs mobiles suspendent les minuteurs en arrière-plan.
    resume();
  }
});

async function start() {
  try {
    const { connect } = await import('./flok-games.js');
    flok = await connect();
    const insets = flok.insets || {};
    for (const edge of ['top', 'bottom']) {
      const px = Number(insets[edge]);
      if (Number.isFinite(px)) document.documentElement.style.setProperty('--host-' + edge, Math.max(0, Math.min(px, 200)) + 'px');
    }
    $('exit').disabled = false;
    flok.match.on('state', (s) => {
      if (s.matchId !== lastMatchId) {
        clearError();
        needsSync = false;
      }
      if (inFlight) {
        if (s.matchId !== inFlight.matchId) {
          inFlight.projection = null;
        } else if (s.version > inFlight.baseVersion) {
          if (confirmsAction(inFlight, s)) inFlight.confirmed = true;
          inFlight.projection = null;
        }
      }
      // Une notification réellement reçue après une coupure rétablit l'autorité.
      if (needsSync) { needsSync = false; clearError(); }
      lastMatchId = s.matchId;
      render(s);
    });
    flok.match.on('end', () => render());
    flok.on('pause', () => { paused = true; render(); });
    flok.on('resume', resume);
    if (typeof flok.ui?.openChat === 'function') flok.on('chatUnread', count => {
      const badge = $('chat-unread');
      badge.hidden = !count;
      badge.textContent = count ? String(count) : '';
    });
    render();
  } catch (error) {
    badge('Connexion impossible');
    feedback.textContent = error.code === 'no_host'
      ? 'Ouvrez ce jeu dans Flok City ou le simulateur du SDK.'
      : 'Le jeu attend son hôte Flok. Vérifiez l’intégration du SDK.';
    $('retry').hidden = false;
  }
}
start();
