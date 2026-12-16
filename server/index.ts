// Servidor del multijugador en línea (prototipo, solo en local).
//   npm run server                     → salas con código; por defecto 4 monstruos, mapa clásico, 2:00
//   npm run server -- --players=2 --map=ice --time=60 --rounds=2 --difficulty=hard --port=8787
// Las opciones son lo que trae cada sala nueva; luego el anfitrión lo cambia en la sala de espera.
// Topes: --salas=3 --personas=12 (a la vez) y --cupo=90000 (peticiones al día; sin él, no hay cupo).
//
// Ejecuta la misma lógica que el juego (src/core) a 60 pasos por segundo
// y manda a cada navegador unas 20 instantáneas por segundo.

import { WebSocketServer, type WebSocket } from 'ws';
import { STEP } from '../src/core/game';
import { MAPS, type MapId } from '../src/core/maps';
import type { Difficulty } from '../src/core/types';
import { DEFAULT_PORT, type ClientMsg, type ServerMsg } from '../src/net/protocol';
import { Lobby, MAX_PEOPLE, MAX_ROOMS } from './lobby';
import { MAX_PLAYERS, ROUND_TIMES } from './room';

function arg(name: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit?.slice(name.length + 3);
}

const port = Number(arg('port')) || DEFAULT_PORT;
const players = Math.min(MAX_PLAYERS, Math.max(2, Number(arg('players')) || 4));
const map = (MAPS.find((m) => m.id === arg('map'))?.id ?? 'classic') as MapId;
// Los tiempos válidos son los del selector de la sala (1:00, 1:30, 2:00, 3:00).
const roundTime = ROUND_TIMES.includes(Number(arg('time'))) ? Number(arg('time')) : 120;
const roundsToWin = Math.min(3, Math.max(1, Number(arg('rounds')) || 2));
const difficulty = (['easy', 'normal', 'hard'].includes(arg('difficulty') ?? '') ? arg('difficulty') : 'normal') as Difficulty;

// Topes: salas y personas a la vez, y cupo diario de peticiones (sin cupo si no se pide).
const maxRooms = Number(arg('salas')) || MAX_ROOMS;
const maxPeople = Number(arg('personas')) || MAX_PEOPLE;
const dailyQuota = Number(arg('cupo')) || undefined;
const lobby = new Lobby({ players, map, roundTime, roundsToWin }, {
  difficulty, maxRooms, maxPeople, dailyQuota, log: (line) => console.log(line),
});
const wss = new WebSocketServer({ port });

wss.on('connection', (ws: WebSocket) => {
  const session = lobby.connect({
    send: (msg: ServerMsg) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
    },
  });
  ws.on('message', (data) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    session.onMessage(msg);
  });
  ws.on('close', () => session.close());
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
    lobby.tick(STEP);
    acc -= STEP;
  }
}, 4);

console.log(`Boom Monsters en línea: ws://localhost:${port} · salas de ${players} monstruos · mapa ${map} · ${roundTime} s`);
console.log(`Topes: ${maxRooms} salas y ${maxPeople} personas a la vez${dailyQuota ? ` · cupo de ${dailyQuota} peticiones al día` : ''}.`);
console.log('Abre el juego con «npm run dev» y entra en http://localhost:5173/?online para crear una sala.');
