import { describe, expect, it } from 'vitest';
import { MAX_QUEUE, Room } from './room';
import { BASE_SPEED, STEP } from '../src/core/game';
import { MAX_STEPS_PER_MSG, type ClientMsg, type LobbyMsg, type RoundMsg, type ServerMsg, type Snapshot } from '../src/net/protocol';
import type { Dir } from '../src/core/types';

function conn() {
  const got: ServerMsg[] = [];
  return {
    got,
    send: (m: ServerMsg) => got.push(m),
    last<T extends ServerMsg['t']>(t: T) {
      return got.filter((m) => m.t === t).pop() as Extract<ServerMsg, { t: T }> | undefined;
    },
  };
}

const SETTINGS = { players: 4, map: 'classic' as const, roundTime: 60, roundsToWin: 2 };
let tokens = 0;
const room = (players = 4) => new Room('ABCD', { ...SETTINGS, players }, {
  difficulty: 'normal', seed: () => 7, token: () => `t${++tokens}`, betweenRounds: 0.1,
});

/** Sala con dos personas listas: la partida ya ha empezado. */
function playing(players = 2) {
  const r = room(players);
  const a = conn();
  const b = conn();
  const ma = r.join(a, { name: 'Ana', monster: 2 });
  const mb = r.join(b, { name: 'Bea', monster: 5 });
  if ('error' in ma || 'error' in mb) throw new Error('no entra');
  r.onMessage(ma.member, { t: 'member', ready: true });
  r.onMessage(mb.member, { t: 'member', ready: true });
  return { r, a, b, ma: ma.member, mb: mb.member };
}

/** Una entrada suelta, como la manda el navegador (en un mensaje de una sola). */
function inp(seq: number, dir: Dir, bomb: boolean): ClientMsg {
  return { t: 'input', seq, steps: [[dir, bomb ? 1 : 0]] };
}

/** Avanza hasta que se acaba la cuenta atrás, con una entrada vacía por paso para cada uno. */
function pastCountdown(p: ReturnType<typeof playing>) {
  let seq = 0;
  while (p.r.current!.phase !== 'playing') {
    seq++;
    p.r.onMessage(p.ma, inp(seq, 0, false));
    p.r.onMessage(p.mb, inp(seq, 0, false));
    p.r.tick();
  }
  return seq;
}

