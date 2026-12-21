// The 3D sand table renderer. Everything lesson-specific comes from `simulation.scene` and the era kit:
// plan.ts says what to place, terrain.ts how high the ground is, kit.ts what each model looks like and
// look.ts how the table, water, arrows and air are drawn. This file only wires them: instanced meshes
// (one per model part), camera presets and pointer input; labels.ts draws the HTML labels and legend. Loaded as its own lazy chunk.
import {
  ACESFilmicToneMapping, CanvasTexture, Color, DynamicDrawUsage, InstancedMesh, MeshStandardMaterial, Object3D,
  OrthographicCamera, PCFSoftShadowMap, PerspectiveCamera, Scene as ThreeScene, SRGBColorSpace, Vector3, WebGLRenderer
} from 'three';
import type { DirectionalLight, Texture } from 'three';
import type { Lesson, Point } from '../lib/lesson-schema';
import { degrade, profileFor, type DeviceProfile } from '../lib/device';
import { sceneDuration } from '../lib/timeline';
import { isFeatureEnabled } from '../config/featureFlags';
import { DemandRenderController, reportMotionMetrics } from '@packages/motion-engine/index';
import { resourceArbiter } from '@packages/motion-engine/resourceArbiter';
import { paintMap, paintTerrainBump, palette, riverWidth, routeReveal, sampleLine } from './artwork';
import { normalizeCounts } from './counts';
import { approachMood, MOODS, moodAt, type Mood, type MoodParams } from './mood';
import { Overlay } from './labels';
import { buildModel, MODEL_SIZE, type Part, type Tone } from './kit';
import { buildArrows, buildAtmosphere, buildBackdrop, buildBridges, buildContactShadows, buildUnitHalos, buildEnvironment, applyMood, buildLights, buildObjectivePools, buildSky, buildTable, buildTerrain, buildWater, type Disposables, type LightRig } from './look';
import { buildPlan, BRIDGE_DECK, PROP_SWITCHES, SEGMENT_LEN, type Bridge, type ModelKind, type PropSlot, type UnitSlot } from './plan';
import { DEFAULT_RESET_DURATION_MS, easeOutCubic } from './sandtable-controls';
import { makeTerrain, polyDist, type Pt } from './terrain';

export type Quality = 'high' | 'low';
export type PresetName = 'overview' | 'first_person' | 'follow_troops' | 'close_up' | 'top_down';
export const CAVEAT_TEXT = 'Trang phục và màu sắc chỉ là minh họa, chờ chuyên gia thẩm định';
type SceneLesson = Required<Pick<Lesson, 'simulation' | 'factions'>> & Partial<Pick<Lesson, 'sections' | 'id' | 'year' | 'era'>>;
type Options = { profile?: DeviceProfile; tier?: 1 | 2; lesson: SceneLesson; onProgressUpdate?: (progress: number) => void };
type Side = 'a' | 'b';
type Batch = { group: string; meshes: InstancedMesh[]; model: ModelKind; units?: UnitSlot[]; slots?: PropSlot[]; s0: number }; // s0: first contact-shadow index (-1: none)
type Node = ReturnType<typeof sampleLine>[number];

const TILT_MIN = -0.9, TILT_MAX = 0.6; // user tilt range (radians) added to a preset's elevation
const FOV: Record<PresetName, number> = { overview: 32, first_person: 52, follow_troops: 32, close_up: 30, top_down: 30 };
const OVERVIEW_DIR = new Vector3(0, Math.sin(0.94), Math.cos(0.94)); // 54 degrees above the table: it fills the frame
const FOLLOW_OFFSET = new Vector3(0, 40, 42); // 58 away: a whole column and its arrow head fit
const CLOSE_OFFSET = new Vector3(14, 34, 36); // 52 away
const PRESET_ALIASES: Record<string, PresetName> = {
  'Toàn cảnh': 'overview', overview_map: 'overview', 'Toàn cảnh sa bàn': 'overview', 'Góc nhìn thứ nhất': 'first_person',
  'Góc nhìn chiến sĩ': 'first_person', 'Theo quân': 'follow_troops', 'Cận cảnh': 'close_up', 'Từ trên': 'top_down'
};
// The table (with its rim) as eight corners, used to fit the overview.
const CORNERS = [-124, 124].flatMap((x) => [-97, 97].flatMap((z) => [-1, 5].map((y) => new Vector3(x, y, z))));
// Half-width of the soft contact shadow under each model (none for walls, boats, banners and small things).
const SHADOW: Partial<Record<ModelKind, number>> = {
  infantry: 1.1, musketeer: 1.1, rifleman: 1.1, elephant: 3.2, cannon: 1.7, howitzer: 2, tank: 2.6, tent: 2.6, hut: 2.4, tileHouse: 3.4, townHouse: 3.4,
  factory: 5, bunker: 2.4, watchtower: 2, bamboo: 1.4, broadleaf: 2.6, palm: 1.6, pine: 2, rock: 1.5, citadelGate: 3
};
const GROWS = new Set<ModelKind>(['tent', 'bamboo', 'broadleaf', 'palm', 'pine', 'rock', 'grass']); // props that grow a little with the camera distance
const MAX_UNITS = 160;
const MAX_HALOS = 360; // one faction pool per unit, more than the contact-shadow slots // contact-shadow slots kept for units
const WALKERS = new Set<ModelKind>(['infantry', 'musketeer', 'rifleman', 'elephant']);
const METAL: Partial<Record<Tone, number>> = { bronze: 0.4, steel: 0.45 };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const bucket = <T>(items: T[], keyOf: (t: T) => string) => {
  const out = new Map<string, T[]>();
  for (const item of items) out.set(keyOf(item), [...(out.get(keyOf(item)) ?? []), item]);
  return out;
};
const mean = (pts: readonly Point[]): Point => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];

export class SilkMapScene {
  currentTime = 0;
  isPlaying = false;
  playbackSpeed = 1;
  durationSeconds: number;
  /** The preset on screen. Player reads it every progress tick, so keyframes and manual picks both show. */
  activePreset: PresetName = 'overview';

