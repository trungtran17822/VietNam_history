// Pieces the atlas views share: kind marks, the credit, the lesson links and the place card. No map code (no scene.ts, no three.js), so the
// illustration atlas can use them without loading the 3D map; the 3D AtlasView (on hold) uses them too.
import { MountainSnow } from 'lucide-react';
import { Link } from '@tanstack/react-router';
import { useEffect, useMemo, useState, type ReactNode, type RefObject } from 'react';
import type { KnowledgeGraphNode } from '@schemas/index';
import { Icon } from '../../components/ui';
import { loadCompiledKnowledgeGraph } from '../../data/contentLoader';
import { currentUser } from '../../lib/auth';
import { getAllLessons, isVisibleForStudent } from '../../lib/storage';
import { ARCHIPELAGOS, ARCHIPELAGO_DETAILS, KIND_COLORS, KIND_LABEL, LANDMARKS, PROVINCES, REGIONS } from './places';
import type { BattleEvent, Kind, Source } from './search';

// CS-06A: the photo set is local (frontend/public/atlas/photos, built by scripts/atlas/photos.mjs) and listed in
// content/atlas/photos.json with author and licence. Nothing is fetched from Wikimedia at runtime: a place without
// local photos shows the illustration crop instead, so a weak or offline network never leaves a blank frame.
import photoManifest from '../../content/atlas/photos.json';

export type LocalPhoto = { src: string; author: string; license: string; source: string };
const PHOTOS = photoManifest as Record<string, LocalPhoto[]>;
const BASE = import.meta.env.BASE_URL;

/** The local photos of a place (landmark, archipelago or province), with their credit. */
export function localPhotos(id: string): LocalPhoto[] {
  return (PHOTOS[id] ?? []).map((p) => ({ ...p, src: `${BASE}${p.src}` }));
}

/** Warms the browser cache for a place's photos (hover, focus, or the search list): no layout, no fetch on click. */
export function preloadPhotos(id: string) {
  for (const p of localPhotos(id)) {
    const img = new Image();
    img.decoding = 'async';
    img.src = p.src;
  }
}

export const NOTICE = 'Nội dung minh họa, chưa được chuyên gia duyệt.';
export const unitTitle = (id: string) => {
  const p = PROVINCES.find((x) => x.id === id);
  return p ? `${p.type === 'thanh-pho' ? 'Thành phố' : 'Tỉnh'} ${p.name}` : '';
};

// Same silhouettes as the 3D markers, so the legend works without colour.
const SHAPES: Record<Kind, string> = {
  'chien-truong': 'M2 3h8L6 10.5z',
  'kinh-do': 'M3.5 1.7h5L11 6l-2.5 4.3h-5L1 6z',
  unesco: 'M6 1l5 5-5 5-5-5z',
  'di-tich': 'M2 2h8v8H2z',
  'danh-thang': 'M6 1.5L10.5 10h-9z',
};
export function KindMark({ kind }: { kind: Kind }) {
  const [v, f] = KIND_COLORS[kind];
  return (
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" className="flex-none">
      <path d={SHAPES[kind]} fill={`var(${v}, ${f})`} />
    </svg>
  );
}

// ODbL: the borders and islands are an OpenStreetMap derivative, so the credit stays visible.
export function Attribution({ className }: { className: string }) {
  return (
    <p className={`t-xs text-notice-ink ${className}`}>
      Bản đồ © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors, Natural Earth, SRTM
    </p>
  );
}

