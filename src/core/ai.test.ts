import { describe, expect, it } from 'vitest';
import { Game, STEP } from './game';
import { BotBrain } from './ai';
import type { Difficulty } from './types';

/**
 * Zona abierta de mitad de partida: pilares, algunos bloques sueltos y
 * sitio de sobra para que dos bots tomen caminos distintos.
 */
const ARENA = [
  '###############',
  '#.....+...+...#',
  '#.#.#.#.#.#.#.#',
  '#..+........+.#',
  '#.#.#.#.#.#.#.#',
  '#...+.....+...#',
  '#.#.#.#.#.#.#.#',
  '#.+....01....+#',
  '#.#.#.#.#.#.#.#',
  '#...+.....+...#',
  '#.#.#.#.#.#.#.#',
  '#..+.......+..#',
  '###############',
];

/**
 * Dos bots que coinciden en la misma casilla: ¿se separan o van pegados?
 * Devuelve qué fracción del tiempo pasan en la misma casilla (mientras los dos
 * viven) y el primer momento en que se alejan 2 casillas o más.
 */
function together(seed: number, difficulty: Difficulty, secs = 8) {
  const g = new Game({ players: 2, seed, roundTime: 999, layout: ARENA, startDelay: 0 });
  const [a, b] = g.players;
  b.x = a.x;
  b.y = a.y;
  const bots = [new BotBrain(0, difficulty, seed * 31 + 1), new BotBrain(1, difficulty, seed * 31 + 2)];
  let same = 0;
  let steps = 0;
  let apartAt = -1;
  for (let t = 0; t < secs && a.alive && b.alive; t += STEP) {
    g.step([bots[0].update(g, STEP), bots[1].update(g, STEP)]);
    g.events.length = 0;
    steps++;
    const [ax, ay] = g.tileOf(a);
    const [bx, by] = g.tileOf(b);
    const d = Math.abs(ax - bx) + Math.abs(ay - by);
    if (d === 0) same++;
    if (apartAt < 0 && d >= 2) apartAt = t;
  }
  return { share: steps ? same / steps : 0, apartAt };
}

describe('IA: dos bots en la misma casilla', () => {
  for (const difficulty of ['normal', 'hard'] as Difficulty[]) {
    it(`se separan en pocos segundos (${difficulty})`, () => {
      const results = Array.from({ length: 20 }, (_, i) => together(i + 1, difficulty));
      // Casi siempre se separan pronto…
      const quick = results.filter((r) => r.apartAt >= 0 && r.apartAt < 3).length;
      expect(quick / results.length).toBeGreaterThanOrEqual(0.85);
      // …y de media pasan poco tiempo en la misma casilla.
      const avgShare = results.reduce((s, r) => s + r.share, 0) / results.length;
      expect(avgShare).toBeLessThan(0.15);
    });
  }
});