  private container: HTMLElement;
  private options: Options;
  private profile: DeviceProfile;
  private sim: SceneLesson['simulation'];
  private theme = palette();
  private counts: Record<string, number>;
  private colors: Record<Side, string>;
  private height: (x: number, z: number) => number;
  private rivers: { pts: Pt[]; half: number }[];
  private world = new ThreeScene();
  private renderer: WebGLRenderer;
  private persp: PerspectiveCamera;
  private ortho: OrthographicCamera;
  private camera: PerspectiveCamera | OrthographicCamera;
  private rig: LightRig;
  private key: DirectionalLight;
  private d: Disposables = { geometries: [], materials: [], textures: [] }; // everything to dispose in destroy()
  private models = new Map<ModelKind, Part[]>();
  private tones = new Map<string, MeshStandardMaterial>();
  private propBatches: Batch[] = [];
  private unitBatches: Batch[] = [];
  private hidden = new Set<string>(); // plan groups switched off
  private water: ReturnType<typeof buildWater>;
  private arrows: ReturnType<typeof buildArrows>;
  private pools: ReturnType<typeof buildObjectivePools>;
  private air: ReturnType<typeof buildAtmosphere>;
  private plan: ReturnType<typeof buildPlan>;
  private bridges: Bridge[] = []; // CS-05: where a route crosses a river; units there walk on the deck
  private sky: ReturnType<typeof buildSky>;
  private backdrop: Texture;
  private shadows: ReturnType<typeof buildContactShadows>;
  private halos: ReturnType<typeof buildUnitHalos>;
  private shadowProps = 0; // contact-shadow slots of the props; the units' come after
  private shadowEnd = 0;
  private scale = 1; // models grow with the camera distance (units up to 1.75, banners 2.2, props 1.15) so troops read in the overview
  private bannerScale = 1;
  private reveal = 1; // how much of side A's routes is drawn (mean)
  private fpBack = 18; // first_person: how far behind the column the eye stands
  private farLabels = false;
  private unitXZ: number[] = [];
  private software = false;
  private mood: MoodParams = MOODS.day; // the lights now; eases towards MOODS[moodKey] when a section changes
  private moodKey: Mood | null = null;
  private effects = true; // animated arrow flow, glow and ring pulses
  private slowFrames = 0; // CS-03: consecutive slow frames; a long slow stretch lowers the profile
  private fps = 0;
  private dummy = new Object3D();
  private overlay: Overlay;
  // camera: the preset gives a target and an offset; the user adds pan, zoom (a multiplier of the offset) and look-around
  private pan = new Vector3();
  private zoom = 1;
  private look = { yaw: 0, pitch: 0 };
  private lookAt = new Vector3();
  private baseLen = 60;
  private orbit = { on: false, angle: 0 };
  // Free orbit by mouse/touch: yaw is unlimited (a full 360°), tilt (elevation offset, radians) is clamped; `spinGoal` eases button turns and the reset
  private spin = { yaw: 0, tilt: 0 };
  private spinGoal: { yaw: number; tilt: number } | null = null;
  private resetAnim: { t0: number; duration: number; zoom: number; pan: Vector3; yaw: number; tilt: number } | null = null;
  private tr: { t0: number; pos: Vector3; target: Vector3; fov: number } | null = null;
  private manual = false; // the user picked a preset: keyframes stop overriding until a restart or seek(0)
  private kfIndex = -1;
  private follow = new Vector3(); // smoothed centre of A's leading units
  private followGoal = new Vector3();
  private focus: Point = [0, 0]; // where A's routes end (the close-up)
  private aRoutes: SceneLesson['simulation']['scene']['routes'] = [];
  private mainPath?: { nodes: Node[]; route: SceneLesson['simulation']['scene']['routes'][number] };
  private fitCache = new Map<string, { dist: number; z: number }>();
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private aspect = 16 / 10;
  private lastSig = '';
  private last = performance.now();
  private frame = 0;
  private destroyed = false;
  private _needsRender = true;
  private labelsDirty = true;
  private resizeObserver: ResizeObserver;
  private demandLoop: DemandRenderController | null = null;
  private adaptiveTier: 1 | 2 = 1;
  private mediaOwnerId = '';

  private get needsRender(): boolean {
    return this._needsRender;
  }

  private set needsRender(value: boolean) {
    this._needsRender = value;
    if (value && this.demandLoop) {
      this.demandLoop.requestRender();
    }
  }

