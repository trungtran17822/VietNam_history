import {
  BookOpen,
  Box,
  Check,
  Clock,
  FileText,
  HelpCircle,
  Pencil,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trash2
} from 'lucide-react';
import { useState } from 'react';
import {
  generateAdditionalSgkQuestion,
  loadAutoDraftKnowledgeSources,
  regenerateDraftSection,
  type DraftVerificationReport,
  type RegenerableSection,
  type VerificationCheck,
  type VerificationTargetCard
} from '../../lib/autoLessonDraftEngine';
import { isTimelineMode, modeLabel } from '../../lib/lesson-schema';
import type { AppLesson } from '../../lib/storage';
import type { Edit } from '../VariablesEditor';
import { VerificationGatePanel } from './VerificationGatePanel';

const TERRAIN_LABELS: Record<string, string> = {
  plain: 'Đồng bằng',
  river: 'Sông nước',
  'mountain-pass': 'Đèo núi',
  basin: 'Lòng chảo',
  'coast-river': 'Cửa sông ven biển',
  urban: 'Đô thị'
};

export function DraftReviewWorkspace({
  lesson,
  edit,
  report,
  onOpenAdvancedTab
}: {
  lesson: AppLesson;
  edit: Edit;
  report: DraftVerificationReport;
  onOpenAdvancedTab: (tab: 'content' | 'questions' | 'variables' | 'scene' | 'notes') => void;
}) {
  const [editingOverview, setEditingOverview] = useState(false);
  const [editingStageIdx, setEditingStageIdx] = useState<number | null>(null);
  const [editingQuestionIdx, setEditingQuestionIdx] = useState<number | null>(null);
  const [editingNotes, setEditingNotes] = useState(false);
  const [busySection, setBusySection] = useState<string | null>(null);

  const timeline = isTimelineMode(lesson) || !lesson.simulation || !lesson.factions;

  const scrollToCard = (card: VerificationTargetCard) => {
    document.getElementById(`review-card-${card}`)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  };

  const handleQuickFix = (check: VerificationCheck) => {
    scrollToCard(check.targetCard);
    if (check.targetCard === 'overview') {
      setEditingOverview(true);
    } else if (check.targetCard === 'stages') {
      setEditingStageIdx(check.stageIndex ?? 0);
    } else if (check.targetCard === 'questions') {
      setEditingQuestionIdx(check.questionIndex ?? (lesson.questions.length ? 0 : null));
    } else if (check.targetCard === 'notes') {
      setEditingNotes(true);
    } else if (check.targetCard === 'diorama') {
      onOpenAdvancedTab('scene');
    }
  };

  const handleRegenerate = async (section: RegenerableSection) => {
    setBusySection(section);
    try {
      const sources = await loadAutoDraftKnowledgeSources();
      const updated = regenerateDraftSection(lesson, section, sources);
      edit(`regen.${section}`, (d) => {
        if (section === 'overview') {
          d.subtitle = updated.subtitle;
          d.era = updated.era;
          d.objectives = updated.objectives;
          d.focusQuestion = updated.focusQuestion;
          d.introSummary = updated.introSummary;
        } else if (section === 'stages') {
          d.sections = updated.sections;
        } else if (section === 'questions') {
          d.questions = updated.questions;
        } else if (section === 'variables') {
          d.question = updated.question;
          d.baseline = updated.baseline;
        } else if (section === 'diorama') {
          d.simulation = updated.simulation;
          d.factions = updated.factions;
          d.timeline = updated.timeline;
        } else if (section === 'notes') {
          d.keyNotes = updated.keyNotes;
          d.privateNotes = updated.privateNotes;
        }
      });
    } finally {
      setBusySection(null);
    }
  };

  const handleAddSgkQuestion = async () => {
    setBusySection('add-question');
    try {
      const sources = await loadAutoDraftKnowledgeSources();
      const newQ = generateAdditionalSgkQuestion(lesson, sources);
      edit('q.sgk.add', (d) => {
        d.questions.push(newQ);
      });
      setEditingQuestionIdx(lesson.questions.length);
    } finally {
      setBusySection(null);
    }
  };

  return (
    <div
      id="draft-review-workspace"
      className="mt-5 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,34%)_minmax(0,66%)]"
    >
      {/* Left Column (~34% Desktop): Verification Gate + Quick Metadata + 5-Card TOC */}
      <div className="lg:sticky lg:top-36">
        <VerificationGatePanel
          lesson={lesson}
          edit={edit}
          report={report}
          onQuickFix={handleQuickFix}
          onJumpCard={scrollToCard}
        />
      </div>

      {/* Right Column (~66% Desktop): 5 Inline Review Cards */}
      <div className="flex min-w-0 flex-col gap-5">
        {/* Card 1: Tổng quan & Mục tiêu */}
        <section
          id="review-card-overview"
          className="rounded-2xl border border-[#C8A96A]/75 bg-white p-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DAC2] pb-3">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0A2920] text-[#E6C77A]">
                <BookOpen className="h-4 w-4" aria-hidden="true" />
              </span>
              <h2 className="font-heading text-lg font-bold text-[#0A2920]">
                1. Tổng quan &amp; Mục tiêu
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busySection === 'overview'}
                onClick={() => void handleRegenerate('overview')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#C8A96A] bg-[#F7F3EA] px-3 py-1.5 text-xs font-semibold text-[#0A2920] hover:border-[#0A2920]"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Tạo lại mục này
              </button>
              <button
                type="button"
                onClick={() => setEditingOverview((v) => !v)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#0A2920] bg-white px-3 py-1.5 text-xs font-semibold text-[#0A2920] hover:bg-[#0A2920] hover:text-white"
              >
                {editingOverview ? <Check className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                {editingOverview ? 'Xong' : 'Chỉnh sửa'}
              </button>
            </div>
          </div>

          {editingOverview ? (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-[#0A2920] sm:col-span-2">
                <span>Đề bài</span>
                <input
                  id="input-lesson-title"
                  className="field mt-1 min-h-[44px]"
                  value={lesson.title}
                  onChange={(e) => edit('f.title', (d) => void (d.title = e.target.value))}
                />
              </label>
              <label className="block text-xs font-semibold text-[#0A2920]">
                <span>Phụ đề</span>
                <input
                  className="field mt-1 min-h-[44px]"
                  value={lesson.subtitle ?? ''}
                  onChange={(e) => edit('f.subtitle', (d) => void (d.subtitle = e.target.value))}
                />
              </label>
              <label className="block text-xs font-semibold text-[#0A2920]">
                <span>Thời kỳ / năm</span>
                <input
                  className="field mt-1 min-h-[44px]"
                  value={lesson.era}
                  onChange={(e) => edit('f.era', (d) => void (d.era = e.target.value))}
                />
              </label>
              <label className="block text-xs font-semibold text-[#0A2920] sm:col-span-2">
                <span>Mục tiêu bài học</span>
                <textarea
                  rows={3}
                  className="field mt-1"
                  value={lesson.objectives}
                  onChange={(e) => edit('f.objectives', (d) => void (d.objectives = e.target.value))}
                />
              </label>
              <label className="block text-xs font-semibold text-[#0A2920] sm:col-span-2">
                <span>Câu hỏi trọng tâm</span>
                <textarea
                  rows={2}
                  className="field mt-1"
                  value={lesson.focusQuestion}
                  onChange={(e) => edit('f.focusQuestion', (d) => void (d.focusQuestion = e.target.value))}
                />
              </label>
              <label className="block text-xs font-semibold text-[#0A2920] sm:col-span-2">
                <span>Lời mở đầu (Bước 1)</span>
                <textarea
                  rows={3}
                  className="field mt-1"
                  value={lesson.introSummary ?? ''}
                  onChange={(e) => edit('f.introSummary', (d) => void (d.introSummary = e.target.value))}
                />
              </label>
            </div>
          ) : (
            <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div className="sm:col-span-2">
                <dt className="text-xs font-semibold uppercase tracking-wide text-[#6B6256]">Đề bài</dt>
                <dd className="mt-0.5 font-heading text-lg font-bold text-[#0A2920]">{lesson.title || 'Chưa đặt tên'}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-[#6B6256]">Phụ đề</dt>
                <dd className="mt-0.5 text-[#3A342C]">{lesson.subtitle || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-[#6B6256]">Thời kỳ / năm</dt>
                <dd className="mt-0.5 font-body font-semibold text-[#0A2920]">{lesson.era || 'Chưa gắn niên đại'}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs font-semibold uppercase tracking-wide text-[#6B6256]">Mục tiêu bài học</dt>
                <dd className="mt-0.5 leading-relaxed text-[#3A342C]">{lesson.objectives || 'Chưa có mục tiêu.'}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs font-semibold uppercase tracking-wide text-[#6B6256]">Câu hỏi trọng tâm</dt>
                <dd className="mt-0.5 leading-relaxed text-[#3A342C]">{lesson.focusQuestion || '—'}</dd>
              </div>
              {lesson.introSummary && (
                <div className="rounded-xl border border-[#E6DAC2] bg-[#F7F3EA]/70 p-3 sm:col-span-2">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-[#6B6256]">Lời mở đầu</dt>
                  <dd className="mt-1 text-xs leading-relaxed text-[#3A342C]">{lesson.introSummary}</dd>
                </div>
              )}
            </dl>
          )}
        </section>

        {/* Card 2: Mạch diễn biến các giai đoạn */}
        <section
          id="review-card-stages"
          className="rounded-2xl border border-[#C8A96A]/75 bg-white p-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DAC2] pb-3">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0A2920] text-[#E6C77A]">
                <Clock className="h-4 w-4" aria-hidden="true" />
              </span>
              <h2 className="font-heading text-lg font-bold text-[#0A2920]">
                2. Mạch diễn biến các giai đoạn ({lesson.sections.length})
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busySection === 'stages'}
                onClick={() => void handleRegenerate('stages')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#C8A96A] bg-[#F7F3EA] px-3 py-1.5 text-xs font-semibold text-[#0A2920] hover:border-[#0A2920]"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Tạo lại mục này
              </button>
              <button
                type="button"
                onClick={() => {
                  const nextIdx = lesson.sections.length;
                  edit('s.add', (d) => {
                    d.sections.push({
                      id: `sec-${Date.now().toString(36)}`,
                      title: `Giai đoạn ${d.sections.length + 1}`,
                      narration: '',
                      caption: '',
                      timelineRange: Math.min(0.95, (d.sections.at(-1)?.timelineRange ?? 0.1) + 0.2),
                      timeLabel: `Mốc ${d.sections.length + 1}`,
                      source: { book: lesson.sourceCitation || '' }
                    });
                  });
                  setEditingStageIdx(nextIdx);
                }}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#0A2920] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#144234]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Thêm giai đoạn
              </button>
            </div>
          </div>

          <ol className="mt-4 space-y-3">
            {lesson.sections.map((sec, idx) => {
              const isEditing = editingStageIdx === idx;
              const missingSource =
                !sec.source?.book?.trim() ||
                /cần bổ sung nguồn/i.test(sec.source.book);
              return (
                <li
                  key={sec.id}
                  className={`rounded-xl border p-4 ${
                    missingSource ? 'border-[#9E2A22]/55 bg-[#FFF6F2]/70' : 'border-[#E6DAC2] bg-[#F7F3EA]/55'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="inline-flex items-center gap-1.5 font-body text-[11px] font-bold text-[#0A2920]/80">
                        <span>Giai đoạn {idx + 1}</span>
                        {sec.timeLabel && <span>· {sec.timeLabel}</span>}
                        <span>· Sa bàn {Math.round(sec.timelineRange * 100)}%</span>
                      </span>
                      <h3 className="mt-0.5 font-heading text-base font-bold text-[#0A2920]">
                        {sec.title || `Giai đoạn ${idx + 1}`}
                      </h3>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingStageIdx(isEditing ? null : idx)}
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-[#0A2920]/40 bg-white px-3 py-1.5 text-xs font-semibold text-[#0A2920] hover:bg-[#0A2920] hover:text-white"
                      >
                        {isEditing ? <Check className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                        {isEditing ? 'Xong' : 'Sửa'}
                      </button>
                      <button
                        type="button"
                        aria-label={`Xóa giai đoạn ${idx + 1}`}
                        onClick={() => {
                          edit('s.del', (d) => void d.sections.splice(idx, 1));
                          if (editingStageIdx === idx) setEditingStageIdx(null);
                        }}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#9E2A22]/30 bg-white text-[#9E2A22] hover:bg-[#9E2A22] hover:text-white"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {isEditing ? (
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="block text-xs font-semibold text-[#0A2920]">
                        <span>Tiêu đề giai đoạn</span>
                        <input
                          className="field mt-1 min-h-[44px] bg-white"
                          value={sec.title}
                          onChange={(e) => edit(`s.${idx}.title`, (d) => void (d.sections[idx].title = e.target.value))}
                        />
                      </label>
                      <label className="block text-xs font-semibold text-[#0A2920]">
                        <span>Mốc thời gian</span>
                        <input
                          className="field mt-1 min-h-[44px] bg-white"
                          value={sec.timeLabel}
                          onChange={(e) => edit(`s.${idx}.time`, (d) => void (d.sections[idx].timeLabel = e.target.value))}
                        />
                      </label>
                      <label className="block text-xs font-semibold text-[#0A2920] sm:col-span-2">
                        <span>Lời dẫn thuyết minh</span>
                        <textarea
                          rows={3}
                          className="field mt-1 bg-white"
                          value={sec.narration}
                          onChange={(e) => edit(`s.${idx}.nar`, (d) => void (d.sections[idx].narration = e.target.value))}
                        />
                      </label>
                      <label className="block text-xs font-semibold text-[#0A2920]">
                        <span>Nguồn tư liệu (Sách / SGK / Giáo án) *</span>
                        <input
                          className="field mt-1 min-h-[44px] bg-white"
                          placeholder="VD: SGK Lịch sử và Địa lí 9, Chân trời sáng tạo, tr. 8–11"
                          value={sec.source?.book ?? ''}
                          onChange={(e) =>
                            edit(`s.${idx}.src.book`, (d) => {
                              d.sections[idx].source ??= { book: '' };
                              d.sections[idx].source!.book = e.target.value;
                            })
                          }
                        />
                      </label>
                      <label className="block text-xs font-semibold text-[#0A2920]">
                        <span>Liên kết nguồn HTTPS (tuỳ chọn)</span>
                        <input
                          className="field mt-1 min-h-[44px] bg-white"
                          placeholder="https://…"
                          value={sec.source?.url ?? ''}
                          onChange={(e) =>
                            edit(`s.${idx}.src.url`, (d) => {
                              d.sections[idx].source ??= { book: '' };
                              d.sections[idx].source!.url = e.target.value;
                            })
                          }
                        />
                      </label>
                    </div>
                  ) : (
                    <>
                      <p className="mt-2 text-sm leading-relaxed text-[#3A342C]">
                        {sec.narration || 'Chưa có lời dẫn.'}
                      </p>
                      <p className="mt-2 text-xs">
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-0.5 font-semibold ${
                            missingSource
                              ? 'bg-[#9E2A22]/15 text-[#9E2A22]'
                              : 'bg-[#0A2920]/10 text-[#0A2920]'
                          }`}
                        >
                          Nguồn: {sec.source?.book?.trim() || 'Chưa bổ sung nguồn tư liệu'}
                        </span>
                      </p>
                    </>
                  )}
                </li>
              );
            })}
          </ol>
        </section>

        {/* Card 3: Bộ câu hỏi học sinh */}
        <section
          id="review-card-questions"
          className="rounded-2xl border border-[#C8A96A]/75 bg-white p-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DAC2] pb-3">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0A2920] text-[#E6C77A]">
                <HelpCircle className="h-4 w-4" aria-hidden="true" />
              </span>
              <h2 className="font-heading text-lg font-bold text-[#0A2920]">
                3. Bộ câu hỏi học sinh ({lesson.questions.length})
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busySection === 'questions'}
                onClick={() => void handleRegenerate('questions')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#C8A96A] bg-[#F7F3EA] px-3 py-1.5 text-xs font-semibold text-[#0A2920] hover:border-[#0A2920]"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Tạo lại mục này
              </button>
              <button
                type="button"
                disabled={busySection === 'add-question'}
                onClick={() => void handleAddSgkQuestion()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#0A2920] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#144234]"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#E6C77A]" aria-hidden="true" />
                + Sinh thêm câu hỏi chuẩn SGK
              </button>
            </div>
          </div>

          {lesson.questions.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-[#9E2A22]/50 bg-[#FFF6F2] p-4 text-center text-xs font-semibold text-[#9E2A22]">
              Chưa có câu hỏi nào. Bấm “+ Sinh thêm câu hỏi chuẩn SGK” để tạo nhanh.
            </p>
          ) : (
            <ol className="mt-4 space-y-3">
              {lesson.questions.map((q, qi) => {
                const isEditing = editingQuestionIdx === qi;
                const correctOpt = q.options?.find((o) => o.isCorrect);
                return (
                  <li key={q.id} className="rounded-xl border border-[#E6DAC2] bg-[#F7F3EA]/55 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <span className="font-body text-[11px] font-bold text-[#0A2920]/75">
                          Câu {qi + 1} · {q.type === 'multiple_choice' ? 'Trắc nghiệm' : 'Thảo luận mở'}
                        </span>
                        <p className="mt-0.5 text-sm font-bold text-[#0A2920]">{q.text || 'Chưa nhập câu hỏi'}</p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingQuestionIdx(isEditing ? null : qi)}
                          className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-[#0A2920]/40 bg-white px-3 py-1.5 text-xs font-semibold text-[#0A2920] hover:bg-[#0A2920] hover:text-white"
                        >
                          {isEditing ? <Check className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                          {isEditing ? 'Xong' : 'Sửa'}
                        </button>
                        <button
                          type="button"
                          aria-label={`Xóa câu hỏi ${qi + 1}`}
                          onClick={() => {
                            edit('q.del', (d) => void d.questions.splice(qi, 1));
                            if (editingQuestionIdx === qi) setEditingQuestionIdx(null);
                          }}
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#9E2A22]/30 bg-white text-[#9E2A22] hover:bg-[#9E2A22] hover:text-white"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="mt-3 space-y-2.5">
                        <label className="block text-xs font-semibold text-[#0A2920]">
                          <span>Nội dung câu hỏi</span>
                          <textarea
                            rows={2}
                            className="field mt-1 bg-white"
                            value={q.text}
                            onChange={(e) => edit(`q.${qi}.text`, (d) => void (d.questions[qi].text = e.target.value))}
                          />
                        </label>
                        {q.type === 'multiple_choice' ? (
                          <div className="space-y-2">
                            {(q.options ?? []).map((opt, oi) => (
                              <div key={opt.id || oi} className="grid grid-cols-1 gap-2 rounded-lg border border-[#E6DAC2] bg-white p-2.5 sm:grid-cols-[auto_1fr_1fr]">
                                <label className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-semibold text-[#0A2920]">
                                  <input
                                    type="radio"
                                    name={`review-correct-${q.id}`}
                                    checked={opt.isCorrect}
                                    onChange={() =>
                                      edit(`q.${qi}.correct`, (d) =>
                                        d.questions[qi].options!.forEach((x, j) => (x.isCorrect = j === oi))
                                      )
                                    }
                                  />
                                  Đúng
                                </label>
                                <input
                                  className="field min-h-[44px]"
                                  aria-label={`Đáp án ${oi + 1}`}
                                  placeholder="Nội dung đáp án"
                                  value={opt.text}
                                  onChange={(e) =>
                                    edit(`q.${qi}.o${oi}`, (d) => void (d.questions[qi].options![oi].text = e.target.value))
                                  }
                                />
                                <input
                                  className="field min-h-[44px]"
                                  aria-label={`Giải thích đáp án ${oi + 1}`}
                                  placeholder="Giải thích ngắn"
                                  value={opt.explanation}
                                  onChange={(e) =>
                                    edit(
                                      `q.${qi}.e${oi}`,
                                      (d) => void (d.questions[qi].options![oi].explanation = e.target.value)
                                    )
                                  }
                                />
                              </div>
                            ))}
                          </div>
                        ) : (
                          <label className="block text-xs font-semibold text-[#0A2920]">
                            <span>Gợi ý thảo luận</span>
                            <textarea
                              rows={2}
                              className="field mt-1 bg-white"
                              value={q.guide ?? ''}
                              onChange={(e) => edit(`q.${qi}.guide`, (d) => void (d.questions[qi].guide = e.target.value))}
                            />
                          </label>
                        )}
                      </div>
                    ) : q.type === 'multiple_choice' ? (
                      <div className="mt-2 space-y-1 text-xs">
                        <p className="font-semibold text-emerald-900">
                          Đáp án đúng: {correctOpt?.text || 'Chưa chọn đáp án đúng'}
                        </p>
                        {correctOpt?.explanation && (
                          <p className="text-[#524B41]">Giải thích: {correctOpt.explanation}</p>
                        )}
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-[#524B41]">
                        Gợi ý thảo luận: {q.guide || 'Học sinh nêu nhận định từ tư liệu bài học.'}
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        {/* Card 4: Sa bàn 3D & Biến số mô phỏng */}
        <section
          id="review-card-diorama"
          className="rounded-2xl border border-[#C8A96A]/75 bg-white p-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DAC2] pb-3">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0A2920] text-[#E6C77A]">
                <Box className="h-4 w-4" aria-hidden="true" />
              </span>
              <h2 className="font-heading text-lg font-bold text-[#0A2920]">
                4. Sa bàn 3D &amp; Biến số mô phỏng
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busySection === 'diorama'}
                onClick={() => void handleRegenerate('diorama')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#C8A96A] bg-[#F7F3EA] px-3 py-1.5 text-xs font-semibold text-[#0A2920] hover:border-[#0A2920]"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Tạo lại mục này
              </button>
              <button
                type="button"
                id="btn-open-detailed-3d"
                onClick={() => onOpenAdvancedTab('scene')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#0A2920] px-3.5 py-1.5 text-xs font-semibold text-[#E6C77A] hover:bg-[#144234]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                Mở tùy chỉnh Sa bàn 3D chi tiết
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {timeline ? (
              <div className="rounded-xl border border-[#E6DAC2] bg-[#F7F3EA]/70 p-3.5 sm:col-span-2">
                <p className="text-xs font-bold uppercase tracking-wide text-[#0A2920]">
                  Chế độ trực quan: {modeLabel(lesson)}
                </p>
                <p className="mt-1 text-xs text-[#524B41]">
                  Đã dựng {lesson.timeline?.length || lesson.sections.length} mốc trục thời gian / Kể chuyện POV 40 phút.
                </p>
              </div>
            ) : (
              <>
                <div className="rounded-xl border border-[#E6DAC2] bg-[#F7F3EA]/70 p-3.5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#6B6256]">Cấu hình Sa bàn 3D</p>
                  <p className="mt-1 text-sm font-bold text-[#0A2920]">
                    Địa hình: {TERRAIN_LABELS[lesson.simulation?.scene.terrain ?? 'plain'] ?? 'Đồng bằng'}
                  </p>
                  <p className="mt-1 text-xs text-[#524B41]">
                    {lesson.simulation?.keyframes?.length ?? 0} mốc góc máy · {lesson.simulation?.scene.labels.length ?? 0} nhãn địa điểm tự động
                  </p>
                </div>
                <div className="rounded-xl border border-[#E6DAC2] bg-[#F7F3EA]/70 p-3.5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#6B6256]">Hai lực lượng trên sa bàn</p>
                  <div className="mt-1.5 space-y-1 text-xs font-semibold text-[#0A2920]">
                    <p className="flex items-center gap-2">
                      <span
                        className="inline-block h-3 w-3 rounded-full border border-black/20"
                        style={{ backgroundColor: lesson.factions?.a.color ?? '#a8412f' }}
                      />
                      Phe A: {lesson.factions?.a.name ?? 'Phe A'}
                    </p>
                    <p className="flex items-center gap-2">
                      <span
                        className="inline-block h-3 w-3 rounded-full border border-black/20"
                        style={{ backgroundColor: lesson.factions?.b.color ?? '#3e5c76' }}
                      />
                      Phe B: {lesson.factions?.b.name ?? 'Phe B'}
                    </p>
                  </div>
                </div>
              </>
            )}

            <div className="rounded-xl border border-[#E6DAC2] bg-[#F7F3EA]/50 p-3.5 sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#6B6256]">
                  Biến số &amp; phương án giả định ({lesson.question?.variables.length ?? 0} biến số)
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busySection === 'variables'}
                    onClick={() => void handleRegenerate('variables')}
                    className="inline-flex min-h-[44px] items-center px-2 text-xs font-semibold text-[#0A2920] underline disabled:opacity-60"
                  >
                    Tạo lại biến số
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAdvancedTab('variables')}
                    className="inline-flex min-h-[44px] items-center px-2 text-xs font-semibold text-[#0A2920] underline disabled:opacity-60"
                  >
                    Sửa hệ số chi tiết →
                  </button>
                </div>
              </div>
              {lesson.question?.variables.length ? (
                <ul className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {lesson.question.variables.map((v) => (
                    <li key={v.id} className="rounded-lg border border-[#E6DAC2] bg-white px-3 py-2 text-xs">
                      <p className="font-bold text-[#0A2920]">{v.title}</p>
                      <p className="mt-0.5 text-[#524B41]">{v.options.length} phương án so sánh</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-xs text-[#524B41]">
                  Chưa gắn biến số mô phỏng. Bấm “Tạo lại biến số” để sinh nhanh 2 biến số chuẩn.
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Card 5: Ghi chú giảng dạy & Ghi chú học sinh */}
        <section
          id="review-card-notes"
          className="rounded-2xl border border-[#C8A96A]/75 bg-white p-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DAC2] pb-3">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0A2920] text-[#E6C77A]">
                <FileText className="h-4 w-4" aria-hidden="true" />
              </span>
              <h2 className="font-heading text-lg font-bold text-[#0A2920]">
                5. Ghi chú giảng dạy &amp; Ghi chú học sinh
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busySection === 'notes'}
                onClick={() => void handleRegenerate('notes')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#C8A96A] bg-[#F7F3EA] px-3 py-1.5 text-xs font-semibold text-[#0A2920] hover:border-[#0A2920]"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Tạo lại mục này
              </button>
              <button
                type="button"
                onClick={() => setEditingNotes((v) => !v)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#0A2920] bg-white px-3 py-1.5 text-xs font-semibold text-[#0A2920] hover:bg-[#0A2920] hover:text-white"
              >
                {editingNotes ? <Check className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                {editingNotes ? 'Xong' : 'Chỉnh sửa'}
              </button>
            </div>
          </div>

          {editingNotes ? (
            <div className="mt-4 space-y-4">
              <label className="block text-xs font-semibold text-[#0A2920]">
                <span>Ghi chú giảng dạy (chỉ giáo viên thấy)</span>
                <textarea
                  rows={4}
                  className="field mt-1"
                  value={lesson.privateNotes}
                  onChange={(e) => edit('notes.priv', (d) => void (d.privateNotes = e.target.value))}
                />
              </label>
              <div>
                <span className="block text-xs font-semibold text-[#0A2920]">
                  Ghi chú cốt lõi cho học sinh (mỗi ý 1 dòng)
                </span>
                <textarea
                  rows={4}
                  className="field mt-1"
                  value={lesson.keyNotes.join('\n')}
                  onChange={(e) =>
                    edit(
                      'notes.key',
                      (d) => void (d.keyNotes = e.target.value.split('\n').map((l) => l.trim()).filter(Boolean))
                    )
                  }
                />
              </div>
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-[#E6DAC2] bg-[#F7F3EA]/70 p-3.5">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#0A2920]">
                  Ý chốt cho học sinh ({lesson.keyNotes.length})
                </h3>
                {lesson.keyNotes.length ? (
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-relaxed text-[#3A342C]">
                    {lesson.keyNotes.map((note, idx) => (
                      <li key={idx}>{note}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1.5 text-xs text-[#6B6256]">Chưa có ghi chú cốt lõi cho học sinh.</p>
                )}
              </div>
              <div className="rounded-xl border border-[#E6DAC2] bg-[#F7F3EA]/40 p-3.5">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#0A2920]">
                  Ghi chú riêng của giáo viên
                </h3>
                <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-[#3A342C]">
                  {lesson.privateNotes.trim() || 'Chưa có ghi chú riêng.'}
                </p>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
