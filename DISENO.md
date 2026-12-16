# Boom Monsters — Documento de diseño

Juego web de acción en cuadrícula con bombas, protagonizado por monstruos. Personajes, mundos y arte propios.

## Plataforma y controles
- Webapp para **ordenador y móvil**.
- Ordenador: teclado (flechas / WASD + espacio para la bomba). Mando como mejora futura.
- Móvil: controles táctiles en pantalla (cruceta virtual + botón de bomba).
- En el móvil, **solo horizontal** (si se pone en vertical, aviso de "gira el móvil").

## Estilo
- Temática **monstruos** cartoon.
- **Pixel art de 16 bits**, baldosas de 16×16 escaladas.
- Gráficos: se empieza con **formas simples** para probar la jugabilidad; el arte definitivo llega después.
- Sonido: efectos retro generados + música chiptune de licencia libre.

## Personajes
- Todos los monstruos jugables tienen **las mismas capacidades**; solo cambia el aspecto. Las diferencias las dan los power-ups.
- 8 monstruos: Moco (cuernos), Bloop (cíclope), Zarpa (orejas), Mochi (mofletes), Chicle (antenas), Chispa (pelos de punta), Grumo (colmillos) y Pinchi (cresta). El jugador elige el suyo en el menú y los bots toman el resto.

## Movimiento
- **Libre con corrección en las esquinas**: si chocas con una esquina por poco, el personaje se desliza solo hacia el pasillo.
- Las bombas se colocan en la casilla donde está el centro del personaje.

## Bombas y explosiones
- Explosión en cruz con alcance según los power-ups.
- Rompe el primer bloque rompible de cada dirección y se detiene.
- Las explosiones **encadenan** otras bombas.
- Se puede salir de la bomba recién puesta, pero no volver a entrar.

## Power-ups
- **Básicos:** +1 bomba, +alcance, +velocidad.
- **Patear** (empuja bombas al andar contra ellas) y **lanzar** (las lanza por encima de bloques).
- **Escudo:** aguanta una explosión.
- **Maldición:** efecto negativo temporal (lentitud, bombas que se ponen solas, controles invertidos…).

## Modo batalla
- De **2 a 8 jugadores**, configurable. El tamaño del mapa crece con el número de jugadores.
- Partida **por rondas** (al mejor de 3 o 5, configurable). Gana la ronda el último en pie.
- En los **últimos 30 segundos**, **lluvia de bombas** al azar por el mapa, cada vez más seguida. Al llegar a 0 se acaba la ronda (empate si queda más de uno).
- IA con **3 niveles de dificultad** (fácil, normal, difícil), elegible por rival.
- **Varios mapas** con elementos especiales a juego con los monstruos (portales por parejas, cintas, hielo, lápidas…), además de uno clásico.

## Modo historia
- **4 mundos × 5 niveles** (20 niveles), preparado para **añadir más mundos y niveles** fácilmente (niveles definidos como datos, no como código).
- Para superar un nivel: **matar a todos los enemigos y salir por la puerta** oculta bajo un bloque.
- **Jefe al final de cada mundo** (nivel 5).
- **3 vidas**; al perderlas se repite el mundo actual. Progreso **guardado automáticamente** en el navegador.
- **Tiempo límite** con castigo suave: al acabarse aparecen enemigos rápidos extra que te persiguen.

## Online
- **Salas privadas con código** para jugar con amigos.
- **Sin cuentas**: solo un apodo.
- Servidor con autoridad: la lógica del juego se ejecuta en el servidor. El primer prototipo está hecho a mano (Node + `ws`) para aprender cómo funciona por dentro; más adelante se decidirá si pasar a Colyseus o seguir así.

## Objetivo del proyecto
- De momento, personal y para amigos. Si funciona, quizá se monetice más adelante, así que todo el arte, la música y las librerías deben tener licencias que lo permitan.

