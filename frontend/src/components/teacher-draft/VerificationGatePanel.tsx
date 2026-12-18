import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Layers,
  ShieldAlert,
  ShieldCheck,
  Wrench
} from 'lucide-react';
import { useState } from 'react';
import type {
  DraftVerificationReport,
  VerificationCheck,
  VerificationTargetCard
} from '../../lib/autoLessonDraftEngine';
import type { AppLesson } from '../../lib/storage';
import type { Edit } from '../VariablesEditor';

const CARD_INDEX: Array<{ id: VerificationTargetCard; label: string }> = [
  { id: 'overview', label: '1. Tổng quan & Mục tiêu' },
  { id: 'stages', label: '2. Mạch diễn biến & Nguồn' },
  { id: 'questions', label: '3. Bộ câu hỏi học sinh' },
  { id: 'diorama', label: '4. Sa bàn 3D & Biến số' },
  { id: 'notes', label: '5. Ghi chú giảng dạy & học sinh' }
];

export function VerificationGatePanel({
  lesson,
  edit,
  report,
  onQuickFix,
  onJumpCard
}: {
  lesson: AppLesson;
  edit: Edit;
  report: DraftVerificationReport;
  onQuickFix: (check: VerificationCheck) => void;
  onJumpCard: (card: VerificationTargetCard) => void;
}) {
  const [mobileOpen, setMobileOpen] = useState(true);

  return (
    <aside
      id="verification-gate-panel"
      aria-label="Cổng kiểm duyệt và điều hướng nhanh"
      className="flex flex-col gap-4"
    >
      {/* Readiness & Verification Gate Card */}
      <section className="rounded-2xl border-2 border-[#C8A96A] bg-[#F7F3EA] p-4 shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-body text-[11px] font-bold uppercase tracking-wider text-[#0A2920]/75">
              Cổng Kiểm Duyệt SGK &amp; Chủ Quyền
            </p>
            <h2 className="mt-0.5 font-heading text-lg font-bold text-[#0A2920]">
              {report.score}/{report.totalChecks} tiêu chí đạt chuẩn
            </h2>
          </div>
          <button
            type="button"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#C8A96A]/70 bg-white text-[#0A2920] lg:hidden"
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? 'Thu gọn cổng kiểm duyệt' : 'Mở cổng kiểm duyệt'}
            onClick={() => setMobileOpen((v) => !v)}
          >
            {mobileOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {report.canPublish ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-700/35 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-900">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Sẵn sàng phát hành
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#9E2A22]/40 bg-[#FBF0E8] px-3 py-1 text-xs font-bold text-[#9E2A22]">
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              {report.blockers.length} cờ đỏ chặn phát hành
            </span>
          )}
          {report.warnings.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-700/35 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              {report.warnings.length} lưu ý
            </span>
          )}
        </div>

        <div className={`mt-3 space-y-2 ${mobileOpen ? 'block' : 'hidden lg:block'}`}>
          {report.checks.map((check) => {
            const tone =
              check.level === 'blocker'
                ? 'border-[#9E2A22]/45 bg-[#FFF6F2] text-[#5C1712]'
                : check.level === 'warning'
                  ? 'border-amber-700/35 bg-amber-50/90 text-amber-950'
                  : 'border-emerald-700/25 bg-white text-[#0A2920]';

            return (
              <div key={check.id} className={`rounded-xl border p-3 text-xs ${tone}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2">
                    {check.level === 'blocker' ? (
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#9E2A22]" aria-hidden="true" />
                    ) : check.level === 'warning' ? (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <p className="font-bold">{check.title}</p>
                      <p className="mt-0.5 leading-relaxed opacity-90">{check.message}</p>
                    </div>
                  </div>
                </div>
                {check.level !== 'pass' && (
                  <div className="mt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => onQuickFix(check)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#0A2920] bg-[#0A2920] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#144234]"
                    >
                      <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                      Sửa nhanh
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Quick Class / Grade / Teach Date Strip */}
      <section className="rounded-2xl border border-[#C8A96A]/70 bg-white p-4 shadow-sm">
        <h3 className="flex items-center gap-1.5 font-heading text-base font-bold text-[#0A2920]">
          <BookOpen className="h-4 w-4 text-[#8C6A2E]" aria-hidden="true" />
          Thông tin tiết dạy
        </h3>
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:grid-cols-1">
          <label className="block text-xs font-semibold text-[#0A2920]">
            <span>Lớp</span>
            <input
              type="text"
              className="field mt-1 min-h-[44px]"
              value={lesson.class}
              onChange={(e) => edit('meta.class', (d) => void (d.class = e.target.value))}
            />
          </label>
          <label className="block text-xs font-semibold text-[#0A2920]">
            <span>Khối</span>
            <input
              type="text"
              className="field mt-1 min-h-[44px]"
              value={lesson.grade}
              onChange={(e) => edit('meta.grade', (d) => void (d.grade = e.target.value))}
            />
          </label>
          <label className="block text-xs font-semibold text-[#0A2920]">
            <span>Ngày dạy</span>
            <input
              type="date"
              className="field mt-1 min-h-[44px]"
              value={lesson.date}
              onChange={(e) => edit('meta.date', (d) => void (d.date = e.target.value))}
            />
          </label>
        </div>
      </section>

      {/* 5-Card Quick Table of Contents */}
      <nav
        aria-label="Mục lục bản nháp"
        className="hidden rounded-2xl border border-[#C8A96A]/70 bg-white p-4 shadow-sm lg:block"
      >
        <h3 className="flex items-center gap-1.5 font-heading text-base font-bold text-[#0A2920]">
          <Layers className="h-4 w-4 text-[#8C6A2E]" aria-hidden="true" />
          Mục lục 5 khối bản nháp
        </h3>
        <ul className="mt-2.5 space-y-1">
          {CARD_INDEX.map((item) => {
            const hasBlocker = report.blockers.some((b) => b.targetCard === item.id);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onJumpCard(item.id)}
                  className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-[#0A2920] hover:bg-[#F7F3EA]"
                >
                  <span className="truncate">{item.label}</span>
                  {hasBlocker && (
                    <span className="shrink-0 rounded-full bg-[#9E2A22] px-2 py-0.5 text-[10px] font-bold text-white">
                      Cần sửa
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}
