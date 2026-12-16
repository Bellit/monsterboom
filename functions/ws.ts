// boom-monsters.pages.dev/ws: el juego se conecta aquí (la misma web, así que la CSP no cambia)
// y esta función pasa la conexión al vestíbulo, que vive en el Worker boom-monsters-servidor.
// public/_routes.json hace que solo /ws pase por aquí: el resto de la web no gasta peticiones.

import { toLobby } from '../cloudflare/servidor/puerta';
import type { LobbyDO } from '../cloudflare/servidor/index';

interface Env {
  LOBBY: DurableObjectNamespace<LobbyDO>;
}

export const onRequest: PagesFunction<Env> = ({ request, env }) => toLobby(request, env.LOBBY);