export function ProvinceList({ onChoose }: { onChoose: (id: string) => void }) {
  return (
    <details className="mt-4 rule-top pt-3">
      <summary className="cursor-pointer font-semibold">34 tỉnh, thành phố và hai quần đảo</summary>
      {REGIONS.map((region) => (
        <div key={region} className="mt-3">
          <h2 className="t-sm font-semibold muted">{region}</h2>
          <ul className="mt-1 grid grid-cols-2 gap-x-2">
            {PROVINCES.filter((p) => p.region === region).map((p) => (
              <li key={p.id}>
                <button type="button" className="w-full rounded-md px-2 py-1.5 text-left t-sm hover:bg-silk" onClick={() => onChoose(p.id)}>
                  {p.name}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <ul className="mt-3 grid grid-cols-2 gap-x-2">
        {ARCHIPELAGOS.map((a) => (
          <li key={a.id}>
            <button type="button" className="w-full rounded-md px-2 py-1.5 text-left t-sm hover:bg-silk" onClick={() => onChoose(a.id)}>
              {a.name}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

// Both directions: a landmark's lessonIds and lessons that list one of `ids` in atlasPlaceIds.
// Students only see lessons that are published to them.
export function lessonsFor(ids: string[], lessonIds: string[] = []) {
  const user = currentUser();
  return getAllLessons().filter(
    (x) => (lessonIds.includes(x.id) || x.atlasPlaceIds?.some((p) => ids.includes(p))) && (user?.role === 'teacher' || isVisibleForStudent(x))
  );
}

export function LessonLinks({ lessons }: { lessons: ReturnType<typeof lessonsFor> }) {
  if (!lessons.length) return null;
  return (
    <div className="atlas-lessons mt-4 flex flex-col gap-2">
      {lessons.map((x) => (
        <Link key={x.id} to="/lesson/$id" params={{ id: x.id }} className="btn btn-primary justify-start text-left shadow-sm ring-1 ring-[#C59B47]/50">
          <Icon name="book" /> Mở bài giảng liên quan: {x.title}
        </Link>
      ))}
    </div>
  );
}

export function PlaceCard({ id, headingRef, onBack, onChoose, picture }: { id: string; headingRef: RefObject<HTMLHeadingElement | null>; onBack: () => void; onChoose: (id: string) => void; picture?: ReactNode }) {
  const landmark = LANDMARKS.find((l) => l.id === id);
  const unit = PROVINCES.find((p) => p.id === id);
  const arch = ARCHIPELAGOS.find((a) => a.id === id);
  const back = (
    <button type="button" className="btn btn-quiet btn-sm -ml-2.5" onClick={onBack}>
      <Icon name="back" /> Danh sách
    </button>
  );
  if (!landmark && !unit && !arch) return <div>{back}<p className="mt-2">Không tìm thấy địa danh này.</p></div>;

  if (arch) {
    return (
      <article>
        {back}
        {picture}
        <p className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-[#C59B47]/60 bg-[#F7F2E7] px-2.5 py-0.5 text-xs font-semibold text-[#6E4F1D]">
          <Icon name="map" className="h-3 w-3" /> Chủ quyền biển đảo
        </p>
        <h2 ref={headingRef} tabIndex={-1} className="mt-1.5 font-heading t-xl font-bold text-ink">{arch.name}</h2>
        <p className="t-sm muted">Quần đảo · thuộc {unitTitle(arch.provinceId)}</p>
        <h3 className="mt-3 t-sm font-semibold">Một số đảo</h3>
        <p className="t-sm">{arch.islands.map((i) => i.name).join(', ')}</p>
        <LessonLinks lessons={lessonsFor([arch.id])} />
      </article>
    );
  }

  if (unit) {
    const inside = LANDMARKS.filter((l) => l.provinceId === unit.id);
    return (
      <article>
        {back}
        {picture}
        <h2 ref={headingRef} tabIndex={-1} className="mt-1.5 font-heading t-xl font-bold text-ink">{unit.name}</h2>
        <p className="t-sm muted">{unit.type === 'thanh-pho' ? 'Thành phố' : 'Tỉnh'} · {unit.region}</p>
        {ARCHIPELAGOS.filter((a) => a.provinceId === unit.id).map((a) => (
          <p key={a.id} className="mt-2 t-sm">Bao gồm <button type="button" className="font-semibold text-action underline underline-offset-3" onClick={() => onChoose(a.id)}>{a.name}</button>.</p>
        ))}
        <LessonLinks lessons={lessonsFor([unit.id, ...inside.map((l) => l.id)], inside.flatMap((l) => l.lessonIds ?? []))} />
        <h3 className="mt-3 t-sm font-semibold">{inside.length ? `Địa danh trong atlas (${inside.length})` : 'Chưa có địa danh nào trong atlas'}</h3>
        <ul className="mt-1">
          {inside.map((l) => (
            <li key={l.id}>
              <button type="button" className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-silk" onClick={() => onChoose(l.id)}>
                <KindMark kind={l.kind} /> {l.name}
              </button>
            </li>
          ))}
        </ul>
      </article>
    );
  }

  const l = landmark!;
  return (
    <article>
      {back}
      {picture}
      <p className="mt-2 flex flex-wrap items-center gap-1.5 t-xs">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C59B47]/60 bg-[#F7F2E7] px-2.5 py-0.5 font-semibold text-ink"><KindMark kind={l.kind} /> {KIND_LABEL[l.kind]}</span>
        {l.tags?.map((t) => <span key={t} className="rounded-full bg-silk px-2 py-0.5 muted">{KIND_LABEL[t]}</span>)}
        {l.era && <span className="rounded-full bg-silk px-2 py-0.5 font-medium text-ink/80">{l.era}</span>}
      </p>
      <h2 ref={headingRef} tabIndex={-1} className="mt-1.5 font-heading t-xl font-bold text-ink">{l.name}</h2>
      <p className="t-sm muted">
        <button type="button" className="underline underline-offset-3 hover:text-ink" onClick={() => onChoose(l.provinceId)}>{unitTitle(l.provinceId)}</button>
      </p>
      <p className="mt-3 font-content leading-relaxed">{l.summary}</p>
      {l.coordsNote && <p className="mt-2 t-xs muted">Vị trí: {l.coordsNote}</p>}
      <LessonLinks lessons={lessonsFor([l.id], l.lessonIds)} />
      <h3 className="mt-4 t-sm font-semibold">Nguồn</h3>
      <ul className="mt-1 space-y-1 t-xs">
        {l.sources.map((s) => (
          <li key={s.url}>
            <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> <span className="muted">({s.license})</span>
          </li>
        ))}
      </ul>
    </article>
  );
}

/** Contained, scrollable Giấy Dó Heritage Modal for Atlas landmarks, provinces & archipelagos. */
export function AtlasDetailModal({
  inline = false,
  id,
  onClose,
  onChoose,
}: {
  inline?: boolean;
  id: string;
  onClose: () => void;
  onChoose: (id: string) => void;
}) {
  const landmark = LANDMARKS.find((l) => l.id === id);
  const unit = PROVINCES.find((p) => p.id === id);
  const arch = ARCHIPELAGOS.find((a) => a.id === id);
  const archInfo = arch ? ARCHIPELAGO_DETAILS[arch.id] : undefined;

  const start = inline ? Math.floor(localPhotos(id).length / 2) : 0;
  const [selectedIdx, setSelectedIdx] = useState(start);
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});
  const [zoomedUrl, setZoomedUrl] = useState<string | null>(null);

  useEffect(() => {
    setSelectedIdx(start);
    setFailedUrls({});
    setZoomedUrl(null);
  }, [id, start]);

  useEffect(() => {
    if (!zoomedUrl) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setZoomedUrl(null);
      }
    };
    document.addEventListener('keydown', dismiss, true);
    return () => document.removeEventListener('keydown', dismiss, true);
  }, [zoomedUrl]);

  const title = landmark?.name ?? arch?.name ?? unit?.name ?? '';
  // Local photos only (CS-06A): the place's own set, else the landmarks of its province, else none.
  const photos = useMemo(() => {
    const own = localPhotos(id);
    if (own.length || !unit) return own;
    return LANDMARKS.filter((l) => l.provinceId === unit.id).flatMap((l) => localPhotos(l.id)).slice(0, 4);
  }, [id, unit]);
  // A photo that fails to load is dropped from the list (a broken file never leaves a blank frame).
  const validPhotos = photos.filter((p) => !failedUrls[p.src]);

  const subtitle = landmark
    ? unitTitle(landmark.provinceId)
    : arch
      ? `Quần đảo · thuộc ${unitTitle(arch.provinceId)}`
      : `${unit?.type === 'thanh-pho' ? 'Thành phố' : 'Tỉnh'} · ${unit?.region}`;

  const battles: BattleEvent[] = landmark?.battles ?? archInfo?.battles ?? [];
  const sources: Source[] = landmark?.sources ?? archInfo?.sources ?? [];
  const summary = landmark?.summary ?? archInfo?.summary ?? '';

  const activePhoto = validPhotos[Math.min(selectedIdx, Math.max(0, validPhotos.length - 1))];
  const activeUrl = activePhoto?.src;
  // lessonsFor reads the ~3 MB lesson store: once per place, not on every render (photo picks, graph load).
  const lessons = useMemo(
    () =>
      landmark
        ? lessonsFor([landmark.id], landmark.lessonIds)
        : arch
          ? lessonsFor([arch.id])
          : (() => {
              if (!unit) return [];
              const inside = LANDMARKS.filter((l) => l.provinceId === unit.id);
              return lessonsFor([unit.id, ...inside.map((l) => l.id)], inside.flatMap((l) => l.lessonIds ?? []));
            })(),
    [id], // landmark, arch and unit are looked up from `id`
  );

  const [linkedKgEvents, setLinkedKgEvents] = useState<KnowledgeGraphNode[]>([]);

  useEffect(() => {
    let active = true;
    loadCompiledKnowledgeGraph()
      .then((kg) => {
        if (!active) return;
        const matchIds = new Set<string>([id]);
        if (landmark) matchIds.add(landmark.provinceId);
        if (arch) matchIds.add(arch.provinceId);

        const locationNodeIds = new Set(
          kg.nodes
            .filter(
              (n) =>
                (n.deepLink.targetType === 'atlas' && matchIds.has(n.deepLink.id)) ||
                (n.tags ?? []).some((t) => matchIds.has(t))
            )
            .map((n) => n.id)
        );
        const nodeById = new Map(kg.nodes.map((n) => [n.id, n]));
        const related: KnowledgeGraphNode[] = [];
        const seen = new Set<string>();

        for (const edge of kg.edges) {
          let other: KnowledgeGraphNode | undefined;
          if (locationNodeIds.has(edge.source)) other = nodeById.get(edge.target);
          else if (locationNodeIds.has(edge.target)) other = nodeById.get(edge.source);
          if (other && other.type !== 'location' && !seen.has(other.id)) {
            seen.add(other.id);
            related.push(other);
          }
        }
        setLinkedKgEvents(related.slice(0, 5));
      })
      .catch(() => {
        if (active) setLinkedKgEvents([]);
      });
    return () => {
      active = false;
    };
  }, [id, landmark, arch]);

  if (!landmark && !unit && !arch) return null;

  const gallery = (
    <section className="atlas-gallery" aria-label="Thư viện ảnh chụp thực tế">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[#7A5C3E]">Ảnh tư liệu ({validPhotos.length})</h3>
        {/* CS-06B: a place whose photo set a person has checked says so; the rest are fetched from Wikidata/Commons. */}
        {validPhotos.length > 0 && (
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${landmark?.verifiedImage ? 'bg-[#4F6355]/15 text-[#3d4f43]' : 'bg-[#C59B47]/15 text-[#6E4F1D]'}`}>
            {landmark?.verifiedImage ? 'Ảnh đã kiểm duyệt' : 'Ảnh chưa kiểm duyệt'}
          </span>
        )}
      </div>
      <div className="atlas-photo mt-2.5 overflow-hidden rounded-lg border border-[#C59B47]/65 bg-[#EFE6D5] p-2">
        {activeUrl ? (
          <div className="relative">
            {inline && <span className="aw-seal" aria-hidden="true"><MountainSnow /></span>}
            <img
              src={activeUrl}
              alt={`${title} — ảnh thực tế ${selectedIdx + 1}`}
              referrerPolicy="no-referrer"
              className="aspect-video w-full rounded object-cover"
              onError={() => setFailedUrls((prev) => ({ ...prev, [activeUrl]: true }))}
            />
            <button
              type="button"
              className="absolute top-2 right-2 rounded-full border border-[#C59B47]/80 bg-[#1b130e]/80 px-3 py-1 text-xs font-semibold text-[#F7F2E7] shadow-md hover:bg-[#1b130e]"
              onClick={() => setZoomedUrl(activeUrl)}
            >
              Phóng to toàn màn hình
            </button>
            {/* Credit is part of the licence: author and licence of the photo on show. */}
            <p className="mt-1.5 text-xs muted">
              Ảnh: {activePhoto.author} · {activePhoto.license} ·{' '}
              <a href={activePhoto.source} target="_blank" rel="noreferrer" className="underline underline-offset-2">nguồn</a>
            </p>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
            <p className="text-sm font-medium text-ink/85">Địa danh này chưa có ảnh chụp thực tế trong bộ ảnh đã duyệt.</p>
          </div>
        )}
      </div>

      {validPhotos.length > 1 && (
        <div className="mt-2.5 grid grid-cols-4 gap-2">
          {validPhotos.map((p, idx) => (
            <button
              key={p.src}
              type="button"
              className={`overflow-hidden rounded-lg border-2 p-0.5 transition-all ${selectedIdx === idx ? 'border-[#9E2A22] bg-card shadow-sm' : 'border-[#C59B47]/45 bg-card/60 hover:border-[#C59B47]'}`}
              onClick={() => setSelectedIdx(idx)}
            >
              <img
                src={p.src}
                alt={`${title} góc chụp ${idx + 1}`}
                className="aspect-video w-full rounded object-cover"
                loading="lazy"
                onError={() => setFailedUrls((prev) => ({ ...prev, [p.src]: true }))}
              />
            </button>
          ))}
        </div>
      )}
    </section>
  );

  return (
    <div
      className={inline ? "aw-detail" : "fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[#0A2920]/85 p-3"}
      role="dialog"
      aria-modal={!inline}
      aria-labelledby="atlas-modal-title"
      onClick={(e) => { if (!inline && e.target === e.currentTarget) onClose(); }}
    >
      <div className={inline ? "aw-sheet" : "flex max-h-[85vh] w-[92vw] max-w-2xl flex-col overflow-hidden rounded-xl border-2 border-[#C59B47] bg-[#F7F2E7] text-ink shadow-[0_24px_60px_rgba(0,0,0,0.65)] ring-1 ring-[#C59B47]/40"}>
        {inline && gallery}
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[#C59B47]/45 bg-[#EFE6D5]/75 px-5 py-4">
          <div className="min-w-0">
            <div className="atlas-badges flex flex-wrap items-center gap-1.5 text-xs">
              {landmark && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C59B47]/70 bg-[#F7F2E7] px-2.5 py-0.5 font-semibold text-ink">
                  <KindMark kind={landmark.kind} /> {KIND_LABEL[landmark.kind]}
                </span>
              )}
              {landmark?.tags?.map((t) => (
                <span key={t} className="inline-flex items-center gap-1 rounded-full border border-[#C59B47]/50 bg-[#F7F2E7] px-2 py-0.5 font-medium text-ink">
                  <KindMark kind={t} /> {KIND_LABEL[t]}
                </span>
              ))}
              {(landmark?.heritageYear || archInfo?.heritageYear) && (
                <span className="atlas-heritage rounded-full bg-[#C59B47]/15 px-2.5 py-0.5 font-semibold text-[#6E4F1D]">
                  {landmark?.heritageYear ?? archInfo?.heritageYear}
                </span>
              )}
              {landmark?.era && <span className="rounded-full bg-card px-2 py-0.5 font-medium muted">{landmark.era}</span>}
            </div>
            <h2 id="atlas-modal-title" className="mt-1.5 font-heading text-xl font-bold leading-snug text-ink sm:text-2xl">
              {title}
            </h2>
            <p className="mt-0.5 text-sm font-medium muted">
              {landmark ? (
                <button type="button" className="min-h-[44px] py-1 underline underline-offset-3 hover:text-ink" onClick={() => onChoose(landmark.provinceId)}>
                  {subtitle}
                </button>
              ) : (
                subtitle
              )}
            </p>
          </div>
          <button
            type="button"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-[#C59B47]/60 bg-[#F7F2E7] text-xl font-bold text-ink transition-colors hover:bg-[#C59B47]/20"
            aria-label="Đóng"
            onClick={onClose}
          >
            ×
          </button>
        </header>

        {/* Scrollable Body */}
        <div className={inline ? "aw-info" : "flex-1 space-y-5 overflow-y-auto p-5"}>
          {/* 1. Overview */}
          {summary && (
            <section aria-label="Tổng quan địa danh">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#7A5C3E]">Tổng quan &amp; Giá trị Lịch sử – Văn hóa</h3>
              <p className="mt-1.5 font-content text-sm leading-relaxed text-ink/95 sm:text-[15px]">{summary}</p>
              {landmark?.coordsNote && <p className="mt-1.5 text-xs muted">Vị trí: {landmark.coordsNote}</p>}
            </section>
          )}

          {/* Province landmarks or Archipelago islands */}
          {arch && (
            <section>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#7A5C3E]">Các đảo tiêu biểu</h3>
              <p className="mt-1 text-sm text-ink/90">{arch.islands.map((i) => i.name).join(', ')}</p>
            </section>
          )}

          {unit && (
            <section>
              {ARCHIPELAGOS.filter((a) => a.provinceId === unit.id).map((a) => (
                <p key={a.id} className="mb-2 text-sm">
                  Bao gồm quần đảo <button type="button" className="font-semibold text-action underline underline-offset-3" onClick={() => onChoose(a.id)}>{a.name}</button>.
                </p>
              ))}
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#7A5C3E]">
                Địa danh trong tỉnh/thành phố ({LANDMARKS.filter((l) => l.provinceId === unit.id).length})
              </h3>
              <ul className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2">
                {LANDMARKS.filter((l) => l.provinceId === unit.id).map((l) => (
                  <li key={l.id}>
                    <button type="button" className="flex w-full items-center gap-2 rounded-lg border border-[#C59B47]/35 bg-card/70 px-3 py-2 text-left text-sm font-medium hover:bg-card" onClick={() => onChoose(l.id)}>
                      <KindMark kind={l.kind} /> <span className="truncate">{l.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* 2. Historical Battles & Military Events */}
          {battles.length > 0 && (
            <section aria-label="Các cuộc chiến lịch sử">
              <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#8C2D23]">
                <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                Các cuộc chiến &amp; Sự kiện quân sự lịch sử
              </h3>
              <div className="mt-2.5 space-y-2.5">
                {battles.map((b, idx) => (
                  <div key={idx} className="atlas-event rounded-lg border border-[#C59B47]/45 bg-card/85 px-3.5 py-2.5 shadow-xs">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h4 className="font-semibold text-ink text-sm">{b.name}</h4>
                      <span className="rounded bg-[#9E2A22]/10 px-2 py-0.5 text-xs font-bold text-[#9E2A22]">{b.period}</span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-ink/85 sm:text-sm">{b.detail}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {!inline && gallery}

          {/* Cross-linked Historical Events from Knowledge Graph */}
          {linkedKgEvents.length > 0 && (
            <section
              aria-label="Liên hệ sự kiện lịch sử tại địa danh này"
              className="rounded-xl border border-[#0A2920]/25 bg-white p-4"
            >
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#0A2920]">
                Liên hệ sự kiện lịch sử tại địa danh này
              </h3>
              <ul className="mt-2.5 space-y-2">
                {linkedKgEvents.map((ev) => (
                  <li key={ev.id} className="rounded-lg border border-[#0A2920]/15 bg-[#F7F9F8] p-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[#0A2920]">{ev.label}</span>
                      {ev.year && <span className="rounded bg-[#0A2920]/10 px-2 py-0.5 font-semibold text-[#0A2920]">{ev.year}</span>}
                    </div>
                    <p className="mt-1 font-content leading-relaxed text-ink/90">{ev.summary}</p>
                    {ev.deepLink.targetType === 'lesson' && (
                      <Link
                        to="/lesson/$id"
                        params={{ id: ev.deepLink.id }}
                        className="mt-1.5 inline-flex min-h-[44px] items-center font-semibold text-[#0A2920] underline underline-offset-2"
                      >
                        Mở bài học lịch sử liên quan →
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {zoomedUrl && (
            <div
              className="fixed inset-0 z-[var(--z-lightbox)] flex items-center justify-center bg-black/90 p-4"
              role="dialog"
              aria-label={`Ảnh phóng to: ${title}`}
              onClick={() => setZoomedUrl(null)}
            >
              <button
                type="button"
                className="absolute right-4 top-4 grid h-11 w-11 place-items-center rounded-full border border-[#C59B47] bg-[#1b130e] text-xl font-bold text-[#F7F2E7]"
                aria-label="Đóng ảnh phóng to"
                onClick={() => setZoomedUrl(null)}
              >
                ×
              </button>
              <img src={zoomedUrl} alt={title} referrerPolicy="no-referrer" className="max-h-[90vh] max-w-[94vw] rounded-lg object-contain shadow-2xl" />
            </div>
          )}

          {/* 4. Authoritative Sources */}
          {sources.length > 0 && (
            <section aria-label="Nguồn tham khảo uy tín" className="border-t border-[#C59B47]/35 pt-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#7A5C3E]">Nguồn tham khảo uy tín</h3>
              <ul className="mt-1.5 space-y-1 text-xs">
                {sources.map((s) => (
                  <li key={s.url}>
                    <a href={s.url} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-action">{s.title}</a>{' '}
                    <span className="muted">({s.license})</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* Fixed Footer */}
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[#C59B47]/45 bg-[#EFE6D5]/85 px-5 py-3">
          <div className="atlas-lessons flex flex-wrap items-center gap-2">
            {lessons.map((x) => (
              <Link key={x.id} to="/lesson/$id" params={{ id: x.id }} className="btn btn-primary btn-sm shadow-xs ring-1 ring-[#C59B47]/50">
                <Icon name="book" /> Mở bài giảng: {x.title}
              </Link>
            ))}
          </div>
          {!inline && <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>Thu nhỏ toàn cảnh</button>}
        </footer>
      </div>
    </div>
  );
}
