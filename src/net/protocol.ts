// Protocolo del multijugador en línea. Lo usan el servidor (Node) y el cliente (navegador),
// así que, como src/core, no depende de Phaser ni del navegador.
//
// Idea: el servidor es el único que simula (servidor autoritativo). Los clientes mandan
// solo lo que quieren hacer (PlayerInput) y reciben fotos del estado (instantáneas).
// El cliente guarda una copia del Game que no simula: solo se rellena con las fotos.

import type { Game, Phase } from '../core/game';
import type { MapId } from '../core/maps';
import type { CurseType, Dir, GameEvent } from '../core/types';

export const DEFAULT_PORT = 8787;
/** El servidor manda una instantánea cada tantos pasos (60 / 3 = 20 por segundo). */
export const SNAP_EVERY = 3;
/** El cliente dibuja con este retraso (en pasos) para tener siempre dos fotos entre las que interpolar. */
export const INTERP_DELAY = 6;

/** Lo necesario para que cliente y servidor generen exactamente el mismo mapa. */
export interface RoundInfo {
  players: number;
  seed: number;
  roundTime: number;
  map: MapId;
}

// ---------- Mensajes ----------

/** Lo que elige el anfitrión de la sala. */
export interface RoomSettings {
  /** Monstruos en total: los que no son de nadie los lleva la IA. */
  players: number;
  map: MapId;
  roundTime: number;
  /** Rondas que hay que ganar para llevarse la partida. */
  roundsToWin: number;
}

/** Una persona en la sala de espera. */
export interface MemberInfo {
  /** Número fijo dentro de la sala (no es el de la partida). */
  id: number;
  name: string;
  /** Monstruo elegido (índice de MONSTERS). */
  monster: number;
  ready: boolean;
  /** Si se ha cortado su conexión (a mitad de partida la IA lleva su monstruo). */
  connected: boolean;
}

export type LobbyMsg = {
  t: 'lobby';
  code: string;
  /** id del anfitrión (el que elige mapa y tiempo). */
  host: number;
  /** 'waiting': sala de espera; 'playing': partida en marcha. */
  phase: 'waiting' | 'playing';
  members: MemberInfo[];
  settings: RoomSettings;
  /** Quién ganó la última partida (al volver a la sala de espera). */
  lastWinner: string | null;
};

export type ErrorReason = 'full' | 'notFound' | 'started' | 'badCode' | 'busy' | 'quota';

/**
 * Entradas que se juntan en cada mensaje (60 pasos por segundo → 20 mensajes por segundo).
 * Lo que manda cada jugador es lo que más gasta del cupo del servidor; tu monstruo no lo nota
 * gracias a la predicción, y los demás te ven como mucho 2 pasos (33 ms) más tarde.
 */
export const INPUT_BATCH = 3;
/** Más entradas que esto en un mensaje no se aceptan. */
export const MAX_STEPS_PER_MSG = 10;
/** Un mensaje del navegador más largo que esto (en caracteres) ni se lee. */
export const MAX_MSG_LENGTH = 2048;

/** Lee un mensaje del navegador: null si es demasiado largo o no es JSON. */
export function parseClientMsg(data: unknown): ClientMsg | null {
  if (typeof data !== 'string' || data.length > MAX_MSG_LENGTH) return null;
  try {
    return JSON.parse(data) as ClientMsg;
  } catch {
    return null;
  }
}

export type ClientMsg =
  /** Crear una sala nueva (el servidor elige el código). */
  | { t: 'create'; name: string; monster: number }
  /** Entrar en una sala. Con `token`, recuperar tu sitio (si te habías caído). Con `create`, crearla si no existe. */
  | { t: 'join'; code: string; name: string; monster: number; token?: string; create?: boolean }
  /** Cambios tuyos en la sala de espera. */
  | { t: 'member'; name?: string; monster?: number; ready?: boolean }
  /** Cambios del anfitrión. */
  | { t: 'settings'; settings: Partial<RoomSettings> }
  /** La entrada de un paso. `seq` la numera para que el servidor diga hasta cuál ha aplicado. */
  /** Varias entradas seguidas (una por paso): la primera es la número seq, la siguiente seq + 1… Cada una, [dirección, bomba 0/1]. */
  | { t: 'input'; seq: number; steps: [Dir, 0 | 1][] }
  /** Para medir el ping: el servidor devuelve el mismo número en un «pong». */
  | { t: 'ping'; n: number };

export type RoundMsg = {
  t: 'round';
  round: RoundInfo;
  /** Tu monstruo en esta partida. */
  you: number;
  wins: number[];
  roundNo: number;
  roundsToWin: number;
  humans: boolean[];
  /** Nombre y monstruo (índice de MONSTERS) de cada jugador de la partida. */
  names: string[];
  skins: number[];
};

