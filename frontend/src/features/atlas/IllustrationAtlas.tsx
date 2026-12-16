// Full-viewport 3D Perspective Atlas Việt Nam: the Vietnam relief map is radially alpha-masked
// and mounted directly onto the inner face of a 3D Đông Sơn (Ngọc Lũ) Bronze Drum pedestal,
// with zero rectangular edges, native wheel-to-cursor zoom, floating Giấy Dó search drawer,
// and a contained real-photo heritage modal.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Icon, Modal } from '../../components/ui';
import { isFeatureEnabled } from '../../config/featureFlags';
import { clusterViewportMarkers } from '@packages/motion-engine/index';
import illustration from '../../content/atlas/illustration-v2.json';
import { AtlasDetailModal, Attribution, KindMark, NOTICE, preloadPhotos, ProvinceList, unitTitle } from './AtlasParts';
import { applyDampedZoom, resolveMaxScale, useDynamicRasterHint } from './atlasTiles';
import { coverStyle, spotCentre, zoomTransform, type IllustrationManifest } from './illustration';
import { ARCHIPELAGOS, KIND_LABEL, LANDMARKS, PROVINCES, placeOf, provinceName } from './places';
import { decodeAtlasState, encodeAtlasState, filterLandmarks, KINDS, searchProvinces, type AtlasSearch, type AtlasState, type Kind } from './search';

const LazyGeographyMetricsPanel = lazy(() =>
  import('./GeographyMetricsPanel').then((m) => ({ default: m.GeographyMetricsPanel }))
);

type RegionFilter = 'ALL' | 'Bắc Bộ' | 'Trung Bộ' | 'Nam Bộ' | 'Biển đảo';
const REGION_FILTERS: Array<{ id: RegionFilter; label: string }> = [
  { id: 'ALL', label: 'Tất cả vùng' },
  { id: 'Bắc Bộ', label: 'Bắc Bộ' },
  { id: 'Trung Bộ', label: 'Trung Bộ' },
  { id: 'Nam Bộ', label: 'Nam Bộ' },
  { id: 'Biển đảo', label: 'Hoàng Sa – Trường Sa' }
];

const MANIFEST = illustration as unknown as IllustrationManifest;
const IMAGE = `${import.meta.env.BASE_URL}atlas/illustration-v2.webp`;
const CAPTION = 'Ảnh minh hoạ do AI tạo, chưa kiểm duyệt: hình dạng lãnh thổ và vị trí công trình không theo tỉ lệ địa lý.';
const STRONG = 100;
const CLUSTER_GAP = 34; // px between two 42 px markers below which they are drawn as one group
const MAX_ILLUSTRATION_SCALE = resolveMaxScale(false);

type Option = { id: string; name: string; detail: string; kind?: Kind; score: number };

