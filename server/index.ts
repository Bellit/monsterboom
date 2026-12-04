// Servidor del multijugador en línea (prototipo, solo en local).
//   npm run server                     → 4 monstruos (personas + bots), mapa clásico
//   npm run server -- --players=2      → solo dos, sin bots si entran dos personas
//   npm run server -- --map=ice --time=60 --port=8787 --difficulty=hard
//
// Ejecuta la misma lógica que el juego (src/core) a 60 pasos por segundo
// y manda a cada navegador unas 20 instantáneas por segundo.

import { WebSocketServer, type WebSocket } from 'ws';
import { STEP } from '../src/core/game';
import { MAPS, type MapId } from '../src/core/maps';
import type { Difficulty } from '../src/core/types';
import { DEFAULT_PORT, type ClientMsg, type ServerMsg } from '../src/net/protocol';
import { Room } from './room';

function arg(name: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit?.slice(name.length + 3);
}

const port = Number(arg('port')) || DEFAULT_PORT;
const players = Math.min(8, Math.max(2, Number(arg('players')) || 4));
const map = (MAPS.find((m) => m.id === arg('map'))?.id ?? 'classic') as MapId;
const roundTime = Math.max(31, Number(arg('time')) || 120);
const difficulty = (['easy', 'normal', 'hard'].includes(arg('difficulty') ?? '') ? arg('difficulty') : 'normal') as Difficulty;

const room = new Room({ players, map, roundTime, difficulty });
const wss = new WebSocketServer({ port });

wss.on('connection', (ws: WebSocket, req) => {
  const send = (msg: ServerMsg) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
  };
  const id = room.join({ send });
  if (id === null) {
    ws.close(1013, 'Sala llena');
    return;
  }
  console.log(`Entra el jugador ${id} (${req.socket.remoteAddress}). Personas: ${room.humans}`);
  ws.on('message', (data) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    room.onMessage(id, msg);
  });
  ws.on('close', () => {
    room.leave(id);
    console.log(`Sale el jugador ${id}. Personas: ${room.humans}`);
  });
});

// Bucle a paso fijo: setInterval no es exacto, así que se acumula el tiempo real
// y se dan tantos pasos de 1/60 s como toquen (igual que hace el navegador).
let last = performance.now();
let acc = 0;
setInterval(() => {
  const now = performance.now();
  acc += Math.min(now - last, 250) / 1000;
  last = now;
  while (acc >= STEP) {
    // Sin nadie conectado, la partida se queda quieta.
    if (room.humans > 0) room.tick();
    acc -= STEP;
  }
}, 4);

console.log(`Boom Monsters en línea: ws://localhost:${port} · ${players} monstruos · mapa ${map} · ${roundTime} s`);
console.log('Abre el juego con «npm run dev» y entra en http://localhost:5173/?online (una pestaña por jugador).');