export type ServerMsg =
  /** Ya estás dentro. Guarda el `token` para volver si se corta. */
  | { t: 'welcome'; code: string; you: number; token: string }
  | LobbyMsg
  | { t: 'error'; reason: ErrorReason }
  | RoundMsg
  | { t: 'humans'; humans: boolean[] }
  | { t: 'pong'; n: number }
  | Snapshot;

/** Letras de los códigos de sala: sin las que se confunden (I, L, O, 0, 1). */
export const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_LENGTH = 4;
/** Normaliza un código escrito a mano; null si no vale. */
export function cleanCode(s: unknown): string | null {
  if (typeof s !== 'string') return null;
  const c = s.trim().toUpperCase();
  return /^[A-Z0-9]{3,8}$/.test(c) ? c : null;
}

/** Apodo limpio: sin caracteres raros, de 1 a 12 letras. */
export const NAME_MAX = 12;
export function cleanName(s: unknown, fallback: string): string {
  const n = typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, NAME_MAX) : '';
  return n || fallback;
}

// ---------- Instantáneas ----------

export interface PlayerSnap {
  x: number;
  y: number;
  alive: boolean;
  deadFor: number;
  maxBombs: number;
  range: number;
  speedLv: number;
  kick: boolean;
  throw: boolean;
  shield: boolean;
  invuln: number;
  curse: CurseType | null;
  curseTime: number;
  facing: Dir;
  moving: boolean;
  iceDir: Dir;
  tpLock: number;
}

export interface BombSnap {
  id: number;
  owner: number;
  tx: number;
  ty: number;
  fuse: number;
  range: number;
  slide: Dir;
  slideSpeed: number;
  offset: number;
  flight: { fromX: number; fromY: number; t: number; dur: number } | null;
  /** Quién está aún encima y puede salir (hace falta para predecir tu movimiento). */
  passable: number[];
}

export interface Snapshot {
  t: 'snap';
  /** Paso de simulación del servidor (no se reinicia entre rondas). */
  tick: number;
  phase: Phase;
  timeLeft: number;
  startTimer: number;
  winner: number;
  /** Por jugador: número de la última entrada que el servidor ya ha aplicado (0 si ninguna). */
  ack: number[];
  players: PlayerSnap[];
  bombs: BombSnap[];
  tiles: number[];
  floor: number[];
  powerups: number[];
  /** Llamas activas en trios: casilla, tiempo restante, forma. */
  flames: number[];
  /** Bloques ardiendo en parejas: casilla, tiempo restante. */
  burning: number[];
  /** Eventos ocurridos desde la instantánea anterior (sonidos y efectos). */
  events: GameEvent[];
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Saca una foto del estado de la partida. Los eventos se pasan aparte (el servidor los acumula). */
export function takeSnapshot(game: Game, tick: number, events: GameEvent[], ack: number[] = []): Snapshot {
  const flames: number[] = [];
  for (let k = 0; k < game.flames.length; k++) {
    if (game.flames[k] > 0) flames.push(k, r3(game.flames[k]), game.flameMask[k]);
  }
  const burning: number[] = [];
  for (const [k, left] of game.burning) burning.push(k, r3(left));
  return {
    t: 'snap',
    tick,
    phase: game.phase,
    timeLeft: r3(game.timeLeft),
    startTimer: r3(game.startTimer),
    winner: game.winner,
    ack: game.players.map((_, i) => ack[i] ?? 0),
    players: game.players.map((p) => ({
      x: r3(p.x), y: r3(p.y), alive: p.alive, deadFor: r3(p.deadFor),
      maxBombs: p.maxBombs, range: p.range, speedLv: p.speedLv,
      kick: p.kick, throw: p.throw, shield: p.shield, invuln: r3(p.invuln),
      curse: p.curse, curseTime: r3(p.curseTime), facing: p.facing, moving: p.moving, iceDir: p.iceDir,
      tpLock: p.tpLock,
    })),
    bombs: game.bombs.map((b) => ({
      id: b.id, owner: b.owner, tx: b.tx, ty: b.ty, fuse: r3(b.fuse), range: b.range,
      slide: b.slide, slideSpeed: b.slideSpeed, offset: r3(b.offset),
      flight: b.flight ? { fromX: b.flight.fromX, fromY: b.flight.fromY, t: r3(b.flight.t), dur: b.flight.dur } : null,
      passable: [...b.passable],
    })),
    tiles: Array.from(game.tiles),
    floor: Array.from(game.floor),
    powerups: Array.from(game.powerups),
    flames,
    burning,
    events,
  };
}

const lerp = (a: number, b: number, f: number) => a + (b - a) * f;

/**
 * Copia una foto en la partida del cliente. Si se da `next` y `f` (0..1), las posiciones
 * se interpolan entre las dos fotos para que el movimiento sea suave aunque solo
 * lleguen 20 por segundo.
 */
export function applySnapshot(game: Game, a: Snapshot, next?: Snapshot, f = 0): void {
  game.phase = a.phase;
  game.timeLeft = next ? lerp(a.timeLeft, next.timeLeft, f) : a.timeLeft;
  game.startTimer = a.startTimer;
  game.winner = a.winner;

  a.players.forEach((s, i) => {
    const p = game.players[i];
    if (!p) return;
    Object.assign(p, s);
    const n = next?.players[i];
    // Si salta más de una casilla (portal) no se interpola: se teletransporta.
    if (n && Math.abs(n.x - s.x) + Math.abs(n.y - s.y) < 1.5) {
      p.x = lerp(s.x, n.x, f);
      p.y = lerp(s.y, n.y, f);
    }
    if (n && n.alive === s.alive) p.deadFor = lerp(s.deadFor, n.deadFor, f);
  });

  game.bombs = a.bombs.map((s) => {
    const n = next?.bombs.find((b) => b.id === s.id);
    const same = n && n.tx === s.tx && n.ty === s.ty && n.slide === s.slide;
    const flight = s.flight ? { ...s.flight } : null;
    if (flight && n?.flight) flight.t = lerp(s.flight!.t, n.flight.t, f);
    return {
      ...s,
      fuse: n ? lerp(s.fuse, n.fuse, f) : s.fuse,
      offset: same ? lerp(s.offset, n.offset, f) : s.offset,
      flight,
      passable: new Set(s.passable),
    };
  });

  game.tiles.set(a.tiles);
  game.floor.set(a.floor);
  game.powerups.set(a.powerups);
  game.flames.fill(0);
  game.flameMask.fill(0);
  for (let i = 0; i < a.flames.length; i += 3) {
    game.flames[a.flames[i]] = a.flames[i + 1];
    game.flameMask[a.flames[i]] = a.flames[i + 2];
  }
  game.burning.clear();
  for (let i = 0; i < a.burning.length; i += 2) game.burning.set(a.burning[i], a.burning[i + 1]);
}

/**
 * Búfer de instantáneas del cliente: guarda las que llegan y decide qué dibujar
 * en cada momento (un poco en el pasado, para poder interpolar).
 */
export class SnapshotBuffer {
  private snaps: Snapshot[] = [];
  /** Diferencia estimada entre el reloj del servidor (en pasos) y el local (en ms / paso). */
  private offset: number | null = null;
  /** Último paso cuyos eventos ya se han entregado. */
  private delivered = -1;

