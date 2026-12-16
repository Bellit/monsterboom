import { describe, expect, it } from 'vitest';
import { EMPTY_ROOM_TTL, Lobby, MESSAGES_PER_REQUEST, type LobbyOptions } from './lobby';
import type { ServerMsg } from '../src/net/protocol';

function conn() {
  const got: ServerMsg[] = [];
  return { got, send: (m: ServerMsg) => got.push(m) };
}

const codes = ['KBZT', 'KBZT', 'MNPQ'];
const lobby = (opts: Partial<LobbyOptions> = {}) => new Lobby(
  { players: 4, map: 'classic', roundTime: 120, roundsToWin: 2 },
  { difficulty: 'normal', code: () => codes.shift() ?? 'ZZZZ', ...opts },
);
const join = (l: Lobby, code: string, name = 'X') => {
  const c = conn();
  const s = l.connect(c);
  s.onMessage({ t: 'join', code, name, monster: 0, create: true });
  return { c, s };
};

describe('vestíbulo', () => {
  it('crea una sala con código y deja entrar a otros con ese código', () => {
    codes.splice(0, codes.length, 'KBZT', 'KBZT', 'MNPQ');
    const l = lobby();
    const a = conn();
    l.connect(a).onMessage({ t: 'create', name: 'Ana', monster: 0 });
    expect(a.got[0]).toMatchObject({ t: 'welcome', code: 'KBZT' });
    // Un código que ya existe no se repite.
    l.connect(conn()).onMessage({ t: 'create', name: 'Otra', monster: 0 });
    expect(l.rooms.has('MNPQ')).toBe(true);
    const b = conn();
    l.connect(b).onMessage({ t: 'join', code: ' kbzt ', name: 'Bea', monster: 1 });
    expect(b.got[0]).toMatchObject({ t: 'welcome', code: 'KBZT', you: 1 });
  });

  it('avisa si el código no existe o no vale, y con create la crea', () => {
    const l = lobby();
    const a = conn();
    const sa = l.connect(a);
    sa.onMessage({ t: 'join', code: 'NADA', name: 'Ana', monster: 0 });
    expect(a.got).toEqual([{ t: 'error', reason: 'notFound' }]);
    sa.onMessage({ t: 'join', code: '¡hola!', name: 'Ana', monster: 0 });
    expect(a.got[1]).toEqual({ t: 'error', reason: 'badCode' });
    sa.onMessage({ t: 'join', code: 'GRABA', name: 'Ana', monster: 0, create: true });
    expect(a.got[2]).toMatchObject({ t: 'welcome', code: 'GRABA' });
  });

  it('una sala vacía aguanta un rato (para recargar) y luego se cierra', () => {
    const l = lobby();
    const s = l.connect(conn());
    s.onMessage({ t: 'join', code: 'SALA', name: 'Ana', monster: 0, create: true });
    s.close();
    l.tick(EMPTY_ROOM_TTL / 2);
    expect(l.rooms.has('SALA')).toBe(true);
    l.connect(conn()).onMessage({ t: 'join', code: 'SALA', name: 'Ana', monster: 0 });
    l.tick(EMPTY_ROOM_TTL);
    expect(l.rooms.has('SALA')).toBe(true);
    for (const room of l.rooms.values()) for (const m of [...room.members]) room.leave(m);
    l.tick(EMPTY_ROOM_TTL);
    expect(l.rooms.has('SALA')).toBe(false);
  });

  it('no pasa de MAX_ROOMS salas; una sala sin nadie deja su hueco', () => {
    const l = lobby({ maxRooms: 2 });
    join(l, 'AAAA');
    const b = join(l, 'BBBB');
    const c = join(l, 'CCCC');
    expect(c.c.got).toEqual([{ t: 'error', reason: 'busy' }]);
    expect(l.rooms.size).toBe(2);
    b.s.close(); // BBBB se queda vacía: la siguiente sala ocupa su sitio
    const d = join(l, 'DDDD');
    expect(d.c.got[0]).toMatchObject({ t: 'welcome', code: 'DDDD' });
    expect([...l.rooms.keys()].sort()).toEqual(['AAAA', 'DDDD']);
  });

  it('no pasa de MAX_PEOPLE personas, pero quien vuelve con su token entra', () => {
    const l = lobby({ maxPeople: 2 });
    const a = join(l, 'SALA', 'Ana');
    const b = join(l, 'SALA', 'Bea');
    expect(join(l, 'SALA', 'Cris').c.got).toEqual([{ t: 'error', reason: 'busy' }]);
    expect(join(l, 'OTRA', 'Cris').c.got).toEqual([{ t: 'error', reason: 'busy' }]);
    // Empieza la partida y Bea se corta: su sitio se guarda.
    a.s.onMessage({ t: 'member', ready: true });
    b.s.onMessage({ t: 'member', ready: true });
    b.s.close();
    expect(join(l, 'SALA', 'Cris').c.got).toEqual([{ t: 'error', reason: 'busy' }]);
    const token = (b.c.got[0] as { token: string }).token;
    const back = conn();
    l.connect(back).onMessage({ t: 'join', code: 'SALA', name: 'Bea', monster: 0, token });
    expect(back.got[0]).toMatchObject({ t: 'welcome', you: 1 });
  });

  it('con el cupo del día gastado no entra nadie nuevo, y al día siguiente (UTC) vuelve', () => {
    let now = Date.UTC(2026, 11, 16, 23, 0);
    const l = lobby({ dailyQuota: 10, now: () => now });
    const a = join(l, 'SALA', 'Ana'); // 1 conexión + 1 mensaje
    for (let i = 0; i < 8 * MESSAGES_PER_REQUEST; i++) a.s.onMessage({ t: 'ping', n: i });
    expect(l.usedToday).toBeGreaterThanOrEqual(9);
    expect(join(l, 'SALA', 'Bea').c.got).toEqual([{ t: 'error', reason: 'quota' }]);
    expect(join(l, 'OTRA', 'Cris').c.got).toEqual([{ t: 'error', reason: 'quota' }]);
    // Quien ya estaba dentro sigue jugando.
    a.s.onMessage({ t: 'ping', n: 1 });
    expect(a.c.got.at(-1)).toEqual({ t: 'pong', n: 1 });
    now = Date.UTC(2026, 11, 17, 0, 1);
    expect(join(l, 'SALA', 'Bea').c.got[0]).toMatchObject({ t: 'welcome' });
  });
});
