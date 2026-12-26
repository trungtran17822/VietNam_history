// What the quick review asks and how it schedules answers (packages/adaptive-engine, docs/design/ADAPTIVE_LEARNING.md).
import { beforeEach, describe, expect, it } from 'vitest';
import type { CompiledAtlas, CompiledLesson, KnowledgeGraph } from '@schemas/index';
import {
  FIRM_STABILITY_DAYS,
  buildMasteryHeatmap,
  computeRetrievability,
  generateQuickReviewSession,
  generateStudentPracticeExam,
  nextReviewAt,
  reviewCard,
  type FsrsReviewState
} from '@packages/adaptive-engine/index';
import { getAllFsrsCards } from '@packages/offline-store/index';
import { getBundledLessonIds, loadCompiledAtlas, loadCompiledKnowledgeGraph, loadCompiledLesson } from '../data/contentLoader';
import { recordExamAnswers, saveReview, studiedLessonIds } from './lesson-mastery';
import { initStorage, rememberLastLesson, saveLessonProgress, saveQuizAnswer } from './storage';

const DAY = 86_400_000;
const t0 = new Date('2027-01-04T08:00:00Z');
const later = (days: number) => new Date(t0.getTime() + days * DAY);

let lessons: CompiledLesson[];
let graph: KnowledgeGraph;
let atlas: CompiledAtlas;

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
  removeItem(k: string) { this.map.delete(k); }
  clear() { this.map.clear(); }
}

beforeEach(async () => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: new MemoryStorage() });
  lessons ??= await Promise.all(getBundledLessonIds().map((id) => loadCompiledLesson(id)));
  graph ??= await loadCompiledKnowledgeGraph();
  atlas ??= await loadCompiledAtlas();
});

const nodes = (lessonId: string) =>
  lessons.find((l) => l.id === lessonId)!.checkpoints.filter((c) => c.type === 'multiple_choice').map((c) => `${lessonId}:${c.id}`);
const card = (nodeId: string, over: Partial<FsrsReviewState>): FsrsReviewState => ({ ...reviewCard({ nodeId }, 3, t0), ...over });

describe('scheduler (FSRS-5)', () => {
  it('starts from the published weights and reads 90% recall after `stability` days', () => {
    expect([1, 2, 3, 4].map((g) => reviewCard({ nodeId: 'x' }, g as 1 | 2 | 3 | 4, t0).stability)).toEqual([0.4, 1.18, 3.17, 15.69]);
    expect(computeRetrievability({ stability: 10, reps: 1, lastReviewedAt: t0.toISOString() }, later(10))).toBeCloseTo(0.9, 3);
  });

  it('cramming the same question does not count as long-term memory; spaced recall does', () => {
    let crammed = reviewCard({ nodeId: 'x' }, 3, t0);
    for (let i = 1; i < 10; i++) crammed = reviewCard(crammed, 3, new Date(t0.getTime() + i * 60_000));
    expect(crammed.stability).toBeLessThan(FIRM_STABILITY_DAYS);

    const spaced = reviewCard(reviewCard({ nodeId: 'x' }, 3, t0), 3, later(3));
    expect(spaced.stability).toBeGreaterThan(FIRM_STABILITY_DAYS);
  });

  it('a wrong answer never lengthens the interval, a guess comes back before a sure answer', () => {
    const known = card('x', { stability: 40 });
    expect(reviewCard(known, 1, later(40)).stability).toBeLessThan(10);
    const missedTwice = reviewCard(reviewCard({ nodeId: 'x' }, 1, t0), 1, new Date(t0.getTime() + 60_000));
    expect(Date.parse(missedTwice.dueAt) - t0.getTime()).toBeGreaterThan(DAY / 3); // the next study day, not in an hour
    expect(reviewCard({ nodeId: 'x' }, 2, t0).dueAt < reviewCard({ nodeId: 'x' }, 3, t0).dueAt).toBe(true);
  });
});

