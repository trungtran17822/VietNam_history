import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBundledLessonIds, loadRuntimeLesson } from '../data/contentLoader';
import { contentHash, deliveryFor, forClass, readSentLesson } from './class-lesson';
import { getJoined, joinByCode, openSession, sendLesson, teacherRoleLocked, unlockTeacherRole, hasTeacherCode, forgetTeacherCode } from './class-session';
import { getClassLesson, getLesson, getVisibleForStudent, isVisibleForStudent, saveClassLesson, saveLesson, studentLesson, type AppLesson } from './storage';

const ID = 'bai-1-lien-xo';
let original: AppLesson;
beforeAll(async () => {
  original = await loadRuntimeLesson<AppLesson>(ID);
});
const edited = (change: (l: AppLesson) => void = (l) => void (l.sections[0].caption = 'Thầy cô đã sửa đoạn này')): AppLesson => {
  const copy = structuredClone(original);
  change(copy);
  return copy;
};

class MemoryStorage {
  private map = new Map<string, string>();
  constructor(private quota = Infinity) {}
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) {
    if (String(v).length > this.quota) throw new DOMException('full', 'QuotaExceededError');
    this.map.set(k, String(v));
  }
  removeItem(k: string) { this.map.delete(k); }
}
beforeEach(() => vi.stubGlobal('localStorage', new MemoryStorage()));
afterEach(() => vi.unstubAllGlobals());

describe('which lessons are sent to the class', () => {
  it('no bundled lesson is sent while it is unchanged, whatever the teacher planned or noted', async () => {
    for (const id of getBundledLessonIds()) {
      const lesson = await loadRuntimeLesson<AppLesson>(id);
      Object.assign(lesson, { status: 'Đã lên lịch', date: '2027-01-15', class: '9A1', teacher: 'Cô Lan', privateNotes: 'Nhắc em An', period: 'Tiết 3' });
      expect((await deliveryFor(lesson)).kind, id).toBe('bundled');
    }
  });

  it('every bundled lesson can be sent after a small edit, and arrives unchanged apart from the private fields', async () => {
    for (const id of getBundledLessonIds()) {
      const lesson = await loadRuntimeLesson<AppLesson>(id);
      lesson.sections[0].caption = 'Thầy cô đã sửa đoạn này';
      const plan = await deliveryFor(lesson);
      expect(plan, id).toMatchObject({ kind: 'send' });
      if (plan.kind !== 'send') continue;
      const received = readSentLesson(JSON.parse(JSON.stringify(plan.lesson)), id);
      const { teacher: _t, class: _c, privateNotes: _n, status: _s, date: _d, ...content } = lesson;
      expect(received, id).toMatchObject(content);
    }
  });

  it('an edit changes the hash; undoing it, or another key order, does not', () => {
    expect(contentHash(edited())).not.toBe(contentHash(original));
    expect(contentHash(edited((l) => void (l.questions[0].text += '?')))).not.toBe(contentHash(original));
    expect(contentHash(Object.fromEntries(Object.entries(original).reverse()) as AppLesson)).toBe(contentHash(original));
  });

  it('never sends the teacher, the class, the notes or the drafting data', async () => {
    const plan = await deliveryFor(edited((l) => {
      Object.assign(l, { teacher: 'Cô Lan', class: '9A1', privateNotes: 'Nhắc em An', aiEditPrompt: 'viết lại' });
      l.sections[0].caption = 'Bản mới';
    }));
    expect(plan.kind).toBe('send');
    const sent = JSON.stringify(plan);
    for (const secret of ['Cô Lan', '9A1', 'Nhắc em An', 'viết lại']) expect(sent).not.toContain(secret);
  });

  it('the publishing gate holds: a wrong sovereignty name or an unchecked draft is not sent', async () => {
    const wrongName = await deliveryFor(edited((l) => void (l.sections[0].narration += ' Quần đảo Hoang Sa.')));
    expect(wrongName.kind === 'blocked' && wrongName.reasons).toEqual([expect.stringContaining('Hoàng Sa')]); // said once
    const inNotes = await deliveryFor(edited((l) => {
      l.sections[0].caption = 'Bản mới';
      l.privateNotes = 'Hoang Sa';
    }));
    expect(inNotes.kind, 'private notes are not sent').toBe('send');
    const draft = await deliveryFor(edited((l) => {
      l.sections[0].caption = 'Bản mới';
      l.sourceReview = { sourceRecognition: '', recognizedReference: '', claimStatus: 'pending', claim: '', sourceUrl: '', createdAt: '' };
    }));
    expect(draft.kind === 'blocked' && draft.reasons.join()).toContain('chờ đối chiếu');
    expect((await deliveryFor(edited((l) => void (l.title = '')))).kind).toBe('blocked');
  });
});

describe('what a student accepts from a code', () => {
  it('refuses another lesson, a broken one and a wrong sovereignty name', () => {
    expect(readSentLesson(null, ID)).toBeNull();
    expect(readSentLesson(original, 'bai-2-chau-au-my')).toBeNull();
    expect(readSentLesson({ ...original, sections: 'x' }, ID)).toBeNull();
    expect(readSentLesson(edited((l) => void (l.sections[0].narration += ' Hoang Sa')), ID)).toBeNull();
  });

  it('drops addresses outside the app, keeps the HTTPS link of a source, and opens the lesson today', () => {
    const lesson = readSentLesson(edited((l) => {
      Object.assign(l, { coverImage: 'https://tracker.example/a.png', videoUrl: '//tracker.example/v.mp4', status: 'Nháp', date: '2030-01-01' });
      l.sections[0].source = { book: 'SGK', url: 'https://hoc10.vn/sach' };
      l.sections[1].source = { book: 'SGK', url: 'javascript:alert(1)' };
      l.sections[1].caption = 'data: số liệu trong đoạn này là minh hoạ';
    }), ID)!;
    expect(lesson).toMatchObject({ coverImage: '', videoUrl: '', status: 'Đã dạy' });
    expect(lesson.sections[0].source?.url).toBe('https://hoc10.vn/sach');
    expect(lesson.sections[1].source?.url).toBe('');
    expect(lesson.sections[1].caption).toContain('số liệu');
    expect(isVisibleForStudent(lesson)).toBe(true);
  });
});