describe('sala de espera', () => {
  it('da la bienvenida con un token y cada uno lleva un monstruo distinto', () => {
    const r = room();
    const a = conn();
    const b = conn();
    r.join(a, { name: 'Ana', monster: 3 });
    r.join(b, { name: 'Bea', monster: 3 });
    expect(a.last('welcome')).toMatchObject({ code: 'ABCD', you: 0 });
    expect(b.last('welcome')!.token).toBeTruthy();
    const lobby = b.last('lobby')!;
    expect(lobby.members.map((m) => [m.name, m.monster])).toEqual([['Ana', 3], ['Bea', 0]]);
    expect(lobby.host).toBe(0);
    expect(lobby.phase).toBe('waiting');
  });

  it('limpia el apodo y no deja coger un monstruo ocupado', () => {
    const r = room();
    const a = conn();
    const ma = r.join(a, { name: '  <b>Supercalifragilístico</b>  ', monster: 1 });
    const mb = r.join(conn(), { name: '', monster: 2 });
    if ('error' in ma || 'error' in mb) throw new Error();
    expect(ma.member.name).toBe('bSupercalifr');
    expect(mb.member.name).toBe('Jugador 2');
    r.onMessage(mb.member, { t: 'member', monster: 1 });
    expect(mb.member.monster).toBe(2);
    r.onMessage(mb.member, { t: 'member', monster: 6 });
    expect(mb.member.monster).toBe(6);
  });

  it('solo el anfitrión cambia mapa, tiempo y monstruos, y solo a valores que valen', () => {
    const r = room();
    const ma = r.join(conn(), { name: 'Ana' });
    const mb = r.join(conn(), { name: 'Bea' });
    if ('error' in ma || 'error' in mb) throw new Error();
    r.onMessage(mb.member, { t: 'settings', settings: { map: 'ice' } });
    expect(r.settings.map).toBe('classic');
    r.onMessage(ma.member, { t: 'settings', settings: { map: 'ice', roundTime: 90, players: 6 } });
    expect(r.settings).toMatchObject({ map: 'ice', roundTime: 90, players: 6 });
    r.onMessage(ma.member, { t: 'settings', settings: { roundTime: 7, players: 20 } });
    expect(r.settings).toMatchObject({ roundTime: 90, players: 6 });
  });

  it('empieza cuando todas las personas están listas, con nombres y monstruos', () => {
    const r = room(4);
    const a = conn();
    const b = conn();
    const ma = r.join(a, { name: 'Ana', monster: 2 });
    const mb = r.join(b, { name: 'Bea', monster: 0 });
    if ('error' in ma || 'error' in mb) throw new Error();
    r.onMessage(ma.member, { t: 'member', ready: true });
    expect(r.phase).toBe('waiting');
    r.onMessage(mb.member, { t: 'member', ready: true });
    expect(r.phase).toBe('playing');
    const round = b.last('round') as RoundMsg;
    expect(round).toMatchObject({ you: 1, roundNo: 1, roundsToWin: 2, humans: [true, true, false, false] });
    expect(round.names).toEqual(['Ana', 'Bea', 'IA 3', 'IA 4']);
    // Los bots se quedan con los monstruos que nadie ha cogido.
    expect(round.skins).toEqual([2, 0, 1, 3]);
    expect(round.round.players).toBe(4);
  });

  it('con la partida en marcha no deja entrar a nadie nuevo, y con 8 la sala está llena', () => {
    const { r } = playing();
    expect(r.join(conn(), { name: 'Tarde' })).toEqual({ error: 'started' });
    const full = room();
    for (let i = 0; i < 8; i++) full.join(conn(), {});
    expect(full.join(conn(), {})).toEqual({ error: 'full' });
  });

  it('en la sala de espera, quien se va deja su sitio', () => {
    const r = room();
    const ma = r.join(conn(), { name: 'Ana' });
    const b = conn();
    r.join(b, { name: 'Bea' });
    if ('error' in ma) throw new Error();
    r.leave(ma.member);
    expect(b.last('lobby')!.members.map((m) => m.name)).toEqual(['Bea']);
    expect(b.last('lobby')!.host).toBe(1);
  });
});

