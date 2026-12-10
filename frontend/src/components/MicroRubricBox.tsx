/**
 * Micro-Rubric Short-Answer Practice Box (`enableMicroRubric`).
 * Runs evaluation OFF the Main Thread via `packages/rubric-evaluator/index.ts` -> `workerClient`.
 */
import { useEffect, useState } from 'react';
import type { RubricItem } from '@schemas/index';
import { isFeatureEnabled } from '../config/featureFlags';
import { loadLessonRubrics } from '../data/contentLoader';
import {
  evaluateMicroRubric,
  type MicroRubricEvaluation
} from '@packages/rubric-evaluator/index';

export function MicroRubricBox({ lessonId, citation }: { lessonId: string; citation?: string }) {
  const enabled = isFeatureEnabled('enableMicroRubric');
  const [rubrics, setRubrics] = useState<RubricItem[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [evaluation, setEvaluation] = useState<MicroRubricEvaluation | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setEvaluation(null);
    setAnswer('');
    setSelectedIdx(0);
    loadLessonRubrics(lessonId)
      .then((list) => {
        if (!cancelled) setRubrics(list);
      })
      .catch(() => {
        if (!cancelled) setRubrics([]);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, lessonId]);

  if (!enabled || rubrics.length === 0) return null;

  const activeRubric = rubrics[selectedIdx] ?? rubrics[0];

  const handleGrade = async () => {
    if (!activeRubric || !answer.trim()) return;
    setBusy(true);
    try {
      const res = await evaluateMicroRubric(answer, activeRubric, citation);
      setEvaluation(res);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Luyện tập tự luận ngắn Micro-Rubric"
      className="mt-6 rounded-xl border border-[#0A2920]/25 bg-white p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#0A2920]">
            Chấm ý cốt lõi tại thiết bị · Web Worker 0đ API
          </p>
          <h3 className="mt-0.5 font-serif text-lg font-bold text-[#0A2920]">
            Luyện viết tự luận ngắn (Micro-Rubric)
          </h3>
        </div>
        {rubrics.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {rubrics.map((r, idx) => (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  setSelectedIdx(idx);
                  setEvaluation(null);
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                  idx === selectedIdx
                    ? 'bg-[#0A2920] text-white'
                    : 'border border-[#0A2920]/25 bg-white text-[#0A2920]'
                }`}
              >
                Câu tự luận {idx + 1}
              </button>
            ))}
          </div>
        )}
      </div>

      <p className="mt-3 rounded-lg bg-[#F7F2E7] px-3.5 py-2.5 text-sm font-semibold text-ink">
        {activeRubric.prompt}
      </p>

      <label className="mt-3 block">
        <span className="sr-only">Nhập câu trả lời tự luận ngắn</span>
        <textarea
          rows={4}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          placeholder="Nhập câu trả lời ngắn (hỗ trợ cả có dấu và không dấu)…"
          className="field mt-1"
        />
      </label>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs muted">
          {citation ? `Nguồn đối chiếu: ${citation}` : 'Đối chiếu theo khung ý chuẩn của bài học'}
        </span>
        <button
          type="button"
          disabled={busy || !answer.trim()}
          onClick={() => void handleGrade()}
          className="rounded-lg bg-[#0A2920] px-4 py-2 text-xs font-semibold text-white hover:bg-[#144234] disabled:opacity-45"
        >
          {busy ? 'Đang chấm trong Worker…' : 'Chấm độ phủ ý cốt lõi'}
        </button>
      </div>

      {evaluation && (
        <div className="mt-4 rounded-xl border border-[#0A2920]/20 bg-[#F7F2E7]/65 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-bold text-[#0A2920]">
              Độ phủ ý cốt lõi: {evaluation.score}% · {evaluation.verdict}
            </span>
            <span className="text-xs muted">Thời gian xử lý Worker: {evaluation.latencyMs} ms</span>
          </div>

          {evaluation.contradictions.length > 0 && (
            <div className="mt-3 rounded-lg border border-[#9E2A22]/50 bg-[#fbf0e8] p-3 text-xs text-[#9E2A22]">
              <p className="font-bold">Cảnh báo nhận định sai lệch lịch sử / địa lí:</p>
              <ul className="mt-1 list-disc space-y-1 pl-4">
                {evaluation.contradictions.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-emerald-700/30 bg-emerald-50/80 p-3 text-xs">
              <p className="font-bold text-emerald-900">Ý đã đạt ({evaluation.matchedConcepts.length})</p>
              {evaluation.matchedConcepts.length > 0 ? (
                <ul className="mt-1.5 space-y-1 text-emerald-950">
                  {evaluation.matchedConcepts.map((c, i) => (
                    <li key={i}>✓ {c}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-emerald-900/70">Chưa chạm trúng từ khóa cốt lõi nào.</p>
              )}
            </div>
            <div className="rounded-lg border border-amber-700/30 bg-amber-50/80 p-3 text-xs">
              <p className="font-bold text-amber-950">Ý còn thiếu ({evaluation.missingConcepts.length})</p>
              {evaluation.missingConcepts.length > 0 ? (
                <ul className="mt-1.5 space-y-1 text-amber-950">
                  {evaluation.missingConcepts.map((c, i) => (
                    <li key={i}>• {c}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-emerald-900">Đã bao phủ toàn bộ ý cốt lõi của Rubric!</p>
              )}
            </div>
          </div>

          {evaluation.citation && (
            <p className="mt-3 text-[11px] italic muted">Trích dẫn chuẩn: {evaluation.citation}</p>
          )}
        </div>
      )}
    </section>
  );
}