/** A tiny class server: one session, and the lesson sent to it. */
function serve(state: { lessonSentAt: number | null; lesson?: unknown; locked?: boolean; lessonId?: string }) {
  const calls: { method: string; path: string; headers: Record<string, string> }[] = [];
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname;
    const method = init.method ?? 'GET';
    calls.push({ method, path, headers: init.headers as Record<string, string> });
    if (path === '/api/teacher/lock') return json({ locked: Boolean(state.locked) });
    if (path === '/api/teacher/unlock') return JSON.parse(String(init.body)).code === 'K7M2QXAB' ? json({ ok: true }) : json({ error: 'teacher_code', message: 'Mã giáo viên không đúng hoặc đã đổi.' }, 403);
    if (path === '/api/sessions') {
      if (state.locked && (init.headers as Record<string, string>)['X-Teacher-Code'] !== 'K7M2QXAB') return json({ error: 'teacher_code', message: '' }, 403);
      return json({ code: 'K7M2QX', teacherKey: 'f'.repeat(32), expiresAt: Date.now() + 3_600_000 }, 201);
    }
    if (path.endsWith('/lesson') && method === 'PUT') {
      Object.assign(state, { lesson: JSON.parse(String(init.body)), lessonSentAt: (state.lessonSentAt ?? 1000) + 1 });
      return json({ ok: true });
    }
    if (path.endsWith('/lesson')) return json(state.lesson);
    return json({ code: 'K7M2QX', lessonId: state.lessonId ?? ID, expiresAt: Date.now() + 3_600_000, open: true, lessonSentAt: state.lessonSentAt });
  });
  return calls;
}

describe('from the teacher to the student', () => {
  it('the student gets the edited lesson; the library on a shared machine keeps the teacher copy', async () => {
    const mine = edited((l) => Object.assign(l, { title: 'Bản của cô', privateNotes: 'Nhắc em An' }));
    saveLesson(mine);
    const state: Parameters<typeof serve>[0] = { lessonSentAt: null };
    const calls = serve(state);
    await openSession(ID);
    const plan = await deliveryFor(mine);
    if (plan.kind !== 'send') throw new Error('expected a lesson to send');
    expect((await sendLesson(ID, plan.lesson, plan.hash)).lessonHash).toBe(plan.hash);

    await joinByCode('K7M2QX');
    expect(getJoined(ID)?.code).toBe('K7M2QX');
    expect(studentLesson(ID)).toMatchObject({ title: 'Bản của cô', privateNotes: '' });
    expect(getLesson(ID)?.privateNotes).toBe('Nhắc em An');
    expect(getVisibleForStudent().filter((l) => l.id === ID).map((l) => l.title)).toEqual(['Bản của cô']);

    // The same version is not downloaded twice; a newer one is.
    const downloads = () => calls.filter((c) => c.method === 'GET' && c.path.endsWith('/lesson')).length;
    await joinByCode('K7M2QX');
    expect(downloads()).toBe(1);
    await sendLesson(ID, { ...plan.lesson, title: 'Bản 2' }, 'x');
    await joinByCode('K7M2QX');
    expect(downloads()).toBe(2);
    expect(studentLesson(ID)?.title).toBe('Bản 2');
  });

  it('a class that uses the built-in lesson clears an older sent version', async () => {
    saveClassLesson({ code: 'AAAAAA', sentAt: 1, lesson: forClass(edited((l) => void (l.title = 'Bản cũ'))) });
    serve({ lessonSentAt: null });
    await joinByCode('K7M2QX');
    expect(getClassLesson(ID)).toBeNull();
  });

  it('a broken lesson is refused and the student does not join', async () => {
    serve({ lessonSentAt: 5, lesson: { id: ID, title: 'hỏng' } });
    await expect(joinByCode('K7M2QX')).rejects.toMatchObject({ code: 'bad_lesson' });
    expect(getJoined()).toBeNull();
  });

  it('opens even when the storage is full (until the page closes)', () => {
    vi.stubGlobal('localStorage', new MemoryStorage(1000));
    saveClassLesson({ code: 'K7M2QX', sentAt: 1, lesson: forClass(edited()) });
    expect(studentLesson(ID)?.sections[0].caption).toBe('Thầy cô đã sửa đoạn này');
  });
});

describe('teacher code', () => {
  it('unlocks with the right code, sends it when opening a session, and is dropped once it stops working', async () => {
    const state = { lessonSentAt: null, locked: true };
    const calls = serve(state);
    expect(await teacherRoleLocked()).toBe(true);
    await expect(unlockTeacherRole('SAI-MA-ROI')).rejects.toThrow('Mã giáo viên không đúng');
    expect(hasTeacherCode()).toBe(false);
    await unlockTeacherRole('K7M2QXAB');
    await openSession(ID);
    expect(calls.at(-1)?.headers['X-Teacher-Code']).toBe('K7M2QXAB');
    localStorage.setItem('sv_teacher_code', JSON.stringify('CODECUROI'));
    await expect(openSession(ID)).rejects.toMatchObject({ code: 'code_changed' });
    expect(hasTeacherCode()).toBe(false);
    forgetTeacherCode();
  });
});
