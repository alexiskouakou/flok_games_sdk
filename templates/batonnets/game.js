import { connect } from './flok-games.js';

const status = document.getElementById('status');
const sticks = document.getElementById('sticks');
const buttons = [...document.querySelectorAll('button[data-count]')];
const again = document.getElementById('rematch');

const flok = await connect();
let paused = false;
let sending = false;

function render() {
  const state = flok.match.snapshot;
  // Pendant une pause (joueur absent), Flok refuse les coups : on le dit et on bloque.
  const mine = state.status === 'active' && !state.pause && state.turn.includes(state.me);
  sticks.textContent = '|'.repeat(state.view.sticks);
  again.hidden = state.status !== 'finished';
  again.disabled = state.rematch?.requestedBy.includes(state.me) === true || state.rematch?.status === 'declined';
  if (state.status === 'cancelled') status.textContent = 'Partie annulée.';
  else if (state.pause) status.textContent = `En attente de ${state.players[state.pause.by].name}…`;
  else if (state.outcome) status.textContent = state.outcome.winners.includes(state.me) ? 'Gagné !' : 'Perdu.';
  else status.textContent = mine ? 'À vous de jouer' : `Au tour de ${state.players[state.turn[0]].name}`;
  for (const button of buttons) {
    button.disabled = paused || sending || !mine || Number(button.dataset.count) > state.view.sticks;
  }
}

for (const button of buttons) {
  button.addEventListener('click', async () => {
    sending = true;
    render();
    try {
      await flok.match.play({ type: 'take', count: Number(button.dataset.count) });
      sending = false;
      render();
    } catch (error) {
      sending = false;
      render();
      status.textContent = error.code === 'offline' ? 'Pas de réseau, réessayez.' : `Coup refusé (${error.code})`;
    }
  });
}

// Dans l'application, la nouvelle partie s'ouvre toute seule quand les deux ont accepté.
again.addEventListener('click', async () => {
  try {
    await flok.match.rematch('request');
    render();
    // Le simulateur garde la même page : on lit la nouvelle partie.
    if (flok.match.snapshot.rematch?.status === 'accepted') await flok.match.sync();
  } catch (error) {
    status.textContent = `Revanche impossible (${error.code})`;
  }
});

flok.match.on('state', render);
flok.on('pause', () => { paused = true; render(); });
flok.on('resume', () => { paused = false; render(); });
