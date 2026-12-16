# Boom Monsters

Juego web de bombas entre monstruos, con modo historia (4 mundos) y modo batalla (2-8 jugadores contra bots). Diseño completo en [DISENO.md](DISENO.md).

## Arrancar

```
npm install
npm run dev
```

Abre http://localhost:5173. `npm test` pasa los tests de la lógica y `npm run build` comprueba los tipos (también los del servidor) y genera la versión publicable en `dist/`.

## En línea

Varias personas juegan la misma batalla, cada una desde su navegador. Hacen falta dos terminales:

```
npm run server
npm run dev
```

Luego abre http://localhost:5173/?online (o el botón «Jugar en línea» del menú), escribe tu apodo y pulsa **Crear sala**. Sale un código de 4 letras (por ejemplo `KBZT`) y un botón para copiar el enlace de invitación (`/?sala=KBZT`). Los demás entran con el enlace o escribiendo el código.

En la **sala de espera** cada uno elige su monstruo (dos personas no pueden llevar el mismo) y el anfitrión, el primero que entró, elige cuántos monstruos hay en total, a cuántas rondas, el tiempo y el mapa. Los huecos los lleva la IA. La partida empieza cuando todos han pulsado **¡Listo!** y, al acabar, todos vuelven a la sala. Si alguien se corta a mitad, la IA lleva su monstruo; al recargar la página (o volver con el mismo enlace en esa pestaña) recupera su sitio. Con la partida en marcha no puede entrar nadie nuevo.

Opciones del servidor (lo que trae cada sala nueva): `npm run server -- --players=2 --map=ice --time=60 --rounds=2 --difficulty=hard --port=8787`. Topes: como mucho `--salas=3` salas y `--personas=12` personas a la vez (los huecos los lleva la IA), y con `--cupo=90000` deja de admitir gente nueva al llegar a ese número de peticiones en el día (UTC); sin `--cupo` no hay límite diario. Desde otro ordenador de la misma red: `http://IP-DEL-PC:5173/?online` (el cliente busca el servidor en la misma máquina que sirve la página, puerto 8787; o `?online=ws://IP:8787`).

**Para grabar**: http://localhost:5173/grabar.html pone los dos jugadores lado a lado, 960×720 cada uno (1920×720 en total). Un solo teclado para los dos: WASD + espacio a la izquierda, flechas + Enter a la derecha. Los dos entran solos en la sala `GRABA` y dicen «listo»; la partida empieza en cuanto están los dos. El que entra primero es el anfitrión y pone lo que diga la dirección: `grabar.html?jugadores=4&mapa=ice&tiempo=60&rondas=2` (y `&sala=OTRA` para otra sala). Con `grabar.html?ventanas` se abren en dos ventanas sueltas de 960×720. También vale abrir a mano `/?online&teclas=wasd` y `/?online&teclas=flechas`. Sin nadie al teclado (por ejemplo, grabando con Chrome headless): `grabar.html?auto&limpio`. Cada pestaña la juega una IA que decide con su copia del estado y manda la entrada al servidor como si fuera una persona; `&limpio` quita los carteles. Para un vídeo corto: `grabar.html?auto&limpio&jugadores=4&tiempo=60` con `npm run server -- --difficulty=hard`.

**Red lenta simulada**: para probar cómo iría por internet sin salir del ordenador, añade `&retraso=150` (ida y vuelta en ms), `&jitter=20` (variación de cada mensaje, en ms) y `&perdida=2` (% de mensajes perdidos), por ejemplo `/?online&retraso=150&jitter=20&perdida=2` o `grabar.html?retraso=200`. El retraso lo pone el navegador, a lo que manda y a lo que recibe. El ping (ida y vuelta) sale en el marcador, al lado de la ronda. Tu monstruo se mueve, y tu bomba sale y suena, en cuanto pulsas gracias a la predicción del cliente; con `&prediccion=no` se quita, para comparar.

El servidor (`server/`) usa la misma lógica que el juego (`src/core`); el protocolo compartido está en `src/net/protocol.ts`. Lo que se ha aprendido y lo que falta, en [DISENO.md](DISENO.md#diario-del-multijugador).

## Publicar

Está en **https://boom-monsters.pages.dev** (Cloudflare Pages, de momento con `noindex`), con el multijugador en línea desde el 16 de diciembre de 2026. Para publicar una versión nueva:

```
npm run deploy
```

Compila, pasa por `dist/` y lo sube con `wrangler` (hace falta tener sesión iniciada: `npx wrangler login`).

**El servidor del multijugador** va aparte, en un Worker de Cloudflare con un Durable Object que lleva todas las salas (`cloudflare/servidor/`). Se publica **antes** que el juego, y solo hace falta cuando cambia algo del servidor (`server/lobby.ts`, `server/room.ts`, `src/core` o el protocolo):

```
npm run deploy:servidor
```

El juego publicado se conecta a `wss://boom-monsters.pages.dev/ws`: esa dirección la atiende `functions/ws.ts` (la única función de Pages, ver `public/_routes.json`) y pasa la conexión al Durable Object. Solo se aceptan conexiones desde boom-monsters.pages.dev (y sus versiones de prueba) o desde localhost. Para probar ese servidor en casa: `npm run server:cloudflare` (en vez de `npm run server`) y `npm run dev`; y para probar la web tal cual se publica, `npm run build` y `npx wrangler pages dev` con el servidor anterior en marcha. Topes y cupo: capítulo 3 de [DISENO.md](DISENO.md#diario-del-multijugador). Las cabeceras de seguridad y caché están en `public/_headers`. Los iconos y la imagen para compartir se regeneran con `npm run icons`.

## Estructura

- `src/core/` — lógica del juego (mapa, movimiento, bombas, IA). TypeScript puro, sin Phaser: la usa también el servidor en línea.
- `src/net/` — protocolo en línea (instantáneas, interpolación) y conexión del navegador.
- `server/` — servidor en línea (Node + WebSocket) y su sala.
- `src/scenes/` — dibujado con Phaser (de momento formas simples).
- `src/core/maps.ts` — mapas temáticos (también se pueden escribir como texto).
- `src/core/story.ts` — mundos, niveles y enemigos del modo historia (para añadir niveles basta con añadir datos).
- `src/core/enemies.ts` — comportamiento de los enemigos.
- `src/input/` — teclado y controles táctiles.
- `src/audio/` — motor de audio, efectos y música sintetizados (temas propios en `music.ts`).
- `src/render/monster.ts` — dibujo de los monstruos, compartido por el juego y el menú.
- `src/theme.ts` — plantilla de monstruos (nombre, color, rasgo).
- `src/main.ts` — menús, pausa y flujo de rondas.

## Controles

Flechas o WASD para moverte, Espacio (o X) para poner bomba, Esc o P para pausar. Con el guante, pulsa bomba dos veces seguidas para lanzarla. En el móvil, joystick a la izquierda y botón de bomba a la derecha.
