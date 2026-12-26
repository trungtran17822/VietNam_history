import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WeakSpot } from './class-weakness';
import { getWarmUpUses, saveWarmUpUses } from './storage';
import { WARM_UP_MIN_ERROR, WARM_UP_REST_DAYS, warmUpQuestions, withUse } from './warm-up';

const spot = (lessonId: string, questionId: string, errorRate: number): WeakSpot => ({
  nodeId: `${lessonId}:${questionId}`, lessonId, questionId, attempts: 10, wrong: errorRate / 10, errorRate, avgLatencyMs: 5000
});
const question = (id: string) => ({
  id, type: 'multiple_choice', text: `Hỏi ${id}?`,
  options: ['a', 'b', 'c', 'd'].map((o) => ({ id: `${id}-${o}`, text: `Ý ${o}`, isCorrect: o === 'b', explanation: `Vì ${o}` }))
});
const lessons = ['bai-1', 'bai-2', 'bai-3'].map((id) => ({ id, title: `Bài ${id}`, questions: ['q1', 'q2', 'q3', 'q4'].map(question) }));
const spots = [spot('bai-2', 'q1', 90), spot('bai-1', 'q1', 80), spot('bai-1', 'q2', 70), spot('bai-1', 'q3', 60), spot('bai-1', 'q4', 50)];
const ids = (list: { nodeId: string }[]) => list.map((q) => q.nodeId);
const DAY = '2027-01-15';

describe('warm-up questions', () => {
  it('takes the three most-missed questions, never one of the lesson about to be taught', () => {
    expect(ids(warmUpQuestions(spots, lessons, { lessonId: 'bai-2', day: DAY }))).toEqual(['bai-1:q1', 'bai-1:q2', 'bai-1:q3']);
    expect(ids(warmUpQuestions(spots, lessons, { lessonId: 'bai-3', day: DAY }))).toEqual(['bai-2:q1', 'bai-1:q1', 'bai-1:q2']);
  });

  it('gives every class of the same lesson the same questions in the same order, and the next lesson other ones', () => {
    const first = warmUpQuestions(spots, lessons, { lessonId: 'bai-2', day: DAY });
    const uses = first.reduce((all, q) => withUse(all, q.nodeId, { lessonId: 'bai-2', day: DAY }), {});
    expect(warmUpQuestions(spots, lessons, { lessonId: 'bai-2', day: '2027-01-18', uses })).toEqual(first);
    // Used ones are not lost: they fill the places left.
    expect(ids(warmUpQuestions(spots, lessons, { lessonId: 'bai-3', day: '2027-01-18', uses }))).toEqual(['bai-2:q1', 'bai-1:q4', 'bai-1:q1']);
  });

  it(`asks a question again after ${WARM_UP_REST_DAYS} days, and forgets the old use`, () => {
    const uses = { 'bai-1:q1': { lessonId: 'bai-2', day: '2027-01-01' } };
    expect(ids(warmUpQuestions(spots, lessons, { lessonId: 'bai-3', day: '2027-01-14', uses }))).not.toContain('bai-1:q1');
    expect(ids(warmUpQuestions(spots, lessons, { lessonId: 'bai-3', day: '2027-01-15', uses }))).toContain('bai-1:q1');
    expect(withUse(uses, 'bai-1:q2', { lessonId: 'bai-3', day: DAY })).toEqual({ 'bai-1:q2': { lessonId: 'bai-3', day: DAY } });
  });

  it('leaves out questions most of the class knew, and those that are gone or cannot be asked aloud', () => {
    const odd = [
      { id: 'bai-1', title: 'Bài 1', questions: [
        { id: 'open', type: 'open', text: 'Em nghĩ gì?' },
        { ...question('nokey'), options: question('nokey').options.map((o) => ({ ...o, isCorrect: false })) },
        question('easy'), question('ok')
      ] }
    ];
    const list = [spot('bai-1', 'open', 90), spot('bai-1', 'nokey', 90), spot('bai-1', 'deleted', 90), spot('gone', 'q1', 90), spot('bai-1', 'ok', 40), spot('bai-1', 'easy', WARM_UP_MIN_ERROR - 1)];
    expect(ids(warmUpQuestions(list, odd, { lessonId: 'bai-2', day: DAY }))).toEqual(['bai-1:ok']);
  });

  it('shuffles the options and explains the right one', () => {
    const [q] = warmUpQuestions(spots, lessons, { lessonId: 'bai-2', day: DAY });
    expect(q.options.map((o) => o.id).sort()).toEqual(['q1-a', 'q1-b', 'q1-c', 'q1-d']);
    expect(q.options.filter((o) => o.isCorrect).map((o) => o.id)).toEqual(['q1-b']);
    expect(q).toMatchObject({ lessonTitle: 'Bài bai-1', explanation: 'Vì b', attempts: 10, wrong: 8 });
  });
});

describe('questions already asked', () => {
  beforeEach(() => {
    const map = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) });
  });
  afterEach(() => vi.unstubAllGlobals());
  it('are kept on the device; broken data counts as none', () => {
    expect(getWarmUpUses()).toEqual({});
    const uses = { 'bai-1:q1': { lessonId: 'bai-2', day: DAY } };
    saveWarmUpUses(uses);
    expect(getWarmUpUses()).toEqual(uses);
    localStorage.setItem('history_warm_up_uses', '[1]');
    expect(getWarmUpUses()).toEqual({});
  });
});
