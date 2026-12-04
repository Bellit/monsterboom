// Una sala de juego en el servidor: una partida, varios huecos (personas o bots)
// y el reparto de instantáneas. No sabe nada de WebSocket: recibe «conexiones»
// con un método send(), así se puede probar sin red.

import { Game, STEP } from '../src/core/game';
import { BotBrain } from '../src/core/ai';
import { type Difficulty, type GameEvent, type PlayerInput } from '../src/core/types';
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

/** Si se juntan más entradas que esto (tras un atasco de la red), se aplican de golpe para no ir con retraso. */
export const MAX_QUEUE = 3;

interface Slot {
  conn: Conn | null;
  bot: BotBrain;
  /** Entradas recibidas que aún no se han aplicado: una por paso, en orden. */
  queue: { seq: number; input: PlayerInput }[];
  /** Número de la última entrada aplicada (se manda en cada foto para que el navegador sepa qué le falta). */
  ack: number;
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
      conn: null, bot: new BotBrain(id, opts.difficulty), queue: [], ack: 0,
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
    this.slots[id].queue = [];
    this.slots[id].ack = 0;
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
    if (typeof msg.seq !== 'number' || !(msg.seq > (slot.queue.at(-1)?.seq ?? slot.ack))) return;
    const dir = Number.isInteger(msg.dir) && msg.dir >= 0 && msg.dir <= 4 ? msg.dir : 0;
    slot.queue.push({ seq: msg.seq, input: { dir, bomb: !!msg.bomb } });
  }

  /** Un paso de simulación (1/60 s). */
  tick(): void {
    const g = this.game;
    const inputs: (PlayerInput | null)[] = this.slots.map((s, id) => {
      if (!s.conn) return s.bot.update(g, STEP);
      // Atasco: lo que sobra se aplica ya, de golpe (los demás lo verán dar un salto).
      while (s.queue.length > MAX_QUEUE) {
        const late = s.queue.shift()!;
        g.stepPlayer(id, late.input);
        s.ack = late.seq;
      }
      // Una entrada por paso. Si aún no ha llegado ninguna, su monstruo espera:
      // así el servidor hace exactamente lo mismo que predijo su navegador.
      const next = s.queue.shift();
      if (!next) return null;
      s.ack = next.seq;
      return next.input;
    });
    g.step(inputs);
    this.events.push(...g.events);
    g.events.length = 0;
    this.tickNo++;

    if (this.tickNo % SNAP_EVERY === 0) {
      this.broadcast(takeSnapshot(g, this.tickNo, this.events, this.slots.map((s) => s.ack)));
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
      s.queue = [];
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
