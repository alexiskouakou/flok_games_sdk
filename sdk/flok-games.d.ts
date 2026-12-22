export const PROTOCOL_VERSION: 1;

export class FlokError extends Error {
  code: string;
}

export interface Player { seat: number; id: string; name: string; connected: boolean }
export interface Outcome { winners: number[]; draw: boolean; scores?: Record<string, number>; reason?: 'forfeit' }

export interface Snapshot<View = unknown> {
  matchId: string;
  version: number;
  /** `cancelled` : partie arrêtée sans vainqueur (`outcome` reste vide). */
  status: 'active' | 'finished' | 'cancelled';
  me: number;
  players: Player[];
  view: View;
  turn: number[];
  deadline: number | null;
  serverTime: number;
  outcome: Outcome | null;
  /** Présent quand un joueur est absent : partie gelée, coups refusés (`match_paused`). */
  pause?: { by: number; remainingMs: number; expiresAt: number };
  /** Présent seulement une fois la partie finie, dans l'application Flok. */
  rematch?: {
    status: 'none' | 'pending' | 'accepted' | 'declined';
    requestedBy: number[];
    declinedBy: number | null;
    nextMatchId: string | null;
  };
}

export interface Flok<View = unknown, Action = unknown> {
  protocol: 1;
  player: { id: string; name: string };
  locale: string;
  insets: { top: number; bottom: number };
  on(event: 'pause' | 'resume', callback: () => void): () => void;
  /** Nombre de messages de discussion non lus (l'application les affiche ; le jeu peut montrer une pastille). */
  on(event: 'chatUnread', callback: (count: number) => void): () => void;
  ui: { openChat(): Promise<unknown> };
  exit(): Promise<unknown>;
  match: {
    readonly snapshot: Snapshot<View> | null;
    play(action: Action): Promise<Snapshot<View>>;
    sync(): Promise<Snapshot<View>>;
    /** Revanche : l'application ouvre elle-même la nouvelle partie quand tout le monde a accepté. */
    rematch(action?: 'request' | 'cancel' | 'decline'): Promise<Snapshot<View>>;
    on(event: 'state', callback: (snapshot: Snapshot<View>) => void): () => void;
    on(event: 'end', callback: (outcome: Outcome) => void): () => void;
  };
}

export function connect<View = unknown, Action = unknown>(options?: {
  timeoutMs?: number;
  retryDelayMs?: number;
  retries?: number;
}): Promise<Flok<View, Action>>;
