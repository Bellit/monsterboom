// Una sala de juego en el servidor: una partida, varios huecos (personas o bots)
// y el reparto de instantáneas. No sabe nada de WebSocket: recibe «conexiones»
// con un método send(), así se puede probar sin red.

import { Game, STEP } from '../src/core/game';
import { BotBrain } from '../src/core/ai';
import { NO_INPUT, type Difficulty, type GameEvent, type PlayerInput } from '../src/core/types';
import type { MapId } from '../src/core/maps';
import { SNAP_EVERY, takeSnapshot, type ClientMsg, type RoundInfo, type ServerMsg } from '../src/net/protocol';

export interface Conn {
  send(msg: ServerMsg): void;
}

export interface RoomOptions {
  /** Monstruos en la partida. Los huecos sin persona los lleva la IA. */
  players: number;
  map: MapId;
  roundTime: number;
  difficulty: Difficulty;
  /** Pausa entre rondas, en segundos. */
  betweenRounds?: number;
  seed?: () => number;
}

interface Slot {
  conn: Conn | null;
  bot: BotBrain;
  dir: PlayerInput['dir'];
  /** La bomba se guarda hasta el siguiente paso para no perder pulsaciones cortas. */
  bomb: boolean;
}

export class Room {
  private game!: Game;
  private info!: RoundInfo;
  private readonly slots: Slot[];
  private tickNo = 0;
  private events: GameEvent[] = [];
  private wins: number[];
  private roundNo = 0;
  private overTimer = -1;

  constructor(private readonly opts: RoomOptions) {
    this.slots = Array.from({ length: opts.players }, (_, id) => ({
      conn: null, bot: new BotBrain(id, opts.difficulty), dir: 0, bomb: false,
    }));
    this.wins = new Array(opts.players).fill(0);
    this.newRound();
  }

  get humans(): number {
    return this.slots.filter((s) => s.conn).length;
  }

  get current(): Game {
    return this.game;
  }

  /** Entra una persona: ocupa el primer hueco libre. Devuelve el número de jugador o null si está llena. */
  join(conn: Conn): number | null {
    const id = this.slots.findIndex((s) => !s.conn);
    if (id < 0) {
      conn.send({ t: 'full' });
      return null;
    }
    this.slots[id].conn = conn;
    this.slots[id].dir = 0;
    this.slots[id].bomb = false;
    // Al llegar alguien empieza una partida nueva (ronda 1, marcador a cero) para que todos salgan a la vez.
    this.wins.fill(0);
    this.roundNo = 0;
    this.newRound();
    return id;
  }

  /** Se va una persona: su monstruo pasa a la IA. */
  leave(id: number): void {
    const slot = this.slots[id];
    if (!slot) return;
    slot.conn = null;
    this.broadcast({ t: 'humans', humans: this.slots.map((s) => !!s.conn) });
  }

  onMessage(id: number, msg: ClientMsg): void {
    const slot = this.slots[id];
    if (!slot) return;
    if (msg.t === 'ping') {
      // Se contesta en el acto, sin esperar al siguiente paso: así el ping mide solo la red.
      if (typeof msg.n === 'number') slot.conn?.send({ t: 'pong', n: msg.n });
      return;
    }
    if (msg.t !== 'input') return;
    if (typeof msg.dir === 'number' && msg.dir >= 0 && msg.dir <= 4) slot.dir = msg.dir;
    if (msg.bomb) slot.bomb = true;
  }

  /** Un paso de simulación (1/60 s). */
  tick(): void {
    const g = this.game;
    const inputs: PlayerInput[] = this.slots.map((s, id) => {
      if (!s.conn) return s.bot.update(g, STEP);
      const input = { dir: s.dir, bomb: s.bomb };
      s.bomb = false;
      return id < g.players.length ? input : NO_INPUT;
    });
    g.step(inputs);
    this.events.push(...g.events);
    g.events.length = 0;
    this.tickNo++;

    if (this.tickNo % SNAP_EVERY === 0) {
      this.broadcast(takeSnapshot(g, this.tickNo, this.events));
      this.events = [];
    }

    if (g.phase === 'over') {
      if (this.overTimer < 0) {
        if (g.winner >= 0) this.wins[g.winner]++;
        this.overTimer = this.opts.betweenRounds ?? 3;
      }
      this.overTimer -= STEP;
      if (this.overTimer <= 0) this.newRound();
    }
  }

  private newRound(): void {
    this.roundNo++;
    this.overTimer = -1;
    const seed = this.opts.seed ? this.opts.seed() : (Math.random() * 2 ** 32) >>> 0;
    this.info = { players: this.opts.players, seed, roundTime: this.opts.roundTime, map: this.opts.map };
    this.game = new Game(this.info);
    this.events = [];
    for (const [id, s] of this.slots.entries()) {
      s.bot = new BotBrain(id, this.opts.difficulty);
      s.dir = 0;
      s.bomb = false;
    }
    const humans = this.slots.map((s) => !!s.conn);
    this.slots.forEach((s, id) => s.conn?.send({
      t: 'round', round: this.info, you: id, wins: this.wins.slice(), roundNo: this.roundNo, humans,
    }));
  }

  private broadcast(msg: ServerMsg): void {
    for (const s of this.slots) s.conn?.send(msg);
  }
}
