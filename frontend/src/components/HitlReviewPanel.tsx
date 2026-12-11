/**
 * Teacher HITL (Human-in-the-Loop) Curriculum Review Panel (`enableTeacherCopilot`).
 * - Lists every item currently flagged `verifiedByHitl === false` or `status === 'draft_needs_hitl'`
 *   across compiled Micro-Rubrics (19 rubrics) and compiled Lessons.
 * - NEVER mutates compiled data directly; lets subject teachers inspect core nodes, keywords,
 *   synonyms, contradiction triggers & textbook citations, mark "Đạt chuẩn SGK" / "Cần chỉnh sửa",
 *   and export a signed `hitl-approval-patch.json` for `tools/content-compiler/apply-hitl-approval.mjs`.
 */
import { useEffect, useMemo, useState } from 'react';
import type { CompiledLesson, RubricItem } from '@schemas/index';
import { loadCompiledRubrics } from '../data/contentLoader';

export type HitlDecision = 'pending' | 'approved' | 'needs_revision';

interface HitlReviewDraftEntry {
  decision: HitlDecision;
  note: string;
}

interface HitlReviewItem {
  key: string;
  targetType: 'rubric' | 'lesson';
  id: string;
  lessonId: string;
  title: string;
  prompt: string;
  citation: string;
  rubricNodes?: RubricItem['rubricNodes'];
}

const HITL_DRAFT_STORAGE_KEY = 'cham_su_hitl_review_draft_v1';

function loadDraft(): { reviewerName: string; entries: Record<string, HitlReviewDraftEntry> } {
  try {
    const raw = localStorage.getItem(HITL_DRAFT_STORAGE_KEY);
    if (!raw) return { reviewerName: '', entries: {} };
    const parsed = JSON.parse(raw) as { reviewerName?: string; entries?: Record<string, HitlReviewDraftEntry> };
    return {
      reviewerName: typeof parsed.reviewerName === 'string' ? parsed.reviewerName : '',
      entries: parsed.entries && typeof parsed.entries === 'object' ? parsed.entries : {}
    };
  } catch {
    return { reviewerName: '', entries: {} };
  }
}

function saveDraft(reviewerName: string, entries: Record<string, HitlReviewDraftEntry>) {
  try {
    localStorage.setItem(HITL_DRAFT_STORAGE_KEY, JSON.stringify({ reviewerName, entries }));
  } catch {
    // Ignore storage quota errors
  }
}