/** Raised 3D Đông Sơn (Ngọc Lũ) Bronze Drum Rim SVG (~11% outer ring thickness, 88% hollow center r < 440). */
function DongSonBronzeDrumRim() {
  const lacBirds = useMemo(() => Array.from({ length: 14 }, (_, i) => (i * 360) / 14), []);
  const sawTeeth = useMemo(() => Array.from({ length: 60 }, (_, i) => i * 6), []);

  return (
    <svg viewBox="0 0 1000 1000" className="pointer-events-none absolute inset-0 z-20 size-full" aria-hidden="true">
      <defs>
        <radialGradient id="drum-ring-bezel" cx="50%" cy="50%" r="50%">
          <stop offset="86%" stopColor="#261B11" />
          <stop offset="95%" stopColor="#3B2B1B" />
          <stop offset="100%" stopColor="#1B130B" />
        </radialGradient>
        <linearGradient id="bronze-gold" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#E6C276" />
          <stop offset="50%" stopColor="#B88E42" />
          <stop offset="100%" stopColor="#7A5822" />
        </linearGradient>
        <mask id="hollow-center-mask">
          <rect width="1000" height="1000" fill="white" />
          <circle cx="500" cy="500" r="440" fill="black" />
        </mask>
      </defs>

      <g mask="url(#hollow-center-mask)">
        <circle cx="500" cy="500" r="492" fill="url(#drum-ring-bezel)" stroke="url(#bronze-gold)" strokeWidth="10" />

        {/* Outer Comb-tooth Ring (Răng cưa) */}
        <g stroke="#C59B47" strokeWidth="1.4" strokeOpacity="0.55" fill="none">
          {sawTeeth.map((deg) => (
            <polygon key={deg} points="496,16 504,16 500,28" transform={`rotate(${deg} 500 500)`} />
          ))}
        </g>

        <circle cx="500" cy="500" r="480" fill="none" stroke="#C59B47" strokeWidth="2" strokeOpacity="0.75" />

        {/* 14 Counter-Clockwise Flying Lạc Birds along the compact 11% rim */}
        <g fill="url(#bronze-gold)" fillOpacity="0.8">
          {lacBirds.map((deg) => (
            <path
              key={deg}
              d="M476,40 C488,35 498,38 508,43 L526,38 L513,48 C520,53 524,57 528,59 L509,54 C501,51 495,50 486,53 L496,45 Z"
              transform={`rotate(${deg} 500 500)`}
            />
          ))}
        </g>

        {/* Crisp 1.5px Inner Gold-Bronze Lip framing the 88% Map Basin */}
        <circle cx="500" cy="500" r="440" fill="none" stroke="#C59B47" strokeWidth="3" />
      </g>
    </svg>
  );
}

