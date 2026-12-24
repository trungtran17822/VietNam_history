import { describe, expect, it } from 'vitest';
import { lessonIdOf, suggestLessons } from './not-found';

const LESSONS = [
  { id: 'bai-1-lien-xo', title: 'Bài 1. Nước Nga và Liên Xô từ năm 1918 đến năm 1945' },
  { id: 'chien-dich-ho-chi-minh-1975', title: 'Tổng tiến công và nổi dậy Xuân 1975 - Chiến dịch Hồ Chí Minh' },
  { id: 'dien-bien-phu-1954', title: 'Chiến dịch lịch sử Điện Biên Phủ (1954)' },
  { id: 'khang-chien-mong-nguyen-vuon-khong', title: 'Kháng chiến chống Mông – Nguyên (1285 – 1288)' },
  { id: 'ngoc-hoi-ha-hoi-1789', title: 'Trận Ngọc Hồi - Hạ Hồi (Mùa xuân 1789)' },
  { id: 'rach-gam-xoai-mut-1785', title: 'Trận Rạch Gầm - Xoài Mút (1785)' }
];
const ids = (path: string, limit?: number) => suggestLessons(path, LESSONS, limit).map((l) => l.id);

describe('suggestLessons', () => {
  it('finds a lesson from a mistyped or shortened id', () => {
    expect(ids('/lesson/ngoc-hoi-1789x')[0]).toBe('ngoc-hoi-ha-hoi-1789');
    expect(ids('/lesson/dien-bien/interactive')).toEqual(['dien-bien-phu-1954']);
    expect(ids('/lesson/rach-gamm')[0]).toBe('rach-gam-xoai-mut-1785');
  });

  it('matches the title without diacritics and decodes the path', () => {
    expect(ids(`/lesson/${encodeURIComponent('Điện Biên')}`)).toEqual(['dien-bien-phu-1954']);
    expect(ids('/mong-nguyen')).toEqual(['khang-chien-mong-nguyen-vuon-khong']);
  });

  it('suggests nothing for a path without meaningful words or with too few shared words', () => {
    expect(ids('/')).toEqual([]);
    expect(ids('/lesson/edit')).toEqual([]);
    expect(ids('/khong-co-trang-nay')).toEqual([]);
    expect(ids('/%E0%A4%A')).toEqual([]);
  });

  it('keeps the best first and respects the limit', () => {
    expect(ids('/chien-dich', 1)).toHaveLength(1);
    expect(ids('/chien-dich')).toEqual(['chien-dich-ho-chi-minh-1975', 'dien-bien-phu-1954']);
  });
});

describe('lessonIdOf', () => {
  it('reads the id of any lesson route', () => {
    expect(lessonIdOf('/lesson/abc')).toBe('abc');
    expect(lessonIdOf('/lesson/ngoc-hoi/interactive')).toBe('ngoc-hoi');
    expect(lessonIdOf('/lesson/%C4%90i')).toBe('Đi');
    expect(lessonIdOf('/atlas')).toBeNull();
  });
});
