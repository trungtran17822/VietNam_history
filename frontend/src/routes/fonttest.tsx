import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

// Glyph check for Vietnamese diacritics in the local Noto files (no login needed).
export const Route = createFileRoute('/fonttest')({ component: FontTest });

const SAMPLE = 'Đại thắng mùa xuân Kỷ Dậu 1789 · Ngọc Hồi – Đống Đa · ă â đ ê ô ơ ư · ầ ẩ ẫ ấ ậ · ợ ữ ỹ ỵ ự';

function FontTest() {
  const [status, setStatus] = useState<string[]>([]);
  useEffect(() => {
    const checks = ['Noto Serif', 'Noto Sans'].flatMap((family) =>
      [400, 600, 700].map(async (weight) => {
        const faces = await document.fonts.load(`${weight} 16px "${family}"`, SAMPLE).catch(() => []);
        return `${family} ${weight}: ${faces.length >= 2 ? 'đã tải' : 'chưa tải'}`;
      })
    );
    void Promise.all(checks).then(setStatus);
  }, []);
  return (
    <main id="view-fonttest" className="app-view active mx-auto max-w-5xl px-4 py-10">
      <h1 className="t-2xl font-bold">Kiểm tra phông chữ tiếng Việt</h1>
      <ul className="mt-3 grid gap-1 t-sm sm:grid-cols-2" aria-live="polite">{status.map((s) => <li key={s}>{s}</li>)}</ul>
      {(['font-heading', 'font-body', 'font-content'] as const).map((family) => (
        <section key={family} className="mt-8">
          <h2 className="t-lg font-semibold">{family === 'font-heading' ? 'Tiêu đề · Noto Serif' : family === 'font-body' ? 'Giao diện · Noto Sans' : 'Nội dung · Noto Serif'}</h2>
          {[400, 600, 700].map((weight) =>
            [16, 22, 32].map((size) => (
              <p key={`${weight}-${size}`} className={`${family} mt-2`} style={{ fontWeight: weight, fontSize: size }}>
                {weight}/{size}px · {SAMPLE}
              </p>
            ))
          )}
        </section>
      ))}
    </main>
  );
}
