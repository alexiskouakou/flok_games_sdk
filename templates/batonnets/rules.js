// Règles du gabarit : pures, sans horloge ni hasard direct, sans import.
export function setup() {
  return { sticks: 15, next: 0, winner: null };
}

export function turn(state) {
  return state.next;
}

export function apply(state, action, seat) {
  if (action?.type !== 'take' || ![1, 2, 3].includes(action.count)) return { refuse: 'coup inconnu' };
  if (action.count > state.sticks) return { refuse: 'pas assez de bâtonnets' };
  const sticks = state.sticks - action.count;
  return { state: { sticks, next: 1 - seat, winner: sticks === 0 ? seat : null } };
}

/** Temps écoulé : on en prend un à la place du joueur. */
export function timeout(state, seat) {
  return apply(state, { type: 'take', count: 1 }, seat);
}

export function outcome(state) {
  return state.winner === null ? null : { winners: [state.winner], draw: false };
}

export function view(state) {
  return state;
}
