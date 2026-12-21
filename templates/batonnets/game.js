import { connect } from './flok-games.js';

const status = document.getElementById('status');
const sticks = document.getElementById('sticks');
const buttons = [...document.querySelectorAll('button')];

const flok = await connect();
let paused = false;
let sending = false;

function render() {
  const state = flok.match.snapshot;
  const mine = state.turn.includes(state.me);
  sticks.textContent = '|'.repeat(state.view.sticks);
  if (state.outcome) status.textContent = state.outcome.winners.includes(state.me) ? 'Gagné !' : 'Perdu.';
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

flok.match.on('state', render);
flok.on('pause', () => { paused = true; render(); });
flok.on('resume', () => { paused = false; render(); });