export function IllustrationAtlas({ search, onSearch }: { search: AtlasSearch; onSearch: (next: AtlasSearch, replace?: boolean) => void }) {
  const state = useMemo(() => decodeAtlasState({ ...search }), [search]);
  const [draft, setDraft] = useState({ url: state.q, value: state.q });
  const draftQuery = draft.value.trim().normalize('NFC');
  if (draft.url !== state.q) {
    setDraft({ url: state.q, value: draftQuery === state.q ? draft.value : state.q });
  }
  const query = draft.value;
  const [active, setActive] = useState(0);
  // Collapse search drawer by default on mobile (< 768px) so the 3D map is unobstructed
  const [drawerOpen, setDrawerOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [regionFilter, setRegionFilter] = useState<RegionFilter>('ALL');
  const [metricsOpen, setMetricsOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0, scale: 1 });
  // CS-06C: hotspots closer than CLUSTER_GAP px on screen are drawn as one group marker (a count), so a small
  // screen does not turn into a pile of overlapping pins. The group opens its list; every place keeps its own
  // hotspot element (hidden under the group marker), so search, links and tests still reach it.
  const [clusters, setClusters] = useState<{ id: string; left: string; top: string; ids: string[] }[]>([]);

  const [groupOpen, setGroupOpen] = useState<string | null>(null); // the group marker whose list is open
  const { willChange, beginInteraction, pulseInteraction, endInteraction } = useDynamicRasterHint(120);
  const stageRef = useRef<HTMLDivElement>(null);
  const discRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number; moved: boolean } | null>(null);
  // CS-06C: while a finger or the mouse drags, the disc follows through a GPU transform written straight to the
  // element (no React render per pointermove); the state is committed once, on release.
  const liveRef = useRef<{ x: number; y: number; scale: number } | null>(null);
  const paint = (t: { x: number; y: number; scale: number }) => {
    if (discRef.current) discRef.current.style.transform = `perspective(1450px) rotateX(${t.scale > 1.25 ? 0 : 18}deg) translate3d(${t.x}px, ${t.y}px, 0) scale(${t.scale})`;
  };
  const place = state.place;

  const update = useCallback(
    (patch: Partial<AtlasState>, replace = false) => onSearch(encodeAtlasState({ ...state, q: draftQuery, ...patch }), replace),
    [state, draftQuery, onSearch]
  );

  useEffect(() => {
    if (draftQuery === state.q) return;
    const t = setTimeout(() => onSearch(encodeAtlasState({ ...state, q: draftQuery }), true), 200);
    return () => clearTimeout(t);
  }, [draftQuery, state, onSearch]);

  const provinceRegionById = useMemo(() => new Map(PROVINCES.map((p) => [p.id, p.region])), []);
  const kinds = state.kinds;
  const options = useMemo<Option[]>(() => {
    const matchesRegion = (provinceId: string, isArch = false) => {
      if (regionFilter === 'ALL') return true;
      if (regionFilter === 'Biển đảo') return isArch;
      return !isArch && provinceRegionById.get(provinceId) === regionFilter;
    };
    const landmarks = filterLandmarks(LANDMARKS, { kinds, query }, provinceName)
      .filter(({ item }) => matchesRegion(item.provinceId, false))
      .map(({ item, score }) => ({
        score,
        id: item.id,
        name: item.name,
        kind: item.kind,
        detail: [KIND_LABEL[item.kind], item.era, provinceName(item.provinceId)].filter(Boolean).join(' · '),
      }));
    const arch = (a: (typeof ARCHIPELAGOS)[number], score: number): Option => ({
      score,
      id: a.id,
      name: a.name,
      detail: `Quần đảo · thuộc ${provinceName(a.provinceId)}`,
    });
    const visibleArchs = ARCHIPELAGOS.filter((a) => matchesRegion(a.provinceId, true));
    if (!query.trim()) return kinds.length ? landmarks : [...visibleArchs.map((a) => arch(a, 1)), ...landmarks];
    const places = searchProvinces(
      [...PROVINCES, ...ARCHIPELAGOS.map((a) => ({ id: a.id, name: a.name, type: 'tinh' as const, region: provinceName(a.provinceId) }))],
      query
    )
      .filter(({ item }) => {
        const isArch = ARCHIPELAGOS.some((a) => a.id === item.id);
        return matchesRegion(isArch ? ARCHIPELAGOS.find((a) => a.id === item.id)!.provinceId : item.id, isArch);
      })
      .slice(0, 4)
      .map(({ item, score }) =>
        ARCHIPELAGOS.some((a) => a.id === item.id)
          ? arch(ARCHIPELAGOS.find((a) => a.id === item.id)!, score)
          : { score, id: item.id, name: item.name, detail: unitTitle(item.id) }
      );
    return [...places, ...landmarks].sort((a, b) => b.score - a.score);
  }, [query, kinds, regionFilter, provinceRegionById]);

  useEffect(() => setActive(0), [options]);
  // The place a shared link opens is shown at once: warm its photos while the map settles.
  useEffect(() => { if (place) preloadPhotos(place); }, [place]);

  const filtering = Boolean(query.trim()) || state.kinds.length > 0 || regionFilter !== 'ALL';
  const lit = useMemo(() => new Set(options.filter((o) => !query.trim() || o.score >= STRONG).map((o) => o.id)), [options, query]);

  const choose = (id: string) => update({ place: id });
  const resetZoom = useCallback(() => {
    setPan({ x: 0, y: 0, scale: 1 });
    setGroupOpen(null);
    if (place) update({ place: undefined });
  }, [place, update]);

  // Native non-passive wheel listener: prevents page scrolling and zooms cleanly around the cursor
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (place) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const factor = e.deltaY > 0 ? 0.86 : 1.16;
      pulseInteraction();

      setPan((prev) => {
        const nextScale = applyDampedZoom(prev.scale, factor, MAX_ILLUSTRATION_SCALE);
        if (nextScale <= 1.05) return { x: 0, y: 0, scale: 1 };
        const ratio = nextScale / prev.scale;
        const maxPanX = (rect.width * (nextScale - 1)) / 2 + 60;
        const maxPanY = (rect.height * (nextScale - 1)) / 2 + 60;
        const nx = Math.max(-maxPanX, Math.min(maxPanX, dx - (dx - prev.x) * ratio));
        const ny = Math.max(-maxPanY, Math.min(maxPanY, dy - (dy - prev.y) * ratio));
        return { x: nx, y: ny, scale: nextScale };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [place, pulseInteraction]);

  useEffect(() => {
    if (!place && pan.scale === 1 && pan.x === 0 && pan.y === 0) return;
    const onEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !lightboxOpen) resetZoom();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [place, pan, lightboxOpen, resetZoom]);

  const changeQuery = (value: string) => {
    setDraft({ url: state.q, value });
    if (!drawerOpen) setDrawerOpen(true);
    if (place) update({ place: undefined, q: value.normalize('NFC') }, true);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (place) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % Math.max(1, options.length));
    } else if (e.key === 'Enter' && options[active]) {
      e.preventDefault();
      choose(options[active].id);
    } else if (e.key === 'Escape' && query) changeQuery('');
  };

  const toggleKind = (kind: Kind) => update({ kinds: state.kinds.includes(kind) ? state.kinds.filter((k) => k !== kind) : [...state.kinds, kind] }, true);

  // CS-06C + Motion Hardening: viewport culling and zoom-aware marker clustering so zoomed-out
  // mobile/iPad viewports never pile overlapping pins or render off-screen markers.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const motionOpt = isFeatureEnabled('enableMotionOptimization');
    const group = () => {
      const box = el.querySelector('.atlas-picture') as HTMLElement | null;
      if (!box) return;
      const stage = el.getBoundingClientRect(), picture = box.getBoundingClientRect();
      const bw = picture.width, bh = picture.height;
      if (!(bw > 0) || !(bh > 0)) return;
      const zoomGap = motionOpt
        ? pan.scale < 1.25
          ? CLUSTER_GAP + 10
          : Math.max(20, Math.round(CLUSTER_GAP / pan.scale))
        : CLUSTER_GAP;
      const screenPts = MANIFEST.spots.map((s) => {
        const c = spotCentre(MANIFEST, s);
        const area = (s.box[2] - s.box[0]) * (s.box[3] - s.box[1]);
        const x = picture.left - stage.left + (parseFloat(c.left) / 100) * bw;
        const y = picture.top - stage.top + (parseFloat(c.top) / 100) * bh;
        // Smaller boxes win as cluster anchor (matches spotAt priority)
        return { id: s.id, x, y, priority: 1 / Math.max(1, area) };
      });
      const result = clusterViewportMarkers(
        screenPts,
        { width: stage.width || bw, height: stage.height || bh, margin: motionOpt ? 48 : 2000 },
        zoomGap
      );
      setClusters(
        result.clusters.map((c) => ({
          id: c.id,
          ids: c.ids,
          left: `${((c.x - (picture.left - stage.left)) / bw) * 100}%`,
          top: `${((c.y - (picture.top - stage.top)) / bh) * 100}%`
        }))
      );
    };
    group();
    const observer = new ResizeObserver(group);
    observer.observe(el);
    return () => observer.disconnect();
  }, [drawerOpen, pan.scale, pan.x, pan.y]);
  const mapZoom = place ? zoomTransform(MANIFEST, place, 2.8) : null;
  const tiltDeg = place || pan.scale > 1.25 ? 0 : 18;
  const discTransform = `perspective(1450px) rotateX(${tiltDeg}deg) translate(${pan.x}px, ${pan.y}px) scale(${pan.scale})`;

  return (
    <main
      id="view-atlas"
      className="atlas-view relative h-[calc(100vh-64px)] min-h-[540px] w-full overflow-hidden bg-[radial-gradient(circle_at_50%_46%,#3D2C1E_0%,#21170F_56%,#100A06_100%)] select-none"
    >
      {/* Full-Viewport 3D Perspective Stage */}
      <div
        ref={stageRef}
        className="relative flex h-full w-full items-center justify-center overflow-hidden [container-type:size] cursor-grab active:cursor-grabbing"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button, input, aside, [role="dialog"]')) return;
          beginInteraction();
          dragRef.current = { startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y, moved: false };
          liveRef.current = { ...pan };
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          // CS-00: one local read of the drag state. A pointermove can arrive after pointerup/cancel (or after
          // the place opened) cleared it; reading `dragRef.current` twice let the second read see null.
          const drag = dragRef.current;
          if (!drag || place || !stageRef.current) return;
          const dx = e.clientX - drag.startX;
          const dy = e.clientY - drag.startY;
          if (Math.hypot(dx, dy) > 4) drag.moved = true;
          const rect = stageRef.current.getBoundingClientRect();
          const maxPanX = (rect.width * (pan.scale - 1)) / 2 + 80;
          const maxPanY = (rect.height * (pan.scale - 1)) / 2 + 80;
          const next = {
            scale: pan.scale,
            x: Math.max(-maxPanX, Math.min(maxPanX, drag.origX + dx)),
            y: Math.max(-maxPanY, Math.min(maxPanY, drag.origY + dy)),
          };
          liveRef.current = next;
          paint(next);
        }}
        onPointerUp={() => {
          if (liveRef.current) setPan(liveRef.current);
          liveRef.current = null;
          dragRef.current = null;
          endInteraction();
        }}
        onPointerCancel={() => {
          if (liveRef.current) setPan(liveRef.current);
          liveRef.current = null;
          dragRef.current = null;
          endInteraction();
        }}
      >
        {/* Oversized Full-Viewport Bronze Drum Pedestal (115vh x 115vh) + 88% Bright Inner Sea & Crisp Map */}
        <div
          ref={discRef}
          className="atlas-disc relative flex aspect-square h-[115vh] w-[115vh] max-h-[96vw] max-w-[96vw] items-center justify-center rounded-full"
          style={{
            transform: discTransform,
            boxShadow: '0 36px 70px rgba(0,0,0,0.85)',
            willChange,
          }}
        >
          {/* Layer 1: Bright Uniform Sea-Blue Basin (88% of drum diameter, thin 1.5px bronze border, zero dark edge shadow) */}
          <div
            id="atlas-map-frame"
            className="relative z-10 flex h-[88%] w-[88%] items-center justify-center overflow-hidden rounded-full border-[1.5px] border-[#C59B47] bg-[#0B3B59]"
            style={{
              clipPath: 'circle(50% at 50% 50%)',
            }}
          >
            <div
              className={`atlas-picture relative mx-auto my-auto${mapZoom ? ' is-zoomed' : ''}`}
              style={{
                height: '92%',
                width: `${((MANIFEST.size[0] / MANIFEST.size[1]) * 92).toFixed(2)}%`,
                transform: mapZoom ?? 'scale(1) translate(0%, 0%)',
                transition: 'transform 800ms cubic-bezier(0.22, 1, 0.36, 1)',
                willChange,
              }}
            >
              <img
                src={IMAGE}
                width={MANIFEST.size[0]}
                height={MANIFEST.size[1]}
                alt="Khối bản đồ nổi 3D Việt Nam đúc trong lòng mặt Trống Đồng Đông Sơn"
                className="pointer-events-none block h-full w-full object-contain"
                style={{
                  filter: 'contrast(1.08) saturate(1.12) brightness(1.04)',
                }}
                decoding="async"
                fetchPriority="high"
                draggable={false}
              />
              {pan.scale >= 1.8 && (
                <svg
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  aria-hidden="true"
                >
                  <defs>
                    <pattern id="atlas-illu-grain" width="12" height="12" patternUnits="userSpaceOnUse">
                      <path d="M0 6 Q3 4 6 6 T12 6" fill="none" stroke="#fff7d6" strokeWidth="0.45" strokeOpacity="0.4" />
                      <circle cx="4" cy="9" r="0.4" fill="#0B3B59" fillOpacity="0.28" />
                    </pattern>
                  </defs>
                  <rect width="100%" height="100%" fill="url(#atlas-illu-grain)" opacity="0.08" />
                </svg>
              )}
              <div className="absolute inset-0 h-full w-full">
                {MANIFEST.spots.map((s) => {
                  const c = spotCentre(MANIFEST, s),
                    name = placeOf(s.id)?.name ?? s.id;
                  const thumb = coverStyle(MANIFEST, s.id, 42, 42);
                  const isSelected = s.id === place;
                  const dimmed = (filtering && !isSelected && !lit.has(s.id)) || (Boolean(mapZoom) && !isSelected);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-label={name}
                      data-id={s.id}
                      data-conf={s.confidence}
                      aria-current={isSelected ? 'true' : undefined}
                      className={`atlas-hot${clusters.some((c) => c.ids.includes(s.id)) ? ' grouped' : ''}${dimmed ? ' dim' : filtering && !isSelected && lit.has(s.id) ? ' match' : ''}`}
                      style={{ left: c.left, top: c.top }}
                      onClick={() => choose(s.id)}
                      onPointerEnter={() => preloadPhotos(s.id)}
                      onFocus={() => preloadPhotos(s.id)}
                    >
                      <span
                        className="diorama-medallion"
                        style={thumb ? { backgroundImage: `url(${IMAGE})`, backgroundSize: thumb.backgroundSize, backgroundPosition: thumb.backgroundPosition } : undefined}
                        aria-hidden="true"
                      />
                      {s.confidence === 'doan' && <b className="q" aria-hidden="true">?</b>}
                      <span className="tip" data-side={parseFloat(c.left) < 22 ? 'l' : parseFloat(c.left) > 78 ? 'r' : undefined}>
                        {name}
                      </span>
                    </button>
                  );
                })}
              </div>
              {/* Grouped markers: one button for the places that would overlap at this size. */}
              {clusters.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="atlas-hot atlas-cluster"
                  style={{ left: c.left, top: c.top }}
                  aria-label={`${c.ids.length} địa danh gần nhau: ${c.ids.map((id) => placeOf(id)?.name ?? id).join(', ')}`}
                  aria-expanded={groupOpen === c.id}
                  onClick={() => setGroupOpen(groupOpen === c.id ? null : c.id)}
                >
                  <span className="diorama-medallion" aria-hidden="true">{c.ids.length}</span>
                  <span className="tip">{c.ids.map((id) => placeOf(id)?.name ?? id).join(' · ')}</span>
                </button>
              ))}
              {groupOpen && clusters.filter((c) => c.id === groupOpen).map((c) => (
                <ul key={`${c.id}-list`} className="atlas-cluster-list" role="listbox" aria-label="Các địa danh trong nhóm" style={{ left: c.left, top: c.top }}>
                  {c.ids.map((id) => (
                    <li key={id}>
                      <button type="button" role="option" aria-selected={false} onClick={() => { setGroupOpen(null); choose(id); }}>
                        {placeOf(id)?.name ?? id}
                      </button>
                    </li>
                  ))}
                </ul>
              ))}
            </div>
          </div>

          {/* Layer 2: Raised 3D Đông Sơn Bronze Drum Rim overlapping the outer edge of the circular map */}
          <DongSonBronzeDrumRim />
        </div>
      </div>

      {/* Top-Left Floating Collapsible Giấy Dó Search & Filter Drawer */}
      {!drawerOpen ? (
        <button
          type="button"
          className="absolute left-3 top-3 z-[var(--z-atlas-popover)] inline-flex min-h-[44px] items-center gap-2 rounded-full border-2 border-[#C59B47] bg-[#F7F2E7] px-4 py-2.5 text-sm font-bold text-ink shadow-xl ring-1 ring-[#C59B47]/40 transition-transform hover:scale-[1.02] sm:left-4 sm:top-4"
          aria-expanded={false}
          aria-label="Mở rộng bảng tra cứu địa danh"
          onClick={() => setDrawerOpen(true)}
        >
          <Icon name="search" className="h-4 w-4 text-[#8C6A2E]" />
          <span>Tra cứu</span>
        </button>
      ) : (
        <aside
          aria-label="Tra cứu và lọc địa danh"
          className="absolute left-3 top-3 z-[var(--z-atlas-drawer)] flex max-h-[calc(100vh-110px)] w-80 max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-xl border-2 border-[#C59B47] bg-[#F7F2E7]/98 shadow-2xl ring-1 ring-[#C59B47]/40 sm:left-4 sm:top-4 sm:w-96"
        >
          <div className="flex-none px-3.5 pb-3 pt-3">
            <div className="flex items-center justify-between gap-2">
              <h1 className="font-display text-lg font-bold text-ink">Atlas Việt Nam</h1>
              <button
                type="button"
                className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-[#C59B47]/60 bg-card/80 px-3 py-1.5 text-xs font-semibold text-ink hover:bg-card"
                aria-expanded={true}
                aria-label="Thu gọn bảng tra cứu"
                onClick={() => setDrawerOpen(false)}
              >
                « Thu gọn
              </button>
            </div>
            <label htmlFor="atlas-q" className="sr-only">
              Tìm địa danh, tỉnh, thành phố
            </label>
            <div className="relative mt-2.5">
              <Icon name="search" className="icon pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 muted" />
              <input
                id="atlas-q"
                type="search"
                className="field min-h-[44px] pl-10 placeholder:text-muted"
                placeholder="Tìm địa danh, tỉnh, thành phố…"
                autoComplete="off"
                role="combobox"
                aria-expanded={!place && drawerOpen}
                aria-controls={!place && drawerOpen ? 'atlas-results' : undefined}
                aria-autocomplete="list"
                aria-activedescendant={!place && options[active] ? `atlas-opt-${options[active].id}` : undefined}
                maxLength={80}
                value={query}
                onChange={(e) => changeQuery(e.target.value)}
                onKeyDown={onKey}
              />
            </div>
            {/* Quick Region / Geography Filter Pills */}
            <div className="mt-2.5 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] sm:flex-wrap" role="group" aria-label="Lọc theo vùng địa lý">
              {REGION_FILTERS.map((rf) => (
                <button
                  key={rf.id}
                  type="button"
                  aria-pressed={regionFilter === rf.id}
                  onClick={() => setRegionFilter(rf.id)}
                  className={`inline-flex min-h-[44px] flex-none items-center rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    regionFilter === rf.id
                      ? 'border-[#0A2920] bg-[#0A2920] text-white'
                      : 'border-[#0A2920]/25 bg-white text-[#0A2920] hover:bg-[#0A2920]/5'
                  }`}
                >
                  {rf.label}
                </button>
              ))}
            </div>
            <div className="mt-1.5 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] sm:flex-wrap" role="group" aria-label="Lọc theo loại địa danh">
              {KINDS.map((k) => (
                <button key={k.id} type="button" className="chip inline-flex min-h-[44px] flex-none items-center gap-1 text-xs" aria-pressed={state.kinds.includes(k.id)} onClick={() => toggleKind(k.id)}>
                  <KindMark kind={k.id} /> {k.label}
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto border-t border-[#C59B47]/35 px-3.5 py-2.5">
            <p className="text-xs font-medium muted" aria-live="polite">
              {query.trim() ? `${options.length} kết quả` : `${options.length} địa danh${state.kinds.length ? ' theo bộ lọc' : ''}`}
            </p>
            <ul id="atlas-results" role="listbox" aria-label="Kết quả" className="mt-1 space-y-0.5">
              {options.map((o, i) => (
                <li
                  key={o.id}
                  id={`atlas-opt-${o.id}`}
                  role="option"
                  aria-selected={i === active}
                  className="flex cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 aria-selected:bg-[#EFE6D5] hover:bg-[#EFE6D5]"
                  onMouseEnter={() => { setActive(i); preloadPhotos(o.id); }}
                  onClick={() => choose(o.id)}
                >
                  <span className="mt-1">{o.kind ? <KindMark kind={o.kind} /> : <Icon name="map" className="h-3.5 w-3.5 text-lacquer" />}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-ink">{o.name}</span>
                    <span className="block truncate text-xs muted">{o.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
            {!options.length && <p className="mt-2 text-xs muted">Không có địa danh nào khớp. Thử bỏ dấu, viết ngắn hơn, hoặc bỏ bớt bộ lọc.</p>}
            {!query.trim() && <ProvinceList onChoose={choose} />}
          </div>
        </aside>
      )}

      {/* Top-Right Camera Reset, Grade 9 Geography SVG Metrics & Fullscreen Map Lightbox */}
      <div className="absolute right-3 top-3 z-[var(--z-atlas-popover)] flex flex-wrap items-center justify-end gap-2 sm:right-4 sm:top-4">
        {(place || pan.scale > 1 || pan.x !== 0 || pan.y !== 0) && (
          <button type="button" className="btn-cam-pill active inline-flex min-h-[44px] items-center gap-1.5 shadow-lg" onClick={resetZoom}>
            <Icon name="back" /> Thu nhỏ toàn cảnh
          </button>
        )}
        <button
          type="button"
          className={`btn-cam-pill inline-flex min-h-[44px] items-center gap-1.5 shadow-md ${
            metricsOpen ? 'active bg-[#0A2920] text-white' : 'bg-[#0A2920] text-white hover:bg-[#144234]'
          }`}
          aria-expanded={metricsOpen}
          onClick={() => setMetricsOpen((v) => !v)}
        >
          Số liệu Địa lí 9
        </button>
        <button type="button" className="btn-cam-pill inline-flex min-h-[44px] items-center gap-1.5 bg-[#F7F2E7]/90 shadow-md" onClick={() => setLightboxOpen(true)}>
          <Icon name="map" /> Toàn đồ
        </button>
      </div>

      {metricsOpen && (
        <Suspense fallback={null}>
          <LazyGeographyMetricsPanel
            onClose={() => setMetricsOpen(false)}
            onSelectPlace={(pid) => {
              setMetricsOpen(false);
              choose(pid);
            }}
            onSelectRegion={(reg) => {
              setRegionFilter(reg as RegionFilter);
              setDrawerOpen(true);
              setMetricsOpen(false);
            }}
          />
        </Suspense>
      )}

      {/* Bottom-Right Compact (i) Attribution & Disclaimer Button. The OSM credit (ODbL) is shown permanently
          beside it, not only inside the popover: the borders and islands are an OpenStreetMap derivative. */}
      <div className="absolute bottom-4 right-4 z-[var(--z-atlas-popover)] flex flex-col items-end gap-1.5">
        <Attribution className="rounded-full border border-[#C59B47]/60 bg-[#F7F2E7]/96 px-2.5 py-1 shadow-md" />
        <div className="relative">
          <button
            type="button"
            className="grid h-11 w-11 place-items-center rounded-full border border-[#C59B47] bg-[#F7F2E7]/96 text-ink shadow-lg hover:bg-[#F7F2E7]"
            aria-label="Thông tin bản đồ và bản quyền"
            aria-expanded={infoOpen}
            onClick={() => setInfoOpen((v) => !v)}
          >
            <Icon name="info" className="h-4 w-4" />
          </button>
          {infoOpen && (
            <div className="absolute bottom-11 right-0 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-[#C59B47] bg-[#F7F2E7]/98 p-3 text-xs text-ink shadow-2xl">
              <p className="font-semibold">{CAPTION}</p>
              <p className="mt-1 muted">{NOTICE}</p>
              <Attribution className="mt-2 border-t border-[#C59B47]/35 pt-1.5" />
            </div>
          )}
        </div>
      </div>

      {/* Contained Scrollable Real-Photo Heritage Modal */}
      {place && <AtlasDetailModal id={place} onClose={resetZoom} onChoose={choose} />}

      <Modal id="atlas-lightbox" open={lightboxOpen} title="Bản đồ Atlas Việt Nam" onClose={() => setLightboxOpen(false)}>
        <img src={IMAGE} alt="Ảnh minh hoạ Việt Nam" className="mx-auto max-h-[calc(100dvh-14rem)] w-auto rounded-lg" />
        <p className="mt-3 t-sm">{CAPTION}</p>
        <p className="mt-1 t-xs muted">{NOTICE}</p>
      </Modal>
    </main>
  );
}
