// El vestíbulo del servidor: reparte a cada conexión en su sala según el código.
// Como la sala, no sabe nada de WebSocket: así se prueba entero sin red.

import { CODE_LENGTH, CODE_LETTERS, cleanCode, type ClientMsg, type RoomSettings } from '../src/net/protocol';
import { Room, type Conn, type Member, type RoomOptions } from './room';

/** Una sala sin nadie conectado se cierra tras este tiempo (para dar margen a recargar la página). */
export const EMPTY_ROOM_TTL = 60;
/**
 * Topes del servidor, pensados para el plan gratuito de Cloudflare (100.000 peticiones al día):
 * cada persona jugando gasta ~1 petición por segundo. Las plazas vacías las lleva la IA.
 */
export const MAX_ROOMS = 3;
export const MAX_PEOPLE = 12;
/** Cuántos mensajes de los jugadores cuentan como una petición (así lo cuenta Cloudflare). */
export const MESSAGES_PER_REQUEST = 20;

export interface LobbyOptions extends RoomOptions {
  code?: () => string;
  log?: (line: string) => void;
  maxRooms?: number;
  maxPeople?: number;
  /**
   * Cupo diario de peticiones (cada conexión cuenta 1 y cada mensaje 1/20). Al llegar, no se crean
   * salas ni entra gente nueva hasta el día siguiente (UTC); las partidas en marcha siguen.
   */
  dailyQuota?: number;
  /** Reloj (ms), para los tests. */
  now?: () => number;
}

/** Lo que el servidor sabe de cada conexión: en qué sala está y quién es. */
export interface Session {
  onMessage(msg: ClientMsg): void;
  close(): void;
}

export class Lobby {
  readonly rooms = new Map<string, Room>();
  /** Segundos que lleva vacía cada sala. */
  private emptyFor = new Map<string, number>();
  /** Peticiones gastadas hoy, y qué día es (días desde 1970, en UTC). */
  private used = 0;
  private day = -1;

  constructor(
    private readonly defaults: RoomSettings,
    private readonly opts: LobbyOptions,
  ) {}

  /** Personas en las salas (también las que se han caído a mitad de partida: su sitio se guarda). */
  get people(): number {
    let n = 0;
    for (const r of this.rooms.values()) n += r.members.length;
    return n;
  }

  /** El cupo gastado, para guardarlo (si el servidor se reinicia, no vuelve a empezar de cero). */
  get quota(): { day: number; used: number } {
    this.count(0);
    return { day: this.day, used: this.used };
  }

  /** Recupera el cupo guardado (si es de otro día, no cuenta). */
  restoreQuota(saved: { day: number; used: number }): void {
    this.count(0);
    if (saved.day === this.day && saved.used > this.used) this.used = saved.used;
  }

  /** Peticiones gastadas hoy. */
  get usedToday(): number {
    this.count(0);
    return this.used;
  }

  private count(requests: number): void {
    const day = Math.floor((this.opts.now?.() ?? Date.now()) / 86_400_000);
    if (day !== this.day) {
      this.day = day;
      this.used = 0;
    }
    this.used += requests;
  }

  private get overQuota(): boolean {
    return this.opts.dailyQuota !== undefined && this.usedToday >= this.opts.dailyQuota;
  }

  connect(conn: Conn): Session {
    this.count(1);
    let room: Room | null = null;
    let member: Member | null = null;
    const enter = (r: Room, req: { name?: unknown; monster?: unknown; token?: unknown }) => {
      // Quien vuelve con su token ya tenía sitio: los topes no le afectan.
      const back = typeof req.token === 'string' && r.members.some((m) => m.token === req.token && !m.conn);
      if (!back) {
        if (this.overQuota) return conn.send({ t: 'error', reason: 'quota' });
        if (this.people >= (this.opts.maxPeople ?? MAX_PEOPLE)) return conn.send({ t: 'error', reason: 'busy' });
      }
      const res = r.join(conn, req);
      if ('error' in res) {
        conn.send({ t: 'error', reason: res.error });
        return;
      }
      room = r;
      member = res.member;
      this.emptyFor.delete(r.code);
      this.opts.log?.(`Sala ${r.code}: entra ${member.name} (${r.connected} conectados)`);
    };
    return {
      onMessage: (msg) => {
        this.count(1 / MESSAGES_PER_REQUEST);
        if (!msg || typeof msg !== 'object') return;
        if (room && member) {
          room.onMessage(member, msg);
          return;
        }
        if (msg.t === 'create') {
          const r = this.tryCreate();
          if (typeof r === 'string') return conn.send({ t: 'error', reason: r });
          enter(r, msg);
        } else if (msg.t === 'join') {
          const code = cleanCode(msg.code);
          if (!code) return conn.send({ t: 'error', reason: 'badCode' });
          const r = this.rooms.get(code) ?? (msg.create ? this.tryCreate(code) : null);
          if (!r) return conn.send({ t: 'error', reason: 'notFound' });
          if (typeof r === 'string') return conn.send({ t: 'error', reason: r });
          enter(r, msg);
        }
      },
      close: () => {
        if (!room || !member) return;
        room.leave(member);
        this.opts.log?.(`Sala ${room.code}: sale ${member.name} (${room.connected} conectados)`);
      },
    };
  }

  /** Un paso para todas las salas. Las que llevan un rato sin nadie, se cierran. */
  tick(dt: number): void {
    for (const [code, room] of this.rooms) {
      if (room.connected > 0) {
        this.emptyFor.delete(code);
        room.tick();
        continue;
      }
      const t = (this.emptyFor.get(code) ?? 0) + dt;
      this.emptyFor.set(code, t);
      if (t >= EMPTY_ROOM_TTL) {
        this.rooms.delete(code);
        this.emptyFor.delete(code);
        this.opts.log?.(`Sala ${code}: cerrada`);
      }
    }
  }

  /** Crea una sala si caben (o dice por qué no). Las salas sin nadie dentro dejan su hueco. */
  private tryCreate(code?: string): Room | 'busy' | 'quota' {
    if (this.overQuota) return 'quota';
    if (this.rooms.size >= (this.opts.maxRooms ?? MAX_ROOMS)) {
      for (const [c, r] of this.rooms) {
        if (r.members.length === 0) {
          this.rooms.delete(c);
          this.emptyFor.delete(c);
          this.opts.log?.(`Sala ${c}: cerrada (hacía falta el hueco)`);
          break;
        }
      }
      if (this.rooms.size >= (this.opts.maxRooms ?? MAX_ROOMS)) return 'busy';
    }
    return this.createRoom(code);
  }

  private createRoom(code = this.newCode()): Room {
    const room = new Room(code, this.defaults, this.opts);
    this.rooms.set(code, room);
    this.opts.log?.(`Sala ${code}: creada`);
    return room;
  }

  private newCode(): string {
    for (;;) {
      const code = this.opts.code
        ? this.opts.code()
        : Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]).join('');
      if (!this.rooms.has(code)) return code;
    }
  }
}
