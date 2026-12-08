import { describe, expect, it } from 'vitest';
import bai4 from '../content/lessons/bai-4-chien-tranh-the-gioi-2.json';
import chiLang from '../content/lessons/chi-lang-xuong-giang-1427.json';
import hcm from '../content/lessons/chien-dich-ho-chi-minh-1975.json';
import dbp from '../content/lessons/dien-bien-phu-1954.json';
import mongNguyen from '../content/lessons/khang-chien-mong-nguyen-vuon-khong.json';
import ngocHoi from '../content/lessons/ngoc-hoi-ha-hoi-1789.json';
import rachGam from '../content/lessons/rach-gam-xoai-mut-1785.json';
import { validateLesson } from '../lib/lesson-schema';
import { KIT_FORBIDS, PROP_CAP, PROP_SWITCHES, SEGMENT_LEN, buildPlan, type ModelKind, type SceneLesson, type UnitSlot } from './plan';
import { HEIGHT_MAX, HEIGHT_MIN, makeTerrain, polyDist, segDist, terrainHeight, type Pt, type TerrainScene } from './terrain';

type Lesson = SceneLesson & { id: string };
const LESSONS = [ngocHoi, rachGam, chiLang, mongNguyen, dbp, hcm, bai4] as unknown as Lesson[];
const byId = (id: string) => LESSONS.find((l) => l.id.startsWith(id))!;
const KITS: Record<string, string> = { 'ngoc-hoi': 'premodern', 'rach-gam': 'premodern', 'chi-lang': 'premodern', 'khang-chien': 'premodern', 'dien-bien': 'indochina', 'chien-dich': 'vietnam', 'bai-4': 'ww2' };

const scene = (l: Lesson) => l.simulation!.scene;
const rivers = (l: Lesson) => scene(l).features.filter((f) => f.type === 'river').map((f) => ({ pts: f.points as Pt[], half: (f.size ?? 8) / 2 }));

/** Position of a unit at progress u of its path (by point index, as the renderer reads it), plus its offset. */
function at(unit: UnitSlot, u: number): Pt {
  const f = u * (unit.path.length - 1);
  const i = Math.min(unit.path.length - 2, Math.floor(f));
  const k = f - i;
  return [unit.path[i]![0] + (unit.path[i + 1]![0] - unit.path[i]![0]) * k + unit.offset[0], unit.path[i]![1] + (unit.path[i + 1]![1] - unit.path[i]![1]) * k + unit.offset[1]];
}

