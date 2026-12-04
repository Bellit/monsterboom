import { describe, expect, it } from 'vitest';
import { LagLine, lagFromParams, MIN_RETRANSMIT } from './lag';

/** Azar fijo: devuelve los valores dados en orden (y 0,5 cuando se acaban). */
function seq(...values: number[]) {
  return () => values.shift() ?? 0.5;
}

describe('red lenta simulada', () => {
  it('lee las opciones de la dirección', () => {
    expect(lagFromParams(new URLSearchParams('online'))).toBeNull();
    expect(lagFromParams(new URLSearchParams('online&retraso=150&jitter=20&perdida=2')))
      .toEqual({ rtt: 150, jitter: 20, loss: 0.02 });
    expect(lagFromParams(new URLSearchParams('retraso=-5&perdida=abc&jitter=9999')))
      .toEqual({ rtt: 0, jitter: 500, loss: 0 });
  });

  it('retrasa cada mensaje la mitad del ida y vuelta', () => {
    const got: string[] = [];
    const line = new LagLine({ rtt: 200, jitter: 0, loss: 0 }, (m: string) => got.push(m), seq());
    expect(line.push('a', 1000)).toBe(100);
    line.flush(1099);
    expect(got).toEqual([]);
    line.flush(1100);
    expect(got).toEqual(['a']);
  });

  it('con jitter cada mensaje tarda distinto, pero nunca se adelantan', () => {
    const got: number[] = [];
    // El primero sale tarde (+20) y el segundo pronto (-20): el segundo espera al primero.
    const line = new LagLine({ rtt: 100, jitter: 20, loss: 0 }, (m: number) => got.push(m), seq(1, 0));
    expect(line.push(1, 0)).toBe(70);
    expect(line.push(2, 10)).toBe(60);
    line.flush(69);
    expect(got).toEqual([]);
    line.flush(70);
    expect(got).toEqual([1, 2]);
  });

  it('un mensaje perdido se reenvía y atasca a los de detrás', () => {
    const got: number[] = [];
    // rand: jitter (0,5 = nada), pérdida (0 → se pierde); luego el segundo no se pierde.
    const line = new LagLine({ rtt: 100, jitter: 0, loss: 0.1 }, (m: number) => got.push(m), seq(0.5, 0, 0.5, 0.9));
    expect(line.push(1, 0)).toBe(50 + MIN_RETRANSMIT);
    expect(line.push(2, 20)).toBe(50 + MIN_RETRANSMIT - 20);
    line.flush(100);
    expect(got).toEqual([]);
    expect(line.pending).toBe(2);
    line.flush(50 + MIN_RETRANSMIT);
    expect(got).toEqual([1, 2]);
  });
});