## Tecnología
- **TypeScript + Vite + Phaser 3.**
- La **lógica del juego** (`src/core`) es TypeScript puro, sin Phaser ni DOM, y avanza a paso fijo. Así se puede mover al servidor sin reescribirla.
- El **dibujado** (`src/scenes`) solo lee el estado de la lógica y lo pinta.
- Las entradas (teclado, táctil, IA y red) se traducen todas a la misma estructura de "intención": dirección + poner bomba.

## Fases
1. **Prototipo de batalla**: mapa, movimiento, bombas, explosiones, bloques, power-ups básicos y rivales con IA. ✅
2. **Batalla completa** ← *en curso*
   - ✅ Power-ups: patear, lanzar (pulsar bomba dos veces), escudo y 5 maldiciones contagiosas (lento, acelerado, controles al revés, bombas sin control, sin bombas)
   - ✅ Mapas: Cripta clásica, Portales, Fábrica (cintas), Lago helado y «al azar»
   - ✅ Cada mundo con aspecto propio (`src/render/themes.ts`): Cripta (lápidas), Lago helado (nieve, rocas nevadas, cubos de hielo), Fábrica (chapa, maquinaria, cajas), Portales (obsidiana y cristales)
   - ✅ Portales por parejas de colores: cada portal lleva siempre al mismo. El fuego y las bombas (pateadas, lanzadas) también los atraviesan; la IA lo tiene en cuenta
   - ✅ Cripta (modo historia): niebla nocturna; solo ves alrededor de tu monstruo, las llamas, las bombas y el brillo de los enemigos
   - ✅ Lago helado: el hielo hace patinar (esquirlas y sonido al deslizarse) y los cubos de hielo rotos dejan suelo helado, así que el mapa resbala cada vez más
   - ✅ Cuenta atrás, lluvia de bombas, partículas, textos flotantes
   - ✅ Efectos de sonido sintetizados y botón de silencio
   - ✅ Tests automáticos de la lógica (`npm test`)
   - ✅ Elegir monstruo en el menú (se recuerda entre visitas)
   - ✅ Música chiptune propia generada por código (`src/audio/songs.ts`): menú, batalla, un tema por mundo (Cripta, Lago helado, Fábrica, Portales), jefe, y melodías de nivel superado, mundo completado y fin de partida. Se acelera con la lluvia y los cazadores. Botones separados de música y efectos
   - Pendiente: IA que use portales y escudo con cabeza
3. **Modo historia** ← *primera versión jugable*
   - ✅ 4 mundos × 5 niveles definidos como datos en `src/core/story.ts` (Cripta, Lago helado, Fábrica, Portales)
   - ✅ Enemigos: Babosa (lenta, al azar), Murciélago (rápido, errático), Mirón (te persigue si te ve en línea), Fantasmón (atraviesa bloques y te busca)
   - ✅ Jefe al final de cada mundo con vida, corona, invocaciones y más rabia cuanto más herido
   - ✅ Puerta escondida bajo un bloque; se abre al eliminar a todos los enemigos
   - ✅ 3 vidas; al morir se pierden las mejoras; sin vidas se vuelve al principio del mundo
   - ✅ Puntos por enemigo y bonus por el tiempo que sobra
   - ✅ Al acabarse el tiempo llegan cazadores que atraviesan bloques
   - ✅ Guardado automático en el navegador al empezar cada nivel
   - Pendiente: equilibrar la dificultad jugando, pantalla de final, más tipos de jefe
4. Arte, sonido y pulido.
5. **Online** ← *prototipo en local*
   - ✅ Capítulo 1: dos navegadores en la misma batalla (servidor autoritativo, instantáneas e interpolación). Ver el diario abajo
   - Pendiente: predicción del cliente, salas con código, apodos, publicarlo en un servidor

## Diario del multijugador

El objetivo declarado de Boom Monsters es aprender a hacer un multijugador en línea. Cada paso se apunta aquí (y se cuenta en Instagram como «Diario del multijugador»).

### Capítulo 1 · Dos pantallas, una partida (diciembre de 2026)

**Qué hay.** `npm run server` arranca un servidor Node con WebSocket. Cada pestaña con `?online` es un jugador: el primero que entra es el 0, el segundo el 1, y los huecos los lleva la IA. Los dos monstruos se mueven, ponen bombas y mueren en la misma partida, y cada pantalla ve lo mismo. `grabar.html` pone dos jugadores de 960×720 lado a lado para grabarlo con un solo teclado.

