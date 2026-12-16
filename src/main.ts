import Phaser from 'phaser';
import './style.css';
import { BattleScene, isTouch, type MatchSettings, type StoryRun } from './scenes/BattleScene';
import { BASE_STATS, type PlayerStats } from './core/game';
import { levelAt, levelLabel, nextLevel, WORLDS } from './core/story';
import { START_LIVES, clearRun, isUnlocked, loadRun, newRun, saveRun, unlockedIndex, worldName } from './storySave';
import { Controls, keySetOf } from './input/controls';
import { MONSTERS, cssColor, skinsFor } from './theme';
import { canvasPainter, paintMonster } from './render/monster';
import type { Difficulty } from './core/types';
import { MAPS, type MapId } from './core/maps';
import { sfx } from './audio/sfx';
import { music } from './audio/music';
import { audio, type Bus } from './audio/engine';
import { OnlineClient, serverUrl } from './net/client';
import { cleanCode, type ClientMsg, type ErrorReason, type LobbyMsg, type RoomSettings } from './net/protocol';
import { lagFromParams } from './net/lag';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// Selector de mapa (sale de la lista de mapas del juego).
const mapSelect = $<HTMLSelectElement>('map-select');
const mapDesc = $('map-desc');
for (const m of MAPS) mapSelect.add(new Option(m.name, m.id));
const showMapDesc = () => {
  mapDesc.textContent = MAPS.find((m) => m.id === mapSelect.value)?.description ?? '';
};
mapSelect.addEventListener('change', showMapDesc);
showMapDesc();

// Selector de monstruo: miniaturas dibujadas con el mismo código que el juego.
const SKIN_KEY = 'boom-monsters:skin';
let skin = Math.min(MONSTERS.length - 1, Math.max(0, Number(localStorage.getItem(SKIN_KEY) ?? 0) || 0));
const skinOptions = $('skin-options');
const skinName = $('skin-name');
const skinBio = $('skin-bio');
MONSTERS.forEach((m, i) => {
  const label = document.createElement('label');
  label.className = 'skin';
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = 'skin';
  input.value = String(i);
  input.checked = i === skin;
  input.setAttribute('aria-label', m.name);
  const canvas = monsterCanvas(i);
  input.addEventListener('change', () => {
    skin = i;
    localStorage.setItem(SKIN_KEY, String(i));
    showSkin();
    sfx.select();
  });
  label.append(input, canvas);
  skinOptions.append(label);
});
/** Miniatura de un monstruo, dibujada con el mismo código que el juego. */
function monsterCanvas(i: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  const m = MONSTERS[i] ?? MONSTERS[0];
  if (ctx) paintMonster(canvasPainter(ctx), m, 48, 54, 26, { lookX: 0, lookY: 0.4, alpha: 1, alive: true, step: 0, pupil: 0x111122 });
  return canvas;
}

function showSkin(): void {
  const m = MONSTERS[skin];
  skinName.textContent = m.name;
  skinName.style.color = cssColor(m.color);
  skinBio.textContent = '· ' + m.bio;
}
showSkin();

// Botones de efectos y música.
function audioToggle(id: string, bus: Bus, on: string, off: string, labels: [string, string]): void {
  const btn = $(id);
  const paint = () => {
    const isOff = audio.isOff(bus);
    btn.textContent = isOff ? off : on;
    btn.setAttribute('aria-pressed', String(isOff));
    btn.setAttribute('aria-label', isOff ? labels[1] : labels[0]);
  };
  btn.addEventListener('click', () => {
    audio.setOff(bus, !audio.isOff(bus));
    paint();
    btn.blur();
  });
  paint();
}
audioToggle('mute', 'sfx', '🔊', '🔇', ['Silenciar los efectos', 'Activar los efectos']);
audioToggle('music-toggle', 'music', '🎵', '🎵', ['Apagar la música', 'Encender la música']);
music.play('menu');

const menu = $('menu');
const pauseScreen = $('pause');
const resultScreen = $('result');
const resultTitle = $('result-title');
const resultText = $('result-text');
const resultActions = $('result-actions');
const touch = $('touch');

const controls = new Controls();

const phaser = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: 720,
  height: 680,
  backgroundColor: '#1a1726',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [],
  autoFocus: true,
});

phaser.scene.add('battle', BattleScene, false);
// En desarrollo, acceso desde la consola para depurar.
if (import.meta.env.DEV) Object.assign(window, { phaser, music, audio });

let current: MatchSettings | null = null;

function show(el: HTMLElement, on: boolean): void {
  el.hidden = !on;
}

function scene(): BattleScene {
  return phaser.scene.getScene('battle') as BattleScene;
}

