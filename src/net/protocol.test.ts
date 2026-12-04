import { describe, expect, it } from 'vitest';
import { Game } from '../core/game';
import { BotBrain } from '../core/ai';
import { applySnapshot, INTERP_DELAY, SnapshotBuffer, takeSnapshot, type Snapshot } from './protocol';

const CFG = { players: 4, seed: 42, roundTime: 120, map: 'classic' as const };

/** Partida con bots durante `steps` pasos. */
function played(steps: number): Game {
  const g = new Game(CFG);
  const bots = g.players.map((p) => new BotBrain(p.id, 'hard'));
  for (let i = 0; i < steps; i++) g.step(bots.map((b) => b.update(g, 1 / 60)));
  return g;
}

describe('instantáneas', () => {
  it('con la misma semilla, cliente y servidor generan el mismo mapa', () => {
    const a = new Game(CFG);
    const b = new Game(CFG);
    expect(Array.from(a.tiles)).toEqual(Array.from(b.tiles));
    expect(a.players.map((p) => [p.x, p.y])).toEqual(b.players.map((p) => [p.x, p.y]));
  });

  it('una foto copia el estado en la partida del cliente', () => {
    const server = played(60 * 12);
    const snap = JSON.parse(JSON.stringify(takeSnapshot(server, 1, []))) as Snapshot;
    const client = new Game(CFG);
    applySnapshot(client, snap);
    expect(client.phase).toBe(server.phase);
    expect(Array.from(client.tiles)).toEqual(Array.from(server.tiles));
    expect(Array.from(client.powerups)).toEqual(Array.from(server.powerups));
    expect(client.bombs.map((b) => b.id)).toEqual(server.bombs.map((b) => b.id));
    client.players.forEach((p, i) => {
      expect(p.x).toBeCloseTo(server.players[i].x, 2);
      expect(p.alive).toBe(server.players[i].alive);
    });
    for (let k = 0; k < server.flames.length; k++) {
      expect(client.flames[k] > 0).toBe(server.flames[k] > 0);
    }
  });

  it('interpola la posición entre dos fotos', () => {
    const g = new Game(CFG);
    const a = takeSnapshot(g, 3, []);
    const b = takeSnapshot(g, 6, []);
    b.players[0].x = a.players[0].x + 0.3;
    applySnapshot(g, a, b, 0.5);
    expect(g.players[0].x).toBeCloseTo(a.players[0].x + 0.15, 5);
  });

  it('no interpola un salto de portal', () => {
    const g = new Game(CFG);
    const a = takeSnapshot(g, 3, []);
    const b = takeSnapshot(g, 6, []);
    b.players[0].x = a.players[0].x + 6;
    applySnapshot(g, a, b, 0.5);
    expect(g.players[0].x).toBe(a.players[0].x);
  });
});

describe('búfer del cliente', () => {
  it('dibuja un poco en el pasado y entrega cada evento una vez', () => {
    const g = new Game(CFG);
    const buf = new SnapshotBuffer(10); // 10 ms por paso para que las cuentas sean redondas
    const at = (tick: number, x: number) => {
      const s = takeSnapshot(g, tick, tick === 6 ? [{ type: 'kick' }] : []);
      s.players[0].x = x;
      return s;
    };
    buf.push(at(3, 1), 30);
    buf.push(at(6, 1.3), 60);
    buf.push(at(9, 1.6), 90);
    // A los 90 ms el servidor va por el paso 9: se dibuja el 9 - INTERP_DELAY = 3.
    expect(buf.renderTick(90)).toBeCloseTo(9 - INTERP_DELAY);
    expect(buf.sample(g, 90)).toEqual([]);
    expect(g.players[0].x).toBeCloseTo(1);
    // 15 ms después: paso 4,5 → a medio camino entre la foto 3 y la 6.
    expect(buf.sample(g, 105)).toEqual([]);
    expect(g.players[0].x).toBeCloseTo(1.15);
    // Al pasar la foto 6 sale su evento, y solo una vez.
    expect(buf.sample(g, 120)).toEqual([{ type: 'kick' }]);
    expect(buf.sample(g, 125)).toEqual([]);
  });
});
