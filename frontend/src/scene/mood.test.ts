import { describe, expect, it } from 'vitest';
import { approachMood, blendMood, brightness, MOODS, moodAt, moodOfLabel } from './mood';

describe('moodOfLabel', () => {
  it('reads night, dawn and day from a Vietnamese time label', () => {
    expect(moodOfLabel('Nửa đêm Mùng 3 Tết')).toBe('night');
    expect(moodOfLabel('Đêm Mùng 4 rạng Mùng 5 Tết')).toBe('night');
    expect(moodOfLabel('Khuya hôm đó')).toBe('night');
    expect(moodOfLabel('Mờ sáng Mùng 5 Tết')).toBe('dawn');
    expect(moodOfLabel('Rạng sáng 7 – 5 – 1954')).toBe('dawn');
    expect(moodOfLabel('Sáng sớm')).toBe('dawn');
    expect(moodOfLabel('Chính trưa Mùng 5 Tết')).toBe('day');
    expect(moodOfLabel('13 – 3 đến 26 – 4 – 1954')).toBe('day');
    expect(moodOfLabel('')).toBe('day');
    expect(moodOfLabel(undefined)).toBe('day');
  });

  it('does not mistake words that merely contain the letters', () => {
    expect(moodOfLabel('Ban ngày, sáng tỏ')).toBe('day');
    expect(moodOfLabel('Đêm')).toBe('night');
    expect(moodOfLabel('Tháng 5 – tháng 9 – 1953')).toBe('day');
  });

  it('is NFC-safe', () => {
    expect(moodOfLabel('Mờ sáng'.normalize('NFD'))).toBe('dawn');
  });
});

describe('moodAt', () => {
  const sections = [
    { timeLabel: 'Nửa đêm Mùng 3 Tết', timelineRange: 0.05 },
    { timeLabel: 'Đêm Mùng 4 rạng Mùng 5 Tết', timelineRange: 0.35 },
    { timeLabel: 'Mờ sáng Mùng 5 Tết', timelineRange: 0.7 },
    { timeLabel: 'Chính trưa Mùng 5 Tết', timelineRange: 1 }
  ];
  it('follows the section on screen', () => {
    expect(moodAt(sections, 0)).toBe('night');
    expect(moodAt(sections, 0.4)).toBe('night');
    expect(moodAt(sections, 0.75)).toBe('dawn');
    expect(moodAt(sections, 1)).toBe('day');
    expect(moodAt([], 0.5)).toBe('day');
    expect(moodAt(undefined, 0.5)).toBe('day');
  });
});

describe('mood parameters', () => {
  it('blends between moods and reaches the target', () => {
    const half = blendMood(MOODS.day, MOODS.night, 0.5);
    expect(half.key).toBeCloseTo((MOODS.day.key + MOODS.night.key) / 2);
    const full = blendMood(MOODS.day, MOODS.night, 1);
    for (const k of Object.keys(MOODS.night) as (keyof typeof MOODS.night)[]) expect(full[k]).toBeCloseTo(MOODS.night[k]);
    let m = MOODS.day;
    for (let i = 0; i < 400; i++) {
      const step = approachMood(m, MOODS.dawn, 1 / 30);
      m = step.mood;
      if (step.done) break;
    }
    expect(m).toEqual(MOODS.dawn);
  });

  it('never goes dark: night stays readable on a projector', () => {
    expect(brightness(MOODS.day)).toBeCloseTo(1);
    expect(brightness(MOODS.night)).toBeGreaterThanOrEqual(0.6);
    expect(brightness(MOODS.dawn)).toBeGreaterThanOrEqual(0.7);
    for (let t = 0; t <= 1; t += 0.1) expect(brightness(blendMood(MOODS.night, MOODS.dawn, t))).toBeGreaterThanOrEqual(0.5);
  });
});