function enterGame(data: Parameters<BattleScene['init']>[0]): void {
  const demo = !!data.settings.demo;
  stopIdle();
  if (isTouch() && !demo) enterFullscreen();
  show(menu, false);
  show(resultScreen, false);
  show(pauseScreen, false);
  show(touch, !demo);
  show(demoBadge, demo);
  document.body.classList.add('in-game');
  document.body.classList.toggle('demo', demo);
  document.body.classList.remove('paused');
  controls.enabled = true;
  if (phaser.scene.isActive('battle') || phaser.scene.isPaused('battle')) scene().scene.restart(data);
  else phaser.scene.start('battle', data);
}

const hooks = { controls, onRoundOver, onStoryOver };

function startMatch(settings: MatchSettings): void {
  current = settings;
  enterGame({ settings, wins: new Array(settings.players).fill(0), round: 1, hooks });
}

// ---------- En línea (prototipo, solo en local) ----------
// Con ?online (o el botón del menú en desarrollo) sale la pantalla para crear una sala o unirse
// con su código. ?sala=KBZT entra en esa sala (es el enlace para invitar; si recargas, vuelves).
// ?online=ws://otra-maquina:8787 para usar otro servidor.
// Modo grabación (grabar.html): &teclas=wasd o &teclas=flechas (cada pestaña con su mitad del teclado)
// y &auto (juega una IA). Entran solos en la sala &sala=GRABA, dicen «listo» en cuanto hay &personas=2
// (1 con solo &auto) y el anfitrión pone &jugadores=4&mapa=ice&tiempo=60&rondas=2 si se dan.
// &limpio: sin carteles. &retraso=150&jitter=20&perdida=2: red lenta simulada.
// &prediccion=no: sin predicción del cliente (tu monstruo espera a la foto del servidor), para comparar.

const NAME_KEY = 'boom-monsters:apodo';
// En grabar.html los dos marcos comparten sessionStorage: cada mitad del teclado guarda su propio token.
const tokenKey = (code: string) => `boom-monsters:sala:${code}${params.has('teclas') ? ':' + params.get('teclas') : ''}`;
const onlineScreen = $('online-screen');
const roomScreen = $('room-screen');
const onlineName = $<HTMLInputElement>('online-name');
const onlineCode = $<HTMLInputElement>('online-code');
const onlineError = $('online-error');
const roomMembers = $('room-members');
const roomPlayers = $<HTMLSelectElement>('room-players');
const roomRounds = $<HTMLSelectElement>('room-rounds');
const roomTime = $<HTMLSelectElement>('room-time');
const roomMap = $<HTMLSelectElement>('room-map');
const roomReady = $<HTMLButtonElement>('room-ready');
const roomCopy = $<HTMLButtonElement>('room-copy');
for (const m of MAPS) roomMap.add(new Option(m.name, m.id));

const ERRORS: Record<ErrorReason, string> = {
  full: 'Esa sala está llena (8 personas).',
  notFound: 'No hay ninguna sala con ese código.',
  started: 'Esa sala está en plena partida. Prueba cuando acabe.',
  badCode: 'Ese código no vale: son 4 letras.',
  busy: 'Ahora mismo el servidor está lleno. Prueba en un rato.',
  quota: 'Por hoy se han acabado las partidas en línea. Vuelve mañana.',
};

let online: OnlineClient | null = null;
/** Tu monstruo en la partida en marcha, y los apodos y monstruos de todos (para los resultados). */
let onlineYou = 0;
let onlineNames: string[] = [];
let onlineSkins: number[] = [];
let onlineRoundsToWin = 2;
/** Tu número en la sala y lo último que se sabe de ella. */
let myId = -1;
let lobby: LobbyMsg | null = null;

const isRecording = () => params.has('teclas') || params.has('auto');

/** La dirección de la página dice en qué sala estás (para volver al recargar). */
function setUrlRoom(code: string | null): void {
  const url = new URL(location.href);
  if (code) url.searchParams.set('sala', code);
  else url.searchParams.delete('sala');
  history.replaceState(null, '', url);
}

/** Pantalla de entrar: apodo, crear sala o unirse con un código. */
function openOnline(code = '', error = ''): void {
  online?.close();
  online = null;
  stopIdle();
  if (phaser.scene.isActive('battle') || phaser.scene.isPaused('battle')) phaser.scene.stop('battle');
  show(menu, false);
  show(resultScreen, false);
  show(roomScreen, false);
  onlineName.value = localStorage.getItem(NAME_KEY) ?? '';
  onlineCode.value = code;
  onlineError.textContent = error;
  show(onlineScreen, true);
  (onlineName.value ? $(code ? 'online-join' : 'online-create') : onlineName).focus();
}

