import type { Dir, PlayerInput } from '../core/types';

const KEY_DIRS: Record<string, Dir> = {
  ArrowUp: 1, KeyW: 1,
  ArrowDown: 2, KeyS: 2,
  ArrowLeft: 3, KeyA: 3,
  ArrowRight: 4, KeyD: 4,
};
const BOMB_KEYS = new Set(['Space', 'KeyX', 'KeyK', 'Enter']);

/**
 * Dos personas en un mismo teclado (modo grabación en línea): cada pestaña
 * se queda con su mitad. WASD + espacio a la izquierda, flechas + Enter a la derecha.
 */
export type KeySet = 'wasd' | 'flechas';
const KEY_SETS: Record<KeySet, Set<string>> = {
  wasd: new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space']),
  flechas: new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter']),
};

/** ¿Pertenece la tecla a alguna mitad del teclado? (para pasársela a la otra pestaña) */
export function keySetOf(code: string): KeySet | null {
  if (KEY_SETS.wasd.has(code)) return 'wasd';
  if (KEY_SETS.flechas.has(code)) return 'flechas';
  return null;
}

/**
 * Teclado y controles táctiles del jugador humano, traducidos a PlayerInput.
 * La última dirección pulsada manda (así girar en un cruce es natural).
 */
export class Controls {
  private held: Dir[] = [];
  private touchDir: Dir = 0;
  private bombQueued = false;
  enabled = false;
  onPause: () => void = () => {};
  onFullscreen: () => void = () => {};
  /** Tecla de juego que no es de esta pestaña (modo grabación): la recoge quien la quiera. */
  onForeignKey: (code: string, down: boolean, repeat: boolean) => void = () => {};
  /** Si está, solo se hace caso a esa mitad del teclado. */
  keySet: KeySet | null = null;

  constructor() {
    window.addEventListener('keydown', (e) => {
      if (this.key(e.code, true, e.repeat)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      this.key(e.code, false, false);
    });
    window.addEventListener('blur', () => this.reset());
    this.setupTouch();
  }

  /** Procesa una tecla (del teclado o reenviada desde otra ventana). Devuelve true si era del juego. */
  key(code: string, down: boolean, repeat: boolean): boolean {
    const set = keySetOf(code);
    if (this.keySet && set && set !== this.keySet) {
      this.onForeignKey(code, down, repeat);
      return true;
    }
    const d = KEY_DIRS[code];
    if (!down) {
      if (d) this.held = this.held.filter((h) => h !== d);
      return !!d;
    }
    if (!this.enabled) return false;
    if (d) {
      if (!this.held.includes(d)) this.held.push(d);
    } else if (BOMB_KEYS.has(code)) {
      if (!repeat) this.bombQueued = true;
    } else if (code === 'Escape' || code === 'KeyP') {
      this.onPause();
    } else if (code === 'KeyF') {
      this.onFullscreen();
    } else {
      return false;
    }
    return true;
  }

  reset(): void {
    this.held = [];
    this.touchDir = 0;
    this.bombQueued = false;
  }

  /** Lee la intención para este paso de simulación (la bomba se consume). */
  read(): PlayerInput {
    const dir = this.touchDir || this.held[this.held.length - 1] || 0;
    const bomb = this.bombQueued;
    this.bombQueued = false;
    return { dir, bomb };
  }

  private setupTouch(): void {
    const pad = document.getElementById('touch-pad');
    const knob = document.getElementById('touch-knob');
    const bombBtn = document.getElementById('touch-bomb');
    if (!pad || !knob || !bombBtn) return;

    let pointer: number | null = null;
    let ox = 0;
    let oy = 0;
    const setKnob = (dx: number, dy: number) => {
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
    };

    pad.addEventListener('pointerdown', (e) => {
      pointer = e.pointerId;
      pad.setPointerCapture(e.pointerId);
      const r = pad.getBoundingClientRect();
      ox = r.left + r.width / 2;
      oy = r.top + r.height / 2;
      update(e);
    });
    const update = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      let dx = e.clientX - ox;
      let dy = e.clientY - oy;
      const len = Math.hypot(dx, dy);
      const max = 40;
      if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
      setKnob(dx, dy);
      if (len < 14) this.touchDir = 0;
      else if (Math.abs(dx) > Math.abs(dy)) this.touchDir = dx > 0 ? 4 : 3;
      else this.touchDir = dy > 0 ? 2 : 1;
    };
    pad.addEventListener('pointermove', update);
    const end = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      pointer = null;
      this.touchDir = 0;
      setKnob(0, 0);
    };
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);

    bombBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.enabled) this.bombQueued = true;
    });
  }
}
