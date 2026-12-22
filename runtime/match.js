/**
 * Partie faisant autorité : la référence de comportement. Le simulateur s'en
 * sert tel quel ; le backend (lot L1) devra produire les mêmes résultats.
 * Aucune horloge ni hasard implicites : `now` et `seed` sont fournis.
 */
import { createHmac } from 'node:crypto';

export const LIMITS = {
  actionBytes: 4 * 1024,
  stateBytes: 32 * 1024,
  actionsPerSecond: 5,
  pauseAfterMs: 10_000, // absent depuis ce temps : partie en pause, temps de tour gelé
  disconnectGraceMs: 180_000, // absences cumulées d'un joueur dans la partie
};

const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const bytes = (value) => Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8');

/** Tirages reproductibles à partir d'une graine secrète et d'un compteur. */
export function createRng(seed, start = 0) {
  let draws = start;
  function int(min, max) {
    if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) throw new RangeError('bornes invalides');
    const span = max - min + 1;
    const ceiling = Math.floor(0x1_0000_0000 / span) * span;
    let value;
    do {
      value = createHmac('sha256', String(seed)).update(String(draws++)).digest().readUInt32BE(0);
    } while (value >= ceiling); // rejet : évite de favoriser certaines faces
    return min + (value % span);
  }
  return {
    int,
    die: (faces = 6) => int(1, faces),
    shuffle(list) {
      const out = [...list];
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(0, i);
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
    get draws() { return draws; },
  };
}

