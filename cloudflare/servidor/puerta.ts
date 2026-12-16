// La puerta del servidor: qué conexiones pasan y adónde. La usan el Worker del servidor
// y la función /ws de Pages (functions/ws.ts), así que no importa nada del juego.

import type { LobbyDO } from './index';

/** Páginas que pueden conectarse: el juego publicado, sus versiones de prueba y el ordenador de casa. */
export function allowedOrigin(origin: string | null): boolean {
  if (!origin) return false;
  return /^https:\/\/([a-z0-9-]+\.)?boom-monsters\.pages\.dev$/.test(origin)
    || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

/** Comprueba que es una conexión WebSocket desde el juego y la pasa al único vestíbulo. */
export async function toLobby(request: Request, lobbies: DurableObjectNamespace<LobbyDO>): Promise<Response> {
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Solo WebSocket', { status: 426 });
  if (!allowedOrigin(request.headers.get('Origin'))) return new Response('No', { status: 403 });
  return lobbies.get(lobbies.idFromName('vestibulo')).fetch(request);
}
