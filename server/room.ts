// Una sala del servidor: un código, las personas que hay dentro (sala de espera) y,
// cuando todas están «listas», una partida con su reparto de instantáneas.
// No sabe nada de WebSocket: recibe «conexiones» con un método send(), así se puede probar sin red.

import { Game, STEP } from '../src/core/game';
import { BotBrain } from '../src/core/ai';
import type { Difficulty, GameEvent, PlayerInput } from '../src/core/types';
import { MAPS } from '../src/core/maps';
import {
  INPUT_BATCH, MAX_STEPS_PER_MSG, SNAP_EVERY, cleanName, takeSnapshot,
  type ClientMsg, type ErrorReason, type LobbyMsg, type RoomSettings, type RoundInfo, type ServerMsg,
} from '../src/net/protocol';

export interface Conn {
  send(msg: ServerMsg): void;
}

export interface RoomOptions {
  difficulty: Difficulty;
  /** Pausa entre rondas (y antes de volver a la sala de espera), en segundos. */
  betweenRounds?: number;
  seed?: () => number;
  /** Para los tokens de volver a entrar (en los tests, uno fijo). */
  token?: () => string;
}

/** Personas como máximo en una sala (y monstruos en una partida). */
export const MAX_PLAYERS = 8;
/** Cuántos monstruos hay (índices de MONSTERS en el navegador). */
export const MONSTER_COUNT = 8;
/**
 * Si se juntan más entradas que esto (tras un atasco de la red), se aplican de golpe para no ir con retraso.
 * Llegan de INPUT_BATCH en INPUT_BATCH, así que caben dos mensajes.
 */
export const MAX_QUEUE = 2 * INPUT_BATCH;
export const ROUND_TIMES = [60, 90, 120, 180];

export interface Member {
  readonly id: number;
  name: string;
  monster: number;
  ready: boolean;
  conn: Conn | null;
  /** Para recuperar el sitio si se corta la conexión. */
  readonly token: string;
  /** Su monstruo en la partida en marcha (-1 si no juega). */
  slot: number;
  /** Entradas recibidas que aún no se han aplicado: una por paso, en orden. */
  queue: { seq: number; input: PlayerInput }[];
  /** Número de la última entrada aplicada (va en cada foto para que el navegador sepa qué le falta). */
  ack: number;
}

export type JoinResult = { member: Member } | { error: ErrorReason };

export class Room {
  readonly members: Member[] = [];
  settings: RoomSettings;
  phase: 'waiting' | 'playing' = 'waiting';
  private nextId = 0;
  private lastWinner: string | null = null;

  // ---------- Partida en marcha ----------
  private game: Game | null = null;
  private info!: RoundInfo;
  /** Quién lleva cada monstruo de la partida (null: un bot). */
  private slots: (Member | null)[] = [];
  private bots: BotBrain[] = [];
  private names: string[] = [];
  private skins: number[] = [];
  private tickNo = 0;
  private events: GameEvent[] = [];
  private wins: number[] = [];
  private roundNo = 0;
  private overTimer = -1;

  constructor(readonly code: string, settings: RoomSettings, private readonly opts: RoomOptions) {
    this.settings = { ...settings };
  }

  /** Personas conectadas ahora mismo. */
  get connected(): number {
    return this.members.filter((m) => m.conn).length;
  }

  get current(): Game | null {
    return this.game;
  }

  get host(): Member | undefined {
    return this.members[0];
  }

  /** Entra una persona. Con el token de alguien que se había caído, recupera su sitio. */
  join(conn: Conn, req: { name?: unknown; monster?: unknown; token?: unknown }): JoinResult {
    const back = typeof req.token === 'string' ? this.members.find((m) => m.token === req.token && !m.conn) : undefined;
    if (back) {
      back.conn = conn;
      // Su navegador vuelve a contar desde cero.
      back.queue = [];
      back.ack = 0;
      this.welcome(back);
      if (this.phase === 'playing') {
        this.sendRound(back);
        this.broadcast({ t: 'humans', humans: this.humans() });
      }
      return { member: back };
    }
    if (this.phase === 'playing') return { error: 'started' };
    if (this.members.length >= MAX_PLAYERS) return { error: 'full' };

    const id = this.nextId++;
    const member: Member = {
      id,
      name: cleanName(req.name, `Jugador ${id + 1}`),
      monster: this.freeMonster(typeof req.monster === 'number' ? req.monster : 0),
      ready: false,
      conn,
      token: this.opts.token ? this.opts.token() : randomToken(),
      slot: -1,
      queue: [],
      ack: 0,
    };
    this.members.push(member);
    this.welcome(member);
    return { member };
  }

