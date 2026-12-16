import { describe, expect, it } from 'vitest';
import { EMPTY_ROOM_TTL, Lobby } from './lobby';
import type { ServerMsg } from '../src/net/protocol';

function conn() {
  const got: ServerMsg[] = [];
  return { got, send: (m: ServerMsg) => got.push(m) };
}

const codes = ['KBZT', 'KBZT', 'MNPQ'];
const lobby = () => new Lobby(
  { players: 4, map: 'classic', roundTime: 120, roundsToWin: 2 },
  { difficulty: 'normal', code: () => codes.shift() ?? 'ZZZZ' },
);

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
});