describe('the bundled 3D lessons', () => {
  it('are valid and carry the era kit in the data', () => {
    for (const l of LESSONS) {
      expect(validateLesson(l), l.id).toEqual([]);
      expect(buildPlan(l).kit, l.id).toBe(KITS[Object.keys(KITS).find((k) => l.id.startsWith(k))!]);
      expect((l.simulation!.scene as { kit?: string }).kit, l.id).toBe(buildPlan(l).kit);
    }
  });

  it('all build a plan with units and props, props within the cap', () => {
    for (const l of LESSONS) {
      const plan = buildPlan(l);
      expect(plan.units.length, l.id).toBeGreaterThan(8);
      expect(plan.props.length, l.id).toBeGreaterThan(40);
      expect(plan.props.length, l.id).toBeLessThanOrEqual(PROP_CAP);
      for (const p of plan.props) expect([p.x, p.z, p.rot, p.scale].every(Number.isFinite)).toBe(true);
    }
  });

  it('never draws a model of another era (anachronism guard)', () => {
    for (const l of LESSONS) {
      const plan = buildPlan(l);
      const asked = new Set<string>([scene(l).aSpecialKind ?? '', scene(l).bSpecialKind ?? '']);
      const allowed = (m: ModelKind) => (m === 'elephant' || m === 'boat' || m === 'tank' ? asked.has(m) : true);
      const forbidden = KIT_FORBIDS[plan.kit].filter((m) => !allowed(m));
      const used = new Set<string>([...plan.props.map((p) => p.model), ...plan.units.map((u) => u.model)]);
      for (const m of forbidden) expect(used.has(m), `${l.id} has ${m}`).toBe(false);
    }
    // the table spells out the worst cases
    for (const id of ['ngoc-hoi', 'rach-gam', 'chi-lang', 'khang-chien']) {
      const used = new Set<string>([...buildPlan(byId(id)).props.map((p) => p.model), ...buildPlan(byId(id)).units.map((u) => u.model)]);
      for (const m of ['tank', 'howitzer', 'rifleman', 'bunker', 'hedgehog', 'factory', 'pine', 'townHouse']) expect(used.has(m), `${id} has ${m}`).toBe(false);
    }
  });

  it('Bài 4 invents nothing: no bridge, railway, station, river, or ancient building', () => {
    const plan = buildPlan(byId('bai-4'));
    const models = new Set<string>(plan.props.map((p) => p.model));
    for (const m of ['citadelWall', 'palisade', 'watchtower', 'hut', 'elephant', 'boat']) expect(models.has(m)).toBe(false);
    expect(plan.units.some((u) => u.model === 'tank')).toBe(false); // the lesson names no special kind
  });

  it('has elephants in Ngọc Hồi and Chi Lăng, boats on the water in Rạch Gầm and Mông Nguyên', () => {
    for (const id of ['ngoc-hoi', 'chi-lang']) expect(buildPlan(byId(id)).units.filter((u) => u.model === 'elephant').length).toBeGreaterThan(2);
    for (const id of ['rach-gam', 'khang-chien']) {
      const l = byId(id);
      const boats = buildPlan(l).units.filter((u) => u.model === 'boat');
      expect(boats.length, id).toBeGreaterThan(4);
      for (const b of boats) {
        for (let k = 0; k <= 12; k++) {
          const p = at(b, k / 12);
          expect(Math.min(...rivers(l).map((r) => polyDist(p[0], p[1], r.pts) - r.half)), `${id} boat at ${p}`).toBeLessThan(0);
        }
      }
    }
  });

  it('draws the dien bien phu and ho chi minh machines of their time', () => {
    expect(buildPlan(byId('chien-dich')).units.some((u) => u.model === 'tank')).toBe(true);
    expect(buildPlan(byId('dien-bien')).units.some((u) => u.model === 'howitzer')).toBe(true);
    expect(buildPlan(byId('dien-bien')).props.some((p) => p.model === 'bunker')).toBe(true);
    expect(buildPlan(byId('dien-bien')).props.some((p) => p.model === 'airstrip')).toBe(true);
  });

  // CS-05: grass tufts fill open ground on a premodern or Vietnam table, never on a WW2 or Indochina battlefield.
  it('scatters grass on the premodern and Vietnam tables only, off routes and out of water', () => {
    for (const l of LESSONS) {
      const plan = buildPlan(l);
      const grass = plan.props.filter((p) => p.model === 'grass');
      if (plan.kit === 'premodern' || plan.kit === 'vietnam') expect(grass.length, `${l.id} grass`).toBeGreaterThan(40);
      else expect(grass.length, `${l.id} grass`).toBe(0);
      const routes = scene(l).routes.map((r) => r.points as Pt[]);
      for (const p of grass) {
        expect(Math.min(...routes.map((r) => polyDist(p.x, p.z, r))), `${l.id} grass on a route`).toBeGreaterThanOrEqual(3.99);
        for (const r of rivers(l)) expect(polyDist(p.x, p.z, r.pts), `${l.id} grass in a river`).toBeGreaterThanOrEqual(r.half + 1.49);
      }
    }
  });

  // CS-05 (rule 2): a route that crosses a river gets a bridge at the crossing; one that runs along the bank does not.
  it('puts a bridge where a route crosses a river, inside the channel', () => {
    for (const l of LESSONS) {
      const plan = buildPlan(l);
      for (const b of plan.bridges) {
        const nearest = Math.min(...rivers(l).map((r) => polyDist(b.x, b.z, r.pts) - r.half));
        expect(nearest, `${l.id} bridge at ${b.x},${b.z} is in the channel`).toBeLessThan(0);
      }
      if (rivers(l).length === 0) expect(plan.bridges.length, l.id).toBe(0);
    }
    // Rạch Gầm and Mông Nguyên march across water: their routes cross a river, so they get a bridge
    expect(buildPlan(byId('rach-gam')).bridges.length).toBeGreaterThan(0);
    expect(buildPlan(byId('khang-chien')).bridges.length).toBeGreaterThan(0);
  });

  it('is deterministic: the same lesson (or a copy) gives an equal plan', () => {
    for (const l of LESSONS) {
      expect(buildPlan(l)).toEqual(buildPlan(l));
      expect(buildPlan(structuredClone(l))).toEqual(buildPlan(l));
    }
  });

  it('follows the unit counts: more men, more models; zero, none', () => {
    const l = byId('chi-lang');
    const withCounts = (unitCounts: Record<string, number>) => ({ ...l, simulation: { ...l.simulation!, unitCounts } }) as Lesson;
    const count = (plan: ReturnType<typeof buildPlan>, group: string) => plan.units.filter((u) => u.group === group).length;
    const small = buildPlan(withCounts({ aInfantry: 6, aSpecial: 1, bInfantry: 6 }));
    const big = buildPlan(withCounts({ aInfantry: 90, aSpecial: 8, bInfantry: 90 }));
    expect(count(big, 'sideA')).toBeGreaterThan(count(small, 'sideA'));
    expect(count(big, 'aSpecial')).toBeGreaterThan(count(small, 'aSpecial'));
    expect(count(small, 'sideA')).toBe(2);
    expect(count(small, 'aSpecial')).toBe(1);
    const none = buildPlan(withCounts({ aInfantry: 0, aSpecial: 0, bInfantry: 0 }));
    expect(none.units.length).toBe(0);
    expect(count(buildPlan(withCounts({ aInfantry: 1 })), 'sideA')).toBe(1);
    // v1 key names still work (Ngọc Hồi)
    const v1 = byId('ngoc-hoi');
    expect(buildPlan({ ...v1, simulation: { ...v1.simulation!, unitCounts: { taySonInfantry: 0, taySonElephants: 0, qingInfantry: 30, qingCannons: 0 } } }).units.every((u) => u.side === 'b')).toBe(true);
  });

  it('keeps units of a rank apart', () => {
    for (const l of LESSONS) {
      const units = buildPlan(l).units.filter((u) => u.path[0]![0] !== u.path[1]![0] || u.path[0]![1] !== u.path[1]![1]);
      const starts = units.map((u) => at(u, 0));
      for (const u of [0, 0.5, 1]) {
        units.forEach((a, i) => units.forEach((b, j) => {
          if (j <= i || a.group !== b.group || a.model === 'banner') return;
          if (Math.hypot(starts[i]![0] - starts[j]![0], starts[i]![1] - starts[j]![1]) > 14 && u > 0) return; // other lane
          const pa = at(a, u);
          const pb = at(b, u);
          expect(Math.hypot(pa[0] - pb[0], pa[1] - pb[1]), `${l.id} ${a.group}/${b.group} at ${u}`).toBeGreaterThanOrEqual(2.6);
        }));
      }
    }
  });

  it('puts units on the table, with from < to', () => {
    for (const l of LESSONS) {
      for (const u of buildPlan(l).units) {
        expect(u.path.length).toBeGreaterThanOrEqual(2);
        expect(u.path.every(([x, z]) => Math.abs(x) <= 120 && Math.abs(z) <= 93)).toBe(true);
        expect(u.to).toBeGreaterThan(u.from);
        expect(u.phase).toBeGreaterThanOrEqual(0);
        expect(u.phase).toBeLessThan(1);
      }
    }
  });

  it('keeps props off routes and out of rivers (stakes and reeds excepted), on the table', () => {
    for (const l of LESSONS) {
      const routes = scene(l).routes.map((r) => r.points as Pt[]);
      for (const p of buildPlan(l).props) {
        expect(Math.abs(p.x) <= 114 && Math.abs(p.z) <= 87, `${l.id} ${p.model} at ${p.x},${p.z}`).toBe(true);
        if (p.group !== 'stakes') expect(Math.min(...routes.map((r) => polyDist(p.x, p.z, r))), `${l.id} ${p.model} on a route`).toBeGreaterThanOrEqual(3.99);
        if (p.model !== 'reed' && p.model !== 'stake') for (const r of rivers(l)) expect(polyDist(p.x, p.z, r.pts), `${l.id} ${p.model} in a river`).toBeGreaterThanOrEqual(r.half + 1.49);
      }
    }
  });

  it('only puts stakes in water in the lesson that has them', () => {
    const l = byId('khang-chien');
    const stakes = buildPlan(l).props.filter((p) => p.group === 'stakes');
    expect(stakes.length).toBeGreaterThan(10);
    expect(buildPlan(byId('ngoc-hoi')).props.some((p) => p.group === 'stakes')).toBe(false);
  });

  it('lays palisades, trenches, sandbags and citadel walls end to end (kit.ts lengths): no overlap, no gap', () => {
    let ringPieces = 0;
    let joined = 0;
    for (const l of LESSONS) {
      const props = buildPlan(l).props;
      for (const model of ['palisade', 'trench', 'sandbags'] as const) {
        const ring = props.filter((p) => p.model === model);
        for (const p of ring) {
          const d = Math.min(...ring.filter((q) => q !== p).map((q) => Math.hypot(q.x - p.x, q.z - p.z)));
          if (!Number.isFinite(d)) continue;
          expect(d, `${l.id} ${model} overlaps its neighbour`).toBeGreaterThanOrEqual(SEGMENT_LEN[model] * 0.85);
          ringPieces++;
          if (d <= SEGMENT_LEN[model] + 0.05) joined++;
        }
      }
      // walls on one side of a fort stand in line, exactly one segment apart
      const walls = props.filter((p) => p.model === 'citadelWall');
      for (const p of walls) for (const q of walls) {
        if (p === q || Math.abs(Math.sin(p.rot - q.rot)) > 0.01) continue;
        const along = [Math.cos(p.rot), Math.sin(p.rot)];
        const gap = Math.abs((q.x - p.x) * along[1]! - (q.z - p.z) * along[0]!);
        if (gap < 1) expect(Math.hypot(q.x - p.x, q.z - p.z), `${l.id} walls overlap`).toBeGreaterThanOrEqual(SEGMENT_LEN.citadelWall - 0.05);
      }
    }
    expect(ringPieces).toBeGreaterThan(40);
    expect(joined / ringPieces).toBeGreaterThan(0.9); // gaps only where a route or river cuts the ring
  });

  it('maps every editor switch to groups that exist somewhere', () => {
    expect(Object.keys(PROP_SWITCHES).sort()).toEqual(['bamboo', 'banners', 'elephants', 'fire', 'palisade', 'tents', 'village']);
    const groups = new Set(LESSONS.flatMap((l) => [...buildPlan(l).props.map((p) => p.group), ...buildPlan(l).units.map((u) => u.group)]));
    for (const [key, list] of Object.entries(PROP_SWITCHES)) expect(list.some((g) => groups.has(g)), key).toBe(true);
    expect(PROP_SWITCHES.elephants).toEqual(['aSpecial', 'bSpecial']);
  });
});

