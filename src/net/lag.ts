// Red lenta simulada, para probar el juego en línea como si fuera por internet sin salir de casa.
// Va en el navegador: retrasa lo que manda y lo que recibe (con ?online&retraso=150&jitter=20&perdida=2).
//
// WebSocket va sobre TCP, así que un paquete perdido no desaparece: TCP lo vuelve a mandar
// y, mientras tanto, todo lo que venía detrás espera (los mensajes siempre llegan en orden).
// Por eso aquí «perder» un mensaje es retrasarlo un reenvío y atascar a los siguientes.

export interface LagOptions {
  /** Retraso de ida y vuelta en ms (la mitad en cada sentido). */
  rtt: number;
  /** Variación aleatoria de cada mensaje, en ms (más o menos). */
  jitter: number;
  /** Probabilidad (0..1) de que un mensaje se pierda y haya que reenviarlo. */
  loss: number;
}

/** Lo que tarda TCP en darse cuenta de una pérdida y reenviar (como mínimo ~200 ms). */
export const MIN_RETRANSMIT = 200;

/** Lee las opciones de la dirección. Devuelve null si no se pide ningún retraso. */
export function lagFromParams(params: URLSearchParams): LagOptions | null {
  const num = (name: string, max: number) => Math.min(max, Math.max(0, Number(params.get(name)) || 0));
  const opts = { rtt: num('retraso', 2000), jitter: num('jitter', 500), loss: num('perdida', 50) / 100 };
  return opts.rtt || opts.jitter || opts.loss ? opts : null;
}

/**
 * Un sentido de la conexión: entra un mensaje, sale más tarde. Conserva el orden, como TCP.
 * No usa temporizadores: `push` dice cuánto falta y `flush` entrega lo que ya toca.
 */
export class LagLine<T> {
  private queue: { at: number; msg: T }[] = [];
  private lastAt = -Infinity;

  constructor(
    private readonly opts: LagOptions,
    private readonly deliver: (msg: T) => void,
    private readonly rand: () => number = Math.random,
  ) {}

  /** Mete un mensaje y devuelve dentro de cuántos ms hay que llamar a flush. */
  push(msg: T, now: number): number {
    const { rtt, jitter, loss } = this.opts;
    let at = now + rtt / 2 + (this.rand() * 2 - 1) * jitter;
    if (loss > 0 && this.rand() < loss) at += Math.max(MIN_RETRANSMIT, rtt);
    // En orden: no puede adelantar al anterior (si uno se atasca, los de detrás esperan).
    at = Math.max(at, this.lastAt, now);
    this.lastAt = at;
    this.queue.push({ at, msg });
    return at - now;
  }

  /** Entrega, en orden, los mensajes cuyo momento ya ha llegado. */
  flush(now: number): void {
    while (this.queue.length && this.queue[0].at <= now) this.deliver(this.queue.shift()!.msg);
  }

  get pending(): number {
    return this.queue.length;
  }
}
