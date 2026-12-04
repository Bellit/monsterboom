import { describe, expect, it } from 'vitest';
import { Room } from './room';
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
    room.onMessage(0, { t: 'input', dir: 4, bomb: false }); // derecha
    room.onMessage(1, { t: 'input', dir: 1, bomb: false }); // arriba
    for (let i = 0; i < 60 * 3.5; i++) room.tick(); // 3 s de cuenta atrás y medio más
    room.onMessage(1, { t: 'input', dir: 1, bomb: true }); // y bomba
    for (let i = 0; i < 30; i++) room.tick();
    expect(room.current.players[0].x).toBeGreaterThan(x0);
    expect(room.current.players[1].y).toBeLessThan(y1);
    const snaps = b.got.filter((m): m is Snapshot => m.t === 'snap');
    expect(snaps.some((s) => s.events.some((e) => e.type === 'bomb'))).toBe(true);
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
