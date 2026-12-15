import { Link, createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { requireUser } from '../lib/guards';
import { assessReferenceUrl, assessmentMessage, blankLesson, intakeLesson, type IntakeForm } from '../lib/intake';
import { exportLessonDocx, exportLessonPdf } from '../lib/docx-export';
import { deleteLesson, duplicateLesson, getAllLessons, saveLesson, type AppLesson } from '../lib/storage';
import { fold, today } from '../lib/text';
import {
  CURRICULUM_CHAPTERS,
  getLessonChapter,
  getLessonModeKind,
  type LessonModeKind
} from '../lib/illustration';
import { Thumbnail } from '../components/Thumbnail';
import { TeacherWeaknessCard } from '../components/TeacherWeaknessCard';
import { isFeatureEnabled } from '../config/featureFlags';
import { AtlasCard, Field, Icon, Modal, StatusChip } from '../components/ui';

export const Route = createFileRoute('/teacher')({ beforeLoad: requireUser('teacher'), component: TeacherDashboard });

const FILTERS = [['all', 'Tất cả'], ['Đã dạy', 'Đã phát hành'], ['Đã lên lịch', 'Đã lên lịch'], ['Nháp', 'Bản nháp']] as const;
type ModeFilter = 'all' | LessonModeKind;

function featuredOf(lessons: AppLesson[]) {
  const now = today();
  const byDate = [...lessons].sort((a, b) => a.date.localeCompare(b.date));
  return byDate.find((l) => l.date === now) ?? byDate.find((l) => l.status === 'Đã lên lịch' && l.date >= now) ?? byDate.find((l) => l.isPilot) ?? byDate[0] ?? null;
}

function TeacherDashboard() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const [lessons, setLessons] = useState(getAllLessons);
  const [filter, setFilter] = useState<string>('all');
  const [modeFilter, setModeFilter] = useState<ModeFilter>('all');
  const [chapterFilter, setChapterFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<AppLesson | null>(null);
  const refresh = () => setLessons(getAllLessons());

  const featured = featuredOf(lessons);

  const modeCounts = useMemo(() => {
    let diorama = 0;
    let pov = 0;
    for (const l of lessons) {
      if (getLessonModeKind(l) === 'diorama_3d') diorama++;
      else pov++;
    }
    return { all: lessons.length, diorama_3d: diorama, storytime_pov: pov };
  }, [lessons]);

  const activeChapters = useMemo(() => {
    const present = new Set(lessons.map((l) => getLessonChapter(l).id));
    return CURRICULUM_CHAPTERS.filter((c) => present.has(c.id));
  }, [lessons]);

  const shown = useMemo(() => {
    const q = fold(query.trim());
    return lessons.filter((l) => {
      if (filter !== 'all' && l.status !== filter) return false;
      if (modeFilter !== 'all' && getLessonModeKind(l) !== modeFilter) return false;
      if (chapterFilter !== 'all' && getLessonChapter(l).id !== chapterFilter) return false;
      if (q && !fold(`${l.title} ${l.class} ${l.era} ${l.subtitle ?? ''}`).includes(q)) return false;
      return true;
    });
  }, [lessons, filter, modeFilter, chapterFilter, query]);

  const createBlank = () => {
    const lesson = saveLesson(blankLesson(user.displayName));
    navigate({ to: '/lesson/$id/edit', params: { id: lesson.id } });
  };

  return (
    <main id="view-teacher-dashboard" className="app-view active mx-auto max-w-[90rem] px-4 pb-12 pt-8">
      <div className="classroom-heading">
        <div>
          <h1>Quản lý bài giảng</h1>
          <p className="mt-1 muted">Soạn, lên lịch và phát hành bài học cho học sinh. Học sinh chỉ thấy bài đã phát hành, đến đúng ngày.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isFeatureEnabled('enableTeacherCopilot') && (
            <Link to="/copilot" className="btn btn-secondary no-underline">
              <Icon name="screen" /> Teacher Co-Pilot (Deck &amp; Sinh đề)
            </Link>
          )}
          <button id="btn-create-lesson" type="button" className="btn btn-primary" onClick={createBlank}>
            <Icon name="plus" /> Tạo bài giảng mới
          </button>
          <CreateMenu onBlank={createBlank} onIntake={() => setIntakeOpen(true)} />
        </div>
      </div>

      {featured && (
        <section className="classroom-feature" aria-label="Bài giảng nổi bật">
          <div className="feature-copy">
            <p className="flex flex-wrap items-center gap-2 t-sm muted">
              <span className="font-semibold text-[#E6C77A]">{featured.date === today() ? 'Dạy hôm nay' : featured.status === 'Đã lên lịch' ? 'Tiết học sắp tới' : 'Bài giảng nổi bật'}</span>
              <span aria-hidden>·</span> {featured.date} <span aria-hidden>·</span> {featured.class} <StatusChip status={featured.status} />
            </p>
            <h2 className="t-2xl font-semibold">{featured.title}</h2>
            <p className="max-w-2xl muted">{featured.objectives || featured.subtitle}</p>
            <div className="mt-1 flex flex-wrap gap-2">
              <Link to="/lesson/$id" params={{ id: featured.id }} className="btn btn-primary">
                <Icon name="play" /> Vào bài giảng
              </Link>
              <Link to="/lesson/$id/interactive" params={{ id: featured.id }} className="btn btn-secondary">Tiến trình 6 bước trên lớp</Link>
            </div>
          </div>
          <div className="feature-art group">
            <Thumbnail lesson={featured} showOverlays={false} priority />
            <span>{getLessonModeKind(featured) === 'diorama_3d' ? 'Sa bàn 3D lịch sử' : 'Storytime POV'}</span>
          </div>
        </section>
      )}
      <AtlasCard />
      <TeacherWeaknessCard />

      <div className="mt-8 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="classroom-list-title !mt-0 !mb-0">Thư viện bài giảng</h2>
          <p className="mt-1 t-sm muted">
            Đang hiển thị <strong className="text-[#0A2920] tabular-nums">{shown.length}</strong> / {lessons.length} bài giảng
          </p>
        </div>
        <label className="relative block w-full sm:w-80">
          <span className="sr-only">Tìm bài giảng</span>
          <Icon name="search" className="icon pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 muted" />
          <input id="input-search-lessons" className="field !pl-9" type="search" placeholder="Tìm theo tên bài, lớp, niên đại…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>

      <div className="classroom-library-tools mt-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="library-filter-scroll" role="group" aria-label="Lọc theo trạng thái">
            {FILTERS.map(([value, label]) => (
              <button key={value} type="button" className="chip" data-filter={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>
                {label} <span className="muted tabular-nums">{value === 'all' ? lessons.length : lessons.filter((l) => l.status === value).length}</span>
              </button>
            ))}
          </div>
          <div className="library-filter-scroll" role="group" aria-label="Lọc theo loại hình">
            <button type="button" className="chip" aria-pressed={modeFilter === 'all'} onClick={() => setModeFilter('all')}>
              <Icon name="layers" className="h-4 w-4" /> Tất cả loại <span className="muted tabular-nums">{modeCounts.all}</span>
            </button>
            <button type="button" className="chip" aria-pressed={modeFilter === 'diorama_3d'} onClick={() => setModeFilter('diorama_3d')}>
              <Icon name="cube" className="h-4 w-4" /> Sa bàn 3D <span className="muted tabular-nums">{modeCounts.diorama_3d}</span>
            </button>
            <button type="button" className="chip" aria-pressed={modeFilter === 'storytime_pov'} onClick={() => setModeFilter('storytime_pov')}>
              <Icon name="film" className="h-4 w-4" /> Storytime POV <span className="muted tabular-nums">{modeCounts.storytime_pov}</span>
            </button>
          </div>
        </div>

        {activeChapters.length > 1 && (
          <div className="library-filter-scroll" role="group" aria-label="Lọc theo chương SGK">
            <button type="button" className="chip" aria-pressed={chapterFilter === 'all'} onClick={() => setChapterFilter('all')}>
              Tất cả chương
            </button>
            {activeChapters.map((ch) => (
              <button key={ch.id} type="button" className="chip" aria-pressed={chapterFilter === ch.id} onClick={() => setChapterFilter(ch.id)}>
                <span>{ch.shortLabel}</span>
                <span className="hidden text-xs font-normal opacity-80 md:inline">· {ch.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div id="teacher-lessons-grid" className="mt-5 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((lesson) => {
          const chapter = getLessonChapter(lesson);
          const summary = lesson.introSummary || lesson.objectives || lesson.subtitle || 'Chưa có mục tiêu bài học.';
          return (
            <article
              key={lesson.id}
              className="lesson-manage-card group card flex flex-col overflow-hidden border-[#CDBF9F] bg-[#FBF7EC] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#C8A96A] hover:shadow-[0_12px_28px_rgba(10,41,32,0.12)]"
            >
              <Link
                to="/lesson/$id"
                params={{ id: lesson.id }}
                className="block aspect-[16/9] border-b border-[#C8A96A]/45 bg-[#0A2920]"
                tabIndex={-1}
                aria-hidden="true"
              >
                <Thumbnail lesson={lesson} showModeBadge />
              </Link>
              <div className="flex flex-1 flex-col gap-2.5 p-4">
                <div className="flex items-center justify-between gap-2 text-xs text-[#635B4E]">
                  <span className="truncate font-semibold text-[#0A2920]/80">
                    {chapter.shortLabel} · <span className="tabular-nums font-normal">{lesson.date}</span>
                  </span>
                  <StatusChip status={lesson.status} />
                </div>
                <h3 className="line-clamp-2 font-serif text-[1.12rem] font-bold leading-snug text-[#0A2920]">
                  <Link to="/lesson/$id" params={{ id: lesson.id }} className="text-inherit no-underline hover:underline">
                    {lesson.title}
                  </Link>
                </h3>
                <p className="line-clamp-2 text-sm leading-relaxed text-[#524B41]">{summary}</p>
                <p className="t-xs muted tabular-nums">
                  {lesson.class} · {lesson.sections.length} mục kiến thức · {lesson.questions.length} câu hỏi
                  {lesson.question?.variables.length ? ` · ${lesson.question.variables.length} biến số` : ''}
                </p>
                <div className="mt-auto flex flex-wrap items-center gap-1 border-t border-[#E6DAC2] pt-3">
                  <Link to="/lesson/$id" params={{ id: lesson.id }} className="btn btn-primary btn-sm">
                    <Icon name="play" /> Khám phá
                  </Link>
                  <Link to="/lesson/$id/edit" params={{ id: lesson.id }} className="btn btn-secondary btn-sm btn-card-edit">
                    <Icon name="edit" /> Soạn thảo
                  </Link>
                  <Link to="/lesson/$id/preview" params={{ id: lesson.id }} className="btn btn-quiet btn-sm" aria-label={`Xem như học sinh: ${lesson.title}`}>
                    <Icon name="eye" />
                  </Link>
                  <button type="button" className="btn btn-quiet btn-sm" aria-label={`Nhân bản: ${lesson.title}`} onClick={() => (duplicateLesson(lesson.id), refresh())}>
                    <Icon name="copy" />
                  </button>
                  <button type="button" className="btn btn-quiet btn-sm" aria-label={`Xuất Word: ${lesson.title}`} title="Xuất Word (.docx)" onClick={() => exportLessonDocx(lesson)}>
                    <Icon name="download" /> Word
                  </button>
                  <button type="button" className="btn btn-quiet btn-sm" aria-label={`Xuất PDF: ${lesson.title}`} title="Xuất PDF (hộp thoại in)" onClick={() => exportLessonPdf(lesson)}>
                    PDF
                  </button>
                  <button type="button" className="btn btn-quiet btn-sm ml-auto text-action" aria-label={`Xoá: ${lesson.title}`} onClick={() => setPendingDelete(lesson)}>
                    <Icon name="trash" />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
        {!shown.length && (
          <div className="col-span-full rounded-xl border border-dashed border-rule bg-[#FBF7EC] p-10 text-center muted">
            {lessons.length ? 'Không có bài giảng nào khớp bộ lọc.' : 'Chưa có bài giảng nào.'}
            {!lessons.length ? (
              <div className="mt-4">
                <button type="button" className="btn btn-primary" onClick={createBlank}>
                  <Icon name="plus" /> Tạo bài giảng đầu tiên
                </button>
              </div>
            ) : (
              <div className="mt-3">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setFilter('all');
                    setModeFilter('all');
                    setChapterFilter('all');
                    setQuery('');
                  }}
                >
                  Đặt lại bộ lọc
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <Modal
        id="modal-confirm-delete"
        open={Boolean(pendingDelete)}
        title="Xoá bài giảng?"
        onClose={() => setPendingDelete(null)}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setPendingDelete(null)}>Giữ lại</button>
            <button type="button" className="btn btn-primary" onClick={() => { deleteLesson(pendingDelete!.id); setPendingDelete(null); refresh(); }}>Xoá bài giảng</button>
          </>
        }
      >
        <p>Bài “{pendingDelete?.title}” sẽ bị xoá khỏi máy này. Thao tác này không thể hoàn tác.</p>
      </Modal>

      <IntakeModal open={intakeOpen} onClose={() => setIntakeOpen(false)} teacher={user.displayName} onCreated={(id) => navigate({ to: '/lesson/$id/edit', params: { id } })} />
    </main>
  );
}

const EMPTY: IntakeForm = { title: '', content: '', sourceTitle: '', publisher: '', url: '', year: '', claim: '', aiInstruction: '' };
const REQUIRED: (keyof IntakeForm)[] = ['title', 'content', 'sourceTitle', 'publisher', 'url', 'claim'];

/** CS-10: the secondary ways to start a lesson, behind one button. */
function CreateMenu({ onBlank, onIntake }: { onBlank: () => void; onIntake: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        id="btn-open-content-intake"
        className="btn btn-secondary"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="book" /> Tạo từ tư liệu <Icon name="chevron" className="icon ml-1" />
      </button>
      {open && (
        <div className="menu-popover absolute right-0 top-full z-30 mt-1 w-64" role="menu">
          <button type="button" className="menu-item" role="menuitem" onClick={() => { setOpen(false); onIntake(); }}>
            <span className="flex items-center gap-2"><Icon name="book" /> Tạo bài nháp từ tư liệu</span>
          </button>
          <button type="button" className="menu-item" role="menuitem" onClick={() => { setOpen(false); onBlank(); }}>
            <span className="flex items-center gap-2"><Icon name="plus" /> Bài giảng trống</span>
          </button>
        </div>
      )}
    </div>
  );
}

function IntakeModal({ open, onClose, teacher, onCreated }: { open: boolean; onClose: () => void; teacher: string; onCreated: (id: string) => void }) {
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');
  const assessment = assessReferenceUrl(form.url);
  const status = assessmentMessage(assessment);
  const set = (key: keyof IntakeForm) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (REQUIRED.some((k) => !form[k].trim())) return setError('Hãy điền đủ các mục bắt buộc (có dấu *).');
    if (assessment.status === 'invalid' || assessment.status === 'https-required' || assessment.status === 'empty') {
      setError('Hãy nhập một đường dẫn HTTPS hợp lệ để lưu nguồn tham khảo.');
      return document.getElementById('intake-source-url')?.focus();
    }
    const trimmed = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim()])) as IntakeForm;
    const lesson = saveLesson(intakeLesson(trimmed, assessment, teacher));
    setForm(EMPTY);
    setError('');
    onClose();
    onCreated(lesson.id);
  };
  const toneClass = { neutral: 'muted', warning: 'text-warn', recognized: 'text-ok', review: 'text-ink' }[status.tone];

  return (
    <Modal id="modal-content-intake" open={open} title="Tạo bài nháp từ tư liệu" onClose={onClose}>
      <p className="t-sm muted">Dán ghi chú hoặc đoạn tư liệu và nguồn của nó. Hệ thống chỉ nhận diện đường dẫn; bạn sẽ tự đối chiếu nội dung trước khi phát hành.</p>
      <form id="form-content-intake" className="mt-4 flex flex-col gap-4" noValidate onSubmit={submit}>
        <Field label="Tên bài học *"><input id="intake-lesson-title" className="field" maxLength={140} placeholder="Ví dụ: Chiến thắng Ngọc Hồi – Đống Đa" value={form.title} onChange={set('title')} /></Field>
        <Field label="Nội dung cần biên tập *"><textarea id="intake-lesson-content" className="field" maxLength={12000} value={form.content} onChange={set('content')} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Tên tài liệu / nguồn *"><input id="intake-source-title" className="field" maxLength={180} value={form.sourceTitle} onChange={set('sourceTitle')} /></Field>
          <Field label="Cơ quan / tác giả *"><input id="intake-source-publisher" className="field" maxLength={180} placeholder="Ví dụ: Bộ Giáo dục và Đào tạo" value={form.publisher} onChange={set('publisher')} /></Field>
          <Field label="Liên kết nguồn (HTTPS) *"><input id="intake-source-url" className="field" type="url" inputMode="url" placeholder="https://…" value={form.url} onChange={set('url')} aria-describedby="source-intake-status" /></Field>
          <Field label="Năm xuất bản"><input id="intake-source-year" className="field" inputMode="numeric" maxLength={5} placeholder="2024" value={form.year} onChange={set('year')} /></Field>
        </div>
        <p id="source-intake-status" className={`t-sm ${toneClass}`} aria-live="polite">{status.text}</p>
        <Field label="Thông tin cụ thể cần đối chiếu *"><textarea id="intake-source-claim" className="field" maxLength={2000} placeholder="Sự kiện, mốc thời gian, nhân vật hoặc nhận định được nguồn hỗ trợ…" value={form.claim} onChange={set('claim')} /></Field>
        <Field label="Yêu cầu biên tập cho AI (tuỳ chọn)" hint="Được lưu lại; dịch vụ AI chưa được kết nối."><input id="intake-ai-instruction" className="field" maxLength={500} value={form.aiInstruction} onChange={set('aiInstruction')} /></Field>
        <p id="content-intake-error" className="t-sm font-semibold text-action" role="alert" hidden={!error}>{error}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Huỷ</button>
          <button type="submit" className="btn btn-primary">Tạo bài nháp và mở biên tập <Icon name="next" /></button>
        </div>
      </form>
    </Modal>
  );
}
