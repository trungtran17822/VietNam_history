// Lights, table, terrain, water, arrows and atmosphere of the sand table. Imported only by silk-map.ts (three.js chunk).
import {
  ACESFilmicToneMapping, BackSide, BoxGeometry, BufferAttribute, BufferGeometry,
  CanvasTexture, Color, DirectionalLight, DoubleSide, DynamicDrawUsage,
  Float32BufferAttribute, Group, HemisphereLight, InstancedBufferAttribute,
  InstancedBufferGeometry, InstancedMesh, LinearFilter, Matrix4, Mesh,
  MeshStandardMaterial, NoColorSpace, PlaneGeometry, PMREMGenerator, ShaderMaterial,
  SphereGeometry, SRGBColorSpace, Vector2
} from 'three';
import type { Material, Scene as ThreeScene, Texture, WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Scene } from '../lib/lesson-schema';
import { ARROW, lineSection, palette, riverWidth, routeReveal, sampleLine, seededRandom, TABLE } from './artwork';
import type { Palette } from './artwork';
import { EMPHASIS_GROWTH, routeEmphasis } from './emphasis';
import type { MoodParams } from './mood';
import { sampleHeight, sobelNormals } from './normal';

export type Height = (x: number, z: number) => number;
export type Disposables = { geometries: BufferGeometry[]; materials: Material[]; textures: Texture[] };

type Sides = { a: string; b: string };
type Node = ReturnType<typeof sampleLine>[number];

function geometry<T extends BufferGeometry>(d: Disposables, g: T): T {
  d.geometries.push(g);
  return g;
}

function material<T extends Material>(d: Disposables, m: T): T {
  d.materials.push(m);
  return m;
}