describe('what the quick review asks', () => {
  const session = (cards: Record<string, FsrsReviewState>, now: Date, studied: string[], subject: 'all' | 'history' = 'history') =>
    generateQuickReviewSession({ fsrsCards: cards }, graph, 5, lessons, now, { subject, atlas, studiedLessonIds: studied });

  it('asks new questions only from studied lessons, the current one first', () => {
    const s = session({}, t0, ['bai-3-chau-a', 'bai-1-lien-xo']);
    expect(s).toHaveLength(5);
    expect(s[0].lessonId).toBe('bai-3-chau-a');
    expect(new Set(s.map((q) => q.lessonId))).toEqual(new Set(['bai-3-chau-a', 'bai-1-lien-xo']));
    expect(session({}, t0, [])).toEqual([]);
  });

  it('due questions come before new ones, the most forgotten first', () => {
    const [a, b] = nodes('dien-bien-phu-1954');
    const cards = { [a]: card(a, { stability: 3, dueAt: later(3).toISOString() }), [b]: card(b, { stability: 1, dueAt: later(1).toISOString() }) };
    const s = session(cards, later(5), ['bai-1-lien-xo']);
    expect(s.slice(0, 2).map((q) => [q.nodeId, q.reason])).toEqual([[b, 'due'], [a, 'due']]);
    expect(s.slice(2).every((q) => q.reason === 'new' && q.lessonId === 'bai-1-lien-xo')).toBe(true);
  });

  it('old slips on mastered questions do not crowd out what is due', () => {
    const mastered = nodes('bai-1-lien-xo').map((n) => card(n, { lapses: 3, reps: 9, stability: 90, dueAt: later(90).toISOString() }));
    const overdue = nodes('dien-bien-phu-1954').map((n) => card(n, { dueAt: later(3).toISOString() }));
    const s = session(Object.fromEntries([...mastered, ...overdue].map((c) => [c.nodeId, c])), later(20), []);
    expect(s.filter((q) => q.reason === 'due').every((q) => q.lessonId === 'dien-bien-phu-1954')).toBe(true);
    expect(s[0].reason).toBe('due');
  });

  it('does not repeat questions answered minutes ago: the day can be finished', () => {
    const cards: Record<string, FsrsReviewState> = {};
    for (const n of nodes('bai-1-lien-xo')) cards[n] = reviewCard({ nodeId: n }, n.endsWith('q1') ? 1 : 3, t0);
    const soon = new Date(t0.getTime() + 60_000);
    expect(session(cards, soon, ['bai-1-lien-xo'])).toEqual([]);
    expect(nextReviewAt(cards, soon)!.getTime()).toBeLessThan(later(1).getTime());
    expect(session(cards, later(1), ['bai-1-lien-xo'])[0]).toMatchObject({ reason: 'due', lapses: 1 });
  });

  it('mixes in one Atlas question when both subjects are on', () => {
    expect(session({}, t0, ['bai-1-lien-xo'], 'all').filter((q) => q.subject === 'geography')).toHaveLength(1);
    // Nothing left in the studied lessons: the day is done, it is not padded with Atlas questions.
    const all = Object.fromEntries(nodes('bai-1-lien-xo').map((n) => [n, reviewCard({ nodeId: n }, 3, t0)]));
    expect(session(all, new Date(t0.getTime() + 60_000), ['bai-1-lien-xo'], 'all')).toEqual([]);
  });

  it('moves the options between reviews and keeps the right answer spread over the positions', () => {
    const n = nodes('bai-1-lien-xo')[0];
    const order = (reps: number) => session({ [n]: card(n, { reps, dueAt: t0.toISOString() }) }, t0, [])[0].options.map((o) => o.id).join();
    expect(new Set([1, 2, 3, 4, 5].map(order)).size).toBeGreaterThan(1);
    expect(order(1)).toBe(order(1));

    const all = generateQuickReviewSession({ fsrsCards: {} }, graph, 1000, lessons, t0, { subject: 'history' });
    const first = all.filter((q) => q.options[0].isCorrect).length / all.length;
    expect(first).toBeGreaterThan(0.15);
    expect(first).toBeLessThan(0.35);
  });
});

describe('what counts as evidence', () => {
  it('one right answer to every question is not mastery yet', () => {
    const once = Object.fromEntries(nodes('bai-1-lien-xo').map((n) => [n, reviewCard({ nodeId: n }, 3, t0)]));
    const cell = (cards: Record<string, FsrsReviewState>, now: Date) => buildMasteryHeatmap(lessons, cards, now).find((c) => c.lessonId === 'bai-1-lien-xo')!;
    expect(cell(once, t0).statusLabel).toBe('Đang học');
    const twice = Object.fromEntries(Object.entries(once).map(([n, c]) => [n, reviewCard(c, 3, later(3))]));
    expect(cell(twice, later(3)).statusLabel).toBe('Vững');
  });

  it('studied = watched, answered or reviewed, the last opened lesson first', async () => {
    await initStorage();
    const [fallback] = studiedLessonIds({});
    expect(fallback).toBeTruthy(); // nothing studied yet: the lesson the dashboard offers
    saveLessonProgress('bai-2-chau-au-my', { progress: 0.4, chapter: 1 });
    saveLessonProgress('bai-9-chien-tranh-lanh', { progress: 0, chapter: 0 }); // opened, not watched
    saveQuizAnswer('bai-3-chau-a', 'b3-q1', 'b3-q1-a');
    rememberLastLesson('bai-3-chau-a');
    const ids = studiedLessonIds({ 'bai-1-lien-xo:b1-q1': {}, 'flash:kg:x': {}, 'geo:sovereignty:hoang-sa': {} });
    expect(ids[0]).toBe('bai-3-chau-a');
    expect([...ids].sort()).toEqual(['bai-1-lien-xo', 'bai-2-chau-au-my', 'bai-3-chau-a']);
  });

  it('a finished exam updates the answered questions, not the skipped ones', async () => {
    const exam = generateStudentPracticeExam({ lessons, atlas, milestone: 'quiz_15m', now: t0, seed: 7, subjectFilter: 'history' });
    const mc = exam.questions.filter((q) => q.kind === 'multiple_choice');
    const [right, wrong] = mc;
    const wrongOption = wrong.options!.find((o) => o.id !== wrong.correctOptionId)!.id;
    await recordExamAnswers(exam.questions, { [right.id]: right.correctOptionId!, [wrong.id]: wrongOption }, t0);
    const stored = Object.fromEntries((await getAllFsrsCards()).map((c) => [c.nodeId, c]));
    expect(Object.keys(stored).sort()).toEqual([right.fsrsNodeId, wrong.fsrsNodeId].sort());
    expect([stored[right.fsrsNodeId].lapses, stored[wrong.fsrsNodeId].lapses]).toEqual([0, 1]);
  });

  it('"Em đoán" replaces the rating of the same answer instead of adding a review', async () => {
    const before = null;
    await saveReview('bai-1-lien-xo:b1-q1', 3, t0, before);
    expect(await saveReview('bai-1-lien-xo:b1-q1', 2, t0, before)).toMatchObject({ reps: 1, lapses: 0, stability: 1.18 });
  });
});