**Cómo funciona.**
- **El servidor manda (servidor autoritativo).** Solo el servidor simula. Cada navegador manda lo que quiere hacer —dirección y «bomba»—, nunca dónde está. Así nadie puede hacer trampas diciendo «estoy aquí» o «no me ha tocado».
- **La misma lógica en los dos sitios.** La lógica del juego (`src/core`) se escribió desde el principio sin Phaser ni navegador, a paso fijo de 1/60 s, con azar con semilla y una entrada común a teclado, IA y red. Gracias a eso el servidor la importa tal cual: no se ha reescrito ni una regla. Fue la decisión más rentable del proyecto.
- **El mapa no viaja.** El servidor manda la semilla y cada navegador genera el mismo mapa. Misma semilla, mismo mapa: es la parte determinista.
- **Fotos 20 veces por segundo.** El servidor simula 60 pasos por segundo pero manda una «instantánea» cada 3 pasos (posiciones, bombas, llamas, casillas, power-ups y eventos para sonidos y efectos). El navegador no simula: copia la foto en su partida y la dibuja con la misma escena de siempre.
- **Interpolación.** 20 fotos por segundo a pelo se ven a saltos. El navegador dibuja 100 ms en el pasado y así siempre tiene dos fotos entre las que mezclar posiciones: el movimiento queda suave. Si un monstruo salta más de una casilla (portal), no se interpola: se teletransporta.
- **El reloj del servidor.** Cada foto lleva su número de paso. El navegador estima la diferencia entre su reloj y el del servidor y la suaviza, porque los paquetes no llegan a ritmo perfecto (*jitter*) y si no el dibujo tiembla.
- **Probar sin red.** La sala del servidor no sabe qué es un WebSocket: recibe «conexiones» con un `send()`. Así los tests la prueban entera sin abrir puertos.

**Lo que he aprendido.**
- Separar lógica y dibujo desde el día uno es lo que hace posible el multijugador después. Sin eso habría que reescribir el juego.
- Una pulsación corta se puede perder: la bomba se guarda hasta el siguiente paso del servidor para que no se escape entre dos pasos.
- Hasta en local hay retraso: lo que ves ya pasó hace unos 100 ms (el de la interpolación) más lo que tarde la red. En local no se nota; por internet sí se notará.
- Las fotos completas en JSON son fáciles de leer pero gordas: unos 2 KB por foto con 2 jugadores, 2,5 KB con 4 y 4 KB con 8 (de 40 a 80 KB/s por persona). Vale para aprender; para internet habrá que adelgazarlas.

**Lo que falta.**
- **Predicción del cliente.** Ahora tu monstruo tarda en responder lo mismo que la red (ida y vuelta + 100 ms). Lo siguiente es moverlo ya en tu pantalla con la misma lógica y corregirlo cuando llegue la foto del servidor (*client-side prediction* y *reconciliation*). *Hecho: ver capítulo 2.*
- **Latencia de verdad.** Probarlo con retraso y pérdida simulados (100-200 ms) antes de salir a internet, y medir el ping en pantalla. *Hecho: ver capítulo 2.*
- **Salas.** Ahora hay una sola sala y entrar reinicia la partida. Faltan salas con código, apodos, elegir monstruo, sala de espera y «listo», y qué pasa si alguien se va a mitad (ahora lo coge la IA). *Hecho: ver capítulo 3.*
- **Fotos más ligeras.** Mandar solo lo que cambia (deltas) y en binario en vez de JSON.
- **Despliegue.** Un servidor público con `wss://` (WebSocket seguro), ahora solo funciona en local. El juego sigue sin ser público.
- **Detalles.** En línea la pausa no para la partida (solo deja quieto a tu monstruo); el sonido de la segunda ventana de `grabar.html` solo se activa al hacer clic en ella.

### Capítulo 2 · Internet, sin salir de casa (diciembre de 2026)

