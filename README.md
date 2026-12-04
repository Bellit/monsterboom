# Boom Monsters

Juego web de bombas entre monstruos, con modo historia (4 mundos) y modo batalla (2-8 jugadores contra bots). Diseño completo en [DISENO.md](DISENO.md).

## Arrancar

```
npm install
npm run dev
```

Abre http://localhost:5173. `npm test` pasa los tests de la lógica y `npm run build` comprueba los tipos (también los del servidor) y genera la versión publicable en `dist/`.

## En línea (prototipo, solo en local)

Dos navegadores juegan la misma batalla, cada uno con su monstruo. Hacen falta dos terminales:

```
npm run server
npm run dev
```

Luego abre http://localhost:5173/?online en dos pestañas (o el botón «Probar en línea» del menú, que solo sale en desarrollo). La primera pestaña es el jugador 0, la segunda el 1, y los huecos los lleva la IA. Cada vez que entra alguien empieza una partida nueva para que todos salgan a la vez.

Opciones del servidor: `npm run server -- --players=2 --map=ice --time=60 --difficulty=hard --port=8787`. Con `--players=2` y dos pestañas no hay bots. Desde otro ordenador de la misma red: `http://IP-DEL-PC:5173/?online` (el cliente busca el servidor en la misma máquina que sirve la página, puerto 8787; o `?online=ws://IP:8787`).

**Para grabar**: http://localhost:5173/grabar.html pone los dos jugadores lado a lado, 960×720 cada uno (1920×720 en total). Un solo teclado para los dos: WASD + espacio a la izquierda, flechas + Enter a la derecha. Con `grabar.html?ventanas` se abren en dos ventanas sueltas de 960×720. También vale abrir a mano `/?online&teclas=wasd` y `/?online&teclas=flechas`. Sin nadie al teclado (por ejemplo, grabando con Chrome headless): `grabar.html?auto&limpio` — cada pestaña la juega una IA que decide con su copia del estado y manda la entrada al servidor como si fuera una persona; `&limpio` quita el cartel de «Conectando…». Para un vídeo corto: `npm run server -- --players=4 --time=35 --difficulty=hard`.

**Red lenta simulada**: para probar cómo iría por internet sin salir del ordenador, añade `&retraso=150` (ida y vuelta en ms), `&jitter=20` (variación de cada mensaje, en ms) y `&perdida=2` (% de mensajes perdidos), por ejemplo `/?online&retraso=150&jitter=20&perdida=2` o `grabar.html?retraso=200`. El retraso lo pone el navegador, a lo que manda y a lo que recibe. El ping (ida y vuelta) sale en el marcador, al lado de la ronda. Tu monstruo se mueve, y tu bomba sale y suena, en cuanto pulsas gracias a la predicción del cliente; con `&prediccion=no` se quita, para comparar.

El servidor (`server/`) usa la misma lógica que el juego (`src/core`); el protocolo compartido está en `src/net/protocol.ts`. Lo que se ha aprendido y lo que falta, en [DISENO.md](DISENO.md#diario-del-multijugador).

## Publicar

Está en **https://boom-monsters.pages.dev** (Cloudflare Pages, de momento con `noindex`). Para publicar una versión nueva:

```
npm run deploy
```

Compila, pasa por `dist/` y lo sube con `wrangler` (hace falta tener sesión iniciada: `npx wrangler login`). Las cabeceras de seguridad y caché están en `public/_headers`. Los iconos y la imagen para compartir se regeneran con `npm run icons`.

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