describe('garrisons and bases', () => {
  const garrison = (l: Lesson, side: 'a' | 'b') => buildPlan(l).units.filter((u) => u.side === side && u.lane === undefined);
  const men = (units: UnitSlot[]) => units.filter((u) => ['infantry', 'musketeer', 'rifleman'].includes(u.model));
  const near = (u: UnitSlot, c: Pt, r: number) => Math.hypot(u.path[0]![0] - c[0], u.path[0]![1] - c[1]) <= r;

  it('keeps defenders in the Ngọc Hồi fort from the start, with a banner and half the guns, and the rest on the route', () => {
    const l = byId('ngoc-hoi');
    const plan = buildPlan(l);
    const site = plan.sites[scene(l).features.findIndex((f) => f.type === 'fort')]!;
    const g = garrison(l, 'b');
    expect(men(g).length).toBeGreaterThanOrEqual(5);
    expect(g.filter((u) => u.model === 'cannon').length).toBe(3);
    expect(g.some((u) => u.model === 'banner')).toBe(true);
    for (const u of g) expect(near(u, site.c, site.R * 1.1 + 16), `${u.model} far from its fort`).toBe(true);
    // the rest marches: 18 infantry models in all, 6 guns
    const all = plan.units.filter((u) => u.side === 'b');
    expect(men(all).length).toBe(18);
    expect(all.filter((u) => u.model === 'cannon').length).toBe(6);
    expect(men(all).length - men(g).length).toBeGreaterThan(5);
    // Tây Sơn marches out of its camp: no garrison on side A
    expect(garrison(l, 'a').length).toBe(0);
  });

  it('shrinks the Ngọc Hồi citadel off the river instead of sliding it far, and keeps the river out of its walls', () => {
    const l = byId('ngoc-hoi');
    const f = scene(l).features.findIndex((x) => x.type === 'fort');
    const site = buildPlan(l).sites[f]!;
    expect(site.R).toBeLessThan(22);
    expect(Math.hypot(site.c[0] - 2, site.c[1] + 26)).toBeLessThan(28);
    for (const w of buildPlan(l).props.filter((p) => p.model === 'citadelWall' || p.model === 'citadelGate')) {
      for (const e of [-1, 1]) for (const r of rivers(l)) expect(polyDist(w.x + Math.cos(w.rot) * 4 * e, w.z + Math.sin(w.rot) * 4 * e, r.pts), 'wall end in the river').toBeGreaterThanOrEqual(r.half + 0.7);
    }
  });

  it('shares the Điện Biên Phủ garrison out over its three forts, the biggest keeping the most', () => {
    const l = byId('dien-bien');
    const plan = buildPlan(l);
    const forts = scene(l).features.flatMap((f, i) => (f.type === 'fort' ? [{ size: f.size ?? 0, site: plan.sites[i]! }] : []));
    expect(forts.length).toBe(3);
    const g = men(garrison(l, 'b'));
    const per = forts.map((f) => g.filter((u) => near(u, f.site.c, f.site.R * 1.1 + 16)).length);
    expect(per.reduce((s, n) => s + n, 0)).toBe(g.length);
    expect(Math.min(...per)).toBeGreaterThanOrEqual(1);
    expect(per[forts.findIndex((f) => f.size === 26)]).toBe(Math.max(...per));
    expect(garrison(l, 'b').filter((u) => u.model === 'howitzer').length).toBe(2);
    expect(men(plan.units.filter((u) => u.side === 'b')).length).toBe(13);
  });

  it('puts the encircled German army in its Bài 4 camp, and a ruined city where Stalingrad is labelled', () => {
    const l = byId('bai-4');
    const camp = scene(l).features.find((f) => f.type === 'camp')!.at as Pt;
    const g = garrison(l, 'b');
    expect(men(g).length).toBeGreaterThanOrEqual(4);
    for (const u of g) expect(near(u, camp, 22)).toBe(true);
    const label = scene(l).labels.find((x) => x.text.includes('Xta-lin'))!.at as Pt;
    const city = buildPlan(l).props.filter((p) => ['townHouse', 'factory', 'rubble'].includes(p.model) && Math.hypot(p.x - label[0], p.z - label[1]) < 22);
    expect(new Set(city.map((p) => p.model)).size).toBe(3);
    const tents = buildPlan(l).props.filter((p) => p.model === 'tent');
    for (const c of city) for (const t of tents) expect(Math.hypot(c.x - t.x, c.z - t.z)).toBeGreaterThan(3);
  });

  it('stands a garrison between the tents and off the walls', () => {
    for (const l of LESSONS) {
      const props = buildPlan(l).props;
      const walls = props.filter((p) => ['citadelWall', 'palisade', 'sandbags', 'trench'].includes(p.model));
      const g = garrison(l, 'a').concat(garrison(l, 'b')).filter((u) => u.model !== 'banner');
      const bad = g.filter((u) => walls.some((w) => {
        const len = w.model === 'palisade' ? 6 : w.model === 'sandbags' ? 5 : 8;
        const dx = Math.cos(w.rot) * len / 2;
        const dz = Math.sin(w.rot) * len / 2;
        return segDist(u.path[0]![0], u.path[0]![1], w.x - dx, w.z - dz, w.x + dx, w.z + dz) < 1;
      }));
      expect(bad.length, `${l.id}: ${bad.length} of ${g.length} on a wall`).toBeLessThanOrEqual(Math.ceil(g.length * 0.1));
    }
  });
});

