import { describe, expect, it } from 'vitest';
import { Game, STEP, BASE_SPEED } from '../core/game';
import type { PlayerInput } from '../core/types';
import { applySnapshot, takeSnapshot } from './protocol';
import { Predictor } from './predict';

const ROUND = { players: 2, seed: 7, roundTime: 120, map: 'classic' as const };
const RIGHT: PlayerInput = { dir: 4, bomb: false };
const STILL: PlayerInput = { dir: 0, bomb: false };

/** Servidor de mentira: una partida que aplica las entradas del jugador 0 por orden. */
function playing(): Game {
  const g = new Game(ROUND);
  while (g.phase !== 'playing') g.step([STILL, STILL]);
  return g;
}

describe('predicción del cliente', () => {
  it('tu monstruo se mueve ya, sin esperar al servidor', () => {
    const server = playing();
    const pred = new Predictor(ROUND, 0);
    pred.reconcile(takeSnapshot(server, 1, [], [0, 0]));
    const x0 = pred.game.players[0].x;
    for (let seq = 1; seq <= 5; seq++) pred.step(seq, RIGHT);
    expect(pred.game.players[0].x).toBeCloseTo(x0 + 5 * BASE_SPEED * STEP, 5);
    expect(pred.unconfirmed).toBe(5);
  });

  it('al llegar la foto repite lo que el servidor aún no ha visto, y si acertó no corrige nada', () => {
    const server = playing();
    const pred = new Predictor(ROUND, 0);
    pred.reconcile(takeSnapshot(server, 1, [], [0, 0]));
    for (let seq = 1; seq <= 8; seq++) pred.step(seq, RIGHT);
    const predicted = pred.game.players[0].x;
    // El servidor solo ha aplicado las 3 primeras cuando saca la foto.
    for (let i = 0; i < 3; i++) server.step([RIGHT, STILL]);
    pred.reconcile(takeSnapshot(server, 4, [], [3, 0]));
    expect(pred.unconfirmed).toBe(5);
    expect(pred.game.players[0].x).toBeCloseTo(predicted, 2);
    expect(pred.lastCorrection).toBeLessThan(0.01);
  });

  it('si el servidor dice otra cosa, manda el servidor y la corrección se suaviza en el dibujo', () => {
    const server = playing();
    const pred = new Predictor(ROUND, 0);
    pred.reconcile(takeSnapshot(server, 1, [], [0, 0]));
    for (let seq = 1; seq <= 6; seq++) pred.step(seq, RIGHT);
    // El servidor no movió al jugador (por ejemplo, otra cosa le cortó el paso): confirma las 6 sin moverse.
    const snap = takeSnapshot(server, 7, [], [6, 0]);
    pred.reconcile(snap);
    expect(pred.unconfirmed).toBe(0);
    expect(pred.game.players[0].x).toBeCloseTo(snap.players[0].x, 3);
    expect(pred.lastCorrection).toBeCloseTo(6 * BASE_SPEED * STEP, 2);
    // En el dibujo no salta de golpe: empieza donde estaba y se acerca poco a poco.
    const display = new Game(ROUND);
    pred.draw(display, 0);
    expect(display.players[0].x).toBeCloseTo(snap.players[0].x + 6 * BASE_SPEED * STEP, 2);
    for (let i = 0; i < 30; i++) pred.draw(display, STEP);
    expect(display.players[0].x).toBeCloseTo(snap.players[0].x, 1);
  });

  it('tu bomba sale ya: suena una vez y se dibuja antes de que llegue la foto', () => {
    const server = playing();
    const pred = new Predictor(ROUND, 0);
    pred.reconcile(takeSnapshot(server, 1, [], [0, 0]));
    const placed = pred.step(1, { dir: 0, bomb: true });
    expect(placed).toEqual([{ type: 'bomb', x: 1, y: 1 }]);
    // La foto del pasado aún no la tiene, pero en el dibujo ya está.
    const display = new Game(ROUND);
    applySnapshot(display, takeSnapshot(server, 1, []));
    pred.draw(display, STEP);
    expect(display.bombs.map((b) => [b.tx, b.ty, b.owner])).toEqual([[1, 1, 0]]);
    pred.draw(display, STEP);
    expect(display.bombs).toHaveLength(1); // no se duplica
    // El servidor la pone y avisa: ese sonido ya se oyó.
    server.step([{ dir: 0, bomb: true }, STILL]);
    const event = server.events.find((e) => e.type === 'bomb')!;
    expect(pred.alreadyPlayed(event)).toBe(true);
    expect(pred.alreadyPlayed(event)).toBe(false);
  });

  it('si el servidor no puso tu bomba, desaparece al llegar la foto', () => {
    const server = playing();
    const pred = new Predictor(ROUND, 0);
    pred.reconcile(takeSnapshot(server, 1, [], [0, 0]));
    pred.step(1, { dir: 0, bomb: true });
    expect(pred.game.bombs).toHaveLength(1);
    // El servidor confirma la entrada 1 pero sin bomba (por ejemplo, ya no te quedaban).
    pred.reconcile(takeSnapshot(server, 4, [], [1, 0]));
    expect(pred.game.bombs).toHaveLength(0);
    const display = new Game(ROUND);
    pred.draw(display, STEP);
    expect(display.bombs).toHaveLength(0);
  });

  it('una foto vieja o repetida no deshace nada', () => {
    const server = playing();
    const pred = new Predictor(ROUND, 0);
    const snap = takeSnapshot(server, 5, [], [0, 0]);
    pred.reconcile(snap);
    pred.step(1, RIGHT);
    const x = pred.game.players[0].x;
    pred.reconcile(snap);
    expect(pred.game.players[0].x).toBe(x);
  });
});