  /** Se va (o se corta) una persona. En la sala de espera deja su sitio; a mitad de partida, la IA lleva su monstruo. */
  leave(member: Member): void {
    member.conn = null;
    if (this.phase === 'waiting') {
      this.members.splice(this.members.indexOf(member), 1);
      this.sendLobby();
    } else {
      this.broadcast({ t: 'humans', humans: this.humans() });
      this.sendLobby();
    }
  }

  onMessage(member: Member, msg: ClientMsg): void {
    switch (msg.t) {
      case 'ping':
        // Se contesta en el acto, sin esperar al siguiente paso: así el ping mide solo la red.
        if (typeof msg.n === 'number') member.conn?.send({ t: 'pong', n: msg.n });
        return;
      case 'input': {
        if (this.phase !== 'playing' || member.slot < 0) return;
        if (!Number.isInteger(msg.seq) || !Array.isArray(msg.steps) || msg.steps.length > MAX_STEPS_PER_MSG) return;
        msg.steps.forEach((step, i) => {
          const seq = msg.seq + i;
          // Solo entradas nuevas, en orden (una repetida o vieja se ignora).
          if (!(seq > (member.queue.at(-1)?.seq ?? member.ack)) || !Array.isArray(step)) return;
          const dir = Number.isInteger(step[0]) && step[0] >= 0 && step[0] <= 4 ? step[0] : 0;
          member.queue.push({ seq, input: { dir, bomb: step[1] === 1 } });
        });
        return;
      }
      case 'member':
        if (this.phase !== 'waiting') return;
        if (msg.name !== undefined) member.name = cleanName(msg.name, member.name);
        if (typeof msg.monster === 'number' && this.monsterFree(msg.monster, member)) member.monster = msg.monster;
        if (typeof msg.ready === 'boolean') member.ready = msg.ready;
        this.sendLobby();
        this.maybeStart();
        return;
      case 'settings': {
        if (this.phase !== 'waiting' || member !== this.host) return;
        const s = msg.settings ?? {};
        if (Number.isInteger(s.players) && s.players! >= 2 && s.players! <= MAX_PLAYERS) this.settings.players = s.players!;
        if (MAPS.some((m) => m.id === s.map)) this.settings.map = s.map!;
        if (ROUND_TIMES.includes(s.roundTime!)) this.settings.roundTime = s.roundTime!;
        if (Number.isInteger(s.roundsToWin) && s.roundsToWin! >= 1 && s.roundsToWin! <= 3) this.settings.roundsToWin = s.roundsToWin!;
        this.sendLobby();
        return;
      }
    }
  }

  /** Un paso de simulación (1/60 s). En la sala de espera no hace nada. */
  tick(): void {
    const g = this.game;
    if (this.phase !== 'playing' || !g) return;
    const inputs: (PlayerInput | null)[] = this.slots.map((m, id) => {
      if (!m || !m.conn) return this.bots[id].update(g, STEP);
      // Atasco: lo que sobra se aplica ya, de golpe (los demás lo verán dar un salto).
      while (m.queue.length > MAX_QUEUE) {
        const late = m.queue.shift()!;
        g.stepPlayer(id, late.input);
        m.ack = late.seq;
      }
      // Una entrada por paso. Si aún no ha llegado ninguna, su monstruo espera:
      // así el servidor hace exactamente lo mismo que predijo su navegador.
      const next = m.queue.shift();
      if (!next) return null;
      m.ack = next.seq;
      return next.input;
    });
    g.step(inputs);
    this.events.push(...g.events);
    g.events.length = 0;
    this.tickNo++;

    if (this.tickNo % SNAP_EVERY === 0) {
      this.broadcast(takeSnapshot(g, this.tickNo, this.events, this.slots.map((m) => m?.ack ?? 0)));
      this.events = [];
    }

    if (g.phase === 'over') {
      if (this.overTimer < 0) {
        if (g.winner >= 0) this.wins[g.winner]++;
        this.overTimer = this.opts.betweenRounds ?? 3;
      }
      this.overTimer -= STEP;
      if (this.overTimer > 0) return;
      const champion = this.wins.findIndex((w) => w >= this.settings.roundsToWin);
      if (champion >= 0) this.endMatch(champion);
      else this.newRound();
    }
  }

