import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import { flushSync } from "react-dom";
import { Check, Layers, LocateFixed, Minus, Plus } from "lucide-react";
import tilesManifestJson from "../../content/atlas/tiles-manifest.json";
import { useDeviceProfile } from "../../lib/prefs";
import liteVectorsJson from "../../content/atlas/vector-paths-lite.json";
import {
  ATLAS_TILE_MIN_SCALE,
  applyDampedZoom,
  computeVisibleTiles,
  resolveMaxScale,
  type AtlasTilesManifest,
  type VisibleAtlasTile,
} from "./atlasTiles";
import {
  IDENTITY,
  archipelagos,
  cameraAfter,
  frame,
  gestureBetween,
  home,
  isIdentity,
  mapPoints,
  markers,
  panGesture,
  project,
  zoomGesture,
  type Camera,
  type Gesture,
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
/** Simplified lines (scripts/atlas/vector-lod.mjs): same size, islets and archipelagos as the full file. */
const VECTOR_PATHS = liteVectorsJson as unknown as AtlasVectorPaths & { shadow: string };
type Lines = Pick<AtlasVectorPaths, "coastline" | "borders">;
let fullLines: Promise<Lines> | undefined;
/** The full-detail lines are a chunk of their own, fetched once and only after the reader zooms in. */
const loadFullLines = () =>
  (fullLines ??= import("../../content/atlas/vector-paths.json").then(
    (module) => module.default as unknown as Lines,
    (error: unknown) => {
      fullLines = undefined;
      throw error;
    },
  ));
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
const TerrainClipDefs = memo(function TerrainClipDefs({ coastline }: { coastline: string }) {
  const scale = `scale(${1 / VECTOR_PATHS.width} ${1 / VECTOR_PATHS.height})`;
  return (
    <svg className="aw-clipdefs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={TERRAIN_CLIP_ID} clipPathUnits="objectBoundingBox">
          <path d={coastline} clipRule="evenodd" transform={scale} />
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
const LandUnderfill = memo(function LandUnderfill({
  unitPx,
  lite,
  coastline,
}: {
  unitPx: number;
  lite: boolean;
  coastline: string;
}) {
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
            <path d={VECTOR_PATHS.shadow} fillRule="evenodd" strokeWidth={px(9)} strokeLinejoin="round" />
          </g>
          <g className="aw-shadow-near" transform={`translate(0 ${px(4)})`}>
            <path d={VECTOR_PATHS.shadow} fillRule="evenodd" strokeWidth={px(1.5)} strokeLinejoin="round" />
          </g>
        </>
      )}
      <path
        d={coastline}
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
  lite,
  coastline,
  borderPath,
}: {
  rect: ReturnType<typeof frame>;
  borders: boolean;
  zoom: number;
  lite: boolean;
  coastline: string;
  borderPath: string;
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
          <path d={coastline} clipRule="evenodd" />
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

      {showMicroGrain && !lite && (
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
        d={coastline}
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
          d={borderPath}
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

/** A mark's place on the committed map; `--x`/`--y` let the CSS move it with a running gesture. */
const at = (x: number, y: number) =>
  ({ left: x, top: y, "--x": `${x}px`, "--y": `${y}px` }) as CSSProperties;

type Point = { x: number; y: number };
type Start = { g: Gesture; mid: Point; distance: number };
const midpoint = ([a, b = a]: Point[]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const spread = ([a, b = a]: Point[]) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));

export const ReliefMap = memo(function ReliefMap({
  ids,
  active,
  onChoose,
}: {
  ids: string[];
  active?: string;
  onChoose: (id: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const marks = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [camera, setCamera] = useState<Camera>(home);
  const [borders, setBorders] = useState(true);
  const [failed, setFailed] = useState(false);
  const [full, setFull] = useState<Lines | null>(null);
  // Low graphics (software rasteriser, weak GPU, or the user's "thấp" pick): the coast as a clip mask on
  // every raster plus two shadow copies took seconds per frame without GPU raster. Lite drops the clip (the
  // rasters keep their own alpha edge), the shadows and the grain; the coast stroke stays. Read from the
  // device profile, so a software-rendered device stays on the light path even with a saved "Cao".
  const lite = useDeviceProfile().quality === "low";

  // A running gesture lives outside React: it is written straight to the DOM and committed once.
  const sizeRef = useRef(size);
  const cameraRef = useRef(camera);
  const gesture = useRef<Gesture>(IDENTITY);
  const timer = useRef(0);
  const settling = useRef(false);
  const pointers = useRef(new Map<number, Point>());
  const start = useRef<Start>({ g: IDENTITY, mid: { x: 0, y: 0 }, distance: 1 });
  const box = useRef({ left: 0, top: 0 });

  useLayoutEffect(() => {
    sizeRef.current = size;
    cameraRef.current = camera;
  }, [size, camera]);

  const applyGesture = useCallback((g: Gesture, animate = false) => {
    gesture.current = g;
    const transform = isIdentity(g) ? "" : `translate3d(${g.tx}px,${g.ty}px,0) scale(${g.s})`;
    for (const layer of [back.current, world.current]) {
      if (!layer) continue;
      layer.style.transform = transform;
      layer.toggleAttribute("data-anim", animate);
    }
    const node = marks.current;
    if (!node) return;
    node.style.setProperty("--s", String(g.s));
    node.style.setProperty("--tx", `${g.tx}px`);
    node.style.setProperty("--ty", `${g.ty}px`);
    node.toggleAttribute("data-anim", animate);
  }, []);

  const stopTimer = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = 0;
    settling.current = false;
  }, []);

  const commit = useCallback(() => {
    const snapped = settling.current;
    stopTimer();
    const g = gesture.current;
    if (isIdentity(g)) return;
    const size = sizeRef.current;
    const camera = cameraRef.current;
    const next = cameraAfter(size, camera, g, MAX_RELIEF_SCALE);
    const want = gestureBetween(size, camera, next);
    const off =
      Math.abs(want.s - g.s) > 1e-3 || Math.abs(want.tx - g.tx) > 0.5 || Math.abs(want.ty - g.ty) > 0.5;
    if (off && !snapped) {
      // Out of bounds: glide to the allowed view first, then commit it.
      applyGesture(want, true);
      settling.current = true;
      timer.current = window.setTimeout(commit, 190);
      return;
    }
    // flushSync: the new layout and the removed transform land in the same frame, and no input can slip
    // in between and be composed onto the old camera.
    if (next.x !== camera.x || next.y !== camera.y || next.zoom !== camera.zoom)
      flushSync(() => setCamera(next));
    applyGesture(IDENTITY);
  }, [applyGesture, stopTimer]);

  const schedule = useCallback(
    (delay: number) => {
      stopTimer();
      timer.current = window.setTimeout(commit, delay);
    },
    [commit, stopTimer],
  );

  const drop = useCallback(() => {
    stopTimer();
    pointers.current.clear();
    applyGesture(IDENTITY);
  }, [applyGesture, stopTimer]);

  /** Zoom the live gesture about a viewport point; false when already at the limit. */
  const zoomBy = useCallback(
    (factor: number, x: number, y: number, animate: boolean) => {
      const g = gesture.current;
      const zoom = cameraRef.current.zoom * g.s;
      const target = applyDampedZoom(zoom, factor, MAX_RELIEF_SCALE);
      if (target === zoom) return false;
      applyGesture(zoomGesture(g, target / zoom, x, y), animate);
      return true;
    },
    [applyGesture],
  );

  useLayoutEffect(() => {
    const node = host.current!;
    const measure = (width: number, height: number) =>
      setSize((old) => (old.width === width && old.height === height ? old : { width, height }));
    // Measured at once: ResizeObserver reports only with a drawn frame, which a slow device can take seconds to
    // produce, and until the size is known the map has no pins, not even Hoàng Sa and Trường Sa.
    measure(node.clientWidth, node.clientHeight);
    const resize = new ResizeObserver(([entry]) => {
      // ponytail: a gesture in flight during a window resize is discarded.
      drop();
      measure(entry.contentRect.width, entry.contentRect.height);
    });
    resize.observe(node);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (pointers.current.size) return;
      // One layout read per gesture.
      if (!timer.current) box.current = node.getBoundingClientRect();
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      // ctrlKey is a trackpad pinch: small deltas, so a stronger factor.
      const factor = Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0015));
      if (zoomBy(factor, e.clientX - box.current.left, e.clientY - box.current.top, false)) schedule(180);
    };
    node.addEventListener("wheel", wheel, { passive: false });
    return () => {
      resize.disconnect();
      node.removeEventListener("wheel", wheel);
      stopTimer();
    };
  }, [drop, schedule, stopTimer, zoomBy]);

  // Preserve the camera when the result is still visible. A distant search
  // result should always be reachable without manually finding it at high zoom.
  useEffect(() => {
    const coords = active && mapPoints.get(active)?.coords;
    if (!coords || !size.width) return;
    const { x, y } = project(coords, frame(size, cameraRef.current));
    if (x < 12 || y < 12 || x > size.width - 12 || y > size.height - 12) {
      drop();
      setCamera(home);
    }
  }, [active, size, drop]);

  const wantFull = camera.zoom >= 1.5;
  useEffect(() => {
    if (!wantFull) return;
    let live = true;
    // A failed load keeps the simplified lines; the next zoom-in retries.
    loadFullLines().then(
      (lines) => live && setFull(lines),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [wantFull]);
  const lines: Lines = full && camera.zoom >= 2 ? full : VECTOR_PATHS;

  const rect = useMemo(() => frame(size, camera), [size, camera]);
  const pins = markers(size, camera, ids, active);
  const visibleTiles = useMemo(
    () =>
      camera.zoom >= ATLAS_TILE_MIN_SCALE
        ? computeVisibleTiles(size, rect, camera.zoom, TILES_MANIFEST)
        : [],
    [size, rect, camera.zoom],
  );

  /** (Re)start from the pointers now down: one pans, two pinch. */
  function rebase() {
    const points = [...pointers.current.values()];
    start.current = { g: gesture.current, mid: midpoint(points), distance: spread(points) };
  }

  function down(e: PointerEvent<HTMLDivElement>) {
    // A first touch on a pin or tool stays a click; a second finger landing on a pin still joins the pinch.
    if (e.button !== 0 || pointers.current.size >= 2) return;
    if (!pointers.current.size && (e.target as Element).closest("button")) return;
    stopTimer();
    // Gestures compose: a drag right after a wheel step continues the same gesture.
    applyGesture(gesture.current);
    if (!pointers.current.size) box.current = e.currentTarget.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX - box.current.left, y: e.clientY - box.current.top });
    rebase();
  }

  function move(e: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX - box.current.left, y: e.clientY - box.current.top });
    const points = [...pointers.current.values()];
    const { g, mid, distance } = start.current;
    const now = midpoint(points);
    if (points.length === 1) {
      applyGesture(panGesture(g, now.x - mid.x, now.y - mid.y));
      return;
    }
    const zoom = cameraRef.current.zoom * g.s;
    const k = Math.max(0.85 / zoom, Math.min(MAX_RELIEF_SCALE / zoom, spread(points) / distance));
    applyGesture(panGesture(zoomGesture(g, k, mid.x, mid.y), now.x - mid.x, now.y - mid.y));
  }

  function up(e: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(e.pointerId)) return;
    if (pointers.current.size) rebase();
    else commit();
  }

  const zoomButton = (factor: number) => {
    if (zoomBy(factor, size.width / 2, size.height / 2, true)) schedule(200);
  };

  return (
    <section className="aw-map" data-quality={lite ? "low" : "high"} aria-label="Bản đồ địa hình Việt Nam">
      <div
        className="aw-viewport"
        ref={host}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <div className="aw-surface">
          <div className="aw-world" ref={back} aria-hidden="true">
            <div className="aw-region">
              <div className="aw-context" style={rect} />
            </div>
          </div>
          <Drum />
          {!lite && <TerrainClipDefs coastline={lines.coastline} />}
          <div className="aw-world" ref={world}>
            <div className="aw-land" style={rect}>
              <LandUnderfill unitPx={rect.height / VECTOR_PATHS.height} lite={lite} coastline={lines.coastline} />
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
            <VectorOverlay
              rect={rect}
              borders={borders}
              zoom={camera.zoom}
              lite={lite}
              coastline={lines.coastline}
              borderPath={lines.borders}
            />
          </div>
          <div className="aw-marks" ref={marks}>
            {NEIGHBOURS.map((country) => {
              const { x, y } = project(country.coords, rect);
              return (
                <span key={country.id} className="aw-country" data-country={country.id} style={at(x, y)}>
                  {country.name}
                </span>
              );
            })}
            {archipelagos.flatMap((a) =>
              a.islands.map((island) => {
                const { x, y } = project(island.coords, rect);
                return <i key={a.id + island.name} className="aw-island" style={at(x, y)} />;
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
                style={at(p.x, p.y)}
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
          <button type="button" aria-label="Phóng to bản đồ" onClick={() => zoomButton(1.4)}>
            <Plus />
          </button>
          <button type="button" aria-label="Thu nhỏ bản đồ" onClick={() => zoomButton(1 / 1.4)}>
            <Minus />
          </button>
          <button
            type="button"
            aria-label="Về toàn cảnh"
            onClick={() => {
              applyGesture(gestureBetween(size, camera, home), true);
              schedule(200);
            }}
          >
            <LocateFixed />
          </button>
        </div>
      </div>
    </section>
  );
});
