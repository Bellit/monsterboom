// Conexión del navegador con el servidor en línea.
import type { PlayerInput } from '../core/types';
import { LagLine, type LagOptions } from './lag';
import {
  DEFAULT_PORT, INPUT_BATCH, SnapshotBuffer, type ClientMsg, type ErrorReason, type LobbyMsg, type RoundMsg, type ServerMsg,
} from './protocol';

/** Cada cuánto se mide el ping (ms). */
const PING_EVERY = 1000;

/**
 * Dirección del servidor: ?online=ws://… o, por defecto, en desarrollo el mismo ordenador en el
 * puerto 8787 (npm run server), y en la web publicada /ws de la misma web (Cloudflare, ver cloudflare/).
 */
export function serverUrl(param: string | null): string {
  if (param && /^wss?:\/\//.test(param)) return param;
  if (!import.meta.env.DEV) return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  return `ws://${location.hostname || 'localhost'}:${DEFAULT_PORT}`;
}

export class OnlineClient {
  readonly buffer = new SnapshotBuffer();
  /** Conexión abierta: es el momento de pedir sala. */
  onOpen: () => void = () => {};
  /** Ya estás en la sala (con el token para volver si se corta). */
  onWelcome: (m: Extract<ServerMsg, { t: 'welcome' }>) => void = () => {};
  onLobby: (m: LobbyMsg) => void = () => {};
  onError: (reason: ErrorReason) => void = () => {};
  onRound: (m: RoundMsg) => void = () => {};
  onHumans: (humans: boolean[]) => void = () => {};
  /** Se ha cerrado la conexión (o no se ha podido abrir). */
  onClose: () => void = () => {};
  /** Último ping medido (ida y vuelta, en ms), o null si aún no hay. */
  ping: number | null = null;
  private ws: WebSocket;
  /** Número de la última entrada mandada. No se reinicia entre rondas: el servidor solo acepta números crecientes. */
  private seq = 0;
  /** Entradas que aún no se han mandado (se mandan de INPUT_BATCH en INPUT_BATCH). */
  private batch: [PlayerInput['dir'], 0 | 1][] = [];
  private closed = false;
  private pingTimer = 0;
  /** Red lenta simulada (?online&retraso=…): un sentido para lo que sale y otro para lo que entra. */
  private out: LagLine<string> | null = null;
  private in: LagLine<string> | null = null;

  constructor(readonly url: string, readonly lag: LagOptions | null = null) {
    this.ws = new WebSocket(url);
    if (lag) {
      this.out = new LagLine(lag, (data) => this.ws.readyState === WebSocket.OPEN && this.ws.send(data));
      this.in = new LagLine(lag, (data) => this.receive(data));
    }
    this.ws.addEventListener('message', (e) => this.through(this.in, String(e.data), (d) => this.receive(d)));
    this.ws.addEventListener('open', () => {
      this.onOpen();
      this.sendMsg({ t: 'ping', n: performance.now() });
      this.pingTimer = window.setInterval(() => this.sendMsg({ t: 'ping', n: performance.now() }), PING_EVERY);
    });
    this.ws.addEventListener('close', () => {
      clearInterval(this.pingTimer);
      if (!this.closed) this.onClose();
      this.closed = true;
    });
  }

  /** Pasa un mensaje por la red lenta si la hay; si no, lo entrega ya. */
  private through(line: LagLine<string> | null, data: string, now: (d: string) => void): void {
    if (!line) return now(data);
    const wait = line.push(data, performance.now());
    setTimeout(() => line.flush(performance.now()), wait);
  }

  private receive(data: string): void {
    const m = JSON.parse(data) as ServerMsg;
    switch (m.t) {
      case 'round':
        this.buffer.clear();
        this.onRound(m);
        break;
      case 'snap':
        this.buffer.push(m, performance.now());
        break;
      case 'humans':
        this.onHumans(m.humans);
        break;
      case 'pong':
        this.ping = Math.round(performance.now() - m.n);
        break;
      case 'welcome':
        this.onWelcome(m);
        break;
      case 'lobby':
        this.onLobby(m);
        break;
      case 'error':
        this.onError(m.reason);
        break;
    }
  }

  /** Manda un mensaje al servidor (pasando por la red lenta, si la hay). */
  sendMsg(msg: ClientMsg): void {
    if (this.ws.readyState !== WebSocket.OPEN) return;
    this.through(this.out, JSON.stringify(msg), (d) => this.ws.send(d));
  }

  /**
   * Apunta la entrada de un paso (una por paso, numeradas) y devuelve su número.
   * Se mandan juntas cada INPUT_BATCH pasos, para gastar menos mensajes.
   */
  sendInput(input: PlayerInput): number {
    const seq = ++this.seq;
    this.batch.push([input.dir, input.bomb ? 1 : 0]);
    if (this.batch.length >= INPUT_BATCH) {
      this.sendMsg({ t: 'input', seq: seq - this.batch.length + 1, steps: this.batch });
      this.batch = [];
    }
    return seq;
  }

  /** Cierra sin avisar a onClose (salida voluntaria). */
  close(): void {
    this.closed = true;
    clearInterval(this.pingTimer);
    this.ws.close();
  }
}