function typedName(): string {
  const n = onlineName.value.trim();
  if (n) localStorage.setItem(NAME_KEY, n);
  return n;
}

/** Conecta con el servidor y pide sala con `first` (crear o unirse). */
function connect(first: ClientMsg): void {
  online?.close();
  const client = (online = new OnlineClient(serverUrl(params.get('online')), lagFromParams(params)));
  stopIdle();
  show(menu, false);
  show(resultScreen, false);
  onlineError.textContent = 'Conectando…';
  if (onlineScreen.hidden && roomScreen.hidden && !(isRecording() && params.has('limpio'))) {
    onlineCode.value = first.t === 'join' ? first.code : '';
    show(onlineScreen, true);
  }
  let settingsSent = false;
  let readyAsked = false;
  client.onOpen = () => {
    // Si ya estuviste en esta sala (en esta pestaña), el token te devuelve a tu sitio.
    const token = first.t === 'join' ? sessionStorage.getItem(tokenKey(first.code)) : null;
    client.sendMsg(token && first.t === 'join' ? { ...first, token } : first);
  };
  client.onWelcome = (m) => {
    myId = m.you;
    sessionStorage.setItem(tokenKey(m.code), m.token);
    setUrlRoom(m.code);
  };
  client.onLobby = (m) => {
    lobby = m;
    if (m.phase === 'waiting') showRoom(m);
    if (!isRecording()) return;
    // Grabación: el anfitrión pone lo que diga la dirección y todos dicen «listo» al estar completos.
    const me = m.members.find((x) => x.id === myId);
    if (!me || m.phase !== 'waiting') return;
    if (m.host === myId && !settingsSent) {
      settingsSent = true;
      const s: Partial<RoomSettings> = {};
      if (params.has('jugadores')) s.players = Number(params.get('jugadores'));
      if (params.has('mapa')) s.map = params.get('mapa') as MapId;
      if (params.has('tiempo')) s.roundTime = Number(params.get('tiempo'));
      if (params.has('rondas')) s.roundsToWin = Number(params.get('rondas'));
      if (Object.keys(s).length) client.sendMsg({ t: 'settings', settings: s });
    }
    if (me.ready) readyAsked = false;
    const need = Number(params.get('personas')) || (params.has('teclas') ? 2 : 1);
    if (!me.ready && !readyAsked && m.members.length >= need) {
      readyAsked = true;
      client.sendMsg({ t: 'member', ready: true });
    }
  };
  client.onError = (reason) => {
    if (online !== client) return;
    const code = first.t === 'join' ? first.code : '';
    if (code) sessionStorage.removeItem(tokenKey(code));
    setUrlRoom(null);
    openOnline(reason === 'notFound' || reason === 'badCode' ? code : '', ERRORS[reason]);
  };
  client.onRound = (m) => {
    onlineYou = m.you;
    onlineNames = m.names;
    onlineSkins = m.skins;
    onlineRoundsToWin = m.roundsToWin;
    show(onlineScreen, false);
    show(roomScreen, false);
    const settings: MatchSettings = {
      players: m.round.players, difficulty: params.has('auto') ? 'hard' : 'normal', roundsToWin: m.roundsToWin,
      roundTime: m.round.roundTime, map: m.round.map, skin: m.skins[m.you] ?? 0,
    };
    current = settings;
    enterGame({ settings, wins: m.wins, round: m.roundNo, hooks, online: {
      client, round: m.round, you: m.you, auto: params.has('auto'), predict: params.get('prediccion') !== 'no',
      names: m.names, skins: m.skins,
    } });
  };
  client.onClose = () => {
    if (online !== client) return;
    online = null;
    if (phaser.scene.isActive('battle')) phaser.scene.stop('battle');
    show(onlineScreen, false);
    show(roomScreen, false);
    const code = lobby?.code ?? (first.t === 'join' ? first.code : null);
    endScreen('Sin conexión con el servidor', 'Arráncalo con «npm run server» y vuelve a intentarlo.', [
      button('Reintentar', () => (code
        ? connect({ t: 'join', code, name: localStorage.getItem(NAME_KEY) ?? '', monster: skin })
        : openOnline()), true),
      button('Menú', toMenu),
    ], 'gameOver');
  };
}

