/**
 * Compact 3-Tier QA Funnel Box (`enableQaFunnel`) embedded inside LessonPage.
 * - Desktop / iPad (>= 768px): clean inline card.
 * - Mobile (< 768px): compact trigger card + Bottom Drawer with sticky submit bar so
 *   virtual keyboards never cover the Send button and zero horizontal overflow occurs.
 * Displays explicit source tier badges (`Edge-AI Tier 1` | `Verified Cache` | `Guardrail`),
 * grounded citations, and direct deep-link buttons to jump to the matching lesson/Atlas place.
 */
import { Link } from '@tanstack/react-router';
import { useEffect, useState, type FormEvent } from 'react';
import { isFeatureEnabled } from '../config/featureFlags';
import { workerClient } from '@packages/edge-ai/workerClient';
import { askQaFunnel, type QaResponse } from '@packages/qa-gateway/index';
import { Icon } from './ui';

export function QaFunnelBox({ lessonId }: { lessonId: string }) {
  const enabled = isFeatureEnabled('enableQaFunnel');
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [response, setResponse] = useState<QaResponse | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen]);

  if (!enabled) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setBusy(true);
    try {
      workerClient.configure({ indexUrl: `${import.meta.env.BASE_URL}compiled/semantic-index.json` });
      const res = await askQaFunnel(question.trim(), { lessonId, remoteEndpoint: '/api/qa-rag' });
      setResponse(res);
    } catch {
      // Never leave the reader with a stopped spinner and no answer.
      setResponse({
        tier: 'guardrail',
        source: 'guardrail',
        badge: 'Guardrail',
        refused: true,
        answer: 'Chưa tra cứu được lúc này. Em kiểm tra kết nối mạng rồi bấm hỏi lại nhé.',
        citations: [],
        latencyMs: 0,
        llmCalls: 0
      });
    } finally {
      setBusy(false);
    }
  };

  const badgeStyle =
    response?.badge === 'Verified Cache'
      ? 'bg-emerald-800 text-white'
      : response?.badge === 'Guardrail'
        ? 'bg-[#9E2A22] text-white'
        : 'bg-[#0A2920] text-white';

  const renderResult = () =>
    response ? (
      <div className="mt-3 rounded-lg border border-[#0A2920]/20 bg-[#F7F2E7]/70 p-3.5 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${badgeStyle}`}>
            {response.badge === 'Verified Cache' ? 'Câu trả lời đã kiểm tra' : response.badge === 'Guardrail' ? 'Cần kiểm tra thêm' : 'Tra cứu trên thiết bị'}
          </span>
          <span className="text-[11px] muted">{response.latencyMs} ms</span>
        </div>
        <p className="mt-2 break-words leading-relaxed text-ink">{response.answer}</p>
        {response.citations.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            {response.citations.map((c, idx) =>
              c.deepLink.targetType === 'atlas' ? (
                <Link
                  key={idx}
                  to="/atlas"
                  search={{ place: c.deepLink.id }}
                  onClick={() => setMobileOpen(false)}
                  className="inline-flex min-h-[44px] items-center rounded-md border border-[#0A2920]/30 bg-white px-3 py-2 text-xs font-semibold text-[#0A2920] no-underline hover:bg-[#0A2920] hover:text-white"
                >
                  {c.label} →
                </Link>
              ) : (
                <Link
                  key={idx}
                  to="/lesson/$id"
                  params={{ id: c.deepLink.id }}
                  onClick={() => setMobileOpen(false)}
                  className="inline-flex min-h-[44px] items-center rounded-md border border-[#0A2920]/30 bg-white px-3 py-2 text-xs font-semibold text-[#0A2920] no-underline hover:bg-[#0A2920] hover:text-white"
                >
                  {c.label} →
                </Link>
              )
            )}
          </div>
        )}
      </div>
    ) : null;

  return (
    <>
      {/* Mobile compact trigger (< 768px) -> opens clean Bottom Drawer */}
      <section
        aria-label="Hỏi đáp nhanh SGK và Atlas"
        className="qa-funnel-box no-print mt-6 rounded-xl border border-[#0A2920]/25 bg-white p-4 shadow-sm md:hidden"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#0A2920]">Hỏi đáp nhanh SGK &amp; Atlas</p>
            <p className="mt-0.5 text-xs muted">Nhập câu hỏi để tra cứu tư liệu.</p>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg bg-[#0A2920] px-4 py-2 text-xs font-semibold text-white hover:bg-[#144234]"
          >
            <Icon name="search" className="h-4 w-4" /> Mở hỏi đáp
          </button>
        </div>
        {response && (
          <p className="mt-2 line-clamp-2 rounded-lg bg-[#F7F2E7]/70 px-3 py-2 text-xs text-ink">
            <strong>{response.badge === 'Verified Cache' ? 'Câu trả lời đã kiểm tra' : response.badge === 'Guardrail' ? 'Cần kiểm tra thêm' : 'Tra cứu trên thiết bị'}:</strong> {response.answer}
          </p>
        )}
      </section>

      {/* Mobile Bottom Drawer (< 768px) */}
      {mobileOpen && (
        <div
          className="no-print fixed inset-0 z-[var(--z-drawer)] flex flex-col justify-end bg-black/50 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Ngăn kéo Hỏi đáp nhanh SGK"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileOpen(false);
          }}
        >
          <div className="flex max-h-[86dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t-2 border-[#0A2920] bg-white shadow-2xl">
            <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[#0A2920]/15 bg-[#0A2920] px-4 py-3 text-white">
              <div className="min-w-0">
                <p className="text-sm font-bold">Hỏi đáp nhanh SGK &amp; Atlas</p>
                <p className="text-[11px] text-white/80">Tra cứu theo bài học và địa danh</p>
              </div>
              <button
                type="button"
                aria-label="Đóng khung hỏi đáp"
                onClick={() => setMobileOpen(false)}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/30 text-lg font-bold text-white hover:bg-white/15"
              >
                ×
              </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
              {!response && (
                <p className="text-xs leading-relaxed muted">
                  Nhập câu hỏi về mốc năm, Chính sách kinh tế mới NEP, Xta-lin-grát, hoặc chủ quyền Quần đảo Hoàng Sa, Trường Sa để tra cứu tức thì không tốn phí API.
                </p>
              )}
              {renderResult()}
            </div>

            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="shrink-0 border-t border-[#0A2920]/15 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
            >
              <div className="flex items-center gap-2">
                <input
                  type="search"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Nhập câu hỏi lịch sử / địa lí…"
                  className="field min-h-[44px] flex-1"
                />
                <button
                  type="submit"
                  disabled={busy || !question.trim()}
                  className="min-h-[44px] shrink-0 rounded-lg bg-[#0A2920] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#144234] disabled:opacity-45"
                >
                  {busy ? 'Đang tìm…' : 'Gửi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Desktop & iPad inline card (>= 768px) */}
      <section
        aria-label="Hỏi đáp nhanh SGK và Atlas"
        className="qa-funnel-box no-print mt-6 hidden rounded-xl border border-[#0A2920]/25 bg-white p-4 shadow-sm md:block"
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
          <label className="flex-1">
            <span className="text-xs font-semibold text-[#0A2920]">
              Hỏi đáp nhanh SGK &amp; Atlas
            </span>
            <div className="relative mt-1.5">
              <Icon name="search" className="icon pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 muted" />
              <input
                type="search"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Hỏi nhanh về mốc năm, sự kiện, NEP, Xta-lin-grát, Hoàng Sa, Trường Sa…"
                className="field min-h-[44px] !pl-9"
              />
            </div>
          </label>
          <button
            type="submit"
            disabled={busy || !question.trim()}
            className="min-h-[44px] rounded-lg bg-[#0A2920] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#144234] disabled:opacity-45"
          >
            {busy ? 'Đang tra cứu…' : 'Tra cứu'}
          </button>
        </form>
        {renderResult()}
      </section>
    </>
  );
}