**Qué hay.** Una red lenta de mentira para ver cómo iría el juego por internet: `?online&retraso=150&jitter=20&perdida=2` (también en `grabar.html`). El marcador enseña el ping de verdad, medido cada segundo. Y con eso a la vista, la **predicción del cliente**: tu monstruo se mueve en cuanto pulsas, aunque haya 800 ms de red. Con `&prediccion=no` se quita, para comparar en el vídeo.

**Cómo funciona.**
- **El retraso lo pone el navegador.** Cada mensaje que sale o entra espera en una cola (`src/net/lag.ts`) la mitad del ida y vuelta, más o menos el *jitter*. El servidor no se entera de nada.
- **En TCP nada se pierde: se atasca.** WebSocket va sobre TCP, que vuelve a mandar lo perdido y entrega siempre en orden. Así que un mensaje «perdido» llega un reenvío tarde (como mínimo ~200 ms) y los que venían detrás esperan con él (*head-of-line blocking*). Se nota como un tirón de todo a la vez, no como un hueco.
- **Ping.** Cada segundo el navegador manda un `ping` con su hora y el servidor lo devuelve en el acto, sin esperar al siguiente paso. Lo que tarda en volver es el ping.
- **Predicción.** Tu navegador mueve tu monstruo ya, con la misma lógica que el servidor (`Game.stepPlayer`, que mueve a un solo jugador sin tocar nada más), y guarda cada entrada con un número. Lo demás (los otros monstruos, las bombas, las llamas) se sigue dibujando con las fotos, un poco en el pasado. Tu monstruo va en el presente y el resto, en el pasado.
- **Reconciliación.** Cada foto trae el número de la última entrada tuya que el servidor ya ha aplicado (`ack`). El navegador coge la posición que dice el servidor, que manda, y vuelve a aplicar encima las entradas que aún no ha visto (`src/net/predict.ts`). Si la predicción acertó, el resultado es el mismo y no se nota nada. Si no, se corrige poco a poco en el dibujo (en unos 0,2 s) en vez de dar un salto, salvo que la diferencia sea de más de una casilla.
- **Una entrada por paso.** Antes el navegador solo avisaba cuando cambiaba de dirección y el servidor repetía la última. Para que la reconciliación cuadre, ahora manda una entrada numerada por cada paso (60 por segundo, unos 3 KB/s de subida), y el servidor aplica una por paso, en orden.
- **El servidor espera.** Si en un paso no ha llegado tu entrada, tu monstruo se queda quieto ese paso en vez de repetir la anterior: así el servidor hace exactamente lo que predijo tu navegador. Si se juntan más de 3 (tras un atasco), aplica las que sobran de golpe para no ir con retraso. Los demás verán ese tirón; tú, no.

**Lo que he aprendido.**
- Sin retraso el ping es 1 ms. Con `retraso=150` marca unos 190: el navegador, ocupado dibujando, tarda unos milisegundos más en atender cada temporizador. Es un instrumento de medida con su propio error.
- Sin predicción, con 200 ms tu monstruo responde unos 300 ms tarde (el ida y vuelta más los 100 ms de interpolación). Se juega, pero se siente blando.
- Sin predicción, en la prueba con `grabar.html?auto&retraso=200` la primera ronda se acabó a los pocos segundos con una de las dos IA muerta. Lo más probable: decide con una foto vieja y llega tarde a escapar de las bombas.
- Con predicción, con 800 ms de retraso tu monstruo arranca en cuanto pulsas: en la prueba, a los 50 ms ya se había movido. Con 150 ms, *jitter* de 30 y 3 % de pérdidas, en 300 fotos no hubo que corregir ni una vez: como el servidor espera tu entrada en vez de inventarla, la predicción acierta siempre que nada de fuera te toque.
- Hacer que el servidor espere en vez de adivinar es la clave para que la predicción cuadre. El precio lo pagan los demás: cuando tu red da un tirón, te ven a saltos.

