import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import { Check, Layers, LocateFixed, Minus, Plus } from "lucide-react";
import tilesManifestJson from "../../content/atlas/tiles-manifest.json";
import { useQuality } from "../../lib/prefs";
import vectorPathsJson from "../../content/atlas/vector-paths.json";
import {
  ATLAS_TILE_MIN_SCALE,
  applyDampedZoom,
  computeVisibleTiles,
  resolveMaxScale,
  useDynamicRasterHint,
  type AtlasTilesManifest,
  type VisibleAtlasTile,
} from "./atlasTiles";
import {
  archipelagos,
  frame,
  home,
  mapPoints,
  markers,
  project,
  zoomAt,
  type Size,
} from "./relief";

interface AtlasVectorPaths {
  version: number;
  width: number;
  height: number;
  coastline: string;
  borders: string;
  /** Islets a few quanta across: [x, y, r] discs drawn instead of their quantized square rings. */
  islets?: Array<[number, number, number]>;
  /** Clip buffer radius around every Hoàng Sa / Trường Sa island point. */
  archipelagoBufferR?: number;
  archipelagoVectors: Array<{
    id: string;
    name: string;
    provinceId: string;
    center: [number, number];
    coords: [number, number];
    islands: Array<{ name: string; coords: [number, number]; xy: [number, number] }>;
  }>;
}

const TILES_MANIFEST = tilesManifestJson as unknown as AtlasTilesManifest;
const VECTOR_PATHS = vectorPathsJson as unknown as AtlasVectorPaths;
const HAS_HIGH_RES_TILES = Boolean(TILES_MANIFEST?.levels?.["4"]?.tiles?.length);
const MAX_RELIEF_SCALE = resolveMaxScale(HAS_HIGH_RES_TILES);
const ISLETS = VECTOR_PATHS.islets ?? [];
/** Everything the clip must keep besides the land polygons: islet discs and every archipelago island. */
const LAND_BUFFERS: Array<[number, number, number]> = [
  ...ISLETS,
  ...VECTOR_PATHS.archipelagoVectors.flatMap((arch) =>
    arch.islands.map(({ xy }) => [xy[0], xy[1], VECTOR_PATHS.archipelagoBufferR ?? 0.75] as [number, number, number]),
  ),
];

/** Shared by every terrain raster (relief.webp, borders.webp, all WebP tiles) through CSS `clip-path`. */
export const TERRAIN_CLIP_ID = "atlas-vietnam-full-clip";
/** Land colour of the lowland palette stop: fills any sub-pixel gap between raster and vector coast. */
const UNDERFILL = "#2c6a62";
/** Gold shoreline drawn *under* the clipped terrain, so only its outer half shows (as the old baked glow). */
const SHORE_GLOW = "#ffd88c";
const SHORE_GLOW_WIDTH = 2.2;

// Neighbouring countries, anchored on their own territory in the regional context raster and clear of
// Viet Nam's outline at every zoom ([lat, lng]).
export const NEIGHBOURS: ReadonlyArray<{ id: string; name: string; coords: [number, number] }> = [
  { id: "trung-quoc", name: "Trung Quốc", coords: [23.65, 108.2] },
  { id: "lao", name: "Lào", coords: [19.35, 102.95] },
  { id: "thai-lan", name: "Thái Lan", coords: [15.9, 102.45] },
  { id: "campuchia", name: "Campuchia", coords: [12.85, 104.65] },
];

/**
 * Vector land mask in objectBoundingBox units: every raster layer box equals the relief rect, so one
 * clip path scaled by 1/width, 1/height fits all of them. Mainland, coastal islands, Hoàng Sa and the
 * islet buffers are all included; `clipPath` allows no <g>, so each child carries the transform.
 */
