# S7: sa bàn theo thời đại (2026-12-02)

Goal: the sand table shows the right century in every lesson, its controls work, and stage 4 shows the student's choices. The atlas stays as it is. Skills in `.agent/skills` and the showcase registry are Trung's work in progress: not touched here.

## Modules (frontend/src/scene/)

| File | three.js | Owner |
|---|---|---|
| `era.ts`: which kit a lesson uses | no | session 1 |
| `plan.ts`: every unit and prop to place, deterministic | no | session 1 |
| `kit.ts`: geometry of every model, per tone | yes | Codex |
| `look.ts`: lights, sky, terrain colours, arrows, smoke | yes | Codex |
| `silk-map.ts`: renderer, camera, labels, interaction; consumes the four above | yes | session 5 |
| `lib/variation.ts`: choices → a modified simulation | no | session 2 |

`kit.ts` and `look.ts` are only imported by `silk-map.ts`, so three.js stays in its lazy chunk.

## Contract

```ts
// era.ts
export type EraKit = 'premodern' | 'ww2' | 'indochina' | 'vietnam';   // <1900, 1939-45 (Bài 4), 1954, 1975
export function eraKit(lesson: { year?: string; era?: string; simulation?: { scene: Scene } }): EraKit;
// scene.kit (new optional zod enum in sceneSchema) wins; else the first 3-4 digit number in lesson.year/era.

// plan.ts
export type ModelKind =
  | 'infantry' | 'musketeer' | 'rifleman' | 'elephant' | 'boat' | 'cannon' | 'howitzer' | 'tank' | 'banner'
  | 'tent' | 'palisade' | 'watchtower' | 'stake' | 'torch' | 'hut' | 'tileHouse' | 'citadelGate' | 'citadelWall'
  | 'townHouse' | 'factory' | 'bunker' | 'sandbags' | 'hedgehog' | 'trench' | 'airstrip' | 'rubble'
  | 'bamboo' | 'broadleaf' | 'palm' | 'pine' | 'rock' | 'reed';
export type PropSlot = { model: ModelKind; x: number; z: number; rot: number; scale: number; group: string };
export type UnitSlot = { model: ModelKind; side: 'a' | 'b'; group: string; offset: Point; path: Point[]; from: number; to: number; phase: number };
export type ScenePlan = { kit: EraKit; props: PropSlot[]; units: UnitSlot[] };
export function buildPlan(lesson: SceneLesson & { id?: string }): ScenePlan;
```

- `x`/`z` world units (table 240 × 186). Y is not in the plan: the renderer puts everything on `terrainHeight`.
- Every unit count comes from `unitCounts` (one model per ~3 men, at least 1 when the count is > 0, capped). `aSpecialKind`/`bSpecialKind` decide the special model. No tank unless the lesson says `tank`.
- `group` of props: `tents`, `palisade`, `torches`, `village`, `bamboo`, `flora`, `fort`, `stakes`; of units: `sideA`, `sideB`, `aSpecial`, `bSpecial`, `bArtillery`, `bannersA`, `bannersB`. The editor switches (`propsConfig`: elephants, banners, tents, palisade, fire, village, bamboo) act on these groups.
- Same lesson → same plan (seed from the lesson id). Props never stand in a river or on a route.

```ts
// kit.ts
export type Tone = 'faction' | 'factionDark' | 'wood' | 'woodDark' | 'bronze' | 'steel' | 'skin' | 'cloth' | 'thatch' | 'tile' | 'brick'
  | 'plaster' | 'stone' | 'earth' | 'canvas' | 'leaf' | 'leafDark' | 'leafLight' | 'hide' | 'ivory' | 'black' | 'fire';
export type Part = { geometry: BufferGeometry; tone: Tone };
export function buildModel(kind: ModelKind): Part[];   // one merged geometry per tone; faces -Z; stands on y = 0
export const MODEL_SIZE: Record<ModelKind, number>;     // approximate height in world units
```

The renderer draws each (model, side) as one `InstancedMesh` per part. `Tone` colours are CSS tokens `--scene-<tone>` read through `palette()`, except `faction`/`factionDark` (the lesson's faction colour).