**Tus bombas, también al momento.**
- Tu copia de la partida ya ponía la bomba al predecir (la misma lógica la pone). Faltaba enseñarla: las bombas tuyas quietas que hay en tu copia y que la foto del pasado aún no tiene se añaden al dibujo. Si el servidor no la pone (por ejemplo, porque ya no te quedaban), desaparece sola con la siguiente foto.
- El sonido suena al pulsar. Cuando la bomba llega en una foto, su sonido no se repite: cada bomba predicha se «gasta» una vez al confirmarla.
- La mecha de tus bombas también corre en tu copia, para que la bomba palpite igual que las demás. Explotar, explota solo en el servidor.
- En la prueba con 800 ms de retraso, el sonido salió a los 10 ms de pulsar y la bomba ya se veía antes de que llegara ninguna foto con ella.

**Para grabarlo (antes y después).** Con `npm run server -- --players=2` y `npm run dev`:
- Antes: http://localhost:5173/grabar.html?retraso=200&prediccion=no
- Después: http://localhost:5173/grabar.html?retraso=200

**Lo que falta.**
- **Patadas y lanzamientos.** Si pateas o lanzas una bomba, se ve rodar o volar cuando llega la foto: esas no se predicen todavía.
- **Presente y pasado mezclados.** Tú vas por delante del resto de la partida: ves las llamas un poco tarde respecto a ti. Una llama que en tu pantalla aún no te ha tocado puede matarte en el servidor.
- **Medirlo por internet de verdad**, cuando haya despliegue.
- **Fotos más ligeras** y **despliegue** siguen pendientes del capítulo 1. Las salas, en el capítulo 3.

### Capítulo 3 (en curso) · Salas con código

**Qué hay.** Ya no hay una sola partida: cada uno crea su sala y le sale un código de 4 letras (`KBZT`) para invitar. En la sala de espera cada persona pone su apodo y elige monstruo, el anfitrión elige mapa, tiempo, rondas y cuántos monstruos hay, y la partida empieza cuando todos dicen «listo». Al acabar, todos vuelven a la sala. Si alguien se corta a mitad, la IA lleva su monstruo hasta que vuelve.

**Cómo funciona.**
- **Un vestíbulo y muchas salas.** El servidor tiene un vestíbulo (`server/lobby.ts`) que, según el código, manda cada conexión a su sala (`server/room.ts`). Cada sala es como el servidor de antes: su partida, sus fotos y sus entradas. Las salas que se quedan vacías se cierran al minuto (el margen es para poder recargar).
- **Códigos sin letras que se confunden.** Se eligen entre 23 letras, sin I, L ni O, para que nadie dude entre una I y una L o entre una O y un cero al dictarlo.
- **Dos fases.** La sala está esperando o jugando. Mientras espera, solo cambian los apodos, los monstruos, los «listo» y lo que elige el anfitrión, y cada cambio se manda a todos. Cuando todos están listos, las personas pasan a ser los primeros monstruos de la partida y la IA se queda con los monstruos que nadie ha cogido.
- **Volver con un token.** Al entrar, el servidor te da un token secreto que la pestaña guarda (en `sessionStorage`). Si se corta y vuelves a la misma sala con él, recuperas tu monstruo a mitad de ronda. Sin token, con la partida en marcha, no se entra.
- **La dirección es la sala.** Al entrar, la página pasa a ser `/?sala=KBZT`: recargar te devuelve a tu sitio, y ese mismo enlace es el de invitar.

**Lo que he aprendido.**
- La partida no ha cambiado nada: la sala de antes se ha convertido en «una sala de muchas» y lo nuevo está alrededor (quién entra, cuándo empieza, cuándo se acaba). Separar la sala de la red al principio vuelve a salir rentable: el vestíbulo también se prueba entero sin abrir un solo puerto.
- Con salas aparece la pregunta de quién eres. Hasta ahora eras «el que tiene esta conexión»; si se corta, eres otro. El token es lo que hace que sigas siendo tú.
- En la prueba, recargar las dos pestañas a mitad de ronda las devolvió a su monstruo sin cortar la partida.