export function createMatch({ id, manifest, rules, players, seed, now }) {
  if (players.length < manifest.minPlayers || players.length > manifest.maxPlayers) {
    throw new RangeError('nombre de joueurs refusé par le manifeste');
  }
  const seats = players.map((_, seat) => seat);
  const applied = new Map();
  const recent = seats.map(() => []);
  const gone = new Set();
  const offlineSince = new Map();
  const absentMs = seats.map(() => 0);
  let paused = null; // { remainingMs }
  let cancelled = false;
  const rng = createRng(seed);
  let state = rules.setup([...seats], rng);
  let draws = rng.draws;
  let version = 1;
  let outcome = null;
  let deadline = null;

  const turnSeats = () => (outcome || cancelled ? [] : [rules.turn(clone(state))].flat().filter((s) => !gone.has(s)));

  function settle(now) {
    outcome = outcome ?? rules.outcome(clone(state)) ?? null;
    deadline = outcome ? null : now + manifest.turnSeconds * 1000;
  }

  /** Exécute une règle sur des copies : un refus ou une erreur ne change rien. */
  function run(call, now) {
    const dice = createRng(seed, draws);
    let result;
    try {
      result = call(clone(state), dice);
    } catch {
      return { ok: false, error: 'rules_error' };
    }
    if (!result || result.refuse !== undefined || result.state === undefined) {
      return { ok: false, error: 'illegal_action', reason: result?.refuse };
    }
    if (bytes(result.state) > LIMITS.stateBytes) return { ok: false, error: 'rules_error' };
    state = clone(result.state);
    draws = dice.draws;
    version += 1;
    settle(now);
    return { ok: true, version };
  }

  function cancel() {
    cancelled = true;
    paused = null;
    deadline = null;
    version += 1;
    return { ok: true, version };
  }

  /** Les autres ont disparu (partie en pause) : partir ne doit rien coûter. */
  const abandoned = (leaver) => paused !== null
    && seats.every((s) => s === leaver || gone.has(s) || offlineSince.has(s));

  function leave(seat, now) {
    if (outcome || cancelled || gone.has(seat)) return { ok: false, error: 'match_over' };
    gone.add(seat);
    const remaining = seats.filter((s) => !gone.has(s));
    // Le jeu peut poursuivre à 3 ou 4 ; sinon la partie s'arrête là.
    if (remaining.length >= manifest.minPlayers && rules.leave) return run((s, dice) => rules.leave(s, seat, dice), now);
    outcome = { winners: remaining, draw: false, reason: 'forfeit' };
    paused = null;
    deadline = null;
    version += 1;
    return { ok: true, version };
  }

  settle(now);

  return {
    id,
    get version() { return version; },
    get outcome() { return clone(outcome); },

    play(seat, { action, clientActionId, expectedVersion } = {}, now) {
      if (!seats.includes(seat)) return { ok: false, error: 'not_a_player' };
      if (typeof clientActionId !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(clientActionId)) {
        return { ok: false, error: 'bad_request' };
      }
      // Doublon d'abord : un renvoi après coupure reçoit la réponse d'origine.
      const key = `${seat}:${clientActionId}`;
      if (applied.has(key)) return applied.get(key);

      const window = recent[seat].filter((t) => now - t < 1000);
      if (window.length >= LIMITS.actionsPerSecond) return { ok: false, error: 'rate_limited' };
      recent[seat] = [...window, now];

      if (action === undefined || bytes(action) > LIMITS.actionBytes) return { ok: false, error: 'too_large' };
      if (outcome || cancelled || gone.has(seat)) return { ok: false, error: 'match_over' };
      if (paused) return { ok: false, error: 'match_paused' };
      if (expectedVersion !== version) return { ok: false, error: 'version_conflict' };
      if (!turnSeats().includes(seat)) return { ok: false, error: 'not_your_turn' };

      const result = run((s, dice) => rules.apply(s, clone(action), seat, dice), now);
      if (result.ok) applied.set(key, result);
      return result;
    },

    forfeit: (seat, now) => (abandoned(seat) && !outcome && !cancelled ? cancel() : leave(seat, now)),

    setConnected(seat, connected, now) {
      if (!connected) {
        if (!offlineSince.has(seat)) offlineSince.set(seat, now);
        return;
      }
      if (!offlineSince.has(seat)) return;
      absentMs[seat] += now - offlineSince.get(seat);
      offlineSince.delete(seat);
      if (paused && offlineSince.size === 0 && !outcome && !cancelled) {
        deadline = now + paused.remainingMs;
        paused = null;
      }
    },

    /** À appeler régulièrement : absences, pause et temps de tour. */
    tick(now) {
      if (outcome || cancelled) return false;
      const before = version;
      const wasPaused = paused !== null;
      const absent = [...offlineSince].filter(([seat]) => !gone.has(seat));
      const out = absent.filter(([seat, since]) => absentMs[seat] + now - since >= LIMITS.disconnectGraceMs);
      if (out.length && out.length === seats.length - gone.size) cancel();
      else {
        for (const [seat] of out) leave(seat, now);
        const missing = [...offlineSince].filter(([seat]) => !gone.has(seat));
        if (outcome || cancelled) return version !== before;
        if (missing.length) {
          if (!paused && missing.some(([, since]) => now - since >= LIMITS.pauseAfterMs)) {
            const since = Math.min(...missing.map(([, at]) => at));
            const turnMs = manifest.turnSeconds * 1000;
            paused = { remainingMs: Math.min(turnMs, Math.max(5000, deadline - since)) };
            deadline = null;
          }
        } else if (paused) {
          // Le dernier absent a quitté la partie : le jeu reprend.
          deadline = now + paused.remainingMs;
          paused = null;
        } else if (now >= deadline) {
          for (const seat of turnSeats()) {
            const played = rules.timeout && run((s, dice) => rules.timeout(s, seat, dice), now);
            if (!played?.ok) leave(seat, now);
            break;
          }
        }
      }
      return version !== before || wasPaused !== (paused !== null);
    },

    /** Ce qu'un joueur a le droit de voir. La graine n'en sort jamais. */
    snapshot(seat, now) {
      const absentSeat = [...offlineSince.keys()].find((s) => !gone.has(s));
      return {
        matchId: id,
        version,
        status: cancelled ? 'cancelled' : outcome ? 'finished' : 'active',
        me: seat,
        players: players.map((p, s) => ({ seat: s, id: p.id, name: p.name, connected: !offlineSince.has(s) && !gone.has(s) })),
        view: rules.view ? rules.view(clone(state), seat) : clone(state),
        turn: turnSeats(),
        deadline,
        serverTime: now,
        outcome: clone(outcome),
        ...(paused ? { pause: {
          by: absentSeat,
          remainingMs: paused.remainingMs,
          expiresAt: offlineSince.get(absentSeat) + LIMITS.disconnectGraceMs - absentMs[absentSeat],
        } } : {}),
      };
    },
  };
}