describe('partida', () => {
  it('manda unas 20 instantáneas por segundo', () => {
    const { r, a } = playing();
    a.got.length = 0;
    for (let i = 0; i < 60; i++) r.tick();
    expect(a.got.filter((m) => m.t === 'snap')).toHaveLength(20);
  });

  it('el monstruo de cada persona obedece a su entrada', () => {
    const p = playing();
    const x0 = p.r.current!.players[0].x;
    const y1 = p.r.current!.players[1].y;
    let seq = pastCountdown(p);
    for (let i = 0; i < 30; i++) {
      seq++;
      p.r.onMessage(p.ma, inp(seq, 4, false)); // derecha
      p.r.onMessage(p.mb, inp(seq, 1, i === 0)); // arriba, y una bomba
      p.r.tick();
    }
    expect(p.r.current!.players[0].x).toBeGreaterThan(x0);
    expect(p.r.current!.players[1].y).toBeLessThan(y1);
    const snaps = p.b.got.filter((m): m is Snapshot => m.t === 'snap');
    expect(snaps.some((s) => s.events.some((e) => e.type === 'bomb'))).toBe(true);
  });

  it('sin entrada nueva, el monstruo espera; y cada foto dice hasta qué entrada se ha aplicado', () => {
    const p = playing();
    const seq = pastCountdown(p);
    const x0 = p.r.current!.players[0].x;
    for (let i = 0; i < 30; i++) p.r.tick(); // no llega nada: se queda quieto
    expect(p.r.current!.players[0].x).toBe(x0);
    for (let i = 1; i <= 3; i++) p.r.onMessage(p.ma, inp(seq + i, 4, false));
    for (let i = 0; i < 6; i++) p.r.tick();
    expect(p.r.current!.players[0].x).toBeGreaterThan(x0);
    expect(p.a.last('snap')!.ack[0]).toBe(seq + 3);
  });

  it('tras un atasco aplica de golpe lo que sobra, sin perder entradas', () => {
    const p = playing();
    const seq = pastCountdown(p);
    const x0 = p.r.current!.players[0].x;
    // Llegan 10 a la vez: en un paso se aplican las que sobran (10 - MAX_QUEUE) de la cola, más la que toca.
    for (let i = 1; i <= 10; i++) p.r.onMessage(p.ma, inp(seq + i, 4, false));
    p.r.tick();
    const step = BASE_SPEED * STEP;
    expect(p.r.current!.players[0].x - x0).toBeCloseTo((10 - MAX_QUEUE + 1) * step, 5);
    // Las demás salen en los pasos siguientes, una por paso; luego espera.
    for (let i = 0; i < MAX_QUEUE; i++) p.r.tick();
    expect(p.r.current!.players[0].x - x0).toBeCloseTo(10 * step, 5);
  });

  it('acepta varias entradas en un mensaje, en orden, sin repetidas ni demasiadas', () => {
    const p = playing();
    const seq = pastCountdown(p);
    p.r.onMessage(p.ma, { t: 'input', seq: seq + 1, steps: [[4, 0], [4, 0], [1, 1]] });
    expect(p.ma.queue.map((q) => q.seq)).toEqual([seq + 1, seq + 2, seq + 3]);
    expect(p.ma.queue[2].input).toEqual({ dir: 1, bomb: true });
    // Repite las dos últimas y añade una: solo entra la nueva.
    p.r.onMessage(p.ma, { t: 'input', seq: seq + 2, steps: [[4, 0], [1, 1], [3, 0]] });
    expect(p.ma.queue.map((q) => q.seq)).toEqual([seq + 1, seq + 2, seq + 3, seq + 4]);
    // Más de MAX_STEPS_PER_MSG en un mensaje: se ignora entero.
    p.r.onMessage(p.ma, { t: 'input', seq: seq + 5, steps: Array.from({ length: MAX_STEPS_PER_MSG + 1 }, () => [4, 0] as [Dir, 0 | 1]) });
    expect(p.ma.queue).toHaveLength(4);
  });

  it('contesta al ping en el acto con el mismo número', () => {
    const { r, a, ma } = playing();
    r.onMessage(ma, { t: 'ping', n: 42 });
    expect(a.got[a.got.length - 1]).toEqual({ t: 'pong', n: 42 });
  });

  it('si alguien se corta, la IA lleva su monstruo; con su token recupera su sitio', () => {
    const { r, a, mb } = playing();
    r.leave(mb);
    expect(a.last('humans')!.humans).toEqual([true, false]);
    for (let i = 0; i < 30; i++) r.tick();
    const back = conn();
    const res = r.join(back, { token: mb.token });
    expect(res).toEqual({ member: mb });
    expect(back.last('round')).toMatchObject({ you: 1, names: ['Ana', 'Bea'] });
    expect(a.last('humans')!.humans).toEqual([true, true]);
    // Su navegador vuelve a contar las entradas desde 1.
    r.onMessage(mb, inp(1, 0, false));
    expect(mb.queue).toHaveLength(1);
  });

  it('al ganar la partida todos vuelven a la sala de espera, sin «listo» y sin los que se fueron', () => {
    const p = playing();
    const c = conn();
    p.r.leave(p.mb);
    for (let round = 0; round < 2; round++) {
      const g = p.r.current!;
      g.phase = 'over';
      g.winner = 0;
      for (let i = 0; i < 10; i++) p.r.tick();
    }
    expect(p.r.phase).toBe('waiting');
    const lobby = p.a.last('lobby') as LobbyMsg;
    expect(lobby).toMatchObject({ phase: 'waiting', lastWinner: 'Ana' });
    expect(lobby.members.map((m) => [m.name, m.ready])).toEqual([['Ana', false]]);
    // Ya se puede entrar otra vez.
    expect('member' in p.r.join(c, { name: 'Cris' })).toBe(true);
  });
});