**Topes para el plan gratuito de Cloudflare (16 de diciembre).** Para publicarlo, la idea es un Durable Object de Cloudflare con todas las salas dentro. En el plan gratuito hay 100.000 peticiones y 13.000 GB·s al día, y si se acaban da errores hasta las 00:00 UTC, sin cobrar nada. Un solo objeto encendido las 24 horas gasta 11.059 GB·s, así que el tiempo no se acaba. Lo que se acaba son las peticiones: cada conexión cuenta 1 y cada 20 mensajes de un jugador, 1 más (los del servidor son gratis).
- **Entradas de 3 en 3.** El navegador junta 3 entradas en cada mensaje (20 mensajes por segundo en vez de 60): 1 petición por segundo por persona en vez de 3. Tu monstruo no lo nota por la predicción; los demás te ven como mucho 33 ms más tarde. El servidor acepta hasta 10 entradas por mensaje y su cola, ahora de 6, cabe dos mensajes.
- **3 salas y 12 personas a la vez** (`MAX_ROOMS`, `MAX_PEOPLE`). Con todo lleno sin parar, el cupo dura unas 2,3 horas; una partida de 4 personas de unos 4 minutos gasta unas 1.100 peticiones (unas 90 partidas al día). Quien vuelve con su token entra aunque esté lleno: su sitio ya era suyo. Una sala sin nadie deja su hueco a una nueva.
- **Cupo diario** (`--cupo=90000`): el vestíbulo cuenta lo que se gasta y, al llegar, no deja crear salas ni entrar a nadie nuevo hasta el día siguiente (UTC). Las partidas en marcha siguen, para no cortar a nadie a medias; el margen de 10.000 está para eso.
- **Por comprobar al desplegar:** que la regla de 20 mensajes = 1 petición también valga en el plan gratuito (la documentación no lo deja claro; si no vale, sale 20 veces peor), y qué límite de cálculo tiene cada paso del bucle (10 ms o 30 s según la página).

**El servidor, en Cloudflare (publicado el 16 de diciembre).** `cloudflare/servidor/` es el mismo vestíbulo y las mismas salas que en Node, dentro de un Durable Object. Lo único nuevo es la puerta:
- **La misma web.** El juego publicado se conecta a `/ws` de su propia web. Lo atiende una función de Pages (`functions/ws.ts`) que pasa la conexión al objeto. Así la CSP no cambia (`connect-src 'self'`), no hay que configurar ninguna dirección y el resto de la web no gasta peticiones (`_routes.json` solo manda `/ws` a la función).
- **Solo desde el juego.** La puerta mira el `Origin` y solo deja pasar a boom-monsters.pages.dev, sus versiones de prueba y localhost. Los mensajes de más de 2.048 caracteres ni se leen.
- **El bucle se para.** El objeto da pasos de 1/60 s con `setInterval` mientras hay alguien conectado o salas abiertas; cuando no queda nadie, se para y deja de contar tiempo.
- **El cupo se guarda** en el almacenamiento del objeto cada 30 s, para que un reinicio no lo ponga a cero.
- **Probado en local** con `wrangler dev` y `wrangler pages dev`: la web, la función, el objeto y una partida entera, sin errores. Una conexión desde otra web recibe un 403.

**Lo que falta.**
- **Publicado** (`npm run deploy:servidor` y luego `npm run deploy`). Primera partida por internet de verdad: dos pestañas en boom-monsters.pages.dev, la misma sala, ping de 28 ms, sin errores. Falta comprobar en el panel de Cloudflare (Workers y Pages → boom-monsters-servidor → Métricas, y la página de uso de la cuenta) lo que la documentación no aclara: si 20 mensajes cuentan como 1 petición en el plan gratuito, y el tiempo de cálculo de cada paso.
- **Medirlo con gente de verdad**, cada uno desde su casa y su conexión.
- **Entrar a mitad.** Con la partida en marcha no se puede entrar (ni mirar): habría que poder esperar en la sala a la siguiente partida, o verla como espectador.
- **Echar a alguien o pasar el anfitrión.** Si el anfitrión se va, lo es el siguiente que entró, pero no se puede elegir.
- **Salas públicas.** Ahora solo se entra con código: no hay una lista de salas abiertas.