/** Sala de espera: al entrar y al volver de una partida. */
function showRoom(m: LobbyMsg): void {
  if (phaser.scene.isActive('battle') || phaser.scene.isPaused('battle')) phaser.scene.stop('battle');
  if (roomScreen.hidden) {
    controls.enabled = false;
    controls.reset();
    show(touch, false);
    show(resultScreen, false);
    show(pauseScreen, false);
    document.body.classList.remove('in-game', 'paused');
    music.play('menu');
  }
  show(onlineScreen, false);
  show(roomScreen, !(isRecording() && params.has('limpio')));
  renderRoom(m);
}

// Selector de monstruo de la sala (los que ya ha cogido otra persona salen apagados).
const roomSkinInputs = MONSTERS.map((m, i) => {
  const label = document.createElement('label');
  label.className = 'skin';
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = 'room-skin';
  input.value = String(i);
  input.setAttribute('aria-label', m.name);
  input.addEventListener('change', () => {
    online?.sendMsg({ t: 'member', monster: i });
    sfx.select();
  });
  label.append(input, monsterCanvas(i));
  $('room-skins').append(label);
  return input;
});

function renderRoom(m: LobbyMsg): void {
  const me = m.members.find((x) => x.id === myId);
  const host = m.members.find((x) => x.id === m.host);
  const isHost = m.host === myId;
  $('room-code').textContent = m.code;

  const banner = $('room-winner');
  show(banner, !!m.lastWinner);
  banner.textContent = m.lastWinner === me?.name ? '🏆 ¡Has ganado la última partida!' : `🏆 ${m.lastWinner} ha ganado la última partida`;

  roomMembers.replaceChildren(...m.members.map((x) => {
    const li = document.createElement('li');
    const who = document.createElement('span');
    who.className = 'who';
    who.textContent = x.name;
    const tags = [x.id === myId ? 'tú' : '', x.id === m.host ? 'anfitrión' : ''].filter(Boolean);
    if (tags.length) {
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = `(${tags.join(', ')})`;
      who.append(tag);
    }
    const state = document.createElement('span');
    state.className = `state${!x.connected ? ' gone' : x.ready ? ' ready' : ''}`;
    state.textContent = !x.connected ? 'Sin conexión' : x.ready ? 'Listo ✓' : 'Eligiendo…';
    const canvas = monsterCanvas(x.monster);
    canvas.setAttribute('aria-hidden', 'true');
    li.append(canvas, who, state);
    return li;
  }));

  roomSkinInputs.forEach((input, i) => {
    input.checked = me?.monster === i;
    input.disabled = m.members.some((x) => x.id !== myId && x.monster === i);
  });

  roomPlayers.value = String(m.settings.players);
  roomRounds.value = String(m.settings.roundsToWin);
  roomTime.value = String(m.settings.roundTime);
  roomMap.value = m.settings.map;
  for (const sel of [roomPlayers, roomRounds, roomTime, roomMap]) sel.disabled = !isHost;

  const alone = m.members.length === 1 ? ' Si juegas solo, el resto son de la IA.' : '';
  $('room-note').textContent = (isHost
    ? 'Tú eliges mapa y tiempo.'
    : `${host?.name ?? 'El anfitrión'} elige mapa y tiempo.`) + ' Se empieza cuando todos estáis listos.' + alone;
  roomReady.setAttribute('aria-pressed', String(!!me?.ready));
  roomReady.textContent = me?.ready ? 'Listo ✓ · esperando a los demás' : '¡Listo!';
}

const sendSettings = () => online?.sendMsg({ t: 'settings', settings: {
  players: Number(roomPlayers.value), roundsToWin: Number(roomRounds.value),
  roundTime: Number(roomTime.value), map: roomMap.value as MapId,
} });
for (const sel of [roomPlayers, roomRounds, roomTime, roomMap]) sel.addEventListener('change', sendSettings);
roomReady.addEventListener('click', () => {
  const me = lobby?.members.find((x) => x.id === myId);
  online?.sendMsg({ t: 'member', ready: !me?.ready });
  sfx.select();
});
roomCopy.addEventListener('click', async () => {
  if (!lobby) return;
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set('sala', lobby.code);
  const server = params.get('online');
  if (server && /^wss?:\/\//.test(server)) url.searchParams.set('online', server);
  try {
    await navigator.clipboard.writeText(url.href);
    roomCopy.textContent = '¡Enlace copiado!';
  } catch {
    roomCopy.textContent = url.href;
  }
  setTimeout(() => (roomCopy.textContent = 'Copiar enlace para invitar'), 2500);
});
$('room-leave').addEventListener('click', () => toMenu());

$('online-form').addEventListener('submit', (e) => {
  e.preventDefault();
  connect({ t: 'create', name: typedName(), monster: skin });
});
function joinTyped(): void {
  const code = cleanCode(onlineCode.value);
  if (!code) {
    onlineError.textContent = ERRORS.badCode;
    onlineCode.focus();
    return;
  }
  connect({ t: 'join', code, name: typedName(), monster: skin });
}
$('online-join').addEventListener('click', joinTyped);
onlineCode.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  joinTyped();
});
$('online-back').addEventListener('click', () => toMenu());

