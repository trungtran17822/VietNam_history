import { CheckCircle2, Cpu, FileSearch, ShieldCheck, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';

const PROCESSING_STEPS = [
  { id: 'parse', label: 'Đọc & cấu trúc hóa nội dung', icon: FileSearch },
  { id: 'build', label: 'Tự dựng giai đoạn, câu hỏi & Sa bàn 3D', icon: Cpu },
  { id: 'verify', label: 'Quét Cổng kiểm duyệt SGK & chủ quyền', icon: ShieldCheck },
  { id: 'pack', label: 'Đóng gói bản nháp sẵn sàng duyệt', icon: Sparkles }
] as const;

export function DraftProcessingView({
  sourceLabel,
  onFinished
}: {
  sourceLabel: string;
  onFinished: () => void;
}) {
  const [stepIdx, setStepIdx] = useState(0);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      setStepIdx(PROCESSING_STEPS.length);
      const t = setTimeout(onFinished, 20);
      return () => clearTimeout(t);
    }

    const timers = [
      setTimeout(() => setStepIdx(1), 170),
      setTimeout(() => setStepIdx(2), 350),
      setTimeout(() => setStepIdx(3), 530),
      setTimeout(() => {
        setStepIdx(4);
        onFinished();
      }, 720)
    ];

    return () => {
      for (const t of timers) clearTimeout(t);
    };
  }, [onFinished]);

  return (
    <section
      id="draft-processing-view"
      aria-live="polite"
      className="mx-auto my-8 max-w-2xl rounded-2xl border-2 border-[#C8A96A] bg-[#F7F3EA] p-6 shadow-sm sm:p-8"
    >
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0A2920] text-[#E6C77A]">
          <Sparkles className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="font-body text-xs font-bold uppercase tracking-wider text-[#0A2920]/75">
            Đang biên soạn ngoại tuyến · 0đ API
          </p>
          <h2 className="font-heading text-xl font-bold text-[#0A2920]">
            Tự động dựng bản nháp bài giảng
          </h2>
        </div>
      </div>

      <p className="mt-3 text-sm text-[#4A433A]">
        Nguồn đầu vào: <strong className="text-[#0A2920]">{sourceLabel}</strong>
      </p>

      <ol className="mt-5 space-y-2.5">
        {PROCESSING_STEPS.map((item, idx) => {
          const IconComp = item.icon;
          const done = stepIdx > idx;
          const active = stepIdx === idx;
          return (
            <li
              key={item.id}
              className={`flex items-center gap-3 rounded-xl border px-3.5 py-3 text-sm transition-colors ${
                done
                  ? 'border-emerald-700/35 bg-emerald-50 text-emerald-950'
                  : active
                    ? 'border-[#0A2920] bg-white font-semibold text-[#0A2920]'
                    : 'border-[#C8A96A]/45 bg-white/60 text-[#6B6256]'
              }`}
            >
              {done ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
              ) : (
                <IconComp className="h-4 w-4 shrink-0 text-[#0A2920]" aria-hidden="true" />
              )}
              <span>{item.label}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
