// Predicción del cliente (client-side prediction) y reconciliación.
//
// Sin esto, tu monstruo tarda en moverse lo que tarda la red en ir y volver, más la interpolación.
// Con esto, el navegador lo mueve ya con la misma lógica que el servidor (Game.stepPlayer)
// y guarda cada entrada numerada. Cuando llega una foto, parte de lo que dice el servidor
// (que manda) y vuelve a aplicar encima las entradas que el servidor aún no había visto.
// Si la predicción acertó, no se nota nada; si no, se corrige poco a poco.

import { Game } from '../core/game';
import type { PlayerInput } from '../core/types';
import { applySnapshot, type RoundInfo, type Snapshot } from './protocol';

/** Una corrección mayor que esto (en casillas) no se suaviza: se salta (portal, empujón grande…). */
const SNAP_DIST = 1;
/** Rapidez del suavizado de las correcciones (por segundo; 12 ≈ en 0,2 s casi no queda nada). */
const SMOOTH = 12;

export class Predictor {
  /** Copia de la partida donde va tu monstruo «en el presente». */
  readonly game: Game;
  private pending: { seq: number; input: PlayerInput }[] = [];
  private lastTick = -1;
  /** Error que queda por corregir en el dibujo (casillas). */
  private errX = 0;
  private errY = 0;
  /** Tamaño de la última corrección, en casillas (0 = la predicción acertó). */
  lastCorrection = 0;

  constructor(round: RoundInfo, readonly you: number) {
    this.game = new Game(round);
  }

  /** Entradas que el servidor aún no ha confirmado. */
  get unconfirmed(): number {
    return this.pending.length;
  }

  /** Un paso tuyo: se aplica ya en la copia y se guarda hasta que el servidor lo confirme. */
  step(seq: number, input: PlayerInput): void {
    this.pending.push({ seq, input });
    this.game.stepPlayer(this.you, input);
    this.game.events.length = 0;
  }

  /** Llega una foto: se parte de lo que dice el servidor y se repite encima lo que aún no ha visto. */
  reconcile(snap: Snapshot): void {
    if (snap.tick <= this.lastTick) return;
    this.lastTick = snap.tick;
    const me = this.game.players[this.you];
    if (!me) return;
    const bx = me.x;
    const by = me.y;
    applySnapshot(this.game, snap);
    const ack = snap.ack[this.you] ?? 0;
    this.pending = this.pending.filter((p) => p.seq > ack);
    for (const p of this.pending) this.game.stepPlayer(this.you, p.input);
    this.game.events.length = 0;
    // Lo que ha saltado la posición al corregir, se guarda al revés y se va quitando poco a poco.
    const dx = bx - me.x;
    const dy = by - me.y;
    this.lastCorrection = Math.hypot(dx, dy);
    if (this.lastCorrection > SNAP_DIST) {
      this.errX = 0;
      this.errY = 0;
    } else {
      this.errX += dx;
      this.errY += dy;
    }
  }

  /** Pone tu monstruo predicho (con la corrección suavizada) en la partida que se dibuja. */
  draw(display: Game, dt: number): void {
    const k = Math.exp(-SMOOTH * dt);
    this.errX *= k;
    this.errY *= k;
    const me = this.game.players[this.you];
    const d = display.players[this.you];
    if (!me || !d) return;
    d.x = me.x + this.errX;
    d.y = me.y + this.errY;
    d.facing = me.facing;
    d.iceDir = me.iceDir;
    // Si el servidor ya dice que has muerto, te quedas donde caíste hasta que se vea (llega en la foto).
    d.moving = me.moving && me.alive;
  }
}
