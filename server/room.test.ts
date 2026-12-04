import { describe, expect, it } from 'vitest';
import { Room } from './room';
import { BASE_SPEED, STEP } from '../src/core/game';
import type { ServerMsg, Snapshot } from '../src/net/protocol';

function conn() {
  const got: ServerMsg[] = [];
  return { got, send: (m: ServerMsg) => got.push(m) };
}

const opts = { players: 4, map: 'classic' as const, roundTime: 60, difficulty: 'normal' as const, seed: () => 7 };

describe('sala', () => {
  it('reparte huecos por orden de llegada y avisa de la ronda', () => {
    const room = new Room(opts);
    const a = conn();
    const b = conn();
    expect(room.join(a)).toBe(0);
    expect(room.join(b)).toBe(1);
    const last = b.got.filter((m) => m.t === 'round').pop();
    expect(last).toMatchObject({ t: 'round', you: 1, humans: [true, true, false, false] });
    expect(a.got.filter((m) => m.t === 'round').pop()).toMatchObject({ you: 0 });
  });

  it('manda unas 20 instantáneas por segundo', () => {
    const room = new Room(opts);
    const a = conn();
    room.join(a);
    for (let i = 0; i < 60; i++) room.tick();
    expect(a.got.filter((m) => m.t === 'snap')).toHaveLength(20);
  });

  it('el monstruo de cada persona obedece a su entrada', () => {
    const room = new Room({ ...opts, players: 2 });
    const a = conn();
    const b = conn();
    room.join(a);
    room.join(b);
    const x0 = room.current.players[0].x;
    const y1 = room.current.players[1].y;
    // Una entrada por paso, como manda el navegador: 3 s de cuenta atrás y medio más.
    let seq = 0;
    for (let i = 0; i < 60 * 4; i++) {
      seq++;
      room.onMessage(0, { t: 'input', seq, dir: 4, bomb: false }); // derecha
      room.onMessage(1, { t: 'input', seq, dir: 1, bomb: i === 60 * 3.5 }); // arriba, y una bomba
      room.tick();
    }
    expect(room.current.players[0].x).toBeGreaterThan(x0);
    expect(room.current.players[1].y).toBeLessThan(y1);
    const snaps = b.got.filter((m): m is Snapshot => m.t === 'snap');
    expect(snaps.some((s) => s.events.some((e) => e.type === 'bomb'))).toBe(true);
  });

  it('sin entrada nueva, el monstruo espera; y cada foto dice hasta qué entrada se ha aplicado', () => {
    const room = new Room({ ...opts, players: 2, seed: () => 7 });
    const a = conn();
    room.join(a);
    for (let i = 0; i < 60 * 3; i++) room.onMessage(0, { t: 'input', seq: i + 1, dir: 0, bomb: false });
    for (let i = 0; i < 60 * 3 + 1; i++) room.tick();
    const x0 = room.current.players[0].x;
    for (let i = 0; i < 30; i++) room.tick(); // no llega nada: se queda quieto
    expect(room.current.players[0].x).toBe(x0);
    for (let i = 0; i < 3; i++) room.onMessage(0, { t: 'input', seq: 181 + i, dir: 4, bomb: false });
    for (let i = 0; i < 6; i++) room.tick();
    expect(room.current.players[0].x).toBeGreaterThan(x0);
    const last = a.got.filter((m): m is Snapshot => m.t === 'snap').pop()!;
    expect(last.ack[0]).toBe(183);
  });

  it('tras un atasco aplica de golpe lo que sobra, sin perder entradas', () => {
    const room = new Room({ ...opts, players: 2 });
    room.join(conn());
    for (let i = 0; i < 60 * 3 + 1; i++) {
      room.onMessage(0, { t: 'input', seq: i + 1, dir: 0, bomb: false });
      room.tick();
    }
    const x0 = room.current.players[0].x;
    // Llegan 10 a la vez: en un paso se aplican las 7 que sobran de la cola, más la que toca.
    for (let i = 0; i < 10; i++) room.onMessage(0, { t: 'input', seq: 182 + i, dir: 4, bomb: false });
    room.tick();
    const step = BASE_SPEED * STEP;
    expect(room.current.players[0].x - x0).toBeCloseTo(8 * step, 5);
    // Las otras 2 salen en los pasos siguientes, una por paso; luego espera.
    for (let i = 0; i < 3; i++) room.tick();
    expect(room.current.players[0].x - x0).toBeCloseTo(10 * step, 5);
  });

  it('si se va una persona, la IA lleva su monstruo', () => {
    const room = new Room({ ...opts, players: 2 });
    const a = conn();
    room.join(a);
    room.leave(0);
    expect(room.humans).toBe(0);
    const b = conn();
    expect(room.join(b)).toBe(0);
  });

  it('con la sala llena no deja entrar', () => {
    const room = new Room({ ...opts, players: 2 });
    room.join(conn());
    room.join(conn());
    const c = conn();
    expect(room.join(c)).toBeNull();
    expect(c.got).toEqual([{ t: 'full' }]);
  });

  it('contesta al ping en el acto con el mismo número', () => {
    const room = new Room(opts);
    const a = conn();
    room.join(a);
    room.onMessage(0, { t: 'ping', n: 42 });
    expect(a.got[a.got.length - 1]).toEqual({ t: 'pong', n: 42 });
  });
});
