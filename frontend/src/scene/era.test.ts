import { describe, expect, it } from 'vitest';
import { eraKit, lessonYear } from './era';

describe('eraKit', () => {
  it('lets scene.kit win over the year', () => {
    expect(eraKit({ year: '1789', simulation: { scene: { kit: 'ww2' } } })).toBe('ww2');
  });
  it('reads the first 3-4 digit number of year, then era', () => {
    expect(eraKit({ year: '1285-1288', era: 'x' })).toBe('premodern');
    expect(eraKit({ era: 'Mùa xuân Kỷ Dậu (1789)' })).toBe('premodern');
    expect(eraKit({ year: '1953-1954', era: '13 – 3 đến 7 – 5 – 1954' })).toBe('indochina');
    expect(eraKit({ era: '13 – 3 đến 7 – 5 – 1954' })).toBe('indochina');
    expect(eraKit({ year: '1939–1945' })).toBe('ww2');
    expect(eraKit({ year: '1975' })).toBe('vietnam');
  });
  it('cuts at 1900, 1945, 1954', () => {
    for (const [year, kit] of [['1427', 'premodern'], ['1899', 'premodern'], ['1900', 'ww2'], ['1918', 'ww2'], ['1945', 'ww2'], ['1946', 'indochina'], ['1954', 'indochina'], ['1955', 'vietnam'], ['1975', 'vietnam'], ['938', 'premodern']] as const) {
      expect(eraKit({ year }), year).toBe(kit);
    }
  });
  it('reads roman-numeral centuries', () => {
    expect(eraKit({ era: 'Thế kỉ XVIII' })).toBe('premodern');
    expect(eraKit({ era: 'Thế kỷ XIX' })).toBe('premodern');
    expect(eraKit({ era: 'Thế kỉ XX' })).toBe('ww2');
    expect(eraKit({ era: 'Thế kỉ XXI' })).toBe('vietnam');
    expect(eraKit({ era: 'TK 15' })).toBe('premodern');
    expect(lessonYear({ era: 'Thế kỉ XIII' })).toBe(1250);
  });
  it('is premodern when the text has no year', () => {
    expect(eraKit({})).toBe('premodern');
    expect(eraKit({ era: 'Thời Trần', year: '' })).toBe('premodern');
  });
});