function smooth(lo: number, hi: number, value: number) {
  const t = Math.max(0, Math.min(1, (value - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

export function buildBackdrop(d: Disposables, colors: Palette): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 320;
  const g = canvas.getContext('2d')!;
  g.save();
  g.scale(canvas.width, canvas.height);
  const glow = g.createRadialGradient(0.49, 0.43, 0.04, 0.50, 0.48, 0.69);
  glow.addColorStop(0, colors.backdrop);
  glow.addColorStop(1, colors.backdropDeep);
  g.fillStyle = glow;
  g.fillRect(0, 0, 1, 1);
  g.restore();

  const rand = seededRandom(2389);
  const image = g.getImageData(0, 0, canvas.width, canvas.height);
  for (let k = 0; k < image.data.length; k += 4) {
    const grain = (rand() + rand() - 1) * 2.8;
    image.data[k] += grain;
    image.data[k + 1] += grain;
    image.data[k + 2] += grain;
  }
  g.putImageData(image, 0, 0);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;
  d.textures.push(texture);
  return texture;
}

export type LightRig = {
  key: DirectionalLight; hemi: HemisphereLight; rim: DirectionalLight; exposure: { value: number };
};

const KEY_DAY: [number, number, number] = [-72, 145, 68];

export function buildLights(scene: ThreeScene): LightRig {
  const c = palette();
  const hemi = new HemisphereLight(c.light, c.landDry, 1.05);
  scene.add(hemi);
  const key = new DirectionalLight(c.light, 2.6);
  key.position.set(...KEY_DAY);
  key.castShadow = true;
  const camera = key.shadow.camera;
  camera.left = -157;
  camera.right = 157;
  camera.top = 150;
  camera.bottom = -150;
  camera.near = 1;
  camera.far = 370;
  camera.updateProjectionMatrix();
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.normalBias = 0.12;
  key.shadow.bias = -0.00018;

  const rim = new DirectionalLight(c.skyTop, 0.43);
  rim.position.set(85, 58, -102);
  scene.add(key, key.target, rim, rim.target);
  const exposure = { value: 1.15 };
  const previous = scene.onBeforeRender;
  scene.onBeforeRender = function (...args) {
    previous.apply(this, args);
    args[0].toneMapping = ACESFilmicToneMapping;
    args[0].toneMappingExposure = exposure.value;
  };
  return { key, hemi, rim, exposure };
}

/**
 * Sets the lights, sky and backdrop to a time-of-day mood (mood.ts): tints the day colours towards the warm dawn or the
 * cool night tint, dims or lifts the key, hemisphere and rim lights, and lowers the key light at dawn for long shadows.
 * Day is the identity, so a lesson without a time label looks exactly as before.
 */
export function applyMood(rig: LightRig, m: MoodParams, c: Palette, world: ThreeScene, sky: Mesh, envBase = 0.55) {
  const tint = (day: string, out: Color) => {
    out.set(day);
    if (m.dawn > 0) out.lerp(TMP.set(c.dawnTint), m.dawn);
    if (m.night > 0) out.lerp(TMP.set(c.nightTint), m.night);
    return out;
  };
  tint(c.light, rig.hemi.color);
  tint(c.landDry, rig.hemi.groundColor);
  tint(c.light, rig.key.color);
  tint(c.skyTop, rig.rim.color);
  rig.hemi.intensity = 1.05 * m.hemi;
  rig.key.intensity = 2.6 * m.key;
  rig.rim.intensity = 0.43 * m.rim;
  rig.key.position.set(KEY_DAY[0] - m.west, KEY_DAY[1] * m.lift, KEY_DAY[2] * (1 - 0.35 * (1 - m.lift)));
  rig.exposure.value = 1.15 * m.exposure;
  world.environmentIntensity = envBase * m.env;
  world.backgroundIntensity = m.backdrop;
  const uniforms = (sky.material as ShaderMaterial).uniforms;
  tint(c.skyTop, uniforms.top.value as Color).multiplyScalar(m.backdrop);
  tint(c.skyLow, uniforms.low.value as Color).multiplyScalar(m.backdrop);
}
const TMP = new Color();

/**
 * CS-05: image-based lighting from a small procedural room (RoomEnvironment + PMREM), so bronze, steel and
 * lacquer pick up soft reflections instead of reading as flat plastic. One texture per scene; the caller
 * disposes it in destroy(). Returns null when the renderer cannot build it (never fatal).
 */
export function buildEnvironment(d: Disposables, renderer: WebGLRenderer, scene: ThreeScene): Texture | null {
  try {
    const pmrem = new PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const texture = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    d.textures.push(texture);
    scene.environment = texture;
    scene.environmentIntensity = 0.55; // a gentle fill: the key light still shapes the table
    return texture;
  } catch {
    return null;
  }
}

export function buildTable(d: Disposables, colors: Palette): Group {
  const group = new Group(), w = TABLE.width, h = TABLE.depth;
  type Part = [number, number, number, number, number, number, string];
  const wood: Part[] = [[0, -2.95, 0, w + 7, 4, h + 7, colors.table]];
  const brass: Part[] = [];
  function rail(parts: Part[], offset: number, y: number, width: number, depth: number, color: string) {
    const x = w / 2 + offset, z = h / 2 + offset;
    for (const sign of [-1, 1]) {
      parts.push([0, y, sign * z, 2 * x + width, depth, width, color]);
      parts.push([sign * x, y, 0, width, depth, 2 * z - width, color]);
    }
  }
  rail(wood, 1.74, -0.56, 3.48, 1.00, colors.frame);
  rail(wood, 3.05, -0.025, 0.48, 0.16, colors.tones.woodDark);
  rail(brass, 0.35, -0.015, 0.43, 0.14, colors.tones.bronze);
  rail(brass, 2.56, -0.035, 0.18, 0.10, colors.tones.bronze);

  const box = geometry(d, new BoxGeometry(1, 1, 1));
  const matrix = new Matrix4(), tint = new Color();
  function assemble(parts: Part[], roughness: number, metalness: number) {
    const mesh = new InstancedMesh(box,
      material(d, new MeshStandardMaterial({ roughness, metalness })), parts.length);
    parts.forEach(([x, y, z, sx, sy, sz, color], i) => {
      mesh.setMatrixAt(i, matrix.makeScale(sx, sy, sz).setPosition(x, y, z));
      mesh.setColorAt(i, tint.set(color));
    });
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  assemble(wood, 0.34, 0.055);
  assemble(brass, 0.36, 0.46);
  return group;
}

const COLS = 160, ROWS = 124;

function terrainSkirt(d: Disposables, surface: PlaneGeometry, colors: Palette): Mesh {
  const edge = surface.getAttribute('position');
  const pos: number[] = [], normals: number[] = [], rgb: number[] = [], index: number[] = [];
  const soil = new Color(colors.tones.earth);
  const clay = new Color(colors.tones.brick), stone = new Color(colors.tones.stone);
  const tint = new Color(), stride = COLS + 1;
  const levels = [0, 0.22, 0.28, 0.49, 0.54, 0.75, 0.81, 1];
  const layers = [0.10, 0.17, 0.33, 0.11, 0.26, 0.08, 0.22, 0.13];
  function side(start: number, step: number, segments: number, nx: number, nz: number) {
    const first = pos.length / 3;
    for (let i = 0; i <= segments; i++) {
      const p = start + i * step;
      const x = edge.getX(p), z = edge.getZ(p), top = edge.getY(p);
      for (let j = 0; j < levels.length; j++) {
        const t = levels[j];
        const bend = Math.sin(0.085 * x + 0.06 * z) * 0.07 * t * (1 - t);
        const y = top + (-0.6 - top) * (t + bend);
        pos.push(x, y, z);
        normals.push(nx, 0, nz);
        tint.copy(soil).lerp(clay, 0.17).lerp(stone, layers[j]).multiplyScalar(1 - 0.15 * t);
        rgb.push(tint.r, tint.g, tint.b);
        if (!i || !j) continue;
        const b = first + i * levels.length + j, a = b - levels.length;
        const previousTop = edge.getY(p - step);
        if (top >= -0.6) index.push(a - 1, b - 1, b);
        else index.push(a - 1, b, b - 1);
        if (previousTop >= -0.6) index.push(a - 1, b, a);
        else index.push(a - 1, a, b);
      }
    }
  }
  side(0, 1, COLS, 0, -1);
  side(COLS, stride, ROWS, 1, 0);
  side(ROWS * stride + COLS, -1, COLS, 0, 1);
  side(ROWS * stride, -stride, ROWS, -1, 0);
  const g = geometry(d, new BufferGeometry());
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  g.setAttribute('color', new Float32BufferAttribute(rgb, 3));
  g.setIndex(index);
  const mesh = new Mesh(g, material(d, new MeshStandardMaterial({ vertexColors: true, roughness: 0.98 })));
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * CS-05: the terrain's normal map, from the lesson's own height field (Sobel), so the relief shades like real
 * ground. `bump` (the old random-grain canvas) is kept as the fallback when the height field is unusable.
 */
export function buildNormalMap(d: Disposables, height: Height, bump: Texture): Texture {
  try {
    const w = 256, h = 198; // the table's 240 × 186 at ~1 sample per unit
    const samples = sampleHeight(height, w, h, TABLE.width, TABLE.depth);
    const px = sobelNormals(samples, w, h, TABLE.width / (w - 1), TABLE.depth / (h - 1));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d');
    if (!g) return bump;
    const image = g.createImageData(w, h);
    image.data.set(px);
    g.putImageData(image, 0, 0);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = NoColorSpace;
    texture.needsUpdate = true;
    d.textures.push(texture);
    return texture;
  } catch {
    return bump;
  }
}

export function buildTerrain(d: Disposables, map: Texture, bump: Texture, height: Height, colors: Palette = palette()): Mesh {
  for (const texture of [map, bump]) {
    if (!d.textures.includes(texture)) d.textures.push(texture);
  }
  map.colorSpace = SRGBColorSpace;
  bump.colorSpace = NoColorSpace;
  map.needsUpdate = true;
  bump.needsUpdate = true;
  const normal = buildNormalMap(d, height, bump);
  const g = geometry(d, new PlaneGeometry(TABLE.width, TABLE.depth, COLS, ROWS));
  g.rotateX(-Math.PI / 2);
  const vertices = g.getAttribute('position');
  let peak = 0;
  for (let i = 0; i < vertices.count; i++) {
    const h = height(vertices.getX(i), vertices.getZ(i));
    vertices.setY(i, h - 0.25);
    peak = Math.max(peak, h);
  }
  vertices.needsUpdate = true;
  g.computeVertexNormals();
  const normals = g.getAttribute('normal');
  const rgb = new Float32Array(vertices.count * 3);
  const forest = new Color(colors.tones.leafDark), rock = new Color(colors.rock), tint = new Color();
  const relief = Math.max(8, peak);
  for (let i = 0; i < vertices.count; i++) {
    const h = vertices.getY(i) + 0.25;
    const rise = smooth(0.75, relief * 0.56, h);
    const summit = smooth(relief * 0.53, relief * 0.96, h);
    const slope = smooth(0.025, 0.42, 1 - normals.getY(i));
    // the painted map already carries the elevation ramp: a light touch here only deepens the high ground
    tint.setRGB(1, 1, 1).lerp(forest, rise * 0.12).lerp(rock, summit * 0.12);
    tint.multiplyScalar(1 - 0.12 * slope * rise);
    rgb[i * 3] = tint.r;
    rgb[i * 3 + 1] = tint.g;
    rgb[i * 3 + 2] = tint.b;
  }
  g.setAttribute('color', new BufferAttribute(rgb, 3));
  g.computeBoundingSphere();
  const mesh = new Mesh(g, material(d, new MeshStandardMaterial({
    map, normalMap: normal, normalScale: new Vector2(0.85, 0.85), vertexColors: true, roughness: 0.95
  })));
  mesh.receiveShadow = true;
  mesh.add(terrainSkirt(d, g, colors));
  return mesh;
}

export function buildContactShadows(d: Disposables, capacity: number): {
  mesh: InstancedMesh;
  set(i: number, x: number, y: number, z: number, radius: number): void;
  commit(count: number): void;
} {
  const limit = Math.max(0, Math.floor(capacity));
  const g = geometry(d, new PlaneGeometry(2, 2));
  g.rotateX(-Math.PI / 2);
  const m = material(d, new ShaderMaterial({
    uniforms: { dye: { value: new Color(palette().tones.woodDark) } },
    transparent: true, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: `
      varying vec2 disc;
      void main() {
        disc = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 dye;
      varying vec2 disc;
      void main() {
        float a = 1.0 - smoothstep(0.03, 1.0, dot(disc, disc));
        gl_FragColor = vec4(dye, 0.32 * a * a);
        #include <colorspace_fragment>
      }`
  }));
  const mesh = new InstancedMesh(g, m, limit);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const matrix = new Matrix4();
  const cos = Math.cos(0.76), sin = Math.sin(0.76);
  return {
    mesh,
    set(i, x, y, z, radius) {
      if (!Number.isInteger(i) || i < 0 || i >= limit) return;
      const r = Math.max(0, radius), major = r * 1.18, minor = r * 0.90;
      matrix.set(
        cos * major, 0, sin * minor, x + r * 0.15,
        0, 1, 0, y + 0.025,
        -sin * major, 0, cos * minor, z - r * 0.14,
        0, 0, 0, 1
      );
      mesh.setMatrixAt(i, matrix);
    },
    commit(count) {
      mesh.count = Math.max(0, Math.min(limit, Math.floor(count)));
      mesh.instanceMatrix.clearUpdateRanges();
      if (mesh.count) {
        mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  };
}

/**
 * A soft faction-coloured pool with a thin bright rim under every unit, so a formation reads from the back of the room
 * even when the models are small: red against blue is visible before the soldiers are. One instanced quad each.
 */
export function buildUnitHalos(d: Disposables, capacity: number, factionColors: Sides): {
  mesh: InstancedMesh;
  set(i: number, x: number, y: number, z: number, radius: number, side: 0 | 1): void;
  commit(count: number): void;
  recolor(c: Sides): void;
} {
  const limit = Math.max(0, Math.floor(capacity));
  const c = palette();
  const g = geometry(d, new PlaneGeometry(2, 2));
  g.rotateX(-Math.PI / 2);
  const sides = new InstancedBufferAttribute(new Float32Array(limit), 1).setUsage(DynamicDrawUsage);
  g.setAttribute('side', sides);
  const uniforms = {
    teamA: { value: new Color(factionColors.a || c.red) }, teamB: { value: new Color(factionColors.b || c.indigo) },
    ivory: { value: new Color(c.light) }
  };
  const m = material(d, new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: `
      attribute float side;
      varying vec2 disc;
      varying float team;
      void main() {
        disc = uv * 2.0 - 1.0;
        team = side;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 teamA, teamB, ivory;
      varying vec2 disc;
      varying float team;
      void main() {
        float r = length(disc);
        if (r > 1.0) discard;
        vec3 ink = mix(teamA, teamB, team);
        float pool = (1.0 - smoothstep(0.0, 1.0, r)) * 0.30;
        float rim = smoothstep(0.70, 0.84, r) * (1.0 - smoothstep(0.90, 1.0, r)) * 0.42;
        gl_FragColor = vec4(mix(ink, ivory, rim * 0.45), pool + rim);
        #include <colorspace_fragment>
      }`
  }));
  const mesh = new InstancedMesh(g, m, limit);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const matrix = new Matrix4();
  return {
    mesh,
    set(i, x, y, z, radius, side) {
      if (!Number.isInteger(i) || i < 0 || i >= limit) return;
      const r = Math.max(0, radius);
      matrix.makeScale(r, 1, r).setPosition(x, y + 0.04, z);
      mesh.setMatrixAt(i, matrix);
      sides.setX(i, side);
    },
    commit(count) {
      mesh.count = Math.max(0, Math.min(limit, Math.floor(count)));
      mesh.instanceMatrix.clearUpdateRanges();
      sides.clearUpdateRanges();
      if (mesh.count) {
        mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
        mesh.instanceMatrix.needsUpdate = true;
        sides.addUpdateRange(0, mesh.count);
        sides.needsUpdate = true;
      }
    },
    recolor(next) {
      uniforms.teamA.value.set(next.a || c.red);
      uniforms.teamB.value.set(next.b || c.indigo);
    }
  };
}

/**
 * CS-05: the bridges a route crosses a river on — a plank deck with two rails, level at `deck` height, laid along
 * the river's normal so it spans the channel. One merged geometry per bridge, so the cost is one draw call each.
 */
export function buildBridges(d: Disposables, bridges: { x: number; z: number; half: number; nx: number; nz: number }[], deck: number, colors: Palette = palette()): Group {
  const group = new Group();
  if (!bridges.length) return group;
  const plank = geometry(d, new BoxGeometry(1, 1, 1));
  const wood = material(d, new MeshStandardMaterial({ color: colors.tones.wood, roughness: 0.86, metalness: 0.02 }));
  const dark = material(d, new MeshStandardMaterial({ color: colors.tones.woodDark, roughness: 0.9, metalness: 0.02 }));
  for (const b of bridges) {
    const span = (b.half + 1.6) * 2, width = 5.4;
    const angle = Math.atan2(b.nz, b.nx); // the deck runs along the river's normal (across the channel)
    const deckMesh = new Mesh(plank, wood);
    deckMesh.position.set(b.x, deck - 0.12, b.z);
    deckMesh.rotation.set(0, -angle, 0);
    deckMesh.scale.set(span, 0.24, width);
    deckMesh.receiveShadow = true;
    group.add(deckMesh);
    // two rails along the deck's edges
    for (const side of [-1, 1]) {
      const off = side * (width / 2 - 0.25);
      const r = new Mesh(plank, dark);
      r.position.set(b.x - b.nz * off, deck + 0.42, b.z + b.nx * off);
      r.rotation.set(0, -angle, 0);
      r.scale.set(span, 0.16, 0.16);
      group.add(r);
    }
  }
  return group;
}

export function buildWater(d: Disposables, scene: Scene, height: Height): { group: Group; tick(delta: number): void } {
  const group = new Group();
  const pos: number[] = [], uv: number[] = [], widths: number[] = [], indices: number[] = [];
  for (const f of scene.features) {
    if (f.type !== 'river' || !f.points || f.points.length < 2) continue;
    const line = sampleLine(f.points, 0.95);
    if (line.length < 2) continue;
    const half = riverWidth(f) * 0.495;
    const across = Math.max(4, Math.min(64, Math.ceil(half * 2)));
    let row = pos.length / 3;
    for (let i = 0; i < line.length; i++) {
      const p = line[i];
      for (let k = 0; k <= across; k++) {
        const u = (k / across * 2 - 1) * half;
        const x = p.x + p.nx * u, z = p.z + p.nz * u;
        pos.push(x, height(x, z) - 0.25 + 0.13, z);
        uv.push(u, p.s);
        widths.push(half);
        if (i && k) {
          const b = row + k, a = b - across - 1;
          indices.push(a - 1, b - 1, a, a, b - 1, b);
        }
      }
      row += across + 1;
    }
  }
  const clock = { value: 0 };
  if (indices.length) {
    const c = palette(), g = geometry(d, new BufferGeometry());
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    g.setAttribute('halfWidth', new Float32BufferAttribute(widths, 1));
    g.setIndex(indices);
    const m = material(d, new ShaderMaterial({
      side: DoubleSide, transparent: true, depthWrite: false, toneMapped: false,
      uniforms: {
        clock, shallow: { value: new Color(c.water) }, deep: { value: new Color(c.waterDeep) },
        glint: { value: new Color(c.waterGlint) }
      },
      vertexShader: `
        attribute float halfWidth;
        varying vec2 river;
        varying float bank;
        void main() {
          river = uv;
          bank = halfWidth;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform float clock;
        uniform vec3 shallow, deep, glint;
        varying vec2 river;
        varying float bank;
        void main() {
          float shore = max(0.0, bank - abs(river.x));
          float phase = river.y * 9.6 + river.x * 1.5 - clock
                      + 0.75 * sin(river.x * 2.8 + river.y * 0.75);
          float ripple = smoothstep(0.68, 0.99, sin(phase));
          ripple *= 0.5 + 0.5 * sin(river.y * 2.1 - river.x * 3.4);
          ripple *= 1.0 - smoothstep(0.9, 3.1, fwidth(phase));
          float aa = max(0.025, fwidth(shore));
          float foamWidth = min(bank * 0.19, 0.14 + 0.035 * sin(river.y * 2.7 - clock));
          float foam = 1.0 - smoothstep(foamWidth - aa, foamWidth + aa, shore);
          float center = smoothstep(0.0, max(0.2, bank), shore);
          vec3 water = mix(shallow, deep, center * 0.17);
          water = mix(water, glint, 0.095 + ripple * 0.13 + foam * 0.50);
          gl_FragColor = vec4(water, 0.84);
          #include <colorspace_fragment>
        }`
    }));
    m.forceSinglePass = true;
    const mesh = new Mesh(g, m);
    mesh.renderOrder = 1;
    group.add(mesh);
  }
  return { group, tick(delta) { clock.value = (clock.value + Math.max(0, delta) * 1.6) % (Math.PI * 2); } };
}

/** Width of the soft glow around the active arrow, in world units. */
const GLOW = 2.2;

/**
 * The attack arrows. Each route has three looks, all decided in the shader from the timeline clock (the same
 * formula as `routeEmphasis` in emphasis.ts): not started (a dashed guide), narrated now (thick, a glowing edge and
 * light that flows along the route), finished (stays, muted). `setEffects(false)` drops the glow and the flow
 * (low quality, reduced motion): the active arrow is still thicker and brighter.
 */
export function buildArrows(
  d: Disposables, routes: Scene['routes'], height: Height, factionColors: Sides
): { group: Group; set(time: number): void; recolor(c: Sides): void; tick(delta: number): void; setEffects(on: boolean): void } {
  const group = new Group(), c = palette();
  const paths = routes.map(route => ({ route, nodes: sampleLine(route.points, 1) }))
    .filter(p => p.nodes.length >= 2);
  const uniforms = {
    clock: { value: 0 }, flow: { value: 0 }, fx: { value: 1 },
    teamA: { value: new Color(factionColors.a || c.red) },
    teamB: { value: new Color(factionColors.b || c.indigo) }, ivory: { value: new Color(c.light) },
    lengths: { value: [ARROW.length, ARROW.tail, ARROW.shaft, ARROW.edge] },
    guide: { value: [ARROW.guide, ARROW.guideEdge, ARROW.dash, ARROW.gap] },
    glow: { value: [GLOW, EMPHASIS_GROWTH] }
  };
  const vertexShader = `
    attribute vec4 brush;
    attribute vec4 timing;
    varying vec4 mark;
    varying vec4 route;
    void main() {
      mark = brush;
      route = timing;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`;
  const fragmentShader = `
    uniform float clock, flow, fx;
    uniform vec3 teamA, teamB, ivory;
    uniform vec4 lengths, guide;
    uniform vec2 glow;
    varying vec4 mark;
    varying vec4 route;
    void main() {
      float s = mark.y;
      float duration = route.z - route.y;
      // the narrated window of this route (same formula as routeEmphasis in emphasis.ts)
      float raw = (clock - route.y) / (duration > 0.0 ? duration : 0.08);
      float progress = duration > 0.0 ? clamp(raw, 0.0, 1.0) : step(route.y, clock);
      float act = smoothstep(0.0, 0.02, raw) * (1.0 - smoothstep(1.0, 1.6, raw));
      float muted = smoothstep(1.0, 1.6, raw);
      float grow = 1.0 + glow.y * act;
      float tip = progress * route.x;
      float base = max(0.0, tip - lengths.x * grow);
      float distanceToEdge;
      float border = lengths.w;
      float opacity = 1.0;
      float halfNow = mark.z;
      bool live = true;
      if (mark.w > 0.5) {
        distanceToEdge = min(mark.z - abs(mark.x), s - base);
      } else if (s < base) {
        float t = clamp(s / max(base, 0.0001), 0.0, 1.0);
        halfNow = mix(lengths.y, lengths.z, t) * grow;
        distanceToEdge = halfNow + border - abs(mark.x);
        opacity = mix(0.40, 1.0, smoothstep(0.0, 0.25, t));
      } else if (s >= tip) {
        float cycle = mod(s, guide.z + guide.w);
        distanceToEdge = min(guide.x - abs(mark.x), min(cycle, guide.z - cycle));
        border = guide.y;
        opacity = 0.60;
        live = false;
      } else {
        discard;
      }
      float aa = clamp(fwidth(mark.x) * 0.65, 0.025, 0.19);
      vec3 ink = mix(teamA, teamB, route.w);
      float reach = glow.x * act * fx;
      if (distanceToEdge < -aa) {
        // the soft light around the arrow that is being narrated
        if (!live || reach < 0.02 || distanceToEdge < -reach) discard;
        float fall = 1.0 - (-distanceToEdge / reach);
        gl_FragColor = vec4(ink * 1.15 + ivory * 0.12, 0.7 * fall * fall * (0.82 + 0.18 * sin(flow * 3.2)));
        #include <colorspace_fragment>
        return;
      }
      float coverage = smoothstep(-aa, aa, distanceToEdge);
      float fill = smoothstep(border - aa, border + aa, distanceToEdge);
      vec3 lit = ink;
      if (live) {
        // light flowing along the route: V-shaped bands running towards the tip, brightest down the centre
        float core = 1.0 - smoothstep(0.0, max(0.35, halfNow * 0.62), abs(mark.x));
        float wave = 0.5 + 0.5 * sin(s * 1.15 + abs(mark.x) * 1.05 - flow * 7.0);
        float band = wave * wave * wave;
        float nearTip = smoothstep(tip - 11.0, tip, s);
        lit = ink * (1.0 + 0.28 * act) + ivory * (act * fx * core * (0.12 + 0.48 * band) + act * fx * nearTip * 0.16);
        lit = mix(lit, ivory, 0.30 * muted);
        opacity *= mix(1.0, 0.66, muted);
      }
      gl_FragColor = vec4(mix(ivory, lit, fill), opacity * coverage);
      #include <colorspace_fragment>
    }`;
  const m = material(d, new ShaderMaterial({
    uniforms, vertexShader, fragmentShader, side: DoubleSide, transparent: true,
    depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1
  }));
  m.forceSinglePass = true;

  // Fixed shaft geometry also carries the dashed guide.
  const pos: number[] = [], brush: number[] = [], timing: number[] = [], index: number[] = [];
  function join(indices: number[], row: number) {
    for (let k = 0; k < 2; k++) {
      const a = row + k;
      indices.push(a - 3, a, a - 2, a - 2, a, a + 1);
    }
  }
  // wide enough for the shaft at full emphasis plus its glow
  const shaft = (ARROW.shaft + ARROW.edge + 0.19) * (1 + EMPHASIS_GROWTH) + GLOW + 0.25;
  for (const { route, nodes } of paths) {
    const end = nodes[nodes.length - 1].s;
    nodes.forEach((p, i) => {
      const row = pos.length / 3;
      // the three samples across share one height (the highest), so the ribbon never sinks into a sideways slope
      const rowTop = Math.max(...[-shaft, -shaft / 2, 0, shaft / 2, shaft].map((o) => height(p.x + p.nx * o, p.z + p.nz * o))) + 0.7;
      for (const offset of [-shaft, 0, shaft]) {
        const x = p.x + p.nx * offset, z = p.z + p.nz * offset;
        pos.push(x, rowTop, z);
        brush.push(offset, p.s, 0, 0);
        timing.push(end, route.from, route.to, route.faction === 'a' ? 0 : 1);
      }
      if (i) join(index, row);
    });
  }
  const body = geometry(d, new BufferGeometry());
  body.setAttribute('position', new Float32BufferAttribute(pos, 3));
  body.setAttribute('brush', new Float32BufferAttribute(brush, 4));
  body.setAttribute('timing', new Float32BufferAttribute(timing, 4));
  body.setIndex(index);
  const bodyMesh = new Mesh(body, m);
  bodyMesh.renderOrder = 3;
  if (paths.length) group.add(bodyMesh);

  // Only the moving heads need new terrain samples during playback.
  const maxRows = paths.reduce((n, p) => n + p.nodes.length + 2, 0);
  const heads = geometry(d, new BufferGeometry());
  function dynamic(name: string, size: number) {
    const attr = new BufferAttribute(new Float32Array(maxRows * 3 * size), size).setUsage(DynamicDrawUsage);
    heads.setAttribute(name, attr);
    return attr;
  }
  const hp = dynamic('position', 3), hb = dynamic('brush', 4), ht = dynamic('timing', 4);
  const hi = new BufferAttribute(new Uint32Array(maxRows * 12), 1).setUsage(DynamicDrawUsage);
  heads.setIndex(hi);
  heads.setDrawRange(0, 0);
  const headMesh = new Mesh(heads, m);
  headMesh.frustumCulled = false;
  headMesh.renderOrder = 4;
  if (paths.length) group.add(headMesh);
  let previous = NaN;
  function set(time: number) {
    if (time === previous) return;
    previous = time;
    uniforms.clock.value = Math.max(-1e30, Math.min(1e30, time));
    let v = 0, ix = 0;
    for (const { route, nodes } of paths) {
      const end = nodes[nodes.length - 1].s, tip = end * routeReveal(route, time);
      if (tip <= 0) continue;
      const grow = 1 + EMPHASIS_GROWTH * routeEmphasis(route, time);
      const length = Math.min(tip, ARROW.length * grow), base = tip - length;
      const section = lineSection(nodes, base, tip);
      const half = Math.min(ARROW.head * grow, length * 0.78);
      const side = route.faction === 'a' ? 0 : 1;
      section.forEach((p: Node, i: number) => {
        const width = half * (tip - p.s) / length;
        const row = v;
        const reach = width + GLOW + 0.25; // the margin carries the glow
        const rowTop = Math.max(...[-1, -0.5, 0, 0.5, 1].map((k) => height(p.x + p.nx * k * reach, p.z + p.nz * k * reach))) + 0.7;
        for (let k = -1; k <= 1; k++) {
          const offset = k * reach;
          const x = p.x + p.nx * offset, z = p.z + p.nz * offset;
          hp.setXYZ(v, x, rowTop, z);
          hb.setXYZW(v, offset, p.s, width, 1);
          ht.setXYZW(v++, end, route.from, route.to, side);
        }
        if (i) {
          for (let k = 0; k < 2; k++) {
            const a = row + k;
            hi.setX(ix++, a - 3); hi.setX(ix++, a); hi.setX(ix++, a - 2);
            hi.setX(ix++, a - 2); hi.setX(ix++, a); hi.setX(ix++, a + 1);
          }
        }
      });
    }
    heads.setDrawRange(0, ix);
    if (!ix) return;
    for (const attr of [hp, hb, ht, hi]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, attr === hi ? ix : v * attr.itemSize);
      attr.needsUpdate = true;
    }
  }
  set(0);
  return {
    group, set,
    recolor(next) {
      uniforms.teamA.value.set(next.a || c.red);
      uniforms.teamB.value.set(next.b || c.indigo);
    },
    tick(delta) { uniforms.flow.value = (uniforms.flow.value + Math.max(0, delta)) % (Math.PI * 200); },
    setEffects(on) { uniforms.fx.value = on ? 1 : 0; }
  };
}

/**
 * "3D mapping" light pools: a soft pool of light draped on the ground around the objective of every route, lit while
 * that route is narrated (and a moment after), with a ring that spreads outwards. One merged geometry, one draw
 * call; `setEffects(false)` keeps the static pool and drops the pulsing ring.
 */
export function buildObjectivePools(
  d: Disposables, routes: Scene['routes'], height: Height, factionColors: Sides
): { group: Group; set(time: number): void; recolor(c: Sides): void; tick(delta: number): void; setEffects(on: boolean): void } {
  const group = new Group(), c = palette();
  const RADIUS = 13, RINGS = 14, SEG = 36;
  const pos: number[] = [], disc: number[] = [], timing: number[] = [], index: number[] = [];
  for (const route of routes) {
    const end = route.points[route.points.length - 1];
    if (!end) continue;
    const base = pos.length / 3;
    pos.push(end[0], height(end[0], end[1]) + 0.55, end[1]);
    disc.push(0, 0);
    timing.push(route.from, route.to, route.faction === 'a' ? 0 : 1, 0);
    for (let r = 1; r <= RINGS; r++) {
      for (let k = 0; k < SEG; k++) {
        const ang = (k / SEG) * Math.PI * 2, rr = (r / RINGS) * RADIUS;
        const x = end[0] + Math.cos(ang) * rr, z = end[1] + Math.sin(ang) * rr;
        pos.push(x, height(x, z) + 0.55, z);
        disc.push(Math.cos(ang) * (r / RINGS), Math.sin(ang) * (r / RINGS));
        timing.push(route.from, route.to, route.faction === 'a' ? 0 : 1, 0);
      }
    }
    const at = (r: number, k: number) => base + 1 + (r - 1) * SEG + (k % SEG);
    for (let k = 0; k < SEG; k++) index.push(base, at(1, k), at(1, k + 1));
    for (let r = 1; r < RINGS; r++) {
      for (let k = 0; k < SEG; k++) index.push(at(r, k), at(r + 1, k), at(r, k + 1), at(r, k + 1), at(r + 1, k), at(r + 1, k + 1));
    }
  }
  const uniforms = {
    clock: { value: 0 }, flow: { value: 0 }, fx: { value: 1 },
    teamA: { value: new Color(factionColors.a || c.red) }, teamB: { value: new Color(factionColors.b || c.indigo) },
    ivory: { value: new Color(c.light) }
  };
  if (index.length) {
    const g = geometry(d, new BufferGeometry());
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('disc', new Float32BufferAttribute(disc, 2));
    g.setAttribute('timing', new Float32BufferAttribute(timing, 4));
    g.setIndex(index);
    const m = material(d, new ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, toneMapped: false, side: DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: `
        attribute vec2 disc;
        attribute vec4 timing;
        varying vec2 local;
        varying vec4 window;
        void main() {
          local = disc;
          window = timing;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform float clock, flow, fx;
        uniform vec3 teamA, teamB, ivory;
        varying vec2 local;
        varying vec4 window;
        void main() {
          float duration = window.y - window.x;
          float raw = (clock - window.x) / (duration > 0.0 ? duration : 0.08);
          // lit once the arrow has nearly arrived, and for a while after
          float act = smoothstep(0.55, 0.95, raw) * (1.0 - smoothstep(1.0, 1.9, raw));
          if (act < 0.01) discard;
          float r = length(local);
          if (r > 1.0) discard;
          vec3 ink = mix(teamA, teamB, window.z);
          float pool = pow(1.0 - r, 1.6);
          float breathe = 0.86 + 0.14 * sin(flow * 3.0);
          float front = fract(flow * 0.32);
          float ring = fx * smoothstep(0.09, 0.0, abs(r - front)) * (1.0 - front) * 0.9;
          float edge = smoothstep(0.93, 0.8, r) * smoothstep(0.66, 0.8, r) * 0.22;
          float a = act * (pool * 0.50 * breathe + ring * 0.55 + edge);
          gl_FragColor = vec4(mix(ink, ivory, 0.35 + 0.4 * pool + ring * 0.4), clamp(a, 0.0, 0.8));
          #include <colorspace_fragment>
        }`
    }));
    m.forceSinglePass = true;
    const mesh = new Mesh(g, m);
    mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return {
    group,
    set(time) { uniforms.clock.value = Math.max(-1e30, Math.min(1e30, time)); },
    recolor(next) {
      uniforms.teamA.value.set(next.a || c.red);
      uniforms.teamB.value.set(next.b || c.indigo);
    },
    tick(delta) { uniforms.flow.value = (uniforms.flow.value + Math.max(0, delta)) % (Math.PI * 200); },
    setEffects(on) { uniforms.fx.value = on ? 1 : 0; }
  };
}

export type SmokeSite = { at: [number, number]; from: number; to: number };

/**
 * Mist over the table, a smoke column at the main objective and, for every `site` (a fort being attacked), smoke and a
 * flicker of fire that is only lit while the attack is narrated (`from`..`to` on the timeline, easing in and out).
 */
export function buildAtmosphere(
  d: Disposables, scene: Scene, at: [number, number], modern: boolean, sites: SmokeSite[] = []
): { group: Group; tick(time: number, now: number, delta: number): void; setVisible(on: boolean): void } {
  const group = new Group(), c = palette();
  const random = seededRandom(1789 + scene.features.length * 37 + scene.routes.length);
  const g = geometry(d, new InstancedBufferGeometry());
  g.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
  g.setIndex([0, 1, 2, 2, 1, 3]);
  const origins: number[] = [], params: number[] = [], tints: number[] = [], gates: number[] = [];
  const count = modern ? 19 : 23;
  for (let i = 0; i < count; i++) {
    const mist = i < 6, ember = i >= 19;
    const x = mist ? (random() - 0.5) * TABLE.width * 0.9 : at[0] + (random() - 0.5) * 10;
    const z = mist ? (random() - 0.5) * TABLE.depth * 0.9 : at[1] + (random() - 0.5) * 8;
    origins.push(x, mist ? 4 + random() * 5 : 1.2 + random(), z);
    params.push(mist ? 0 : ember ? 2 : 1, random(), 0.74 + random() * 0.6, 0.76 + random() * 0.45);
    const tint = new Color(mist ? c.mist : ember ? c.tones.fire : modern ? c.tones.steel : c.bank);
    tints.push(tint.r, tint.g, tint.b);
    gates.push(-10, 10); // always on: the global `battle` level rules these
  }
  // smoke columns and fire at the forts under attack, each lit only inside its own window
  let total = count;
  for (const site of sites.slice(0, 4)) {
    for (let i = 0; i < 10; i++) {
      const kind = i < 6 ? 1 : i < 8 ? 2 : 3; // smoke, embers, flame
      origins.push(site.at[0] + (random() - 0.5) * 7, kind === 3 ? 1.0 + random() * 0.6 : 1.4 + random(), site.at[1] + (random() - 0.5) * 7);
      params.push(kind, random(), 0.8 + random() * 0.55, 0.8 + random() * 0.5);
      const tint = new Color(kind === 1 ? c.scorch : c.tones.fire);
      tints.push(tint.r, tint.g, tint.b);
      gates.push(site.from, site.to);
      total++;
    }
  }
  g.instanceCount = total;
  g.setAttribute('origin', new InstancedBufferAttribute(new Float32Array(origins), 3));
  g.setAttribute('params', new InstancedBufferAttribute(new Float32Array(params), 4));
  g.setAttribute('tint', new InstancedBufferAttribute(new Float32Array(tints), 3));
  g.setAttribute('gate', new InstancedBufferAttribute(new Float32Array(gates), 2));
  const uniforms = {
    elapsed: { value: 0 }, breeze: { value: 0 }, battle: { value: 0 }, clock: { value: 0 },
    smoke: { value: modern ? 1 : 0 }
  };
  const m = material(d, new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, toneMapped: false,
    vertexShader: `
      attribute vec3 origin, tint;
      attribute vec4 params;
      attribute vec2 gate;
      uniform float elapsed, breeze, battle, smoke, clock;
      varying vec2 local;
      varying vec3 dye;
      varying float alpha, phase;
      void main() {
        bool mist = params.x < 0.5;
        bool ember = params.x > 1.5 && params.x < 2.5;
        bool flame = params.x > 2.5;
        bool site = gate.x > -5.0;
        float age = fract(params.y + elapsed * params.w * (mist ? 0.034 : flame ? 0.5 : 0.16));
        phase = params.y * 6.28318;
        vec3 center = origin;
        center.x += age * (mist ? 13.0 : flame ? 0.6 : 4.6);
        center.y += mist ? sin(phase + breeze) * 0.65 : age * (ember ? 5.0 : flame ? 1.6 : 3.5 + smoke * 3.0 + (site ? 3.0 : 0.0));
        center.z += sin(age * 3.0 + phase + breeze) * (mist ? 2.0 : 0.65);
        vec2 size = mist ? vec2(10.0, 1.9) : ember ? vec2(0.115, 0.18)
                    : flame ? vec2(1.5, 2.2) * (0.7 + 0.5 * sin(age * 6.28318 + phase))
                    : mix(vec2(2.3, 1.25), vec2(2.0, 2.5), smoke) * (0.6 + age) * (site ? 1.25 : 1.0);
        vec4 eye = modelViewMatrix * vec4(center, 1.0);
        eye.xy += position.xy * size * params.z;
        local = position.xy;
        dye = tint;
        float lit = site ? smoothstep(gate.x, gate.x + 0.03, clock) * (1.0 - smoothstep(gate.y, gate.y + 0.08, clock)) : battle;
        float level = mist ? 0.11 : flame ? 0.55 : ember ? 0.88 : 0.23;
        alpha = sin(age * 3.14159) * (mist ? 0.11 : lit * level * (site && !ember && !flame ? 1.6 : 1.0));
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: `
      varying vec2 local;
      varying vec3 dye;
      varying float alpha, phase;
      void main() {
        vec2 p = local;
        p.x += 0.10 * sin(p.y * 4.0 + phase) * (1.0 - abs(p.x));
        float falloff = max(0.0, 1.0 - dot(p, p));
        gl_FragColor = vec4(dye, alpha * falloff * falloff);
        #include <colorspace_fragment>
      }`
  }));
  const mesh = new Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  group.add(mesh);
  return {
    group,
    tick(time, now, delta) {
      if (!group.visible) return;
      uniforms.elapsed.value += Math.max(0, delta);
      uniforms.breeze.value = now * 0.00024;
      uniforms.clock.value = time;
      let progress = scene.routes.length ? 0 : 1;
      for (const route of scene.routes) progress = Math.max(progress, routeReveal(route, time));
      uniforms.battle.value = Math.min(1, progress * 1.6);
    },
    setVisible(on) { group.visible = on; }
  };
}

export function buildSky(d: Disposables, colors: Palette): Mesh {
  const m = material(d, new ShaderMaterial({
    side: BackSide, fog: false, transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { top: { value: new Color(colors.skyTop) }, low: { value: new Color(colors.skyLow) } },
    vertexShader: `
      varying float altitude, eyeLevel;
      void main() {
        altitude = normalize(position).y;
        eyeLevel = (1.0 - smoothstep(18.0, 36.0, cameraPosition.y)) *
                   (1.0 - smoothstep(0.16, 0.54, viewMatrix[1][2]));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 top, low;
      varying float altitude, eyeLevel;
      void main() {
        if (eyeLevel < 0.001) discard;
        gl_FragColor = vec4(mix(low, top, smoothstep(-0.08, 0.76, altitude)), eyeLevel);
        #include <colorspace_fragment>
      }`
  }));
  const mesh = new Mesh(geometry(d, new SphereGeometry(410, 40, 20)), m);
  mesh.renderOrder = -1000;
  return mesh;
}
