import bounds from '../../content/atlas/viewport.json';
import { COMPILED_ATLAS } from '../../data/atlasSnapshot';
import { KIND_LABEL, LANDMARKS, PROVINCES, provinceName } from './places';
import { filterLandmarks, searchProvinces, KINDS, type Kind } from './search';

const { hoangSa, truongSa } = COMPILED_ATLAS.sovereigntyLock;
export const archipelagos = [hoangSa, truongSa];
export const mapPoints = new Map<string, Point>([
  ...COMPILED_ATLAS.landmarks.map((p) => [p.id, p] as const),
  ...archipelagos.map((p) => [p.id, p] as const),
  ...COMPILED_ATLAS.provinces.map((p) => [p.id, { ...p, coords: p.label }] as const),
]);

type Point = { id: string; name: string; coords?: [number, number] };
export type Result = { id: string; name: string; detail: string; score: number };
export const ISLANDS = 'islands';

export function lookup(query: string, kinds: Kind[], region: string, featured: string): Result[] {
  const inRegion = (id: string) => !region || PROVINCES.some((p) => p.id === id && p.region === region);
  const landmarks = filterLandmarks(LANDMARKS, { query, kinds }, provinceName)
    .filter(({ item }) => inRegion(item.provinceId))
    .map(({ item, score }) => ({
      id: item.id,
      name: item.name,
      score,
      // A secondary tag can match the filter even when the primary kind differs.
      detail: [
        provinceName(item.provinceId),
        KIND_LABEL[item.kind],
        ...(item.tags ?? []).filter((tag) => kinds.includes(tag) && tag !== item.kind).map((tag) => KIND_LABEL[tag]),
      ].join(' · '),
    }));
  const islands = archipelagos.map((a) => ({
    id: a.id,
    name: a.name,
    type: 'tinh' as const,
    region: provinceName(a.provinceId),
  }));
  const areas = !kinds.length && (!region || region === ISLANDS) ? islands : [];
  if (!query.trim()) {
    // Start with a photo feature and one example of each type, then the index.
    const picks =
      !kinds.length && !region ? [featured, ...KINDS.map((k) => LANDMARKS.find((l) => l.kind === k.id)?.id)] : [];
    const lead = [...new Set(picks)].flatMap((id) => landmarks.filter((l) => l.id === id));
    return [
      ...lead,
      ...areas.map((a) => ({ id: a.id, name: a.name, detail: 'Quần đảo · ' + a.region, score: 0 })),
      ...landmarks.filter((l) => !picks.includes(l.id)),
    ];
  }
  const provinces = kinds.length ? [] : PROVINCES.filter((p) => inRegion(p.id));
  const places = searchProvinces([...provinces, ...areas], query)
    .slice(0, 4)
    .map(({ item, score }) => ({
      id: item.id,
      name: item.name,
      score,
      detail: areas.some((a) => a.id === item.id)
        ? 'Quần đảo · ' + item.region
        : [item.type === 'tinh' ? 'Tỉnh' : 'Thành phố', item.region].join(' · '),
    }));
  const ranked = [...places, ...landmarks].sort((a, b) => b.score - a.score);
  // Fuzzy matches help when the exact spelling is unknown, but should not
  // bury a direct hit under unrelated results.
  return ranked.some((hit) => hit.score >= 100) ? ranked.filter((hit) => hit.score >= 100) : ranked;
}

export type Size = { width: number; height: number };
export type Camera = { x: number; y: number; zoom: number };
export const home: Camera = { x: 0, y: 0, zoom: 1 };
const { west, east, north, south } = bounds;
const ratio = ((east - west) * Math.cos(((north + south) * Math.PI) / 360)) / (north - south);

export function frame(size: Size, camera: Camera) {
  const height = Math.max(1, Math.min(size.height - 14, size.width * 1.12)) * camera.zoom;
  const width = height * ratio;
  return { width, height, left: (size.width - width) / 2 + camera.x, top: (size.height - height) / 2 + camera.y };
}

export function project([lat, lng]: [number, number], rect: ReturnType<typeof frame>) {
  return {
    x: rect.left + (rect.width * (lng - west)) / (east - west),
    y: rect.top + (rect.height * (north - lat)) / (north - south),
  };
}

export function zoomAt(previous: Camera, factor: number, x = 0, y = 0, maxZoom = 6): Camera {
  const zoom = Math.max(1, Math.min(maxZoom, previous.zoom * factor));
  if (zoom === 1) return home;
  return { zoom, x: x - ((x - previous.x) * zoom) / previous.zoom, y: y - ((y - previous.y) * zoom) / previous.zoom };
}

