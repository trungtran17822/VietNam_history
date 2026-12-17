// The atlas's places without any map code: the landmarks, the 34 province-level units and the two archipelagos,
// loaded from compiled Atlas JSON via src/data/atlasSnapshot.ts (backed by content/compiled/atlas.json & schemas/atlas.schema.ts).
// One id space, as in the 3D scene: lessons link to #/atlas?place=<id> and ANY of these ids opens a card.
import { COMPILED_ATLAS } from '../../data/atlasSnapshot';
import { KINDS, type BattleEvent, type Kind, type Landmark, type Province, type Source } from './search';

export const LANDMARKS = COMPILED_ATLAS.landmarks as unknown as Landmark[];
export const PROVINCES = [...COMPILED_ATLAS.provinces].sort((a, b) => a.name.localeCompare(b.name, 'vi')) as unknown as Province[];
export const REGIONS: string[] = [...new Set(COMPILED_ATLAS.provinces.map(p => p.region))];

export interface Archipelago {
  id: string;
  name: string;
  provinceId: string;
  islands: { name: string }[];
}

const { hoangSa, truongSa } = COMPILED_ATLAS.sovereigntyLock;

export const ARCHIPELAGOS: Archipelago[] = [
  {
    id: hoangSa.id,
    name: hoangSa.name,
    provinceId: hoangSa.provinceId,
    islands: hoangSa.islands.map((island) => ({ name: island.name }))
  },
  {
    id: truongSa.id,
    name: truongSa.name,
    provinceId: truongSa.provinceId,
    islands: truongSa.islands.map((island) => ({ name: island.name }))
  }
];

export const ARCHIPELAGO_DETAILS: Record<
  string,
  { summary: string; heritageYear: string; battles: BattleEvent[]; sources: Source[]; realPhotos: string[] }
> = {
  [hoangSa.id]: hoangSa.details,
  [truongSa.id]: truongSa.details
};

export const KIND_LABEL = Object.fromEntries(KINDS.map((k) => [k.id, k.label])) as Record<Kind, string>;
/** Marker colour per kind: [CSS variable, fallback]. The legend marks use the same pair. */
export const KIND_COLORS: Record<Kind, [string, string]> = {
  'chien-truong': ['--vermilion', '#A8412F'],
  'kinh-do': ['--ochre', '#B79B5E'],
  unesco: ['--muted-indigo', '#3E5C76'],
  'di-tich': ['--sepia', '#7A5C3E'],
  'danh-thang': ['--deep-green', '#4F6355']
};

export const provinceName = (id: string) => PROVINCES.find((p) => p.id === id)?.name ?? '';

export type PlaceType = 'landmark' | 'archipelago' | 'province';
export interface Place {
  id: string;
  type: PlaceType;
  name: string;
}

/** Any atlas id to its name and type; null for an unknown id. */
export function placeOf(id: string | null | undefined): Place | null {
  if (!id) return null;
  const l = LANDMARKS.find((x) => x.id === id);
  if (l) return { id, type: 'landmark', name: l.name };
  const a = ARCHIPELAGOS.find((x) => x.id === id);
  if (a) return { id, type: 'archipelago', name: a.name };
  const p = PROVINCES.find((x) => x.id === id);
  return p ? { id, type: 'province', name: p.name } : null;
}