const TerrainClipDefs = memo(function TerrainClipDefs() {
  const scale = `scale(${1 / VECTOR_PATHS.width} ${1 / VECTOR_PATHS.height})`;
  return (
    <svg className="aw-clipdefs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={TERRAIN_CLIP_ID} clipPathUnits="objectBoundingBox">
          <path d={VECTOR_PATHS.coastline} clipRule="evenodd" transform={scale} />
          {LAND_BUFFERS.map(([cx, cy, r]) => (
            <circle key={`${cx},${cy}`} cx={cx} cy={cy} r={r} transform={scale} />
          ))}
        </clipPath>
      </defs>
    </svg>
  );
});

/**
 * Vector shadow + underfill + gold shoreline under the terrain rasters (inside `.aw-land`, below its
 * images). The shadow used to be a CSS `drop-shadow` on the whole land layer; on a layer this large
 * (≈ 4.7k × 5.2k device px at 4× zoom on a 2× screen) Chrome may render filters at reduced resolution,
 * which pixelated the clipped terrain. Two offset copies of the outline give the same look with no filter.
 * `unitPx` = CSS px per grid unit, so the offsets stay 4 px / 6 px on screen at every zoom.
 */
const LandUnderfill = memo(function LandUnderfill({ unitPx, lite }: { unitPx: number; lite: boolean }) {
  const px = (n: number) => n / Math.max(0.01, unitPx);
  return (
    <svg
      className="aw-underfill"
      viewBox={`0 0 ${VECTOR_PATHS.width} ${VECTOR_PATHS.height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      {!lite && (
        <>
          <g className="aw-shadow-far" transform={`translate(0 ${px(6)})`}>
            <path d={VECTOR_PATHS.coastline} fillRule="evenodd" strokeWidth={px(9)} strokeLinejoin="round" />
          </g>
          <g className="aw-shadow-near" transform={`translate(0 ${px(4)})`}>
            <path d={VECTOR_PATHS.coastline} fillRule="evenodd" strokeWidth={px(1.5)} strokeLinejoin="round" />
          </g>
        </>
      )}
      <path
        d={VECTOR_PATHS.coastline}
        fill={UNDERFILL}
        fillRule="evenodd"
        stroke={SHORE_GLOW}
        strokeWidth={SHORE_GLOW_WIDTH}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <g fill={UNDERFILL} stroke={SHORE_GLOW} strokeWidth={SHORE_GLOW_WIDTH}>
        {ISLETS.map(([cx, cy, r]) => (
          <circle key={`${cx},${cy}`} cx={cx} cy={cy} r={r} />
        ))}
      </g>
    </svg>
  );
});

const Drum = memo(function Drum() {
  return (
    <svg
      className="aw-drum"
      viewBox="-500 -500 1000 1000"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      {[273, 277, 287, 325, 328, 342, 346, 402, 408, 414, 463, 467].map((r) => (
        <circle key={r} r={r} />
      ))}
      {Array.from({ length: 120 }, (_, i) => (
        <g key={i} transform={`rotate(${3 * i})`}>
          <path d="M-6 -327L0 -341L6 -327 M0 -278v8 M0 -403v-5" />
          {i % 5 === 0 && (
            <path
              fill="currentColor"
              stroke="none"
              d="M-34 -379l32 2 24 -8 -15 12 22 5 -26 2 -14 -5 -11 7 5 -10Z"
            />
          )}
        </g>
      ))}
    </svg>
  );
});

function Compass() {
  return (
    <div className="aw-compass" aria-label="Hướng Bắc">
      B
      <svg
        viewBox="-40 -40 80 80"
        aria-hidden="true"
        stroke="currentColor"
        fill="none"
      >
        <circle r="28" />
        <circle r="24" strokeDasharray="1 3" />
        {Array.from({ length: 8 }, (_, i) => (
          <g key={i} transform={`rotate(${45 * i}) scale(${i % 2 ? 0.52 : 1})`}>
            <path d="M0 -38L-5 0H0Z" fill="currentColor" />
            <path d="M0 -38L5 0H0Z" fill="#103d32" />
          </g>
        ))}
        <circle r="3" fill="currentColor" />
      </svg>
    </div>
  );
}

const TileSprite = memo(function TileSprite({ tile }: { tile: VisibleAtlasTile }) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  if (status === "error") return null;
  return (
    <img
      src={import.meta.env.BASE_URL + tile.relativePath}
      alt=""
      aria-hidden="true"
      draggable={false}
      decoding="async"
      loading="eager"
      className="aw-tile"
      onLoad={() => setStatus("ready")}
      onError={() => setStatus("error")}
      style={{
        left: `${tile.leftPct}%`,
        top: `${tile.topPct}%`,
        width: `${tile.widthPct}%`,
        height: `${tile.heightPct}%`,
        opacity: status === "ready" ? 1 : 0,
      }}
    />
  );
});

const VectorOverlay = memo(function VectorOverlay({
  rect,
  borders,
  zoom,
}: {
  rect: ReturnType<typeof frame>;
  borders: boolean;
  zoom: number;
}) {
  const showMicroGrain = zoom >= 1.6;
  return (
    <svg
      className="aw-vectors"
      style={rect}
      viewBox={`0 0 ${VECTOR_PATHS.width} ${VECTOR_PATHS.height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <clipPath id="aw-land-clip">
          <path d={VECTOR_PATHS.coastline} clipRule="evenodd" />
        </clipPath>
        {/* Ultra-lightweight procedural micro-relief grain (< 4 KB) eliminates flat color banding at high zoom */}
        <pattern
          id="aw-micro-relief"
          width="12"
          height="12"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M0 6 Q3 4 6 6 T12 6 M0 11 Q3 9 6 11 T12 11"
            fill="none"
            stroke="#fff7d6"
            strokeWidth="0.45"
            strokeOpacity="0.42"
          />
          <circle cx="3" cy="2.5" r="0.45" fill="#06251f" fillOpacity="0.32" />
          <circle cx="9" cy="8.5" r="0.4" fill="#fff7d6" fillOpacity="0.3" />
        </pattern>
      </defs>

      {showMicroGrain && (
        <rect
          width={VECTOR_PATHS.width}
          height={VECTOR_PATHS.height}
          fill="url(#aw-micro-relief)"
          opacity={Math.min(0.14, 0.06 + (zoom - 1.6) * 0.03)}
          clipPath="url(#aw-land-clip)"
        />
      )}

      {/* Infinite-sharpness Vietnam coastline & coastal islands */}
      <path
        d={VECTOR_PATHS.coastline}
        fill="none"
        stroke="#ffd88c"
        strokeWidth={zoom >= 1.8 ? 1.45 : 1.1}
        strokeOpacity={zoom >= 1.25 ? 0.82 : 0.42}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />

      {/* Islets as round discs: their quantized rings would read as pixel squares */}
      <g
        fill="none"
        stroke="#ffd88c"
        strokeOpacity={zoom >= 1.25 ? 0.82 : 0.42}
        strokeWidth={zoom >= 1.8 ? 1.45 : 1.1}
      >
        {ISLETS.map(([cx, cy, r]) => (
          <circle key={`${cx},${cy}`} cx={cx} cy={cy} r={r} vectorEffect="non-scaling-stroke" />
        ))}
      </g>

      {/* Crisp non-scaling vector contours for Sovereignty-Locked Hoàng Sa & Trường Sa islands */}
      <g fill="#ffda89" fillOpacity={0.28} stroke="#ffd88c" strokeOpacity={0.8}>
        {VECTOR_PATHS.archipelagoVectors.flatMap((arch) =>
          arch.islands.map((island) => (
            <circle
              key={`${arch.id}-${island.name}`}
              cx={island.xy[0]}
              cy={island.xy[1]}
              r={zoom >= 2.2 ? 0.75 : 0.55}
              strokeWidth={0.85}
              vectorEffect="non-scaling-stroke"
            />
          )),
        )}
      </g>

      {/* Infinite-sharpness 34-province interior borders toggled by "Ranh giới tỉnh" */}
      {borders && (
        <path
          d={VECTOR_PATHS.borders}
          fill="none"
          stroke="#ffe6a2"
          strokeWidth={1.15}
          strokeOpacity={0.7}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );
});

export function ReliefMap({
  ids,
  active,
  onChoose,
}: {
  ids: string[];
  active?: string;
  onChoose: (id: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [camera, setCamera] = useState(home);
  const [borders, setBorders] = useState(true);
  const [failed, setFailed] = useState(false);
  // Low graphics (software rasteriser, weak GPU, or the user's "thấp" pick): the 18k-point coast as a
  // clip mask on every raster plus two shadow copies took seconds per frame without GPU raster. Lite
  // drops the clip (the rasters keep their own alpha edge) and the shadows; the coast stroke stays.
  const lite = useQuality() === "low";
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const { willChange, beginInteraction, pulseInteraction, endInteraction } =
    useDynamicRasterHint(120);

  const applyZoomStep = useCallback(
    (factor: number, x = 0, y = 0) => {
      pulseInteraction();
      setCamera((prev) => {
        const targetZoom = applyDampedZoom(prev.zoom, factor, MAX_RELIEF_SCALE);
        const dampedFactor = targetZoom / Math.max(1, prev.zoom);
        return zoomAt(prev, dampedFactor, x, y, MAX_RELIEF_SCALE);
      });
    },
    [pulseInteraction],
  );

  useLayoutEffect(() => {
    const node = host.current!;
    const resize = new ResizeObserver(([entry]) =>
      setSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      }),
    );
    resize.observe(node);
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || drag.current) return;
      e.preventDefault();
      const box = node.getBoundingClientRect();
      applyZoomStep(
        Math.exp(-e.deltaY * 0.0015),
        e.clientX - box.left - box.width / 2,
        e.clientY - box.top - box.height / 2,
      );
    };
    node.addEventListener("wheel", wheel, { passive: false });
    return () => {
      resize.disconnect();
      node.removeEventListener("wheel", wheel);
    };
  }, [applyZoomStep]);

  // Preserve the camera when the result is still visible. A distant search
  // result should always be reachable without manually finding it at high zoom.
  useEffect(() => {
    const coords = active && mapPoints.get(active)?.coords;
    if (!coords || !size.width) return;
    setCamera((prev) => {
      const { x, y } = project(coords, frame(size, prev));
      return x < 12 || y < 12 || x > size.width - 12 || y > size.height - 12
        ? home
        : prev;
    });
  }, [active, size]);

  const rect = frame(size, camera);
  const pins = markers(size, camera, ids, active);
  const visibleTiles = useMemo(
    () =>
      camera.zoom >= ATLAS_TILE_MIN_SCALE
        ? computeVisibleTiles(size, rect, camera.zoom, TILES_MANIFEST)
        : [],
    [size, rect, camera.zoom],
  );

  function pan(e: PointerEvent<HTMLDivElement>, end = false) {
    if (!drag.current || e.pointerId !== drag.current.id || !layer.current)
      return;
    const dx = e.clientX - drag.current.x,
      dy = e.clientY - drag.current.y;
    if (!end) {
      layer.current.style.transform = `translate3d(${dx}px,${dy}px,0)`;
      return;
    }
    drag.current = null;
    layer.current.style.transform = "";
    endInteraction();
    if (e.type === "pointercancel") return;
    const clamp = (v: number, limit: number) =>
      Math.max(-limit, Math.min(limit, v));
    setCamera({
      ...camera,
      x: clamp(camera.x + dx, rect.width * 0.48),
      y: clamp(camera.y + dy, rect.height * 0.48),
    });
  }

  return (
    <section className="aw-map" data-quality={lite ? "low" : "high"} aria-label="Bản đồ địa hình Việt Nam">
      <div
        className="aw-viewport"
        ref={host}
        onPointerDown={(e) => {
          if (
            e.button !== 0 ||
            !e.isPrimary ||
            (e.target as Element).closest("button")
          )
            return;
          beginInteraction();
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => pan(e)}
        onPointerUp={(e) => pan(e, true)}
        onPointerCancel={(e) => pan(e, true)}
      >
        <div ref={layer} className="aw-surface" style={{ willChange }}>
          <div className="aw-region" aria-hidden="true">
            <div className="aw-context" style={rect} />
          </div>
          <Drum />
          {!lite && <TerrainClipDefs />}
          <div className="aw-land" style={{ ...rect, willChange }}>
            <LandUnderfill unitPx={rect.height / VECTOR_PATHS.height} lite={lite} />
            <img
              src={import.meta.env.BASE_URL + "atlas/relief.webp"}
              draggable={false}
              alt="Địa hình Việt Nam"
              onError={() => setFailed(true)}
            />
            {borders && (
              <img
                alt=""
                draggable={false}
                src={import.meta.env.BASE_URL + "atlas/borders.webp"}
                style={{ opacity: camera.zoom > 1.1 ? 0 : 0.2 }}
              />
            )}
          </div>
          {visibleTiles.length > 0 && (
            <div className="aw-tiles" style={rect} aria-hidden="true">
              {visibleTiles.map((tile) => (
                <TileSprite key={tile.key} tile={tile} />
              ))}
            </div>
          )}
          <VectorOverlay rect={rect} borders={borders} zoom={camera.zoom} />
          {NEIGHBOURS.map((country) => {
            const { x, y } = project(country.coords, rect);
            return (
              <span
                key={country.id}
                className="aw-country"
                data-country={country.id}
                style={{ left: x, top: y }}
              >
                {country.name}
              </span>
            );
          })}
          {archipelagos.flatMap((a) =>
            a.islands.map((island) => {
              const { x, y } = project(island.coords, rect);
              return (
                <i
                  key={a.id + island.name}
                  className="aw-island"
                  style={{ left: x, top: y }}
                />
              );
            }),
          )}
          {pins.map((p) => (
            <button
              type="button"
              key={p.id}
              data-id={p.id}
              aria-label={p.name}
              aria-current={p.id === active ? "location" : undefined}
              title={p.name}
              onClick={() => onChoose(p.id)}
              className={p.island ? "aw-pin aw-arch" : "aw-pin"}
              style={{ left: p.x, top: p.y }}
            >
              <i />
              {p.label && (
                <>
                  {!p.island && (
                    <b
                      style={{
                        width: Math.hypot(p.dx, p.dy) * 0.55,
                        transform: `rotate(${Math.atan2(p.dy, p.dx)}rad)`,
                      }}
                    />
                  )}
                  <span style={{ left: 22 + p.dx, top: 22 + p.dy }}>
                    {p.name}
                  </span>
                </>
              )}
            </button>
          ))}
        </div>
      </div>
      <Compass />
      {failed && (
        <p role="alert" className="aw-failure">
          Chưa tải được địa hình. Bạn vẫn có thể tra cứu trong danh sách.
        </p>
      )}
      <div className="aw-tools">
        <button
          type="button"
          aria-label="Ranh giới tỉnh"
          aria-pressed={borders}
          onClick={() => setBorders(!borders)}
        >
          <Layers />
          <span>Ranh giới tỉnh</span>
          {borders && <Check />}
        </button>
        <div>
          <button
            type="button"
            aria-label="Phóng to bản đồ"
            onClick={() => applyZoomStep(1.4)}
          >
            <Plus />
          </button>
          <button
            type="button"
            aria-label="Thu nhỏ bản đồ"
            onClick={() => applyZoomStep(1 / 1.4)}
          >
            <Minus />
          </button>
          <button
            type="button"
            aria-label="Về toàn cảnh"
            onClick={() => {
              pulseInteraction();
              setCamera(home);
            }}
          >
            <LocateFixed />
          </button>
        </div>
      </div>
    </section>
  );
}
