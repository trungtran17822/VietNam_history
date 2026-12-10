/**
 * Compact 3-Tier QA Funnel Box (`enableQaFunnel`) embedded inside LessonPage.
 * Displays explicit source tier badges (`Edge-AI Tier 1` | `Verified Cache` | `Guardrail`),
 * grounded citations, and direct deep-link buttons to jump to the matching lesson/Atlas place.
 */
import { Link } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { isFeatureEnabled } from '../config/featureFlags';
import { workerClient } from '@packages/edge-ai/workerClient';
import { askQaFunnel, type QaResponse } from '@packages/qa-gateway/index';
import { Icon } from './ui';

export function QaFunnelBox({ lessonId }: { lessonId: string }) {
  const enabled = isFeatureEnabled('enableQaFunnel');
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [response, setResponse] = useState<QaResponse | null>(null);

  if (!enabled) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setBusy(true);
    try {
      workerClient.configure({ indexUrl: `${import.meta.env.BASE_URL}compiled/semantic-index.json` });
      const res = await askQaFunnel(question.trim(), { lessonId, remoteEndpoint: '/api/qa-rag' });
      setResponse(res);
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

  return (
    <section
      aria-label="Hỏi đáp nhanh 3 tầng chuẩn SGK"
      className="mt-6 rounded-xl border border-[#0A2920]/25 bg-white p-4 shadow-sm"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
        <label className="flex-1">
          <span className="text-xs font-semibold text-[#0A2920]">
            Hỏi đáp nhanh SGK & Atlas (Phễu 3 tầng: Edge-AI Tier 1 · Verified Cache · Guardrail)
          </span>
          <div className="relative mt-1.5">
            <Icon name="search" className="icon pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 muted" />
            <input
              type="search"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Hỏi nhanh về mốc năm, sự kiện, NEP, Xta-lin-grát, Hoàng Sa, Trường Sa…"
              className="field !pl-9"
            />
          </div>
        </label>
        <button
          type="submit"
          disabled={busy || !question.trim()}
          className="rounded-lg bg-[#0A2920] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#144234] disabled:opacity-45"
        >
          {busy ? 'Đang tra cứu…' : 'Tra cứu 0đ'}
        </button>
      </form>

      {response && (
        <div className="mt-3 rounded-lg border border-[#0A2920]/20 bg-[#F7F2E7]/70 p-3.5 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${badgeStyle}`}>
              {response.badge}
            </span>
            <span className="text-[11px] muted">{response.latencyMs} ms</span>
          </div>
          <p className="mt-2 leading-relaxed text-ink">{response.answer}</p>
          {response.citations.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {response.citations.map((c, idx) =>
                c.deepLink.targetType === 'atlas' ? (
                  <Link
                    key={idx}
                    to="/atlas"
                    search={{ place: c.deepLink.id }}
                    className="rounded-md border border-[#0A2920]/30 bg-white px-2.5 py-1 text-xs font-semibold text-[#0A2920] no-underline hover:bg-[#0A2920] hover:text-white"
                  >
                    {c.label} →
                  </Link>
                ) : (
                  <Link
                    key={idx}
                    to="/lesson/$id"
                    params={{ id: c.deepLink.id }}
                    className="rounded-md border border-[#0A2920]/30 bg-white px-2.5 py-1 text-xs font-semibold text-[#0A2920] no-underline hover:bg-[#0A2920] hover:text-white"
                  >
                    {c.label} →
                  </Link>
                )
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
