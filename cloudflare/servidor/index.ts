// El servidor del multijugador en Cloudflare: un Worker y un Durable Object con todo el vestíbulo dentro.
// Es lo mismo que server/index.ts (Node) pero en la red de Cloudflare: la misma sala, el mismo vestíbulo,
// la misma lógica del juego. Un solo objeto lleva todas las salas: así, aunque esté encendido
// las 24 horas, no pasa del tiempo gratuito del día (ver «Topes» en el capítulo 3 de DISENO.md).
//
// El juego publicado se conecta a wss://boom-monsters.pages.dev/ws: esa dirección la atiende
// functions/ws.ts (en Pages), que pasa la conexión a este objeto.

import { DurableObject } from 'cloudflare:workers';
import { STEP } from '../../src/core/game';
import { parseClientMsg, type ServerMsg } from '../../src/net/protocol';
import { Lobby } from '../../server/lobby';
import { toLobby } from './puerta';

export interface Env {
  LOBBY: DurableObjectNamespace<LobbyDO>;
}

/** Lo que trae cada sala nueva (luego el anfitrión lo cambia). */
const DEFAULTS = { players: 4, map: 'classic', roundTime: 120, roundsToWin: 2 } as const;
/** Cupo diario de peticiones: Cloudflare da 100.000 gratis; el resto es margen para acabar las partidas. */
const DAILY_QUOTA = 90_000;
/** Cada cuánto se guarda lo gastado del cupo (s). */
const SAVE_EVERY = 30;

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return toLobby(request, env.LOBBY);
  },
} satisfies ExportedHandler<Env>;

export class LobbyDO extends DurableObject<Env> {
  private readonly lobby = new Lobby(DEFAULTS, {
    difficulty: 'normal',
    dailyQuota: DAILY_QUOTA,
    log: (line) => console.log(line),
  });
  private sockets = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private last = 0;
  private acc = 0;
  private sinceSave = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get<{ day: number; used: number }>('cupo');
      if (saved) this.lobby.restoreQuota(saved);
    });
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Solo WebSocket', { status: 426 });
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    const session = this.lobby.connect({
      send: (msg: ServerMsg) => {
        try {
          server.send(JSON.stringify(msg));
        } catch {
          // Ya cerrado: lo recoge el evento close.
        }
      },
    });
    this.sockets++;
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      this.sockets--;
      session.close();
      try {
        server.close(1000, 'adiós');
      } catch {
        // Ya estaba cerrado.
      }
    };
    server.addEventListener('message', (e) => {
      const msg = parseClientMsg(e.data);
      if (msg) session.onMessage(msg);
    });
    server.addEventListener('close', close);
    server.addEventListener('error', close);
    this.start();
    return new Response(null, { status: 101, webSocket: client });
  }

  /**
   * Bucle a paso fijo, como en Node: se acumula el tiempo real y se dan los pasos que toquen.
   * Solo corre mientras hay alguien conectado o salas abiertas; si no, el objeto puede descansar
   * (y deja de contar tiempo).
   */
  private start(): void {
    if (this.timer) return;
    this.last = Date.now();
    this.acc = 0;
    this.timer = setInterval(() => {
      const now = Date.now();
      const dt = Math.min(now - this.last, 250) / 1000;
      this.last = now;
      this.acc += dt;
      while (this.acc >= STEP) {
        this.lobby.tick(STEP);
        this.acc -= STEP;
      }
      this.sinceSave += dt;
      if (this.sinceSave >= SAVE_EVERY) this.save();
      if (this.sockets === 0 && this.lobby.rooms.size === 0) this.stop();
    }, 1000 / 60);
  }

  private stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.save();
  }

  private save(): void {
    this.sinceSave = 0;
    void this.ctx.storage.put('cupo', this.lobby.quota);
  }
}