/** Screen-space map applied on top of the committed camera while a gesture runs: p -> s*p + t. */
export type Gesture = { s: number; tx: number; ty: number };
export const IDENTITY: Gesture = { s: 1, tx: 0, ty: 0 };
export const isIdentity = (g: Gesture) => Math.abs(g.s - 1) < 1e-4 && Math.abs(g.tx) < 0.25 && Math.abs(g.ty) < 0.25;

/** Scale the gesture by `k` about the viewport point (cx, cy). */
export function zoomGesture(g: Gesture, k: number, cx: number, cy: number): Gesture {
  return { s: k * g.s, tx: k * g.tx + (1 - k) * cx, ty: k * g.ty + (1 - k) * cy };
}

export function panGesture(g: Gesture, dx: number, dy: number): Gesture {
  return { s: g.s, tx: g.tx + dx, ty: g.ty + dy };
}

/** The transform that maps the picture drawn for `from` onto the picture drawn for `to`. */
export function gestureBetween(size: Size, from: Camera, to: Camera): Gesture {
  const r0 = frame(size, from);
  const r1 = frame(size, to);
  const s = r1.height / r0.height;
  return { s, tx: r1.left - s * r0.left, ty: r1.top - s * r0.top };
}

/** The committed camera a gesture implies, clamped: zoom in [1, maxZoom], pan within ±48% of the map size. */
export function cameraAfter(size: Size, camera: Camera, g: Gesture, maxZoom: number): Camera {
  let zoom = camera.zoom * g.s;
  if (zoom <= 1.02) return home;
  zoom = Math.min(maxZoom, zoom);
  const r = frame(size, camera);
  // Where the viewport centre falls on the map as the gesture shows it.
  const u = (size.width / 2 - (g.s * r.left + g.tx)) / (g.s * r.width);
  const v = (size.height / 2 - (g.s * r.top + g.ty)) / (g.s * r.height);
  const next = frame(size, { x: 0, y: 0, zoom });
  const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));
  return {
    x: clamp(next.width * (0.5 - u), 0.48 * next.width),
    y: clamp(next.height * (0.5 - v), 0.48 * next.height),
    zoom,
  };
}

type Box = { x: number; y: number; halfW: number; halfH: number };
type Marker = {
  id: string;
  name: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
  label: boolean;
  island: boolean;
};
export function markers(size: Size, camera: Camera, ids: string[], active?: string) {
  const rect = frame(size, camera);
  const compact = size.width < 600;
  const boxes: Box[] = [];
  const output: Marker[] = [];
  const overlaps = (x: number, y: number, halfW: number, halfH: number) =>
    boxes.some((b) => Math.abs(b.x - x) < b.halfW + halfW && Math.abs(b.y - y) < b.halfH + halfH);
  const ordered = new Set([...archipelagos.map((p) => p.id), active, ...ids]);
  const limit = (compact ? 6 : 13) * camera.zoom;
  for (const id of ordered) {
    if (!id || output.length >= limit) continue;
    const p = mapPoints.get(id);
    if (!p?.coords) continue;
    const { x, y } = project(p.coords, rect);
    const island = archipelagos.some((a) => a.id === id);
    const selected = id === active;
    if (x < 0 || y < 0 || x > size.width || y > size.height) continue;
    if (!island && !selected && overlaps(x, y, compact ? 21 : 31, compact ? 20 : 28)) continue;
    const halfW = Math.min(
      size.width / 2 - 5,
      p.name.length * (compact ? 3.25 : 4.25) + (selected ? (compact ? 9 : 17) : 6),
    );
    const halfH = selected ? 21 : 14;
    const mark = { id, name: p.name, x, y, dx: 0, dy: 0, label: false, island };
    if (island) {
      mark.dx = Math.min(0, size.width - x - halfW - 6);
      mark.dy = compact ? -25 : -39;
      mark.label = true;
    } else {
      const side = x < size.width * 0.35 || selected ? -1 : 1;
      const gap = compact ? 15 : 48;
      for (const [sign, dy] of [
        [side, -12],
        [side, 19],
        [-side, 0],
        [-side, 30],
        [0, -43],
        [0, 44],
      ]) {
        const dx = sign * (gap + halfW);
        const cx = x + dx,
          cy = y + dy;
        if (cx - halfW < 3 || cx + halfW > size.width - 3 || cy - halfH < 0 || cy + halfH > size.height) continue;
        if (overlaps(cx, cy, halfW, halfH)) continue;
        Object.assign(mark, { dx, dy, label: true });
        break;
      }
    }
    boxes.push({ x, y, halfW: 16, halfH: 16 });
    if (mark.label) boxes.push({ x: x + mark.dx, y: y + mark.dy, halfW, halfH });
    output.push(mark);
  }
  return output;
}
