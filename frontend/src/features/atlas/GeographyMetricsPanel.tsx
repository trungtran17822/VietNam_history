/**
 * Interactive Grade 9 Geography SVG Data Visualizer (0 chart libraries, 100% grounded in `atlas.json`).
 * Renders responsive pure-SVG comparison charts from `metricsTables[]`, regional stats, and
 * sovereignty-locked Quần đảo Hoàng Sa & Quần đảo Trường Sa quick links beside the Atlas map.
 */
import { useEffect, useState } from 'react';
import type { CompiledAtlas } from '@schemas/index';
import { loadCompiledAtlas } from '../../data/contentLoader';

const KIND_LABELS: Record<string, string> = {
  'di-tich': 'Di tích',
  'danh-thang': 'Danh thắng',
  'chien-truong': 'Chiến trường',
  unesco: 'Di sản UNESCO',
  'kinh-do': 'Kinh đô cổ'
};

export function GeographyMetricsPanel({
  onSelectPlace,
  onSelectRegion,
  onClose
}: {
  onSelectPlace: (id: string) => void;
  onSelectRegion: (region: string) => void;
  onClose: () => void;
}) {
  const [atlas, setAtlas] = useState<CompiledAtlas | null>(null);
  const [view, setView] = useState<'regions' | 'kinds' | 'sovereignty'>('regions');

  useEffect(() => {
    let active = true;
    loadCompiledAtlas()
      .then((data) => {
        if (active) setAtlas(data);
      })
      .catch(() => {
        if (active) setAtlas(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const regionTable = atlas?.metricsTables.find((t) => t.id === 'atlas-region-distribution') ?? null;
  const kindTable = atlas?.metricsTables.find((t) => t.id === 'atlas-kind-distribution') ?? null;

  return (
    <aside
      aria-label="Biểu đồ số liệu Địa lí lớp 9 từ Atlas"
      className="fixed inset-x-3 bottom-3 z-[var(--z-drawer)] flex max-h-[80dvh] flex-col overflow-hidden rounded-2xl border-2 border-[#0A2920] bg-white text-ink shadow-2xl md:inset-x-auto md:bottom-auto md:right-4 md:top-16 md:w-[26rem] md:max-h-[calc(100vh-9rem)]"
    >
      <header className="flex shrink-0 items-center justify-between gap-2 bg-[#0A2920] px-4 py-3 text-white">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#E6C77A]">
            Địa lí 9 · Số liệu kiểm chứng từ Atlas
          </p>
          <h2 className="truncate font-serif text-base font-bold">So sánh Vùng miền &amp; Biển đảo</h2>
        </div>
        <button
          type="button"
          aria-label="Đóng bảng số liệu Địa lí 9"
          onClick={onClose}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/30 text-lg font-bold text-white hover:bg-white/15"
        >
          ×
        </button>
      </header>

      <div className="flex shrink-0 gap-1.5 border-b border-[#0A2920]/15 bg-[#F7F9F8] p-2.5">
        {(
          [
            ['regions', '3 Vùng miền'],
            ['kinds', '127 Địa danh'],
            ['sovereignty', 'Hoàng Sa – Trường Sa']
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setView(id)}
            className={`min-h-[44px] flex-1 rounded-lg px-2 py-2 text-xs font-semibold transition-colors ${
              view === id
                ? 'bg-[#0A2920] text-white'
                : 'border border-[#0A2920]/20 bg-white text-[#0A2920] hover:bg-[#0A2920]/5'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4 text-xs">
        {!atlas ? (
          <p className="py-6 text-center muted">Đang nạp số liệu từ `atlas.json`…</p>
        ) : view === 'regions' && regionTable ? (
          <div>
            <p className="font-semibold text-[#0A2920]">{regionTable.title}</p>
            <p className="mt-0.5 text-[11px] muted">
              Chạm tên vùng để lọc nhanh trên bản đồ Atlas Việt Nam.
            </p>
            <svg
              viewBox="0 0 380 185"
              className="mt-3 h-auto w-full"
              role="img"
              aria-label={regionTable.title}
            >
              {regionTable.rows.map((row, idx) => {
                const region = String(row.region ?? '');
                const provs = Number(row.provinceCount ?? 0);
                const lms = Number(row.landmarkCount ?? 0);
                const maxLm = Math.max(1, ...regionTable.rows.map((r) => Number(r.landmarkCount ?? 0)));
                const lmWidth = Math.round((lms / maxLm) * 210);
                const provWidth = Math.round((provs / maxLm) * 210);
                const y = 12 + idx * 56;
                return (
                  <g key={region}>
                    <text x="4" y={y + 16} fontSize="12" fontWeight="700" fill="#0A2920">
                      {region}
                    </text>
                    <rect x="86" y={y + 2} width={lmWidth} height="16" rx="4" fill="#0A2920" />
                    <text x={92 + lmWidth} y={y + 14} fontSize="11" fontWeight="700" fill="#0A2920">
                      {lms} địa danh
                    </text>
                    <rect x="86" y={y + 22} width={Math.max(18, provWidth)} height="12" rx="3" fill="#C59B47" />
                    <text x={92 + Math.max(18, provWidth)} y={y + 32} fontSize="10" fontWeight="600" fill="#5A4519">
                      {provs} tỉnh/TP
                    </text>
                  </g>
                );
              })}
            </svg>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {regionTable.rows.map((row) => {
                const region = String(row.region ?? '');
                const provs = Number(row.provinceCount ?? 0);
                const lms = Number(row.landmarkCount ?? 0);
                const density = provs > 0 ? (lms / provs).toFixed(1) : '0';
                return (
                  <button
                    key={region}
                    type="button"
                    onClick={() => onSelectRegion(region)}
                    className="min-h-[44px] rounded-xl border border-[#0A2920]/20 bg-[#F7F9F8] p-2.5 text-left transition-colors hover:border-[#0A2920] hover:bg-[#0A2920]/5"
                  >
                    <p className="font-bold text-[#0A2920]">{region}</p>
                    <p className="mt-0.5 text-[11px] muted">{density} địa danh/tỉnh</p>
                  </button>
                );
              })}
            </div>
            <p className="mt-3 text-[10px] muted">Nguồn kiểm chứng: {regionTable.source}</p>
          </div>
        ) : view === 'kinds' && kindTable ? (
          <div>
            <p className="font-semibold text-[#0A2920]">{kindTable.title}</p>
            <svg
              viewBox="0 0 380 190"
              className="mt-3 h-auto w-full"
              role="img"
              aria-label={kindTable.title}
            >
              {kindTable.rows.map((row, idx) => {
                const kind = String(row.kind ?? '');
                const count = Number(row.count ?? 0);
                const maxVal = Math.max(1, ...kindTable.rows.map((r) => Number(r.count ?? 0)));
                const barW = Math.max(16, Math.round((count / maxVal) * 210));
                const y = 10 + idx * 35;
                return (
                  <g key={kind}>
                    <text x="4" y={y + 16} fontSize="11.5" fontWeight="600" fill="#0A2920">
                      {KIND_LABELS[kind] ?? kind}
                    </text>
                    <rect x="108" y={y + 3} width={barW} height="18" rx="4" fill={idx % 2 === 0 ? '#0A2920' : '#1D5B47'} />
                    <text x={115 + barW} y={y + 16} fontSize="11" fontWeight="700" fill="#0A2920">
                      {count}
                    </text>
                  </g>
                );
              })}
            </svg>
            <p className="mt-2 text-[10px] muted">
              Tổng cộng: {atlas.landmarks.length} địa danh trên {atlas.provinces.length} tỉnh/thành · Nguồn: {kindTable.source}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {[atlas.sovereigntyLock.hoangSa, atlas.sovereigntyLock.truongSa].map((arch) => (
              <div key={arch.id} className="rounded-xl border border-[#C59B47]/60 bg-[#F7F2E7]/65 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-[#0A2920]">{arch.name}</p>
                    <p className="text-[11px] font-medium text-[#6E4F1D]">
                      Tọa độ nhãn chuẩn: {arch.coords[0]}°B, {arch.coords[1]}°Đ · {arch.islands.length} đảo tiêu biểu
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectPlace(arch.id)}
                    className="min-h-[44px] shrink-0 rounded-lg bg-[#0A2920] px-3 py-2 text-xs font-semibold text-white hover:bg-[#144234]"
                  >
                    Xem vị trí
                  </button>
                </div>
                <p className="mt-2 leading-relaxed text-ink">{arch.details.summary}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
