import { describe, expect, it } from 'vitest';
import type { WeaknessReport } from './class-session';
import { describeSpot, fromRelaySummary, mergeWeakness, MIN_ANSWERS } from './class-weakness';

const report = (code: string, devices: number, nodes: [string, number, number, number][]): WeaknessReport => ({
  code,
  lessonId: 'bai-1-lien-xo',
  devices,
  attempts: nodes.reduce((s, n) => s + n[1], 0),
  nodes: nodes.map(([q, attempts, wrong, avgLatencyMs]) => ({ nodeId: `bai-1-lien-xo:${q}`, attempts, wrong, avgLatencyMs, errorRate: Math.round((wrong / attempts) * 1000) / 10 }))
});

describe('class weakness card', () => {
  it('merges sessions question by question, weighting the answer time by answers', () => {
    const merged = mergeWeakness([
      report('AAAAAA', 20, [['q1', 20, 10, 6000], ['q2', 20, 2, 3000]]),
      report('BBBBBB', 10, [['q1', 10, 8, 12000], ['q3', 10, 9, 9000]]),
      report('CCCCCC', 0, [])
    ]);
    expect(merged).toMatchObject({ source: 'class', sessions: 2, devices: 30, attempts: 60 });
    expect(merged.spots.map((s) => [s.questionId, s.attempts, s.wrong, s.errorRate, s.avgLatencyMs])).toEqual([
      ['q3', 10, 9, 90, 9000],
      ['q1', 30, 18, 60, 8000],
      ['q2', 20, 2, 10, 3000]
    ]);
    expect(merged.spots[0].lessonId).toBe('bai-1-lien-xo');
  });

  it(`needs ${MIN_ANSWERS} answers and at least one wrong answer before a question is listed`, () => {
    const merged = mergeWeakness([report('AAAAAA', 3, [['few', MIN_ANSWERS - 1, 2, 1000], ['clean', 9, 0, 1000], ['ok', MIN_ANSWERS, 1, 1000]])]);
    expect(merged.spots.map((s) => s.questionId)).toEqual(['ok']);
  });

  it('keeps the top three, ties broken by more wrong answers then the slower question', () => {
    const merged = mergeWeakness([report('AAAAAA', 9, [['a', 4, 2, 1000], ['b', 8, 4, 1000], ['c', 8, 4, 5000], ['d', 6, 3, 2000], ['e', 9, 1, 1000]])]);
    expect(merged.spots.map((s) => s.questionId)).toEqual(['c', 'b', 'd']);
  });

  it('reads the LAN relay summary in the same shape', () => {
    const view = fromRelaySummary({
      classCode: '9A1-2026',
      zeroPii: true,
      totalAttempts: 12,
      uniqueAnonymousStudents: 4,
      topWeaknesses: [{ nodeId: 'bai-2-chau-au-my:b2-q3', totalAttempts: 4, wrongCount: 3, errorRate: 75, avgLatencyMs: 7000, uniqueStudents: 4 }]
    });
    expect(view).toMatchObject({ source: 'relay', sessions: 1, devices: 4, attempts: 12 });
    expect(view.spots[0]).toMatchObject({ lessonId: 'bai-2-chau-au-my', questionId: 'b2-q3', errorRate: 75 });
  });

  it("names a question from the teacher's lesson, and falls back to the ids when the lesson is gone", () => {
    const lessons = [{ id: 'bai-1-lien-xo', title: 'Bài 1. Nước Nga và Liên Xô', questions: [{ id: 'q0', text: 'Mở đầu?' }, { id: 'b1-q1', text: 'Chính sách kinh tế mới ra đời năm nào?' }] }];
    expect(describeSpot({ lessonId: 'bai-1-lien-xo', questionId: 'b1-q1' }, lessons)).toEqual({
      lessonTitle: 'Bài 1. Nước Nga và Liên Xô',
      question: 'Câu 2. Chính sách kinh tế mới ra đời năm nào?',
      found: true
    });
    expect(describeSpot({ lessonId: 'bai-9-xoa', questionId: 'q4' }, lessons)).toEqual({ lessonTitle: 'bai-9-xoa', question: 'Câu hỏi q4', found: false });
  });
});