// ---------- Demostración ----------
// Ocho monstruos manejados por la IA, una ronda en cada mapa. Arranca con el botón del menú,
// con ?demo en la dirección (?demo=ice para fijar un mapa; con &limpio no sale el aviso y con
// &tiempo=40 la ronda dura 40 s, para grabar la lluvia sin esperar)
// o sola si el menú se queda quieto un rato. Cualquier tecla, clic o toque vuelve al menú.

const DEMO_MAPS: MapId[] = ['classic', 'portals', 'factory', 'ice'];
const params = new URLSearchParams(location.search);
const demoMap = DEMO_MAPS.find((m) => m === params.get('demo'));
const demoTime = Math.min(180, Math.max(31, Number(params.get('tiempo')) || 90));
let demoTurn = 0;
const demoBadge = $('demo-badge');
if (params.has('limpio')) demoBadge.remove();

function startDemo(): void {
  const map = demoMap ?? DEMO_MAPS[demoTurn++ % DEMO_MAPS.length];
  startMatch({
    players: 8, difficulty: 'hard', roundsToWin: 1, roundTime: demoTime, map,
    skin: Math.floor(Math.random() * MONSTERS.length), demo: true,
  });
}

function leaveDemo(e: Event): void {
  if (!current?.demo || menu.hidden === false) return;
  e.preventDefault();
  toMenu();
}
window.addEventListener('pointerdown', leaveDemo);
window.addEventListener('keydown', leaveDemo);

// En el menú, si nadie toca nada en 45 s, empieza la demostración.
const IDLE_MS = 45_000;
let idleTimer: number | undefined;
function stopIdle(): void {
  clearTimeout(idleTimer);
}
function armIdle(): void {
  stopIdle();
  idleTimer = window.setTimeout(() => {
    if (!menu.hidden && document.visibilityState === 'visible') startDemo();
  }, IDLE_MS);
}
for (const ev of ['pointerdown', 'keydown', 'change']) {
  window.addEventListener(ev, () => {
    if (!menu.hidden) armIdle();
  });
}

// ---------- Modo historia ----------

let run: StoryRun | null = null;
let storyTimer: number | undefined;

/** Ajustes de relleno: el modo historia no los usa, pero la escena los espera. */
const STORY_SETTINGS: MatchSettings = { players: 1, difficulty: 'normal', roundsToWin: 1, roundTime: 0, map: 'classic', skin: 0 };

function playLevel(r: StoryRun): void {
  run = r;
  saveRun(r);
  enterGame({ settings: STORY_SETTINGS, wins: [0], round: 1, hooks, story: r });
}

function onStoryOver(result: 'clear' | 'dead', score: number, stats: PlayerStats): void {
  if (!run) return;
  const r = run;
  resultActions.replaceChildren();
  resultTitle.style.color = '';
  clearTimeout(storyTimer);

  if (result === 'clear') {
    const next = nextLevel(r.pos);
    const wasBoss = !!levelAt(r.pos)?.boss;
    if (!next) {
      clearRun();
      run = null;
      endScreen('¡Has terminado Boom Monsters!', `Puntuación final: ${score}`, [
        button('Menú', toMenu, true),
      ], 'worldClear');
      return;
    }
    const nr: StoryRun = { ...r, pos: next, score, stats };
    saveRun(nr);
    resultTitle.style.color = '#7dff9a';
    resultTitle.textContent = wasBoss ? `¡${worldName(r.pos.world)} completado!` : '¡Nivel superado!';
    resultText.textContent = `★ ${score} · Siguiente: ${worldName(next.world)} ${levelLabel(next)}`;
    show(resultScreen, true);
    storyTimer = window.setTimeout(() => playLevel(nr), wasBoss ? 5200 : 2600);
    return;
  }

  const lives = r.lives - 1;
  if (lives > 0) {
    // Se pierde una vida y las mejoras; se repite el nivel.
    const nr: StoryRun = { ...r, lives, score, stats: { ...BASE_STATS } };
    saveRun(nr);
    resultTitle.style.color = '#ff9a9a';
    resultTitle.textContent = '¡Te han pillado!';
    resultText.textContent = lives === 1 ? 'Te queda 1 vida' : `Te quedan ${lives} vidas`;
    show(resultScreen, true);
    storyTimer = window.setTimeout(() => playLevel(nr), 2400);
    return;
  }

  // Sin vidas: se vuelve al principio del mundo.
  const nr = newRun(skin, r.pos.world);
  saveRun(nr);
  run = nr;
  endScreen('Fin de la partida', `Vuelves al principio de ${worldName(r.pos.world)} con ${START_LIVES} vidas.`, [
    button('Reintentar', () => playLevel({ ...nr, skin }), true),
    button('Menú', toMenu),
  ], 'gameOver');
}

