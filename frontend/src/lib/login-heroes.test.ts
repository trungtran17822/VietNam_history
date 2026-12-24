import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOGIN_HEROES, LoginHeroesSchema, WAR_LABELS, heroFullName, heroPhotoUrl } from './login-heroes';

const json = readFileSync(new URL('../content/heroes/login-heroes.json', import.meta.url), 'utf8');
/** Size of a file under frontend/public/ (0 when it is missing). */
const publicFileSize = (path: string) => {
  try {
    return readFileSync(new URL(`../../public/${path}`, import.meta.url), 'utf8').length;
  } catch {
    return 0;
  }
};

describe('login heroes', () => {
  it('validates, stays NFC and waits for a historian (draft_needs_hitl)', () => {
    const data = LoginHeroesSchema.parse(JSON.parse(json));
    expect(json).toBe(json.normalize('NFC'));
    expect(data.status).toBe('draft_needs_hitl');
    expect(data.verifiedByHitl).toBe(false);
  });

  it('covers both resistance wars, oldest event first, with unique ids', () => {
    expect(LOGIN_HEROES.length).toBeGreaterThanOrEqual(6);
    expect(new Set(LOGIN_HEROES.map((h) => h.id)).size).toBe(LOGIN_HEROES.length);
    expect(new Set(LOGIN_HEROES.map((h) => h.war))).toEqual(new Set(Object.keys(WAR_LABELS)));
    const years = LOGIN_HEROES.map((h) => h.year);
    expect(years).toEqual([...years].sort((a, b) => a - b));
    for (const hero of LOGIN_HEROES) {
      // the war follows the event year: France until the 1954 Geneva Accords, the United States after
      expect(hero.war).toBe(hero.year <= 1954 ? 'chong-phap' : 'chong-my');
      const [born, died] = hero.life.split('–').map(Number);
      expect(born).toBeLessThan(hero.year);
      expect(died).toBeGreaterThanOrEqual(hero.year);
    }
  });

  it('every hero has its photo on disk, an author, a licence and a Commons source', () => {
    for (const hero of LOGIN_HEROES) {
      const file = heroPhotoUrl(hero.id).replace(/^\.\//, '');
      expect(publicFileSize(file), file).toBeGreaterThan(2000);
      expect(hero.photo.source).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
      expect(hero.factSource).toMatch(/^https:\/\/vi\.wikipedia\.org\/wiki\//);
      // Creative Commons licences must link their deed; public domain needs no link
      if (hero.photo.license.startsWith('CC')) expect(hero.photo.licenseUrl).toMatch(/^https:\/\/creativecommons\.org\//);
    }
  });

  it('puts the title before the name when there is one', () => {
    expect(heroFullName({ honorific: 'Đại tướng', name: 'Võ Nguyên Giáp' })).toBe('Đại tướng Võ Nguyên Giáp');
    expect(heroFullName({ name: 'Võ Thị Sáu' })).toBe('Võ Thị Sáu');
  });
});
