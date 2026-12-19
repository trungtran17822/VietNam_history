import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

// Glyph check for Vietnamese diacritics in the local 3-tier font files (no login needed).
export const Route = createFileRoute('/fonttest')({ component: FontTest });

const SAMPLE = 'Đại thắng mùa xuân Kỷ Dậu 1789 · Ngọc Hồi – Đống Đa · ă â đ ê ô ơ ư · ầ ẩ ẫ ấ ậ · ợ ữ ỹ ỵ ự';

const FONT_CHECKS: ReadonlyArray<{ family: string; weights: readonly number[] }> = [
  { family: 'Lora', weights: [600, 700] },
  { family: 'Be Vietnam Pro', weights: [400, 500, 600] },
  { family: 'Source Serif 4', weights: [400, 600] }
];

function FontTest() {
  const [status, setStatus] = useState<string[]>([]);
  useEffect(() => {
    const checks = FONT_CHECKS.flatMap(({ family, weights }) =>
      weights.map(async (weight) => {
        const faces = await document.fonts.load(`${weight} 16px "${family}"`, SAMPLE).catch(() => []);
        return `${family} ${weight}: ${faces.length >= 2 ? 'đã tải' : 'chưa tải'}`;
      })
    );
    void Promise.all(checks).then(setStatus);
  }, []);
  return (
    <main id="view-fonttest" className="app-view active mx-auto max-w-5xl px-4 py-10">
      <h1 className="t-2xl font-bold">Kiểm tra hệ phông chữ tiếng Việt 3 tầng</h1>
      <ul className="mt-3 grid gap-1 t-sm sm:grid-cols-2" aria-live="polite">
        {status.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
      {(
        [
          { cls: 'font-heading', title: 'Tiêu đề · Lora (600, 700)', weights: [600, 700] },
          { cls: 'font-body', title: 'Giao diện · Be Vietnam Pro (400, 500, 600)', weights: [400, 500, 600] },
          { cls: 'font-article font-content', title: 'Nội dung đọc · Source Serif 4 (400, 600)', weights: [400, 600] }
        ] as const
      ).map(({ cls, title, weights }) => (
        <section key={cls} className="mt-8">
          <h2 className="t-lg font-semibold">{title}</h2>
          {weights.map((weight) =>
            [16, 22, 32].map((size) => (
              <p key={`${weight}-${size}`} className={`${cls} mt-2`} style={{ fontWeight: weight, fontSize: size }}>
                {weight}/{size}px · {SAMPLE}
              </p>
            ))
          )}
        </section>
      ))}
    </main>
  );
}
