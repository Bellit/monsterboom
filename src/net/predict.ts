// Predicción del cliente (client-side prediction) y reconciliación.
//
// Sin esto, tu monstruo tarda en moverse lo que tarda la red en ir y volver, más la interpolación.
// Con esto, el navegador lo mueve ya con la misma lógica que el servidor (Game.stepPlayer)
// y guarda cada entrada numerada. Cuando llega una foto, parte de lo que dice el servidor
// (que manda) y vuelve a aplicar encima las entradas que el servidor aún no había visto.
// Si la predicción acertó, no se nota nada; si no, se corrige poco a poco.

import { Game, STEP } from '../core/game';
import type { GameEvent, PlayerInput } from '../core/types';
import { applySnapshot, type RoundInfo, type Snapshot } from './protocol';

/** Una corrección mayor que esto (en casillas) no se suaviza: se salta (portal, empujón grande…). */
const SNAP_DIST = 1;
/** Rapidez del suavizado de las correcciones (por segundo; 12 ≈ en 0,2 s casi no queda nada). */
const SMOOTH = 12;
/** Una bomba predicha que el servidor no confirma en este tiempo (pasos) se da por perdida. */
const PLACED_TTL = 3 * 60;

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
  private stepNo = 0;
  /** Bombas que ya han sonado al ponerlas aquí: cuando lleguen en una foto, no se repite el sonido. */
  private placed: { x: number; y: number; at: number }[] = [];

  constructor(round: RoundInfo, readonly you: number) {
    this.game = new Game(round);
  }

  /** Entradas que el servidor aún no ha confirmado. */
  get unconfirmed(): number {
    return this.pending.length;
  }

  /**
   * Un paso tuyo: se aplica ya en la copia y se guarda hasta que el servidor lo confirme.
   * Devuelve las bombas que acabas de poner (para que suenen ya, sin esperar a la foto).
   */
  step(seq: number, input: PlayerInput): GameEvent[] {
    this.stepNo++;
    this.pending.push({ seq, input });
    this.advance(input);
    const bombs = this.game.events.filter((e) => e.type === 'bomb');
    this.game.events.length = 0;
    for (const e of bombs) this.placed.push({ x: e.x, y: e.y, at: this.stepNo });
    this.placed = this.placed.filter((p) => this.stepNo - p.at < PLACED_TTL);
    return bombs;
  }

  /** Mueve tu monstruo un paso y consume la mecha de tus bombas (sin que exploten: eso lo decide el servidor). */
  private advance(input: PlayerInput): void {
    this.game.stepPlayer(this.you, input);
    if (this.game.phase !== 'playing') return;
    for (const b of this.game.bombs) if (b.owner === this.you) b.fuse = Math.max(0.05, b.fuse - STEP);
  }

  /**
   * ¿Este evento de una foto es una bomba tuya que ya sonó al predecirla? Entonces no hay que
   * repetir el sonido. Cada bomba predicha se gasta una sola vez.
   */
  alreadyPlayed(e: GameEvent): boolean {
    if (e.type !== 'bomb') return false;
    const i = this.placed.findIndex((p) => p.x === e.x && p.y === e.y);
    if (i < 0) return false;
    this.placed.splice(i, 1);
    return true;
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
    for (const p of this.pending) this.advance(p.input);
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

  /**
   * Pone en la partida que se dibuja tu monstruo predicho (con la corrección suavizada)
   * y tus bombas quietas que la foto del pasado aún no enseña.
   */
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

    // Tus bombas: las recién puestas (predichas) y las que el servidor ya tiene pero aún no se ven.
    // Las que ruedan o vuelan se dejan a las fotos, para no ver dos a la vez.
    for (const b of this.game.bombs) {
      if (b.owner !== this.you || b.slide || b.flight) continue;
      if (display.bombs.some((o) => o.tx === b.tx && o.ty === b.ty)) continue;
      display.bombs.push({ ...b, id: -1 - (b.ty * display.w + b.tx), passable: new Set(b.passable) });
    }
  }
}