export function HitlReviewPanel({ lessons }: { lessons: CompiledLesson[] }) {
  const [rubrics, setRubrics] = useState<RubricItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [reviewerName, setReviewerName] = useState<string>(() => loadDraft().reviewerName);
  const [entries, setEntries] = useState<Record<string, HitlReviewDraftEntry>>(() => loadDraft().entries);
  const [filterLesson, setFilterLesson] = useState<string>('ALL');
  const [exportNotice, setExportNotice] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    loadCompiledRubrics()
      .then((bank) => {
        if (!cancelled) setRubrics(bank.rubrics);
      })
      .catch(() => {
        if (!cancelled) setRubrics([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    saveDraft(reviewerName, entries);
  }, [reviewerName, entries]);

  const lessonById = useMemo(() => new Map(lessons.map((l) => [l.id, l])), [lessons]);

  const pendingItems = useMemo<HitlReviewItem[]>(() => {
    const list: HitlReviewItem[] = [];
    for (const r of rubrics) {
      if (r.verifiedByHitl === false || r.status === 'draft_needs_hitl') {
        const parent = lessonById.get(r.lessonId);
        list.push({
          key: `rubric:${r.id}`,
          targetType: 'rubric',
          id: r.id,
          lessonId: r.lessonId,
          title: parent ? `Micro-Rubric · ${parent.title}` : `Micro-Rubric · ${r.lessonId}`,
          prompt: r.prompt,
          citation: parent?.textbookSource?.citation || 'SGK Lịch sử & Địa lí 9 (Chân trời sáng tạo)',
          rubricNodes: r.rubricNodes
        });
      }
    }
    for (const l of lessons) {
      if (l.verifiedByHitl === false) {
        list.push({
          key: `lesson:${l.id}`,
          targetType: 'lesson',
          id: l.id,
          lessonId: l.id,
          title: `Bài học biên dịch · ${l.title}`,
          prompt: l.fallback2D.summary,
          citation: l.textbookSource?.citation || l.textbook
        });
      }
    }
    return list;
  }, [rubrics, lessons, lessonById]);

  const lessonFilters = useMemo(
    () => [...new Set(pendingItems.map((i) => i.lessonId))].sort(),
    [pendingItems]
  );

  const visibleItems = useMemo(
    () => (filterLesson === 'ALL' ? pendingItems : pendingItems.filter((i) => i.lessonId === filterLesson)),
    [pendingItems, filterLesson]
  );

  const counts = useMemo(() => {
    let approved = 0;
    let needsRevision = 0;
    for (const item of pendingItems) {
      const dec = entries[item.key]?.decision ?? 'pending';
      if (dec === 'approved') approved++;
      else if (dec === 'needs_revision') needsRevision++;
    }
    return { approved, needsRevision, remaining: pendingItems.length - approved - needsRevision };
  }, [pendingItems, entries]);

  const setDecision = (key: string, decision: HitlDecision) => {
    setEntries((prev) => ({
      ...prev,
      [key]: { decision, note: prev[key]?.note ?? '' }
    }));
  };

  const setNote = (key: string, note: string) => {
    setEntries((prev) => ({
      ...prev,
      [key]: { decision: prev[key]?.decision ?? 'pending', note }
    }));
  };

  const handleExportPatch = () => {
    const cleanReviewer = reviewerName.trim();
    if (cleanReviewer.length < 2) {
      setExportNotice('Vui lòng nhập họ tên Giáo viên / Chuyên gia thẩm định trước khi xuất gói duyệt.');
      return;
    }
    const decided = pendingItems
      .map((item) => {
        const state = entries[item.key];
        if (!state || state.decision === 'pending') return null;
        return {
          targetType: item.targetType,
          id: item.id,
          lessonId: item.lessonId,
          decision: state.decision,
          verifiedByHitl: state.decision === 'approved',
          note: state.note.trim()
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (decided.length === 0) {
      setExportNotice('Chưa có mục nào được đánh dấu "Đạt chuẩn SGK" hoặc "Cần chỉnh sửa".');
      return;
    }

    const patch = {
      schemaVersion: '1.0.0',
      reviewerName: cleanReviewer,
      reviewedAt: new Date().toISOString(),
      summary: {
        totalReviewed: decided.length,
        approved: decided.filter((d) => d.decision === 'approved').length,
        needsRevision: decided.filter((d) => d.decision === 'needs_revision').length
      },
      approvals: decided
    };

    const blob = new Blob([JSON.stringify(patch, null, 2) + '\n'], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'hitl-approval-patch.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    setExportNotice(
      `Đã xuất hitl-approval-patch.json (${patch.summary.approved} đạt chuẩn SGK, ${patch.summary.needsRevision} cần sửa). Chạy "node tools/content-compiler/apply-hitl-approval.mjs --patch=hitl-approval-patch.json" để áp dụng chính thức.`
    );
  };

  if (loading) {
    return <p className="mt-6 text-center text-sm muted">Đang tải danh sách học liệu chờ duyệt HITL…</p>;
  }

  return (
    <section className="no-print mt-6 space-y-5" aria-label="Kiểm duyệt học liệu HITL cho Giáo viên">
      <div className="rounded-xl border border-[#0A2920]/25 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold uppercase tracking-wider text-[#0A2920]">
              Human-in-the-Loop (HITL) · Cam kết Zero-Hallucination
            </p>
            <h2 className="mt-1 font-serif text-xl font-bold text-[#0A2920]">
              Kiểm duyệt {pendingItems.length} mục học liệu nháp (`draft_needs_hitl`)
            </h2>
            <p className="mt-1 text-xs leading-relaxed muted">
              Hệ thống không bao giờ tự đổi trạng thái kiểm duyệt. Giáo viên đối chiếu trực tiếp từng ý cốt lõi với nguồn SGK,
              đánh dấu xác nhận và xuất tệp <code>hitl-approval-patch.json</code> để áp dụng chính thức qua CLI.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded-lg border border-emerald-700/30 bg-emerald-50 px-3 py-2 font-bold text-emerald-900">
              Đạt chuẩn: {counts.approved}
            </span>
            <span className="rounded-lg border border-amber-700/30 bg-amber-50 px-3 py-2 font-bold text-amber-950">
              Cần sửa: {counts.needsRevision}
            </span>
            <span className="rounded-lg border border-[#0A2920]/20 bg-[#F7F2E7] px-3 py-2 font-bold text-[#0A2920]">
              Chưa duyệt: {counts.remaining}
            </span>
          </div>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,14rem)_auto] md:items-end">
          <label className="block">
            <span className="text-xs font-semibold text-[#0A2920]">Họ tên Giáo viên / Chuyên gia thẩm định *</span>
            <input
              type="text"
              value={reviewerName}
              onChange={(e) => setReviewerName(e.target.value)}
              placeholder="Ví dụ: ThS. Nguyễn Thị Lan (Tổ Lịch sử – Địa lí)"
              className="field mt-1 min-h-[44px]"
            />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-[#0A2920]">Lọc theo bài học</span>
            <select
              value={filterLesson}
              onChange={(e) => setFilterLesson(e.target.value)}
              className="field mt-1 min-h-[44px]"
            >
              <option value="ALL">Tất cả ({pendingItems.length} mục)</option>
              {lessonFilters.map((lid) => (
                <option key={lid} value={lid}>
                  {lessonById.get(lid)?.title ?? lid}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={handleExportPatch}
            className="min-h-[44px] rounded-lg bg-[#0A2920] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#144234]"
          >
            Xuất gói duyệt HITL (.json)
          </button>
        </div>

        {exportNotice && (
          <p className="mt-3 rounded-lg border border-[#0A2920]/25 bg-[#F7F2E7] px-3.5 py-2.5 text-xs font-medium text-[#0A2920]">
            {exportNotice}
          </p>
        )}
      </div>

      <div className="space-y-4">
        {visibleItems.map((item, idx) => {
          const entry = entries[item.key] ?? { decision: 'pending' as HitlDecision, note: '' };
          return (
            <article
              key={item.key}
              className="rounded-xl border border-[#0A2920]/20 bg-white p-4 shadow-sm sm:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rule pb-3">
                <div className="min-w-0 flex-1">
                  <span className="inline-block rounded-full bg-[#F7F2E7] px-2.5 py-0.5 text-[11px] font-bold text-[#0A2920]">
                    #{idx + 1} · {item.targetType === 'rubric' ? 'Micro-Rubric' : 'Bài học'} · {item.id}
                  </span>
                  <h3 className="mt-1.5 font-serif text-base font-bold text-ink">{item.prompt}</h3>
                  <p className="mt-1 text-xs muted">
                    {item.title} · <strong>Nguồn SGK:</strong> {item.citation}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setDecision(item.key, entry.decision === 'approved' ? 'pending' : 'approved')}
                    aria-pressed={entry.decision === 'approved'}
                    className={`min-h-[44px] rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                      entry.decision === 'approved'
                        ? 'bg-emerald-800 text-white'
                        : 'border border-[#0A2920]/30 bg-white text-[#0A2920] hover:bg-emerald-50'
                    }`}
                  >
                    ✓ Đạt chuẩn SGK
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDecision(item.key, entry.decision === 'needs_revision' ? 'pending' : 'needs_revision')
                    }
                    aria-pressed={entry.decision === 'needs_revision'}
                    className={`min-h-[44px] rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                      entry.decision === 'needs_revision'
                        ? 'bg-[#9E2A22] text-white'
                        : 'border border-[#9E2A22]/40 bg-white text-[#9E2A22] hover:bg-[#fbf0e8]'
                    }`}
                  >
                    ✎ Cần chỉnh sửa
                  </button>
                </div>
              </div>

              {item.rubricNodes && item.rubricNodes.length > 0 && (
                <div className="mt-3 grid gap-3 lg:grid-cols-2">
                  {item.rubricNodes.map((node) => (
                    <div
                      key={node.id}
                      className="rounded-lg border border-[#0A2920]/15 bg-[#F7F2E7]/55 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#0A2920]">Ý cốt lõi ({Math.round(node.weight * 100)}%)</span>
                        <span className="font-mono text-[10px] muted">{node.id}</span>
                      </div>
                      <p className="mt-1 font-medium text-ink">{node.concept}</p>
                      <p className="mt-2 text-[11px]">
                        <strong className="text-[#0A2920]">Từ khóa bắt buộc:</strong>{' '}
                        {node.requiredKeywords.join(' · ')}
                      </p>
                      <p className="mt-1 text-[11px] muted">
                        <strong>Từ đồng nghĩa:</strong>{' '}
                        {node.synonyms.length > 0 ? node.synonyms.join(' · ') : 'Chưa bổ sung'}
                      </p>
                      <p className="mt-1 text-[11px] text-[#9E2A22]">
                        <strong>Cảnh báo sai lệch (`contradictionTriggers`):</strong>{' '}
                        {node.contradictionTriggers && node.contradictionTriggers.length > 0
                          ? node.contradictionTriggers.join(' · ')
                          : 'Không có'}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              <label className="mt-3 block">
                <span className="text-[11px] font-semibold text-[#0A2920]">Ghi chú thẩm định của giáo viên (tùy chọn)</span>
                <input
                  type="text"
                  value={entry.note}
                  onChange={(e) => setNote(item.key, e.target.value)}
                  placeholder="Ví dụ: Đã đối chiếu trang 12 SGK Lịch sử & Địa lí 9 Chân trời sáng tạo…"
                  className="field mt-1 min-h-[44px] text-xs"
                />
              </label>
            </article>
          );
        })}
      </div>
    </section>
  );
}