function endScreen(title: string, text: string, actions: HTMLButtonElement[], jingle: 'worldClear' | 'gameOver'): void {
  controls.enabled = false;
  show(touch, false);
  music.jingle(jingle, 'menu');
  resultTitle.textContent = title;
  resultText.textContent = text;
  resultActions.replaceChildren(...actions);
  show(resultScreen, true);
  actions[0]?.focus();
}

// Selector de modo y progreso guardado.
const MODE_KEY = 'boom-monsters:mode';
const storyOpts = $('story-opts');
const battleOpts = $('battle-opts');
const storyProgress = $('story-progress');
const storyContinue = $<HTMLButtonElement>('story-continue');
const storyNew = $<HTMLButtonElement>('story-new');

function currentMode(): 'story' | 'battle' {
  return (document.querySelector<HTMLInputElement>('input[name=mode]:checked')?.value as 'story' | 'battle') ?? 'story';
}

function refreshMenu(): void {
  const mode = currentMode();
  show(storyOpts, mode === 'story');
  show(battleOpts, mode === 'battle');
  const saved = loadRun();
  if (saved) {
    storyProgress.innerHTML = '';
    const strong = document.createElement('strong');
    strong.textContent = `${worldName(saved.pos.world)} ${levelLabel(saved.pos)}`;
    storyProgress.append('Partida guardada: ', strong, ` · ❤ ${saved.lives} · ★ ${saved.score}`);
    show(storyContinue, true);
    storyNew.className = 'wide';
    storyNew.textContent = 'Nueva partida';
  } else {
    storyProgress.textContent = `${WORLDS.length} mundos, ${WORLDS.reduce((s, w) => s + w.levels.length, 0)} niveles. Elimina a todos los bichos y encuentra la puerta.`;
    show(storyContinue, false);
    storyNew.className = 'primary wide';
    storyNew.textContent = 'Empezar';
  }
  renderLevelPicker();
}

// Selector de niveles: solo los que ya se han alcanzado en el modo historia.
const levelPicker = $<HTMLDetailsElement>('level-picker');
const levelGrid = $('level-grid');

function renderLevelPicker(): void {
  show(levelPicker, unlockedIndex() > 0);
  const saved = loadRun();
  levelGrid.replaceChildren();
  WORLDS.forEach((world, w) => {
    const row = document.createElement('div');
    row.className = 'level-row';
    const name = document.createElement('span');
    name.textContent = `${w + 1}. ${world.name}`;
    row.append(name);
    world.levels.forEach((lv, l) => {
      const pos = { world: w, level: l };
      const b = document.createElement('button');
      b.type = 'button';
      const open = isUnlocked(pos);
      b.disabled = !open;
      b.textContent = open ? (lv.boss ? '👑' : String(l + 1)) : '🔒';
      b.setAttribute('aria-label', `${world.name} ${levelLabel(pos)}${open ? '' : ' (bloqueado)'}`);
      if (saved && saved.pos.world === w && saved.pos.level === l) b.classList.add('current');
      b.addEventListener('click', () => playFromPicker(pos));
      row.append(b);
    });
    levelGrid.append(row);
  });
}

function playFromPicker(pos: { world: number; level: number }): void {
  if (!isUnlocked(pos)) return;
  const saved = loadRun();
  const same = saved && saved.pos.world === pos.world && saved.pos.level === pos.level;
  if (same) {
    continueStory();
    return;
  }
  if (saved && !confirm(`¿Jugar ${worldName(pos.world)} ${levelLabel(pos)}? Sustituye a la partida guardada (${worldName(saved.pos.world)} ${levelLabel(saved.pos)}).`)) return;
  playLevel(newRun(skin, pos.world, pos.level));
}

for (const input of document.querySelectorAll<HTMLInputElement>('input[name=mode]')) {
  if (input.value === localStorage.getItem(MODE_KEY)) input.checked = true;
  input.addEventListener('change', () => {
    localStorage.setItem(MODE_KEY, currentMode());
    refreshMenu();
  });
}
refreshMenu();