  // ---------- Sala de espera ----------

  private monsterFree(monster: number, me: Member | null): boolean {
    return Number.isInteger(monster) && monster >= 0 && monster < MONSTER_COUNT
      && !this.members.some((m) => m !== me && m.monster === monster);
  }

  /** El monstruo pedido si está libre; si no, el primero que quede. */
  private freeMonster(wanted: number): number {
    if (this.monsterFree(wanted, null)) return wanted;
    for (let i = 0; i < MONSTER_COUNT; i++) if (this.monsterFree(i, null)) return i;
    return 0;
  }

  private welcome(member: Member): void {
    member.conn?.send({ t: 'welcome', code: this.code, you: member.id, token: member.token });
    this.sendLobby();
  }

  lobbyMsg(): LobbyMsg {
    return {
      t: 'lobby',
      code: this.code,
      host: this.host?.id ?? -1,
      phase: this.phase,
      members: this.members.map((m) => ({ id: m.id, name: m.name, monster: m.monster, ready: m.ready, connected: !!m.conn })),
      settings: { ...this.settings },
      lastWinner: this.lastWinner,
    };
  }

  private sendLobby(): void {
    const msg = this.lobbyMsg();
    for (const m of this.members) m.conn?.send(msg);
  }

  /** Cuando todas las personas conectadas están listas, empieza la partida. */
  private maybeStart(): void {
    const here = this.members.filter((m) => m.conn);
    if (here.length > 0 && here.every((m) => m.ready)) this.startMatch();
  }

  private startMatch(): void {
    this.phase = 'playing';
    this.lastWinner = null;
    const players = Math.max(this.settings.players, this.members.length);
    // Las personas primero, por orden de llegada; los huecos, para la IA con los monstruos que sobran.
    this.slots = Array.from({ length: players }, (_, i) => this.members[i] ?? null);
    const taken = new Set(this.members.map((m) => m.monster));
    const spare = Array.from({ length: MONSTER_COUNT }, (_, i) => i).filter((i) => !taken.has(i));
    this.skins = this.slots.map((m) => (m ? m.monster : spare.shift() ?? 0));
    this.names = this.slots.map((m, i) => (m ? m.name : `IA ${i + 1}`));
    this.slots.forEach((m, i) => {
      if (!m) return;
      m.slot = i;
      m.queue = [];
    });
    this.wins = new Array(players).fill(0);
    this.roundNo = 0;
    this.sendLobby();
    this.newRound();
  }

  /** Fin de la partida: todos vuelven a la sala de espera. Quien se había ido ya no vuelve. */
  private endMatch(champion: number): void {
    this.lastWinner = this.names[champion] ?? null;
    this.phase = 'waiting';
    this.game = null;
    for (let i = this.members.length - 1; i >= 0; i--) if (!this.members[i].conn) this.members.splice(i, 1);
    for (const m of this.members) {
      m.ready = false;
      m.slot = -1;
      m.queue = [];
    }
    this.sendLobby();
  }

  private newRound(): void {
    this.roundNo++;
    this.overTimer = -1;
    const seed = this.opts.seed ? this.opts.seed() : (Math.random() * 2 ** 32) >>> 0;
    this.info = { players: this.slots.length, seed, roundTime: this.settings.roundTime, map: this.settings.map };
    this.game = new Game(this.info);
    this.events = [];
    this.bots = this.slots.map((_, id) => new BotBrain(id, this.opts.difficulty));
    for (const m of this.slots) if (m) m.queue = [];
    for (const m of this.slots) if (m) this.sendRound(m);
  }

  private sendRound(m: Member): void {
    m.conn?.send({
      t: 'round', round: this.info, you: m.slot, wins: this.wins.slice(), roundNo: this.roundNo,
      roundsToWin: this.settings.roundsToWin, humans: this.humans(), names: this.names.slice(), skins: this.skins.slice(),
    });
  }

  private humans(): boolean[] {
    return this.slots.map((m) => !!m?.conn);
  }

  private broadcast(msg: ServerMsg): void {
    for (const m of this.slots) m?.conn?.send(msg);
  }
}

function randomToken(): string {
  return globalThis.crypto.randomUUID();
}
