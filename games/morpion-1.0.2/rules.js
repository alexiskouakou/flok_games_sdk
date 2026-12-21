// Flok Game — Morpion, trois manches fixes. Le serveur décide de chaque coup.
const LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];
const MAX_ROUNDS = 3;

export function setup(seats) {
  if (seats.length !== 2 || seats[0] !== 0 || seats[1] !== 1) {
    throw new Error('Le morpion nécessite deux sièges.');
  }
  return {
    board: Array(9).fill(null),
    round: 1, totalRounds: MAX_ROUNDS,
    scores: [0, 0], next: 0, phase: 'playing',
    roundWinner: null, winningLine: [], roundDraw: false,
  };
}

export function turn(state) {
  return state.phase === 'finished' ? [] : state.next;
}

export function apply(state, action, seat) {
  if (![0, 1].includes(seat) || state.next !== seat) return { refuse: 'Ce n’est pas votre tour.' };
  if (state.phase === 'finished') return { refuse: 'Partie terminée.' };
  if (state.phase === 'between') {
    if (action?.type !== 'next_round') return { refuse: 'La manche est terminée.' };
    return {
      state: {
        ...state, round: state.round + 1, board: Array(9).fill(null),
        phase: 'playing', roundWinner: null, winningLine: [], roundDraw: false,
      },
    };
  }
  if (state.phase !== 'playing' || action?.type !== 'place' ||
      !Number.isInteger(action.cell) || action.cell < 0 || action.cell > 8) {
    return { refuse: 'Coup invalide.' };
  }
  if (state.board[action.cell] !== null) return { refuse: 'Cette case est déjà occupée.' };

  const board = [...state.board];
  board[action.cell] = seat;
  const winningLine = LINES.find((line) => line.every((cell) => board[cell] === seat)) || [];
  const won = winningLine.length > 0;
  const roundDraw = !won && board.every((cell) => cell !== null);
  if (!won && !roundDraw) {
    return { state: { ...state, board, next: 1 - seat } };
  }

  const scores = [...state.scores];
  if (won) scores[seat] += 1;
  const finished = state.round === MAX_ROUNDS;
  return {
    state: {
      ...state, board, scores, winningLine, roundDraw,
      roundWinner: won ? seat : null,
      phase: finished ? 'finished' : 'between',
      // Le premier joueur alterne à chaque manche (0, 1, 0).
      next: finished ? null : state.round % 2,
    },
  };
}

export function outcome(state) {
  if (state.phase !== 'finished') return null;
  const [left, right] = state.scores;
  return {
    winners: left === right ? [] : [left > right ? 0 : 1],
    draw: left === right,
    scores: { '0': left, '1': right },
  };
}

export function timeout(state, seat) {
  // Passage automatique entre les manches ; pendant le jeu, le runtime
  // transforme un refus au délai de tour en forfait.
  if (state.phase === 'between') return apply(state, { type: 'next_round' }, seat);
  return { refuse: 'Temps de réflexion écoulé.' };
}

export function view(state) {
  return state;
}