  constructor(private readonly stepMs = 1000 / 60) {}

  clear(): void {
    this.snaps = [];
    this.offset = null;
  }

  push(s: Snapshot, nowMs: number): void {
    // Llegan en orden (WebSocket va sobre TCP), pero por si acaso se descartan las viejas.
    const last = this.snaps[this.snaps.length - 1];
    if (last && s.tick <= last.tick) return;
    this.snaps.push(s);
    const sample = s.tick - nowMs / this.stepMs;
    // Suavizado: los paquetes llegan con algo de baile (jitter) y no queremos que el dibujo tiemble.
    if (this.offset === null || Math.abs(sample - this.offset) > 30) this.offset = sample;
    else this.offset += (sample - this.offset) * 0.05;
  }

  get size(): number {
    return this.snaps.length;
  }

  /** La foto más reciente que ha llegado (lo último que se sabe del servidor). */
  get latest(): Snapshot | undefined {
    return this.snaps[this.snaps.length - 1];
  }

  /** Paso del servidor que toca dibujar ahora. */
  renderTick(nowMs: number): number {
    return (this.offset ?? 0) + nowMs / this.stepMs - INTERP_DELAY;
  }

  /**
   * Rellena `game` con el estado que toca dibujar y devuelve los eventos nuevos
   * (los de las fotos que ya han «pasado»). Devuelve null si aún no ha llegado nada.
   */
  sample(game: Game, nowMs: number): GameEvent[] | null {
    if (this.snaps.length === 0) return null;
    const rt = this.renderTick(nowMs);
    let i = 0;
    while (i + 1 < this.snaps.length && this.snaps[i + 1].tick <= rt) i++;
    const a = this.snaps[i];
    const b = this.snaps[i + 1];
    if (b && rt > a.tick) applySnapshot(game, a, b, Math.min(1, (rt - a.tick) / (b.tick - a.tick)));
    else applySnapshot(game, a);

    const events: GameEvent[] = [];
    for (const s of this.snaps.slice(0, i + 1)) {
      if (s.tick > this.delivered) {
        events.push(...s.events);
        this.delivered = s.tick;
      }
    }
    // Lo anterior a la foto actual ya no hace falta.
    if (i > 0) this.snaps.splice(0, i);
    return events;
  }
}
