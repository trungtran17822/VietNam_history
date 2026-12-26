import { afterEach, describe, expect, it, vi } from 'vitest';
import { FEEDBACK_KINDS, lessonIdOf, noteError, sendFeedback, technicalDetail } from './feedback';
// The server's list: a kind it does not know would be refused.
// @ts-expect-error the Worker is plain JavaScript without type declarations
import { FEEDBACK_KINDS as SERVER_KINDS, MAX_FEEDBACK_DETAIL } from '../../../backend/src/handlers.js';

afterEach(() => {
  vi.unstubAllGlobals();
  noteError('');
});

describe('feedback', () => {
  it('offers only kinds the server accepts', () => {
    for (const k of FEEDBACK_KINDS) expect(SERVER_KINDS).toContain(k.id);
  });

  it('names the lesson from the screen, without search terms', () => {
    expect(lessonIdOf('#/lesson/bai-1-lien-xo/interactive?step=3')).toBe('bai-1-lien-xo');
    expect(lessonIdOf('#/atlas?q=hue')).toBeNull();
    expect(technicalDetail('#/atlas?q=nguyen van an')).toBe('/atlas');
  });

  it('the technical line carries the last error, without addresses or long numbers, and fits the server limit', () => {
    noteError(new TypeError('x is undefined for an@truong.edu.vn 0912345678'));
    expect(technicalDetail('#/teacher')).toBe('/teacher · TypeError: x is undefined for … …');
    noteError('a'.repeat(2000));
    expect(technicalDetail('#/teacher').length).toBe(MAX_FEEDBACK_DETAIL);
  });

  it('sends a sentence only for a teacher', async () => {
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response('{"ok":true}', { status: 201 });
    });
    await sendFeedback('student', 'confusing', '#/lesson/bai-1-lien-xo', 'em là An');
    await sendFeedback('teacher', 'wrong_fact', '#/lesson/bai-1-lien-xo', ' Đoạn 2 sai năm ');
    expect(bodies[0]).toEqual({ role: 'student', kind: 'confusing', lessonId: 'bai-1-lien-xo', detail: '/lesson/bai-1-lien-xo' });
    expect(bodies[1]).toMatchObject({ role: 'teacher', message: 'Đoạn 2 sai năm' });
  });
});