describe('terrain', () => {
  const grid = (fn: (x: number, z: number) => number, step = 3) => {
    const out: number[] = [];
    for (let x = -120; x <= 120; x += step) for (let z = -93; z <= 93; z += step) out.push(fn(x, z));
    return out;
  };
  const base = (terrain: TerrainScene['terrain'], extra: Partial<TerrainScene> = {}): TerrainScene => ({ terrain, features: [], routes: [], ...extra });

  it('stays finite and within bounds on every lesson', () => {
    for (const l of LESSONS) {
      const h = makeTerrain(scene(l) as TerrainScene);
      const values = grid(h, 2);
      expect(values.every(Number.isFinite), l.id).toBe(true);
      expect(Math.min(...values), l.id).toBeGreaterThanOrEqual(HEIGHT_MIN);
      expect(Math.max(...values), l.id).toBeLessThanOrEqual(HEIGHT_MAX);
    }
    expect(terrainHeight(base('plain'), NaN, 3)).toBe(0);
  });

  it('is flat on a plain and in a city, and the same on every call', () => {
    const plain = makeTerrain(base('plain'));
    const v = grid(plain);
    expect(Math.max(...v) - Math.min(...v)).toBeLessThanOrEqual(2.05);
    expect(Math.max(...grid(makeTerrain(base('urban'))))).toBeLessThanOrEqual(0.5);
    expect(plain(12.3, -4.5)).toBe(plain(12.3, -4.5));
    expect(terrainHeight(base('plain'), 12.3, -4.5)).toBe(plain(12.3, -4.5));
    // Ngọc Hồi is a plain: the old mountains in the north and the south-west are gone
    expect(Math.max(...grid(makeTerrain(scene(byId('ngoc-hoi')) as TerrainScene)))).toBeLessThanOrEqual(2.05);
  });

  it('raises ridges for a pass and a ring of hills for a basin, but not in the middle', () => {
    const pass = makeTerrain(base('mountain-pass'));
    const basin = makeTerrain(base('basin'));
    expect(Math.max(pass(-110, -80), pass(110, 80), pass(-110, 80))).toBeGreaterThan(5);
    expect(Math.max(basin(-112, 0), basin(112, 0), basin(0, 88))).toBeGreaterThan(5);
    expect(Math.abs(basin(0, 0))).toBeLessThan(1);
  });

  it('raises hills in every preset', () => {
    for (const t of ['plain', 'river', 'coast-river', 'mountain-pass', 'basin', 'urban'] as const) {
      const h = makeTerrain(base(t, { features: [{ type: 'hill', at: [20, 10], size: 15 }] }));
      expect(h(20, 10), t).toBeGreaterThan(8);
    }
  });

  it('carves rivers to or below zero, with a gentle shoulder', () => {
    const river = { type: 'river' as const, points: [[-120, 0], [0, 10], [120, 0]] as Pt[], size: 20 };
    for (const t of ['plain', 'river', 'basin', 'mountain-pass'] as const) {
      const h = makeTerrain(base(t, { features: [river, { type: 'hill', at: [0, 12], size: 14 }] }));
      for (let x = -100; x <= 100; x += 10) expect(h(x, x <= 0 ? ((x + 120) / 120) * 10 : 10 - x / 12), `${t} ${x}`).toBeLessThanOrEqual(0);
    }
    const h = makeTerrain(base('plain', { features: [river] }));
    for (let d = 0; d < 40; d++) expect(Math.abs(h(-60, -3 + d + 0.5) - h(-60, -3 + d)), `shoulder ${d}`).toBeLessThan(1.2);
  });

  it('keeps routes walkable: no relief near a route, mountains or not', () => {
    const route = { faction: 'a' as const, points: [[-100, -60], [0, 0], [100, 60]] as Pt[], from: 0, to: 1 };
    const h = makeTerrain(base('mountain-pass', { routes: [route] }));
    for (let t = 0; t <= 1; t += 0.02) expect(h(-100 + 200 * t, -60 + 120 * t)).toBeLessThanOrEqual(1.1);
    const hilly = makeTerrain(base('basin', { routes: [{ ...route, points: [[-118, 0], [118, 0]] as Pt[] }] }));
    for (let x = -118; x <= 118; x += 4) expect(hilly(x, 0)).toBeLessThanOrEqual(1.1);
  });
});