  constructor(container: HTMLElement, options: Options) {
    [this.container, this.options] = [container, options];
    this.profile = options.profile ?? profileFor('ok', '', 1);
    this.sim = options.lesson.simulation;
    this.durationSeconds = sceneDuration(options.lesson.sections);
    this.colors = { a: options.lesson.factions.a.color, b: options.lesson.factions.b.color };
    this.counts = normalizeCounts(this.sim.unitCounts);
    const scene = this.sim.scene;
    const relief = makeTerrain(scene);
    this.height = (x, z) => Math.max(relief(x, z), -0.6); // the table slab (look.ts) tops out at -0.95: never carve below it
    this.rivers = scene.features.filter((f) => f.type === 'river' && (f.points?.length ?? 0) >= 2).map((f) => ({ pts: f.points as Pt[], half: riverWidth(f) * 0.46 }));
    this.plan = buildPlan(options.lesson);
    this.bridges = this.plan.bridges;
    const routesA = scene.routes.filter((r) => r.faction === 'a').map((route) => ({ route, nodes: sampleLine(route.points, 1) }));
    const base = scene.features.find((f) => (f.type === 'camp' || f.type === 'fort') && f.at);
    this.focus = routesA.length ? mean(routesA.map((r) => r.route.points.at(-1)!)) : base?.at ?? scene.formations?.a?.to ?? [0, 0];
    this.aRoutes = routesA.map((r) => r.route);
    this.mainPath = routesA.sort((p, q) => (q.nodes.at(-1)?.s ?? 0) - (p.nodes.at(-1)?.s ?? 0))[0]; // the longest route of side A

    const width = container.clientWidth || 640, height = container.clientHeight || 360;
    this.aspect = width / height;
    this.adaptiveTier = options.tier ?? (this.profile.quality === 'low' ? 2 : 1);
    const tier2Low = this.adaptiveTier === 2 || this.profile.quality === 'low';
    this.renderer = new WebGLRenderer({
      antialias: !tier2Low,
      powerPreference: tier2Low ? 'low-power' : 'high-performance'
    });
    try { // CI and VMs render in software: no shadows there
      const gl = this.renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
      this.software = /swiftshader|llvmpipe|software/i.test(info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) || '') : '');
    } catch { /* keep false */ }
    // The scene's own context is the authority: a software rasteriser is low whatever the page-level probe said.
    if (this.software && this.profile.tier !== 'software') this.profile = profileFor('software', this.profile.renderer, window.devicePixelRatio);
    this.renderer.domElement.dataset.quality = `${this.profile.quality}:${this.profile.density}`;
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.dataset.unitScale = '1.00';
    this.persp = new PerspectiveCamera(FOV.overview, this.aspect, 0.5, 900);
    this.ortho = new OrthographicCamera(-100, 100, 100, -100, 1, 900);
    this.ortho.up.set(0, 0, -1); // looking straight down: north is up the screen
    this.camera = this.persp;

    // ---- the table
    this.sky = buildSky(this.d, this.theme);
    this.backdrop = buildBackdrop(this.d, this.theme);
    this.world.add(this.sky);
    this.rig = buildLights(this.world);
    this.key = this.rig.key;
    // CS-05: soft image-based fill on bronze, steel and lacquer. Skipped on a software rasteriser, where the
    // PMREM prefilter is pure cost and the low profile already drops the atmosphere.
    if (!this.software) buildEnvironment(this.d, this.renderer, this.world);
    this.world.add(buildTable(this.d, this.theme));
    const texture = (canvas: HTMLCanvasElement) => new CanvasTexture(canvas);
    const map = texture(paintMap(document.createElement('canvas'), { ...scene, kit: this.plan.kit }, this.theme, 1789, { detail: this.software || this.profile.quality === 'low' ? 'low' : 'full', height: relief }));
    map.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.world.add(buildTerrain(this.d, map, texture(paintTerrainBump(scene)), this.height, this.theme));
    this.water = buildWater(this.d, scene, this.height);
    this.world.add(buildBridges(this.d, this.bridges, BRIDGE_DECK, this.theme)); // CS-05: a deck where a route crosses a river
    this.arrows = buildArrows(this.d, scene.routes, this.ground, this.colors);
    this.pools = buildObjectivePools(this.d, scene.routes, this.ground, this.colors);
    this.air = buildAtmosphere(this.d, scene, this.focus, this.plan.kit !== 'premodern', this.attackedForts());
    this.world.add(this.water.group, this.pools.group, this.arrows.group, this.air.group);
    this.shadowProps = this.plan.props.filter((p) => SHADOW[p.model]).length;
    this.shadows = buildContactShadows(this.d, this.shadowProps + MAX_UNITS);
    this.halos = buildUnitHalos(this.d, MAX_HALOS, this.colors);
    this.world.add(this.halos.mesh, this.shadows.mesh);
    this.buildProps();
    this.buildUnits();
    this.applyDensity();
    this.applyPropConfig(this.sim.propsConfig ?? {});
    this.overlay = new Overlay(container, this.labelSpecs(), { a: options.lesson.factions.a.name, b: options.lesson.factions.b.name }, this.colors, CAVEAT_TEXT);
    for (const [name, fn, opts] of this.inputEvents()) this.renderer.domElement.addEventListener(name, fn, opts);
    this.overlay.resize(width);
    this.applyQuality();
    this.activePreset = this.sim.keyframes?.find((k) => k.time <= 0)?.preset ?? 'overview';
    this.camera = this.activePreset === 'top_down' ? this.ortho : this.persp;
    this.setBackdrop();
    this.follow.copy(this.followGoal);
    this.updateTimeline(0);
    this.updateCamera(performance.now(), 0);
    this.lastSig = '';
    try { this.renderer.compile(this.world, this.camera); } catch { /* best effort: the first Play compiles instead */ }
    this.render();
    this.mediaOwnerId = `silk-map-${options.lesson.id ?? 'scene'}-${Math.random().toString(36).slice(2, 6)}`;
    resourceArbiter.acquireMediaSlot(this.mediaOwnerId);
    this.resizeObserver = new ResizeObserver(() => this.onResize());
    this.resizeObserver.observe(container);
    if (isFeatureEnabled('enableMotionOptimization')) {
      this.demandLoop = new DemandRenderController({
        id: this.mediaOwnerId,
        targetElement: container,
        maxDeltaSeconds: 0.05,
        tier: this.adaptiveTier,
        onFrame: (dt, now) => this.stepFrame(dt, now)
      });
      this.demandLoop.requestRender();
    } else {
      this.frame = requestAnimationFrame(this.tick);
    }
  }

  /** Forts and camps that a route of the other side ends at (within reach): they smoke while that attack is narrated. */
  private attackedForts() {
    const out: { at: Pt; from: number; to: number }[] = [];
    for (const route of this.sim.scene.routes) {
      const end = route.points.at(-1);
      if (!end) continue;
      const fort = this.sim.scene.features
        .filter((f) => (f.type === 'fort' || f.type === 'camp') && f.at && (!f.faction || f.faction !== route.faction))
        .map((f) => ({ at: f.at as Pt, d: Math.hypot((f.at as Pt)[0] - end[0], (f.at as Pt)[1] - end[1]) }))
        .sort((p, q) => p.d - q.d)[0];
      if (!fort || fort.d > 18 || out.some((o) => Math.hypot(o.at[0] - fort.at[0], o.at[1] - fort.at[1]) < 6)) continue;
      out.push({ at: fort.at, from: route.from + (route.to - route.from) * 0.65, to: route.to + 0.12 });
    }
    return out;
  }

  private ground = (x: number, z: number) => this.height(x, z) - 0.25; // the terrain mesh is built at height - 0.25
  private at = (x: number, z: number, lift: number) => new Vector3(x, this.ground(x, z) + lift, z);
  private wet = (x: number, z: number) => this.rivers.some((r) => polyDist(x, z, r.pts) < r.half);

  /**
   * CS-05 (rule 2): the deck height at (x, z) when the point is on a bridge, else null. A unit on a bridge walks
   * level on the deck instead of sinking into the carved river channel; off the bridge it follows the ground.
   */
  private deck(x: number, z: number): number | null {
    for (const b of this.bridges) {
      // distance along the river's normal (across the channel) and along the river (the bridge's length)
      const across = Math.abs((x - b.x) * b.nx + (z - b.z) * b.nz);
      const along = Math.abs((x - b.x) * b.nz - (z - b.z) * b.nx);
      if (across <= b.half + 1.2 && along <= 3.2) return BRIDGE_DECK;
    }
    return null;
  }

  private partsOf(model: ModelKind): Part[] {
    let parts = this.models.get(model);
    if (!parts) {
      parts = buildModel(model);
      for (const p of parts) this.d.geometries.push(p.geometry);
      this.models.set(model, parts);
    }
    return parts;
  }

  /** One material per tone (palette tokens); faction tones follow the side's colour and stay live. */
  private material(tone: Tone, side: Side): MeshStandardMaterial {
    const faction = tone === 'faction' || tone === 'factionDark';
    const key = faction ? `${tone}:${side}` : tone;
    let m = this.tones.get(key);
    if (!m) {
      m = new MeshStandardMaterial({ color: faction ? this.factionColor(tone, side) : this.theme.tones[tone], roughness: 0.82, metalness: METAL[tone] ?? 0.02 });
      if (tone === 'fire') m.emissive = new Color(this.theme.tones.fire).multiplyScalar(0.6);
      this.tones.set(key, m);
      this.d.materials.push(m);
    }
    return m;
  }

  private factionColor(tone: Tone, side: Side) {
    const c = new Color(this.colors[side]);
    return tone === 'factionDark' ? c.multiplyScalar(0.62) : c;
  }

  private makeBatch(model: ModelKind, group: string, side: Side, count: number, dynamic: boolean): Batch {
    const meshes = this.partsOf(model).map((part) => {
      const mesh = new InstancedMesh(part.geometry, this.material(part.tone, side), count);
      if (dynamic) mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false; // instances move; the base geometry's sphere would clip them
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.visible = !this.hidden.has(group);
      this.world.add(mesh);
      return mesh;
    });
    return { group, meshes, model, s0: -1 };
  }

  private dropBatches(batches: Batch[]) {
    for (const b of batches) for (const m of b.meshes) {
      this.world.remove(m);
      m.dispose(); // frees the instance buffers; geometries and materials are shared and go in destroy()
    }
    batches.length = 0;
  }

  private sideNear(x: number, z: number): Side {
    let best: Side = 'a', dist = Infinity;
    for (const f of this.sim.scene.features) {
      if ((f.type !== 'camp' && f.type !== 'fort') || !f.at || !f.faction) continue;
      const d = Math.hypot(f.at[0] - x, f.at[1] - z);
      if (d < dist) [best, dist] = [f.faction, d];
    }
    return best;
  }

  private put(b: Batch, i: number, x: number, y: number, z: number, yaw: number, scale = 1) {
    this.dummy.position.set(x, y, z);
    this.dummy.rotation.set(0, yaw, 0);
    this.dummy.scale.setScalar(scale);
    this.dummy.updateMatrix();
    for (const m of b.meshes) m.setMatrixAt(i, this.dummy.matrix);
  }

  /** Props: one batch per (model, group[, side for models with faction-coloured parts]); placed by placeProps. */
  private buildProps() {
    const key = (p: PropSlot) => `${p.model}|${p.group}|${this.partsOf(p.model).some((q) => q.tone.startsWith('faction')) ? this.sideNear(p.x, p.z) : 'a'}`;
    let shadow = 0;
    for (const [k, slots] of bucket(this.plan.props, key)) {
      const [model, group, side] = k.split('|') as [ModelKind, string, Side];
      const batch = { ...this.makeBatch(model, group, side, slots.length, false), slots };
      if (SHADOW[model]) [batch.s0, shadow] = [shadow, shadow + slots.length];
      this.propBatches.push(batch);
    }
    this.placeProps();
  }

  /** Puts every prop on the ground (again when the camera distance changes its scale or a group is switched) and writes its shadow. */
  private placeProps() {
    const grow = 1 + (this.scale - 1) * 0.2;
    for (const b of this.propBatches) {
      b.slots!.forEach((p, i) => {
        const sc = p.scale * (GROWS.has(b.model) ? grow : 1), y = this.ground(p.x, p.z);
        this.put(b, i, p.x, y, p.z, -p.rot, sc); // rot is the model's +X angle
        if (b.s0 >= 0) this.shadows.set(b.s0 + i, p.x, y + 0.05, p.z, this.hidden.has(b.group) ? 0 : SHADOW[b.model]! * sc);
      });
      for (const m of b.meshes) m.instanceMatrix.needsUpdate = true;
    }
    this.shadows.commit(this.shadowEnd = Math.max(this.shadowEnd, this.shadowProps));
    this.needsRender = true;
  }

  /** Units: one batch per (model, side, group) from the plan for the current counts; positions come from placeUnits. */
  private buildUnits() {
    this.dropBatches(this.unitBatches);
    const slots = buildPlan({ ...this.options.lesson, simulation: { ...this.sim, unitCounts: this.counts } }).units;
    for (const [k, units] of bucket(slots, (u) => `${u.model}|${u.side}|${u.group}`)) {
      const [model, side, group] = k.split('|') as [ModelKind, Side, string];
      this.unitBatches.push({ ...this.makeBatch(model, group, side, units.length, true), units });
    }
    this.publishModels();
  }

  private publishModels() {
    const kinds = new Set([...this.propBatches, ...this.unitBatches].map((b) => b.model));
    this.renderer.domElement.dataset.models = [...kinds].sort().join(' ');
  }

  /**
   * Puts every unit on its path at `time` (plan.ts conventions), on the ground, facing where it walks.
   * Far away the models grow and each lane's ranks spread around the lane's mean at that instant, so they do not merge.
   */
  private placeUnits(time: number) {
    const now = performance.now(), items: { b: Batch; i: number; u: UnitSlot; x: number; z: number; dx: number; dz: number }[] = [];
    for (const b of this.unitBatches) b.units!.forEach((u, i) => {
      const n = u.path.length;
      const f = clamp((time - u.from) / Math.max(1e-6, u.to - u.from), 0, 1) * (n - 1);
      const k = Math.min(n - 2, Math.floor(f)), t = f - k;
      const p = u.path[k]!, q = u.path[k + 1]!, r = u.path[Math.min(n - 1, k + 2)]!;
      let dx = (q[0] - p[0]) * (1 - t) + (r[0] - q[0]) * t, dz = (q[1] - p[1]) * (1 - t) + (r[1] - q[1]) * t;
      if (Math.hypot(dx, dz) < 1e-6) [dx, dz] = [q[0] - p[0], q[1] - p[1]];
      items.push({ b, i, u, x: p[0] + (q[0] - p[0]) * t + u.offset[0], z: p[1] + (q[1] - p[1]) * t + u.offset[1], dx, dz });
    });
    const spread = 1 + clamp((this.scale - 1.2) / 0.55, 0, 1) * 0.45, mean = new Map<number, [number, number, number]>();
    if (spread > 1) for (const it of items) if (it.u.lane !== undefined) {
      const m = mean.get(it.u.lane) ?? [0, 0, 0];
      mean.set(it.u.lane, [m[0] + it.x, m[1] + it.z, m[2] + 1]);
    }
    let shadow = this.shadowProps, halo = 0;
    this.unitXZ.length = 0;
    for (const { b, i, u, x: rx, z: rz, dx, dz } of items) {
      const m = spread > 1 && u.lane !== undefined ? mean.get(u.lane) : undefined;
      const x = m ? m[0] / m[2] + (rx - m[0] / m[2]) * spread : rx, z = m ? m[1] / m[2] + (rz - m[1] / m[2]) * spread : rz;
      const moving = this.isPlaying && time > u.from && time < u.to;
      const bob = moving && WALKERS.has(u.model) ? Math.abs(Math.sin(now * 0.012 + u.phase * 6.283)) * (u.model === 'elephant' ? 0.12 : 0.3) : 0;
      const g = this.ground(x, z), deck = this.deck(x, z);
      // CS-05: on a bridge the unit walks level on the deck; boats float; walkers never sink in the river.
      const y = deck !== null ? deck : u.model === 'boat' ? g + 0.04 : this.wet(x, z) ? g + 0.06 : g;
      const sc = u.model === 'banner' ? this.bannerScale : u.model === 'boat' ? 1 + (this.scale - 1) * 0.4 : this.scale; // boats stay short of their neighbours
      this.put(b, i, x, y + bob, z, Math.atan2(-dx, -dz), sc); // models face -Z
      if (SHADOW[u.model] && shadow < this.shadowProps + MAX_UNITS) this.shadows.set(shadow++, x, g + 0.05, z, this.hidden.has(u.group) ? 0 : SHADOW[u.model]! * sc);
      if (u.model !== 'banner' && u.model !== 'boat' && halo < MAX_HALOS && !this.hidden.has(u.group)) this.halos.set(halo++, x, g, z, (SHADOW[u.model] ?? 1.4) * sc * 1.55 + 0.3, u.side === 'a' ? 0 : 1);
      if (u.model !== 'banner') this.unitXZ.push(x, z);
    }
    for (const b of this.unitBatches) for (const m of b.meshes) m.instanceMatrix.needsUpdate = true;
    this.shadows.commit(this.shadowEnd = shadow);
    this.halos.commit(halo);
    this.setFollowGoal(items.filter((it) => it.u.side === 'a' && it.u.model !== 'banner'), time);
    this.needsRender = true;
  }

  /**
   * Where follow_troops looks: the front 30% (along the heading) of one of side A's formations: the one on the march
   * (the first, when several are), else the last to arrive, else the first. Several lanes' mean would fall between them.
   */
  private setFollowGoal(all: { u: UnitSlot; x: number; z: number; dx: number; dz: number }[], time: number) {
    const prog = new Map(all.filter((it) => it.u.lane !== undefined).map((it) => [it.u.lane!, clamp((time - it.u.from) / Math.max(1e-6, it.u.to - it.u.from), 0, 1)]));
    const ids = [...prog.keys()].sort((p, q) => p - q), lane = ids.find((i) => prog.get(i)! > 0 && prog.get(i)! < 1) ?? ids.reverse().find((i) => prog.get(i) === 1) ?? ids.at(-1);
    const units = all.filter((it) => lane === undefined || it.u.lane === lane);
    if (!units.length) return void this.followGoal.set(this.focus[0], 0, this.focus[1]);
    const mx = units.reduce((s, u) => s + u.x, 0) / units.length, mz = units.reduce((s, u) => s + u.z, 0) / units.length;
    const hx = units.reduce((s, u) => s + u.dx, 0), hz = units.reduce((s, u) => s + u.dz, 0), hl = Math.hypot(hx, hz) || 1;
    const front = units.map((u) => ({ u, s: ((u.x - mx) * hx + (u.z - mz) * hz) / hl })).sort((p, q) => q.s - p.s).slice(0, Math.max(1, Math.ceil(units.length * 0.3)));
    this.followGoal.set(front.reduce((s, e) => s + e.u.x, 0) / front.length, 0, front.reduce((s, e) => s + e.u.z, 0) / front.length);
  }

  /** The brass-and-silk backdrop behind the table, or the sky dome alone at eye level. */
  private setBackdrop() {
    const eye = this.activePreset === 'first_person';
    this.sky.visible = eye;
    this.world.background = eye ? null : this.backdrop;
  }

  /** Label specs: each stands above the tallest model close by; one on a camp or fort stands on its back wall, where the layout really put it. */
  private labelSpecs() {
    const feats = this.sim.scene.features;
    this.farLabels = this.sim.scene.labels.some((l) => l.at[1] < -60);
    return this.sim.scene.labels.map((l) => {
      const site = Object.entries(this.plan.sites).find(([i, st]) => feats[Number(i)]?.at && Math.hypot(feats[Number(i)]!.at![0] - l.at[0], feats[Number(i)]!.at![1] - l.at[1]) < Math.max(10, st.R));
      const [ax, az] = site ? [site[1].c[0], site[1].c[1] - site[1].R * 0.7] : l.at;
      const clearance = this.plan.props.reduce((h, p) => (Math.hypot(p.x - ax, p.z - az) < 6 ? Math.max(h, MODEL_SIZE[p.model] * p.scale) : h), 1.2);
      return { text: l.text, info: l.info, pos: new Vector3(ax, this.ground(ax, az) + Math.min(10, clearance), az) };
    });
  }

  private inputEvents(): [string, EventListener, AddEventListenerOptions?][] {
    const up = this.onUp as EventListener;
    return [['pointerdown', this.onDown as EventListener], ['pointermove', this.onMove as EventListener], ['pointerup', up], ['pointercancel', up],
      ['lostpointercapture', up], ['wheel', this.onWheel as EventListener, { passive: false }], ['contextmenu', ((e: Event) => e.preventDefault()) as EventListener]];
  }

  private span() {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  /** A user gesture takes over from a running reset animation, keeping the eased values reached so far, so the animation never overwrites the gesture. */
  private cancelReset() {
    this.resetAnim = null;
  }

  private emitViewChange() {
    this.renderer?.domElement?.dispatchEvent(new CustomEvent('sandtable:viewchange'));
  }

  private onDown = (e: PointerEvent) => {
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { this.renderer.domElement.setPointerCapture(e.pointerId); } catch { /* synthetic pointers cannot be captured */ }
    this.pinch = this.span();
    // Manual drag/touch immediately stops auto-rotate and any pending reset animation without jumping the camera.
    let changed = false;
    if (this.orbit.on) {
      this.spin.yaw += this.orbit.angle;
      this.orbit.on = false;
      this.orbit.angle = 0;
      changed = true;
    }
    if (this.resetAnim) {
      this.resetAnim = null;
      changed = true;
    }
    if (changed) {
      this.needsRender = this.labelsDirty = true;
      this.emitViewChange();
    }
  };

  private onMove = (e: PointerEvent) => {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    [p.x, p.y] = [e.clientX, e.clientY];
    if (this.pointers.size >= 2) {
      const s = this.span();
      if (this.pinch > 0 && s > 0) this.zoomBy(this.pinch / s); // fingers apart: closer
      this.pinch = s;
      // two fingers also drag the map (a touch screen has no right button or Shift): the pair's centre moves by half of this finger's step
      if (this.activePreset !== 'first_person') this.panBy(dx / 2, dy / 2);
    } else if (this.activePreset === 'first_person') {
      this.look.yaw = clamp(this.look.yaw - dx * 0.0035, -0.65, 0.65);
      this.look.pitch = clamp(this.look.pitch - dy * 0.0025, -0.3, 0.35);
    } else if (!(e.buttons & 2) && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      // left button / one finger: orbit around the table (horizontal drag: 360° yaw; vertical drag: tilt)
      this.spinGoal = null;
      this.cancelReset();
      this.spin.yaw -= dx * 0.0065;
      if (this.activePreset !== 'top_down') this.spin.tilt = clamp(this.spin.tilt + dy * 0.004, TILT_MIN, TILT_MAX);
    } else {
      this.panBy(dx, dy);
    }
    this.needsRender = this.labelsDirty = true;
  };

  /** Moves the map under the finger/cursor by (dx, dy) screen pixels. */
  private panBy(dx: number, dy: number) {
    this.cancelReset();
    const h = this.container.clientHeight || 1;
    const k = this.camera instanceof OrthographicCamera ? (this.camera.top - this.camera.bottom) / this.camera.zoom / h
      : (2 * this.camera.position.distanceTo(this.lookAt) * Math.tan((this.persp.fov * Math.PI) / 360)) / h;
    const fwd = this.camera.getWorldDirection(new Vector3());
    fwd.y = 0;
    if (fwd.length() < 0.2) fwd.set(-Math.sin(this.spin.yaw), 0, -Math.cos(this.spin.yaw)); // straight down: the screen's up is set by the yaw
    fwd.normalize();
    this.pan.x = clamp(this.pan.x + (fwd.z * dx + fwd.x * dy) * k, -130, 130); // grab the map: it follows the finger
    this.pan.z = clamp(this.pan.z + (-fwd.x * dx + fwd.z * dy) * k, -100, 100);
  }

  private onUp = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    try { this.renderer.domElement.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    this.pinch = this.span();
    this.needsRender = this.labelsDirty = true;
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.zoomBy(e.deltaY > 0 ? 1.1 : 0.9);
  };

  /** factor < 1 moves closer. Perspective: distance stays within 22..380; top-down: camera.zoom within 0.6..4. */
  private zoomBy(factor: number) {
    if (this.activePreset === 'first_person') return;
    this.cancelReset();
    const next = this.zoom * factor;
    if (this.camera instanceof OrthographicCamera) this.zoom = clamp(next, 0.25, 1 / 0.6);
    else this.zoom = (next * clamp(this.baseLen * next, 22, 380)) / (this.baseLen * next);
    this.needsRender = this.labelsDirty = true;
  }

  /**
   * How far along OVERVIEW_DIR the camera stands, and which z it looks at, so the table's rim fills the frame to within
   * 2.5% of its limiting side. The table sits at the top (labels near the far edge need room; the legend, bottom-left, then
   * stands on the background); when the frame is taller than the table the spare height goes to the bottom.
   */
  private fitTable(fov: number): { dist: number; z: number } {
    const key = `${fov}|${this.aspect.toFixed(3)}|${this.farLabels}`, cached = this.fitCache.get(key);
    if (cached) return cached;
    const cam = new PerspectiveCamera(fov, this.aspect, 1, 900), target = new Vector3(0, -0.5, 0), v = new Vector3();
    const top = this.farLabels ? 0.93 : 0.975;
    const extent = (dist: number, z: number) => {
      target.z = z;
      cam.position.copy(target).addScaledVector(OVERVIEW_DIR, dist);
      cam.lookAt(target);
      cam.updateMatrixWorld();
      const e = { x: 0, hi: -9, lo: 9 };
      for (const c of CORNERS) [e.x, e.hi, e.lo] = [Math.max(e.x, Math.abs(v.copy(c).project(cam).x)), Math.max(e.hi, v.y), Math.min(e.lo, v.y)];
      return e;
    };
    let best = { dist: 520, z: 0 };
    for (let dist = 60; dist < 520; dist += 2) {
      let lo = -70, hi = 110; // looking nearer lifts the far edge: find the z that puts it at `top`
      for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; if (extent(dist, m).hi < top) lo = m; else hi = m; }
      const e = extent(dist, hi);
      if (e.x <= 0.975 && e.lo >= -0.975) { best = { dist, z: hi }; break; }
    }
    this.fitCache.set(key, best);
    return best;
  }

  /** A preset the lesson authored (`simulation.cameraPresets`), when it is sane: finite, on the table, steep enough, at least 28 away. */
  private authored(name: PresetName) {
    const c = this.sim.cameraPresets?.[name];
    if (!c) return null;
    const pos = new Vector3(...c.pos), target = new Vector3(...c.target), dist = pos.distanceTo(target);
    const sane = [...c.pos, ...c.target].every(Number.isFinite) && c.pos.every((v) => Math.abs(v) <= 300) && Math.abs(c.target[0]) <= 130
      && Math.abs(c.target[2]) <= 100 && c.target[1] >= -5 && c.target[1] <= 40 && pos.y - target.y >= 0.5 * dist && dist >= 40; // older ones were framed for a smaller scene
    return sane ? { pos, target } : null;
  }

  /**
   * Eye-level pose behind side A's column, a little to the left and 6 above the ground. The eye stands back along
   * the route until no unit and no prop is nearer than 13 units (the spec asks 9), so nothing is cut by the lens.
   */
  private firstPerson(now: number, dt: number) {
    const path = this.mainPath;
    if (!path) return { pos: new Vector3(-38, 6, 58), target: new Vector3(26, 2, 2) };
    const n = path.nodes, len = n.at(-1)!.s;
    const at = (s: number) => { // past the start it goes on straight, backwards
      const c = clamp(s, 0, len);
      let i = 0;
      while (i < n.length - 2 && n[i + 1]!.s < c) i++;
      const a = n[i]!, b = n[i + 1]!, t = clamp((c - a.s) / Math.max(1e-6, b.s - a.s), 0, 1);
      const p = new Vector3(a.x + (b.x - a.x) * t, 0, a.z + (b.z - a.z) * t);
      return s < 0 ? p.addScaledVector(new Vector3(n[1]!.x - n[0]!.x, 0, n[1]!.z - n[0]!.z).normalize(), s) : p;
    };
    const s = len * routeReveal(path.route, this.currentTime), tip = at(s), dir = tip.clone().sub(at(Math.max(0, s - 5)));
    if (dir.length() < 0.1) dir.copy(at(Math.min(len, 5)).sub(at(0)));
    dir.y = 0;
    dir.normalize();
    const left = new Vector3(-dir.z, 0, dir.x), pos = new Vector3();
    const flat = new Set<ModelKind>(['reed', 'airstrip', 'rubble', 'torch']);
    const tall = this.plan.props.filter((p) => !flat.has(p.model)).map((p) => ({ x: p.x, z: p.z, r: SEGMENT_LEN[p.model as keyof typeof SEGMENT_LEN] / 2 || (p.model === 'citadelGate' ? 4 : 0) }));
    const eye = (back: number) => pos.copy(at(s - back)).addScaledVector(left, 3).setX(clamp(pos.x, -122, 122)).setZ(clamp(pos.z, -95, 95));
    const clearance = () => Math.min(Infinity, ...tall.map((p) => Math.hypot(p.x - pos.x, p.z - pos.z) - p.r), ...this.unitXZ.map((v, i) => (i % 2 ? Infinity : Math.hypot(v - pos.x, this.unitXZ[i + 1]! - pos.z))));
    let best = { back: 12, c: -1 }; // the first spot 13 clear of everything; failing that, the clearest one
    for (let b = 12; b <= 90; b += 1.5) {
      eye(b);
      const c = clearance();
      if (c > best.c) best = { back: b, c };
      if (c >= 13) break;
    }
    const back = best.back;
    this.fpBack = back > this.fpBack || dt === 0 ? back : this.fpBack + (back - this.fpBack) * (1 - Math.exp(-dt * 3)); // backs off at once, creeps forward
    eye(this.fpBack);
    pos.y = this.ground(pos.x, pos.z) + 6 + (this.isPlaying ? Math.sin(now * 0.011) * 0.08 : 0);
    const look = dir.clone().multiplyScalar(30), cos = Math.cos(this.look.yaw), sin = Math.sin(this.look.yaw);
    [look.x, look.z] = [look.x * cos - look.z * sin, look.x * sin + look.z * cos];
    look.y = 30 * this.look.pitch - 5;
    return { pos: pos.clone(), target: pos.clone().add(look) };
  }

  /** Moves the camera to where the active preset (plus pan, zoom, orbit and any transition) puts it now. */
  private updateCamera(now: number, dt: number) {
    const preset = this.activePreset;
    if (dt > 0) this.follow.lerp(this.followGoal, 1 - Math.exp(-dt * 3.5));
    let target: Vector3, pos: Vector3, fov = FOV[preset];
    if (preset === 'first_person') {
      ({ pos, target } = this.firstPerson(now, dt));
    } else {
      let offset: Vector3;
      if (preset === 'follow_troops') {
        const a = this.authored(preset);
        target = this.at(this.follow.x, this.follow.z, 1);
        offset = a ? a.pos.clone().sub(a.target) : FOLLOW_OFFSET.clone();
      } else if (preset === 'close_up') {
        // early on the meeting point is empty: look at A's leading units, and swing to the meeting point as A's routes complete
        const a = this.authored(preset), w = clamp((this.reveal - 0.35) / 0.5, 0, 1), k = 0.2 + 0.8 * w * w * (3 - 2 * w); // a little inward even at the start: A may stand on the table's edge
        target = a ? a.target.clone() : this.at(this.follow.x + (this.focus[0] - this.follow.x) * k, this.follow.z + (this.focus[1] - this.follow.z) * k, 1.5);
        offset = a ? a.pos.clone().sub(a.target) : CLOSE_OFFSET.clone();
      } else if (preset === 'top_down') {
        const half = Math.max(97, 124 / this.aspect) * 1.025; // the rim fills the limiting side; spare height goes to the bottom
        target = new Vector3(0, -0.5, half * 0.975 - 97);
        offset = new Vector3(0, 210, 0.01);
      } else {
        const fit = this.fitTable(fov);
        target = new Vector3(0, -0.5, fit.z);
        offset = OVERVIEW_DIR.clone().multiplyScalar(fit.dist);
      }
      target.x = clamp(target.x + this.pan.x, -125, 125);
      target.z = clamp(target.z + this.pan.z, -97, 97);
      this.baseLen = offset.length();
      if (preset !== 'top_down') offset.multiplyScalar(this.zoom);
      if (preset !== 'top_down' && this.spin.tilt !== 0) { // raise or lower the eye on its sphere, keeping the distance
        const len = offset.length(), flat = Math.hypot(offset.x, offset.z) || 1, elev = clamp(Math.atan2(offset.y, flat) + this.spin.tilt, 0.2, 1.5);
        offset.set((offset.x / flat) * Math.cos(elev) * len, Math.sin(elev) * len, (offset.z / flat) * Math.cos(elev) * len);
      }
      const yaw = this.spin.yaw + (this.orbit.on ? this.orbit.angle : 0);
      if (yaw !== 0) offset.applyAxisAngle(new Vector3(0, 1, 0), yaw);
      pos = target.clone().add(offset);
    }
    if (this.tr) {
      const raw = clamp((now - this.tr.t0) / 1200, 0, 1), k = raw * raw * (3 - 2 * raw);
      pos = this.tr.pos.clone().lerp(pos, k);
      target = this.tr.target.clone().lerp(target, k);
      fov = this.tr.fov + (fov - this.tr.fov) * k;
      if (raw >= 1) this.tr = null;
    }
    this.camera.position.copy(pos);
    this.lookAt.copy(target);
    if (this.camera instanceof OrthographicCamera) {
      const half = Math.max(97, 124 / this.aspect) * 1.025;
      Object.assign(this.camera, { top: half, bottom: -half, left: -half * this.aspect, right: half * this.aspect, zoom: clamp(1 / this.zoom, 0.6, 4) });
    } else {
      this.camera.fov = fov;
      this.camera.aspect = this.aspect;
    }
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(target);
    this.camera.updateMatrixWorld();
    const dist = this.camera instanceof OrthographicCamera ? this.camera.top / this.camera.zoom / 0.29 : pos.distanceTo(target), scale = clamp(dist / 75, 1, 1.75);
    if (Math.abs(scale - this.scale) > 0.02) { // only when the camera has moved noticeably
      [this.scale, this.bannerScale] = [scale, clamp(dist / 75, 1, 2.2)];
      this.renderer.domElement.dataset.unitScale = scale.toFixed(2);
      this.placeProps();
      this.placeUnits(this.currentTime);
    }
    const sig = [pos.x, pos.y, pos.z, target.x, target.z, fov, this.aspect, this.camera.zoom].map((n) => n.toFixed(2)).join();
    if (sig !== this.lastSig) [this.lastSig, this.labelsDirty] = [sig, true];
  }

  private switchPreset(key: PresetName) {
    const ortho = key === 'top_down', wasOrtho = this.camera === this.ortho;
    const from = { t0: performance.now(), pos: this.camera.position.clone(), target: this.lookAt.clone(), fov: this.persp.fov };
    this.activePreset = key;
    this.zoom = 1;
    this.pan.set(0, 0, 0);
    this.spin = { yaw: 0, tilt: 0 };
    this.spinGoal = null;
    this.resetAnim = null;
    this.orbit.on = false;
    this.orbit.angle = 0;
    this.look = { yaw: 0, pitch: 0 };
    if (key === 'follow_troops' || key === 'close_up') this.follow.copy(this.followGoal);
    this.camera = ortho ? this.ortho : this.persp;
    this.setBackdrop();
    this.tr = reducedMotion() || ortho !== wasOrtho ? null : from; // reduced motion and ortho swaps are instant
    this.needsRender = this.labelsDirty = true;
    this.emitViewChange();
  }

  /** Picks a camera. It sticks: keyframes stop overriding it until play() restarts from the end or seek(0). */
  setCameraPreset(name: string) {
    this.manual = true;
    this.switchPreset(PRESET_ALIASES[name] ?? (name in FOV ? (name as PresetName) : 'overview'));
  }

  /** Turns the table by `yaw` radians (any angle, a full 360° and beyond) and the eye by `tilt`; eased unless motion is reduced. */
  rotateBy(yaw: number, tilt = 0) {
    if (this.activePreset === 'first_person') return;
    this.cancelReset();
    const goal = this.spinGoal ?? { ...this.spin };
    const next = { yaw: goal.yaw + (Number(yaw) || 0), tilt: clamp(goal.tilt + (Number(tilt) || 0), TILT_MIN, TILT_MAX) };
    if (this.activePreset === 'top_down') next.tilt = 0;
    if (reducedMotion()) { this.spin = next; this.spinGoal = null; } else this.spinGoal = next;
    this.needsRender = this.labelsDirty = true;
  }

  /** Mouse-wheel zoom for the buttons: factor < 1 moves closer. */
  zoomStep(factor: number) {
    this.zoomBy(factor);
  }

  /** Back to the original view of the active preset: no pan, no zoom, no turn, no tilt, no auto-orbit (~450ms ease-out). */
  resetView() {
    const startYaw = this.spin.yaw + (this.orbit.on ? this.orbit.angle : 0);
    const shortYaw = startYaw - Math.round(startYaw / (2 * Math.PI)) * 2 * Math.PI;
    this.orbit.on = false;
    this.orbit.angle = 0;
    this.spinGoal = null;
    if (reducedMotion()) {
      this.zoom = 1;
      this.pan.set(0, 0, 0);
      this.spin = { yaw: 0, tilt: 0 };
      this.resetAnim = null;
    } else {
      this.spin.yaw = shortYaw;
      this.resetAnim = {
        t0: performance.now(),
        duration: DEFAULT_RESET_DURATION_MS,
        zoom: this.zoom,
        pan: this.pan.clone(),
        yaw: shortYaw,
        tilt: this.spin.tilt
      };
    }
    this.needsRender = this.labelsDirty = true;
    this.emitViewChange();
  }

  /** True when the user (or the auto-orbit) has moved the camera away from the preset's own view. Judged by where the view is heading, so a reset reads as "original" at once. */
  isViewChanged() {
    if (this.resetAnim) return false;
    const g = this.spinGoal ?? this.spin;
    return this.zoom !== 1 || this.pan.lengthSq() > 0 || Math.abs(g.yaw) > 1e-3 || Math.abs(g.tilt) > 1e-3 || this.orbit.on;
  }

  /** True while a button turn, a reset or a preset change is still easing: callers that mirror the view state keep asking. */
  isViewSettling() {
    return this.spinGoal !== null || this.resetAnim !== null || this.tr !== null;
  }

  /** True when 360° auto-rotation around the sand table is active. */
  isOrbiting() {
    return this.orbit.on;
  }

  toggleCinematicOrbit() {
    this.orbit.on = !this.orbit.on;
    if (this.orbit.on) this.resetAnim = null;
    this.needsRender = true;
    this.emitViewChange();
    return this.orbit.on;
  }

  updateTimeline(progress: number) {
    this.currentTime = clamp(Number(progress) || 0, 0, 1);
    const time = this.currentTime, keys = this.sim.keyframes ?? [];
    const index = keys.reduce((found, k, i) => (time >= k.time ? i : found), -1);
    if (index !== this.kfIndex) { // a keyframe applies when playback (or a seek) crosses into it
      this.kfIndex = index;
      const preset = keys[index]?.preset;
      if (preset && !this.manual && preset !== this.activePreset) this.switchPreset(preset);
    }
    this.updateMood(time);
    this.reveal = this.aRoutes.length ? this.aRoutes.reduce((s, r) => s + routeReveal(r, time), 0) / this.aRoutes.length : 1;
    this.placeUnits(time);
    this.arrows.set(time);
    this.pools.set(time);
    this.options.onProgressUpdate?.(time);
  }

  /** The time of day of the section on screen: the lights ease towards it (at once for reduced motion and on the first call). */
  private updateMood(time: number) {
    const key = moodAt(this.options.lesson.sections, time);
    if (key === this.moodKey) return;
    const first = this.moodKey === null;
    this.moodKey = key;
    this.renderer.domElement.dataset.mood = key; // for tests
    if (first || reducedMotion()) {
      this.mood = { ...MOODS[key] };
      applyMood(this.rig, this.mood, this.theme, this.world, this.sky);
    }
    this.needsRender = true;
  }

  /** @returns true while the lights are still easing (the frame loop keeps running). */
  private stepMood(dt: number): boolean {
    const target = this.moodKey ? MOODS[this.moodKey] : MOODS.day;
    if (this.mood === target) return false;
    const step = approachMood(this.mood, target, dt);
    this.mood = step.done ? target : step.mood;
    applyMood(this.rig, this.mood, this.theme, this.world, this.sky);
    return !step.done;
  }

  /** Removes or shows whole groups (PROP_SWITCHES) for props and units alike. */
  applyPropConfig(config: Record<string, boolean | undefined>) {
    this.hidden.clear();
    for (const [name, groups] of Object.entries(PROP_SWITCHES)) if (config[name] === false) groups.forEach((g) => this.hidden.add(g));
    for (const b of [...this.propBatches, ...this.unitBatches]) for (const m of b.meshes) m.visible = !this.hidden.has(b.group);
    this.placeProps(); // their contact shadows go too
    this.placeUnits(this.currentTime);
  }

  updatePropsVisibility(config: Record<string, boolean | undefined>) {
    this.applyPropConfig(config);
  }

  updateFactionColors(colors: { a?: string; b?: string; taySon?: string; qing?: string }) {
    const next = { a: colors.a ?? colors.taySon, b: colors.b ?? colors.qing };
    for (const side of ['a', 'b'] as const) {
      const c = next[side];
      if (!c || c === this.colors[side]) continue;
      this.colors[side] = c;
      for (const tone of ['faction', 'factionDark'] as const) this.tones.get(`${tone}:${side}`)?.color.copy(this.factionColor(tone, side));
      this.overlay.setColor(side, c);
    }
    this.arrows.recolor(this.colors);
    this.pools.recolor(this.colors);
    this.halos.recolor(this.colors);
    this.needsRender = true;
  }

  /** Merges into the current counts (v1 keys are aliases), rebuilds only the units, keeps the time. 0 removes them. */
  updateUnitCounts(counts: Record<string, number | undefined>) {
    this.counts = { ...this.counts, ...normalizeCounts(counts) };
    this.buildUnits();
    this.placeUnits(this.currentTime);
  }

  setQuality(quality: Quality) {
    this.setProfile({ ...this.profile, quality, density: quality === 'low' ? Math.min(this.profile.density, 0.75) : this.profile.density, shadows: quality === 'high' && !this.software });
  }

  /** CS-03: the device profile (quality, model density, pixel ratio, shadows) from lib/device.ts. */
  setProfile(profile: DeviceProfile) {
    this.profile = profile;
    this.applyQuality();
    this.applyDensity();
  }

  /**
   * Draws only a share of the props and units (density < 1 on weak devices): the first N of each batch stay, the
   * rest get a zero matrix. Whole formations stay together, so the table still reads as an army.
   */
  private applyDensity() {
    const limit = (n: number) => (this.profile.density >= 1 ? n : Math.max(1, Math.round(n * this.profile.density)));
    for (const b of this.propBatches) b.slots!.forEach((_, i) => { if (i >= limit(b.slots!.length)) this.put(b, i, 0, -50, 0, 0, 0); });
    for (const b of this.unitBatches) b.units!.forEach((_, i) => { if (i >= limit(b.units!.length)) this.put(b, i, 0, -50, 0, 0, 0); });
    for (const b of [...this.propBatches, ...this.unitBatches]) for (const m of b.meshes) m.instanceMatrix.needsUpdate = true;
    this.placeProps();
    this.placeUnits(this.currentTime);
  }

  private applyQuality() {
    const low = this.adaptiveTier === 2 || this.profile.quality === 'low' || this.software;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.profile.pixelRatio, low ? 1 : 1.5));
    if (this.renderer.shadowMap.enabled === low) {
      this.renderer.shadowMap.enabled = !low;
      for (const m of this.d.materials) m.needsUpdate = true; // shadows change the shader programs
    }
    this.key.castShadow = !low && this.profile.shadows;
    this.air.setVisible(!low);
    // glow, flowing light and the pulsing ring: off on weak devices and for people who asked for less motion
    this.effects = !low && !reducedMotion();
    this.arrows.setEffects(this.effects);
    this.pools.setEffects(this.effects);
    this.demandLoop?.setTier(low ? 2 : 1);
    this.renderer.setSize(this.container.clientWidth || 640, this.container.clientHeight || 360);
    this.needsRender = this.labelsDirty = true;
  }

  play() {
    if (this.currentTime >= 1) {
      this.manual = false; // a restart hands the camera back to the keyframes
      this.updateTimeline(0);
    }
    this.last = performance.now();
    this.isPlaying = true;
    this.needsRender = true;
  }

  pause() {
    this.isPlaying = false;
    this.placeUnits(this.currentTime); // stop the march bob
    this.needsRender = true;
  }

  seek(progress: number) {
    if (progress <= 0) this.manual = false;
    this.updateTimeline(progress);
    this.air.tick(this.currentTime, performance.now(), 0);
    this.needsRender = true;
  }

  setSpeed(speed: number) {
    this.playbackSpeed = Number(speed) || 1;
  }

  private render() {
    this.renderer.render(this.world, this.camera);
    const drawCalls = this.renderer.info.render.calls;
    this.renderer.domElement.dataset.drawCalls = String(drawCalls);
    reportMotionMetrics({ drawCalls, tier: this.adaptiveTier });
    this._needsRender = false;
  }

  /** Executes one paced frame; returns true only if continuous motion requires another rAF tick. */
  private stepFrame(dt: number, now: number): boolean {
    if (this.destroyed) return false;
    // Only a blocking modal stops the picture, and then time stops with it. Popovers do not.
    if (document.hidden || document.querySelector('.modal.active')) return false;
    if (this.isPlaying) {
      this.updateTimeline(this.currentTime + (dt / Math.max(1, this.durationSeconds)) * this.playbackSpeed);
      this.water.tick(dt);
      if (this.effects) { this.arrows.tick(dt); this.pools.tick(dt); }
      this.air.tick(this.currentTime, now, dt);
      if (this.currentTime >= 1) this.pause();
    }
    const activelyOrbiting = this.orbit.on && !reducedMotion();
    if (activelyOrbiting) this.orbit.angle += dt * 0.22;
    if (this.resetAnim) {
      const raw = clamp((now - this.resetAnim.t0) / Math.max(1, this.resetAnim.duration), 0, 1);
      const k = easeOutCubic(raw);
      const a = this.resetAnim;
      this.zoom = a.zoom + (1 - a.zoom) * k;
      this.pan.set(a.pan.x * (1 - k), a.pan.y * (1 - k), a.pan.z * (1 - k));
      this.spin.yaw = a.yaw * (1 - k);
      this.spin.tilt = a.tilt * (1 - k);
      if (raw >= 1) {
        this.zoom = 1;
        this.pan.set(0, 0, 0);
        this.spin = { yaw: 0, tilt: 0 };
        this.resetAnim = null;
      }
      this.labelsDirty = true;
    } else if (this.spinGoal) { // ease toward the goal; frame-rate independent
      const k = 1 - Math.exp(-dt * 9), g = this.spinGoal;
      this.spin.yaw += (g.yaw - this.spin.yaw) * k;
      this.spin.tilt += (g.tilt - this.spin.tilt) * k;
      if (Math.abs(g.yaw - this.spin.yaw) < 0.002 && Math.abs(g.tilt - this.spin.tilt) < 0.002) { this.spin = { ...g }; this.spinGoal = null; }
      this.labelsDirty = true;
    }
    const fading = this.stepMood(dt);
    const settling = (this.activePreset === 'follow_troops' || this.activePreset === 'close_up') && this.follow.distanceTo(this.followGoal) > 0.05;
    const moving = Boolean(this.isPlaying || this.tr || activelyOrbiting || this.resetAnim || this.spinGoal || this.pointers.size > 0 || settling || fading);
    if (moving || this._needsRender) {
      this.updateCamera(now, dt);
      this.render();
    }
    if (this.labelsDirty) {
      this.overlay.update(this.camera);
      this.labelsDirty = false;
    }
    return moving || this._needsRender;
  }

  private tick = () => {
    if (this.destroyed) return;
    this.frame = requestAnimationFrame(this.tick);
    const now = performance.now(), raw = (now - this.last) / 1000, dt = Math.min(0.05, raw);
    this.last = now;
    this.guardFrameRate(raw);
    this.stepFrame(dt, now);
  };

  /**
   * CS-03: a device that cannot hold ~30 FPS for two seconds gets the next profile down (density, then quality,
   * then density again), at most once every 6 s and never below the floor. Software rasterisers are already low.
   */
  private guardFrameRate(raw: number) {
    if (raw <= 0 || raw > 0.5 || this.destroyed) return; // a tab switch or a long stall is not a slow GPU
    this.fps = this.fps ? this.fps * 0.9 + (1 / raw) * 0.1 : 1 / raw;
    this.slowFrames = this.fps < 30 ? this.slowFrames + 1 : 0;
    if (this.slowFrames < 40 || performance.now() - this.lastDegrade < 6000) return;
    const next = degrade(this.profile);
    if (!next) return;
    this.lastDegrade = performance.now();
    this.slowFrames = 0;
    // Lower the render budget only: the user's quality choice (header menu) is not changed behind their back.
    this.profile = { ...next, quality: this.profile.quality };
    this.applyQuality();
    this.applyDensity();
    this.renderer.domElement.dataset.quality = `${this.profile.quality}:${this.profile.density}`;
  }

  private lastDegrade = 0;

  private onResize() {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (!w || !h || this.destroyed) return;
    this.aspect = w / h;
    this.renderer.setSize(w, h);
    this.overlay.resize(w);
    this.needsRender = this.labelsDirty = true;
  }

  destroy() {
    this.destroyed = true;
    if (this.mediaOwnerId) resourceArbiter.releaseMediaSlot(this.mediaOwnerId);
    this.demandLoop?.destroy();
    this.demandLoop = null;
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    const canvas = this.renderer.domElement;
    for (const id of this.pointers.keys()) try { canvas.releasePointerCapture(id); } catch { /* gone */ }
    this.pointers.clear();
    for (const [name, fn] of this.inputEvents()) canvas.removeEventListener(name, fn);
    this.overlay.destroy();
    this.world.traverse((o) => {
      if (o instanceof InstancedMesh) o.dispose();
    });
    for (const g of this.d.geometries) g.dispose();
    for (const m of this.d.materials) m.dispose();
    for (const t of this.d.textures) t.dispose();
    if (this.world.environment) {
      this.world.environment.dispose();
      this.world.environment = null;
    }
    if (this.world.background && 'dispose' in this.world.background && typeof this.world.background.dispose === 'function') {
      this.world.background.dispose();
      this.world.background = null;
    }
    this.d.geometries.length = 0;
    this.d.materials.length = 0;
    this.d.textures.length = 0;
    this.renderer.renderLists?.dispose();
    this.renderer.dispose();
    try {
      this.renderer.getContext()?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      /* context already lost or unavailable */
    }
    canvas.remove();
  }
}
