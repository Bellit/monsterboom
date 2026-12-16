import { describe, expect, it } from 'vitest';
import { allowedOrigin } from './puerta';

describe('puerta del servidor', () => {
  it('deja pasar al juego publicado, a sus versiones de prueba y a localhost', () => {
    expect(allowedOrigin('https://boom-monsters.pages.dev')).toBe(true);
    expect(allowedOrigin('https://f12deb5.boom-monsters.pages.dev')).toBe(true);
    expect(allowedOrigin('http://localhost:5173')).toBe(true);
    expect(allowedOrigin('http://127.0.0.1:5182')).toBe(true);
  });

  it('no deja pasar a nadie más', () => {
    expect(allowedOrigin(null)).toBe(false);
    expect(allowedOrigin('https://otra-web.com')).toBe(false);
    expect(allowedOrigin('https://boom-monsters.pages.dev.otra-web.com')).toBe(false);
    expect(allowedOrigin('https://falso-boom-monsters.pages.dev')).toBe(false);
    expect(allowedOrigin('http://boom-monsters.pages.dev')).toBe(false);
  });
});
