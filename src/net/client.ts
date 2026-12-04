// Conexión del navegador con el servidor en línea.
import type { PlayerInput } from '../core/types';
import { DEFAULT_PORT, SnapshotBuffer, type ServerMsg } from './protocol';

export type RoundMsg = Extract<ServerMsg, { t: 'round' }>;

/** Dirección del servidor: ?online=ws://… o, por defecto, el mismo ordenador en el puerto 8787. */
export function serverUrl(param: string | null): string {
  if (param && /^wss?:\/\//.test(param)) return param;
  return `ws://${location.hostname || 'localhost'}:${DEFAULT_PORT}`;
}

export class OnlineClient {
  readonly buffer = new SnapshotBuffer();
  onRound: (m: RoundMsg) => void = () => {};
  onHumans: (humans: boolean[]) => void = () => {};
  /** Se ha cerrado la conexión (o no se ha podido abrir). `full`: la sala estaba llena. */
  onClose: (full: boolean) => void = () => {};
  private ws: WebSocket;
  private lastDir = -1;
  private full = false;
  private closed = false;

  constructor(readonly url: string) {
    this.ws = new WebSocket(url);
    this.ws.addEventListener('message', (e) => this.receive(JSON.parse(String(e.data)) as ServerMsg));
    this.ws.addEventListener('close', () => {
      if (!this.closed) this.onClose(this.full);
      this.closed = true;
    });
  }

  private receive(m: ServerMsg): void {
    switch (m.t) {
      case 'round':
        this.buffer.clear();
        this.lastDir = -1;
        this.onRound(m);
        break;
      case 'snap':
        this.buffer.push(m, performance.now());
        break;
      case 'humans':
        this.onHumans(m.humans);
        break;
      case 'full':
        this.full = true;
        break;
    }
  }

  /** Manda la entrada solo cuando cambia algo: dirección nueva o bomba pulsada. */
  send(input: PlayerInput): void {
    if (input.dir === this.lastDir && !input.bomb) return;
    if (this.ws.readyState !== WebSocket.OPEN) return;
    this.lastDir = input.dir;
    this.ws.send(JSON.stringify({ t: 'input', dir: input.dir, bomb: input.bomb }));
  }

  /** Cierra sin avisar a onClose (salida voluntaria). */
  close(): void {
    this.closed = true;
    this.ws.close();
  }
}
