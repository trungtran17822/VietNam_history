import { beforeEach, describe, expect, it } from 'vitest';
import { generateQuickReviewSession } from '@packages/adaptive-engine/index';
import { getAllFsrsCards, getFsrsCard } from '@packages/offline-store/index';
import { loadCompiledKnowledgeGraph, loadCompiledLesson } from '../data/contentLoader';
import { ratingForLessonAnswer, recordLessonAnswer } from './lesson-mastery';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
  removeItem(k: string) { this.map.delete(k); }
  clear() { this.map.clear(); }
}

const PILOT = 'ngoc-hoi-ha-hoi-1789';
const DAY = 86_400_000;

describe('lesson answers feed the review schedule', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: new MemoryStorage() });
  });

  it('rates right as Good and wrong as Again, never Easy', () => {
    expect([ratingForLessonAnswer(true), ratingForLessonAnswer(false)]).toEqual([3, 1]);
  });

  it('a wrong answer is a lapse due within hours; a right one is due in days', async () => {
    const now = new Date('2026-12-24T08:00:00Z');
    const wrong = await recordLessonAnswer(PILOT, 'q-1', false, now);
    const right = await recordLessonAnswer(PILOT, 'q-2', true, now);
    expect(wrong).toMatchObject({ nodeId: `${PILOT}:q-1`, reps: 1, lapses: 1 });
    expect(right).toMatchObject({ nodeId: `${PILOT}:q-2`, reps: 1, lapses: 0 });
    expect(Date.parse(wrong!.dueAt) - now.getTime()).toBeLessThan(DAY);
    expect(Date.parse(right!.dueAt) - now.getTime()).toBeGreaterThan(2 * DAY);
    expect(await getFsrsCard(`${PILOT}:q-1`)).toMatchObject({ lapses: 1 });
  });

  it('answering again builds on the stored card', async () => {
    const now = new Date('2026-12-24T08:00:00Z');
    await recordLessonAnswer(PILOT, 'q-2', true, now);
    const again = await recordLessonAnswer(PILOT, 'q-2', true, new Date(now.getTime() + 3 * DAY));
    expect(again).toMatchObject({ reps: 2, lapses: 0 });
  });

  it('only schedules questions the review page can show', async () => {
    expect(await recordLessonAnswer(PILOT, 'q-3', true)).toBeNull(); // open discussion
    expect(await recordLessonAnswer(PILOT, 'q-added-by-teacher', false)).toBeNull();
    expect(await recordLessonAnswer('bai-giao-vien-tu-tao', 'q-1', false)).toBeNull();
    expect(await getAllFsrsCards()).toEqual([]);
  });

  it('the question missed in class comes first in the quick review', async () => {
    const now = new Date('2026-12-24T08:00:00Z');
    await recordLessonAnswer(PILOT, 'q-2', false, now);
    const cards = Object.fromEntries((await getAllFsrsCards()).map((c) => [c.nodeId, c]));
    const lessons = await Promise.all([PILOT, 'bai-1-lien-xo', 'dien-bien-phu-1954'].map((id) => loadCompiledLesson(id)));
    const session = generateQuickReviewSession({ fsrsCards: cards }, await loadCompiledKnowledgeGraph(), 5, lessons, new Date(now.getTime() + DAY));
    expect(session[0].nodeId).toBe(`${PILOT}:q-2`);
  });
});