function continueStory(): void {
  const saved = loadRun();
  playLevel(saved ? { ...saved, skin } : newRun(skin));
}
storyContinue.addEventListener('click', continueStory);
storyNew.addEventListener('click', () => {
  if (loadRun() && !confirm('¿Empezar de cero? Se perderá la partida guardada.')) return;
  playLevel(newRun(skin));
});

function onRoundOver(winner: number, wins: number[], settings: MatchSettings, next: () => void): void {
  if (online) {
    // La siguiente ronda (o la vuelta a la sala) la decide el servidor; aquí solo se enseña el resultado.
    const oname = (id: number) => (id === onlineYou ? 'Tú' : onlineNames[id] ?? MONSTERS[id].name);
    const champion = wins.findIndex((w) => w >= onlineRoundsToWin);
    resultActions.replaceChildren();
    resultTitle.style.color = winner >= 0 ? cssColor(MONSTERS[onlineSkins[winner] ?? winner].color) : '';
    resultTitle.textContent = champion >= 0
      ? (champion === onlineYou ? '¡Has ganado la partida!' : `${oname(champion)} gana la partida`)
      : winner < 0 ? 'Empate' : winner === onlineYou ? '¡Ronda para ti!' : `Ronda para ${oname(winner)}`;
    resultText.textContent = scoreLine(wins, oname) + (champion >= 0 ? ' · Volvéis a la sala…' : '');
    if (champion >= 0) music.jingle(champion === onlineYou ? 'worldClear' : 'gameOver', 'menu');
    show(resultScreen, true);
    return;
  }
  const champion = wins.findIndex((w) => w >= settings.roundsToWin);
  const skins = skinsFor(settings.skin, wins.length);
  const name = (id: number) => (id === 0 && !settings.demo ? 'Tú' : MONSTERS[skins[id]].name);
  resultActions.replaceChildren();
  resultTitle.style.color = winner >= 0 ? cssColor(MONSTERS[skins[winner]].color) : '';

  if (settings.demo) {
    resultTitle.textContent = winner < 0 ? 'Empate' : `¡Gana ${name(winner)}!`;
    resultText.textContent = '';
    show(resultScreen, true);
    setTimeout(() => {
      if (current?.demo && !resultScreen.hidden) startDemo();
    }, 2600);
    return;
  }

  if (champion >= 0) {
    controls.enabled = false;
    show(touch, false);
    resultTitle.textContent = champion === 0 ? '¡Has ganado la partida!' : `${name(champion)} gana la partida`;
    resultText.textContent = scoreLine(wins, name);
    music.jingle(champion === 0 ? 'worldClear' : 'gameOver', 'menu');
    resultActions.append(
      button('Revancha', () => current && startMatch(current), true),
      button('Menú', toMenu),
    );
    show(resultScreen, true);
    resultActions.querySelector('button')?.focus();
  } else {
    resultTitle.textContent = winner < 0 ? 'Empate' : winner === 0 ? '¡Ronda para ti!' : `Ronda para ${name(winner)}`;
    resultText.textContent = scoreLine(wins, name);
    show(resultScreen, true);
    setTimeout(() => {
      show(resultScreen, false);
      next();
    }, 2200);
  }
}

function scoreLine(wins: number[], name: (id: number) => string): string {
  return wins.map((w, i) => `${name(i)} ${w}`).join(' · ');
}

function button(label: string, onClick: () => void, primary = false): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  if (primary) b.className = 'primary';
  b.addEventListener('click', onClick);
  return b;
}

function toMenu(): void {
  clearTimeout(storyTimer);
  if (online) {
    // Salir a propósito: el enlace y el token de la sala ya no hacen falta.
    if (lobby) sessionStorage.removeItem(tokenKey(lobby.code));
    setUrlRoom(null);
    online.close();
    online = null;
  }
  lobby = null;
  show(onlineScreen, false);
  show(roomScreen, false);
  run = null;
  current = current?.demo ? null : current;
  show(demoBadge, false);
  document.body.classList.remove('demo');
  armIdle();
  refreshMenu();
  controls.enabled = false;
  controls.reset();
  if (phaser.scene.isActive('battle') || phaser.scene.isPaused('battle')) phaser.scene.stop('battle');
  show(resultScreen, false);
  show(pauseScreen, false);
  show(touch, false);
  document.body.classList.remove('in-game', 'paused');
  show(menu, true);
  music.play('menu');
  (currentMode() === 'story' ? (loadRun() ? storyContinue : storyNew) : $('start')).focus();
}

function setPaused(on: boolean): void {
  const s = scene();
  if (!s || !phaser.scene.isActive('battle') || !resultScreen.hidden) return;
  s.paused = on;
  controls.reset();
  show(pauseScreen, on);
  document.body.classList.toggle('paused', on);
  if (on) $('resume').focus();
}

