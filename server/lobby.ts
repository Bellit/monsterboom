// El vestíbulo del servidor: reparte a cada conexión en su sala según el código.
// Como la sala, no sabe nada de WebSocket: así se prueba entero sin red.

import { CODE_LENGTH, CODE_LETTERS, cleanCode, type ClientMsg, type RoomSettings } from '../src/net/protocol';
import { Room, type Conn, type Member, type RoomOptions } from './room';

/** Una sala sin nadie conectado se cierra tras este tiempo (para dar margen a recargar la página). */
export const EMPTY_ROOM_TTL = 60;

/** Lo que el servidor sabe de cada conexión: en qué sala está y quién es. */
export interface Session {
  onMessage(msg: ClientMsg): void;
  close(): void;
}

export class Lobby {
  readonly rooms = new Map<string, Room>();
  /** Segundos que lleva vacía cada sala. */
  private emptyFor = new Map<string, number>();

  constructor(
    private readonly defaults: RoomSettings,
    private readonly opts: RoomOptions & { code?: () => string; log?: (line: string) => void },
  ) {}

  connect(conn: Conn): Session {
    let room: Room | null = null;
    let member: Member | null = null;
    const enter = (r: Room, req: { name?: unknown; monster?: unknown; token?: unknown }) => {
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
        if (!msg || typeof msg !== 'object') return;
        if (room && member) {
          room.onMessage(member, msg);
          return;
        }
        if (msg.t === 'create') {
          enter(this.createRoom(), msg);
        } else if (msg.t === 'join') {
          const code = cleanCode(msg.code);
          if (!code) return conn.send({ t: 'error', reason: 'badCode' });
          const r = this.rooms.get(code) ?? (msg.create ? this.createRoom(code) : null);
          if (!r) return conn.send({ t: 'error', reason: 'notFound' });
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