controls.onPause = () => {
  if (current?.demo) return; // en la demostración, Esc ya vuelve al menú
  setPaused(!scene()?.paused);
};

$('menu-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (currentMode() === 'story') {
    continueStory();
    return;
  }
  const form = new FormData(e.target as HTMLFormElement);
  startMatch({
    players: Number(form.get('players')),
    difficulty: form.get('difficulty') as Difficulty,
    roundsToWin: Number(form.get('rounds')),
    roundTime: Number(form.get('time')),
    map: form.get('map') as MapId,
    skin,
  });
});
$('demo').addEventListener('click', startDemo);
// El botón de en línea solo sale en desarrollo: la web publicada no tiene servidor.
const onlineBtn = $('online');
show(onlineBtn, import.meta.env.DEV);
onlineBtn.addEventListener('click', () => openOnline());
$('resume').addEventListener('click', () => setPaused(false));
$('quit').addEventListener('click', toMenu);
$('touch-pause').addEventListener('click', () => setPaused(true));

// ---------- Pantalla completa y vista ----------

const fullBtn = $('touch-full');
const viewBtn = $('touch-view');
const canFullscreen = !!document.documentElement.requestFullscreen && document.fullscreenEnabled;
// En iPhone Safari no existe: allí se consigue añadiendo el juego a la pantalla de inicio.
show(fullBtn, canFullscreen);

function enterFullscreen(): void {
  if (!canFullscreen || document.fullscreenElement) return;
  document.documentElement.requestFullscreen({ navigationUI: 'hide' })
    .then(() => {
      // En Android se puede fijar en horizontal; si el navegador no deja, no pasa nada.
      const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      return o.lock?.('landscape');
    })
    .catch(() => {});
}

function toggleFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  else enterFullscreen();
}

function paintFullscreen(): void {
  const on = !!document.fullscreenElement;
  fullBtn.setAttribute('aria-label', on ? 'Salir de pantalla completa' : 'Pantalla completa');
  fullBtn.setAttribute('aria-pressed', String(on));
}
document.addEventListener('fullscreenchange', paintFullscreen);
fullBtn.addEventListener('click', () => {
  toggleFullscreen();
  fullBtn.blur();
});
controls.onFullscreen = toggleFullscreen;

function paintView(): void {
  const close = localStorage.getItem('boom-monsters:view') !== 'full';
  // El botón ofrece lo contrario de lo que se ve ahora.
  viewBtn.textContent = close ? '🗺️' : '🔍';
  viewBtn.setAttribute('aria-label', close ? 'Ver el mapa completo' : 'Acercar la vista');
}
viewBtn.addEventListener('click', () => {
  if (phaser.scene.isActive('battle')) scene().toggleView();
  else localStorage.setItem('boom-monsters:view', localStorage.getItem('boom-monsters:view') === 'full' ? 'close' : 'full');
  paintView();
  viewBtn.blur();
});
paintView();
document.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && !pauseScreen.hidden) setPaused(false);
});

show(touch, false);

// Modo grabación: dos pestañas (o los dos marcos de grabar.html) comparten un teclado.
// Cada una se queda con su mitad y le pasa la otra a su compañera por un BroadcastChannel,
// así da igual cuál tenga el foco.
const keySet = params.get('teclas');
if (keySet === 'wasd' || keySet === 'flechas') {
  controls.keySet = keySet;
  const channel = new BroadcastChannel('boom-monsters:teclas');
  controls.onForeignKey = (code, down, repeat) => channel.postMessage({ code, down, repeat });
  channel.onmessage = (e: MessageEvent<{ code: string; down: boolean; repeat: boolean }>) => {
    if (keySetOf(e.data.code) === keySet) controls.key(e.data.code, e.data.down, e.data.repeat);
  };
}

const roomParam = cleanCode(params.get('sala'));
if (params.has('online') || roomParam) {
  const keyName = keySet === 'wasd' ? 'WASD' : keySet === 'flechas' ? 'Flechas' : 'Auto';
  const saved = localStorage.getItem(NAME_KEY);
  if (isRecording()) connect({ t: 'join', code: roomParam ?? 'GRABA', create: true, name: keyName, monster: skin });
  // Con apodo guardado, o si esta pestaña ya estaba en la sala (recargar), se entra directamente.
  else if (roomParam && (saved || sessionStorage.getItem(tokenKey(roomParam)))) connect({ t: 'join', code: roomParam, name: saved ?? '', monster: skin });
  else openOnline(roomParam ?? '');
} else if (params.has('demo')) startDemo();
else armIdle();
