// Geometry of every model on the sand table (no colours: tones are painted by the renderer).
// Imported only by silk-map.ts, so three.js stays in its lazy chunk.
import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  IcosahedronGeometry,
  SphereGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ModelKind } from './plan';

export type Tone =
  | 'faction' | 'factionDark' | 'wood' | 'woodDark' | 'bronze' | 'steel'
  | 'skin' | 'cloth' | 'thatch' | 'tile' | 'brick' | 'plaster' | 'stone'
  | 'earth' | 'canvas' | 'leaf' | 'leafDark' | 'leafLight' | 'hide'
  | 'ivory' | 'black' | 'fire';

export type Part = { geometry: BufferGeometry; tone: Tone };

export const MODEL_SIZE: Record<ModelKind, number> = {
  infantry: 4.2, musketeer: 4.2, rifleman: 4.2, elephant: 6, boat: 4.5,
  cannon: 2.4, howitzer: 2.8, tank: 3, banner: 8, tent: 3.6,
  palisade: 3.2, watchtower: 9, stake: 3.4, torch: 3, hut: 4.2,
  tileHouse: 4.8, citadelGate: 8, citadelWall: 4, townHouse: 6.5,
  factory: 7, bunker: 2.2, sandbags: 1.4, hedgehog: 1.8, trench: 0.9,
  airstrip: 0.15, rubble: 1, bamboo: 6.5, broadleaf: 5.5, palm: 6.5,
  pine: 6, rock: 1.8, reed: 1.6, grass: 1.1,
};

type P = [number, number, number];
type Profile = [number, number][];
const UP = new Vector3(0, 1, 0);
const TAU = 2 * Math.PI;

// Closed loft. Each convex ring winds toward the final section.
function loft(rings: P[][]): BufferGeometry {
  const vertices: number[] = [];
  const tri = (a: P, b: P, c: P) => { vertices.push(...a, ...b, ...c); };
  const first = rings[0]!;
  const last = rings[rings.length - 1]!;
  for (let i = 1; i < first.length - 1; i++) {
    tri(first[0]!, first[i + 1]!, first[i]!);
    tri(last[0]!, last[i]!, last[i + 1]!);
  }
  for (let j = 1; j < rings.length; j++) {
    const a = rings[j - 1]!;
    const b = rings[j]!;
    for (let i = 0; i < a.length; i++) {
      const k = (i + 1) % a.length;
      tri(a[i]!, a[k]!, b[k]!);
      tri(a[i]!, b[k]!, b[i]!);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  return g;
}

function sectionX(x: number, profile: Profile): P[] {
  return profile.map(([y, z]) => [x, y, z]);
}

export function buildModel(kind: ModelKind): Part[] {
  const groups = new Map<Tone, BufferGeometry[]>();
  const bounds = new Box3();

  function add(tone: Tone, source: BufferGeometry) {
    const g = source.index ? source.toNonIndexed() : source;
    if (g !== source) source.dispose();
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    }
    g.computeVertexNormals();
    g.computeBoundingBox();
    bounds.union(g.boundingBox!);
    const batch = groups.get(tone);
    if (batch) batch.push(g);
    else groups.set(tone, [g]);
  }

  function box(t: Tone, p: P, w: number, h: number, d: number, yaw = 0) {
    add(t, new BoxGeometry(w, h, d).rotateY(yaw).translate(...p));
  }

  function cyl(t: Tone, p: P, top: number, bottom: number, h: number, n = 8) {
    add(t, new CylinderGeometry(top, bottom, h, n).translate(...p));
  }

  function cone(t: Tone, p: P, r: number, h: number, n = 8) {
    add(t, new ConeGeometry(r, h, n).translate(...p));
  }

  function ball(t: Tone, p: P, rx: number, ry: number, rz: number, rounded = false) {
    const g = rounded ? new SphereGeometry(1, 8, 4) : new IcosahedronGeometry(1, 0);
    add(t, g.scale(rx, ry, rz).translate(...p));
  }

  function placeSpan(t: Tone, a: P, b: P, g: BufferGeometry) {
    const axis = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    g.scale(1, axis.length(), 1);
    axis.normalize();
    const hinge = new Vector3().crossVectors(UP, axis);
    const sine = hinge.length();
    if (sine > 1e-10) {
      const half = Math.atan2(sine, axis.y) / 2;
      hinge.multiplyScalar(Math.sin(half) / sine);
      const q = new Vector3(...a); // Keep endpoints independent of the rotation.
      q.add(new Vector3(...b)).multiplyScalar(0.5);
      const positions = g.getAttribute('position');
      const v = new Vector3();
      const cross = new Vector3();
      const twice = new Vector3();
      for (let i = 0; i < positions.count; i++) {
        v.fromBufferAttribute(positions, i);
        twice.crossVectors(hinge, v).multiplyScalar(2);
        cross.crossVectors(hinge, twice);
        v.addScaledVector(twice, Math.cos(half)).add(cross).add(q);
        positions.setXYZ(i, v.x, v.y, v.z);
      }
    } else {
      if (axis.y < 0) g.rotateX(Math.PI);
      g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    }
    add(t, g);
  }

  function pole(t: Tone, a: P, b: P, r: number, end = r, n = 6) {
    placeSpan(t, a, b, new CylinderGeometry(end, r, 1, n));
  }

  function beam(t: Tone, a: P, b: P, w: number, d = w) {
    placeSpan(t, a, b, new BoxGeometry(w, 1, d));
  }

  function prism(t: Tone, x0: number, x1: number, profile: Profile) {
    add(t, loft([sectionX(x0, profile), sectionX(x1, profile)]));
  }

  function roof(t: Tone, x: number, y: number, z: number,
                w: number, d: number, rise: number, curl = 0) {
    const stations = curl ? [-1, -0.73, 0.73, 1] : [-1, 1];
    add(t, loft(stations.map(s => {
      const tip = Math.abs(s) === 1 ? curl : 0;
      const edge = y + tip;
      const depth = d / 2 + tip * 0.3;
      return sectionX(x + s * w / 2, [
        [edge - 0.18, z - depth], [edge, z - depth],
        [y + rise + tip * 0.4, z], [edge, z + depth],
        [edge - 0.18, z + depth],
      ]);
    })));
  }

  function flag(x: number, y: number, z: number, w: number, h: number) {
    add('faction', loft([0, 0.37, 0.7, 1].map((s, i) => {
      const mid = y - h * (0.48 + 0.12 * s);
      const half = h * (0.5 - 0.48 * s);
      const fold = z + [0, 0.23, -0.12, 0.12][i]! * w / 4;
      return sectionX(x + w * s, [
        [mid - half, fold - 0.045], [mid + half, fold - 0.045],
        [mid + half, fold + 0.045], [mid - half, fold + 0.045],
      ]);
    })));
  }

  // A thick folded blade with a raised spine.
  function leaf(t: Tone, p: P, angle: number, length: number,
                width: number, lift: number, arch: number) {
    const dx = Math.sin(angle), dz = Math.cos(angle);
    const point = (f: number, side: number, height: number): P => [
      p[0] + f * length * dx + side * dz, p[1] + f * lift + height,
      p[2] + f * length * dz - side * dx,
    ];
    const rim = [p, point(0.5, -width, arch), point(1, 0, 0), point(0.5, width, arch)];
    const high = point(0.5, 0, arch + width * 0.48);
    const low = point(0.5, 0, arch - width * 0.22);
    const vertices: number[] = [];
    for (let i = 0; i < 4; i++) {
      const a = rim[i]!, b = rim[(i + 1) % 4]!;
      vertices.push(...high, ...a, ...b, ...low, ...b, ...a);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(vertices, 3));
    add(t, g);
  }

  function wheel(x: number, y: number, r: number, modern: boolean) {
    const sign = Math.sign(x);
    pole(modern ? 'black' : 'woodDark', [x - 0.17, y, 0], [x + 0.17, y, 0], r, r, 10);
    const face = x + sign * 0.18;
    if (!modern) {
      for (const angle of [0, Math.PI / 3, -Math.PI / 3]) {
        const dy = Math.cos(angle) * r * 0.83, dz = Math.sin(angle) * r * 0.83;
        beam('wood', [face, y - dy, -dz], [face, y + dy, dz], 0.1);
      }
    }
    pole(modern ? 'steel' : 'bronze', [face, y, 0], [face + sign * 0.13, y, 0], r * 0.3);
  }

  switch (kind) {
    case 'infantry':
    case 'musketeer':
    case 'rifleman': {
      const modern = kind === 'rifleman';
      cyl('faction', [0, 0.14, 0], 1.04, 1.1, 0.28, 10);
      for (const s of [-1, 1]) {
        box('black', [s * 0.32, 0.44, -0.1], 0.43, 0.32, 0.64);
        beam('factionDark', [s * 0.32, 0.52, 0], [s * 0.22, 1.65, 0], 0.43);
      }
      cyl('faction', [0, 2.07, 0], 0.57, 0.66, 1.26, 6);
      cyl('woodDark', [0, 1.77, 0], 0.64, 0.65, 0.18, 6);
      ball('skin', [0, 3.09, -0.06], 0.46, 0.53, 0.44, true);
      if (modern) {
        cyl('factionDark', [0, 3.47, -0.05], 0.46, 0.6, 0.24);
        ball('factionDark', [0, 3.56, -0.02], 0.5, 0.38, 0.48);
      } else {
        cone('thatch', [0, 3.65, -0.02], 0.78, 0.66);
      }
      const hand: P = kind === 'infantry' ? [0.77, 2.08, -0.36] : [0.55, 2.04, -0.39];
      pole('faction', [0.44, 2.51, 0], [0.68, 2.13, -0.1], 0.25, 0.21);
      pole('skin', [0.68, 2.13, -0.1], hand, 0.17);
      pole('faction', [-0.44, 2.5, 0], [-0.59, 2.03, -0.12], 0.25, 0.2);
      const left: P = kind === 'infantry' ? [-0.62, 1.72, -0.25] : [-0.22, 2.49, -0.54];
      pole('skin', [-0.59, 2.03, -0.12], left, 0.16);
      if (kind === 'infantry') {
        pole('wood', [0.77, 0.29, -0.36], [0.77, 3.82, -0.36], 0.09, 0.075);
        cone('steel', [0.77, 4.06, -0.36], 0.21, 0.62, 4);
      } else {
        beam('wood', [0.88, 1.78, -0.34], [-0.34, 2.58, -0.57], 0.24, 0.31);
        pole('steel', [-0.34, 2.58, -0.57], [-1.02, 3.03, -0.7], modern ? 0.1 : 0.13);
      }
      break;
    }

    case 'elephant':
      for (const x of [-0.83, 0.83]) for (const z of [-1.25, 1.25]) {
        pole('hide', [x, 0, z], [x * 0.92, 2.6, z * 0.88], 0.48, 0.55, 7);
      }
      ball('hide', [0, 2.65, 0.25], 1.48, 1.48, 2.26, true);
      ball('hide', [0, 3.08, -1.67], 1.06, 1.08, 1.02, true);
      for (const s of [-1, 1]) {
        ball('hide', [s * 1.02, 3.18, -1.52], 0.46, 0.92, 0.81);
        pole('ivory', [s * 0.59, 2.71, -2.18], [s * 0.77, 2.35, -2.94], 0.19, 0.13);
        pole('ivory', [s * 0.77, 2.35, -2.94], [s * 0.82, 2.61, -3.43], 0.14, 0);
        box('faction', [s * 1.26, 3.15, 0.36], 0.19, 1.19, 2.02);
      }
      pole('hide', [0, 3.13, -2.34], [0, 1.94, -2.7], 0.4, 0.31, 7);
      pole('hide', [0, 1.94, -2.7], [0, 1.09, -3.03], 0.31, 0.21, 7);
      pole('hide', [0, 1.09, -3.03], [0, 1.27, -3.42], 0.21, 0.12);
      box('faction', [0, 3.77, 0.36], 2.6, 0.34, 2.04);
      box('woodDark', [0, 4.1, 0.46], 1.76, 0.39, 1.62);
      for (const s of [-1, 1]) box('wood', [s * 0.81, 4.48, 0.46], 0.17, 0.56, 1.61);
      box('wood', [0, 4.48, 1.18], 1.6, 0.56, 0.17);
      cyl('faction', [0, 4.43, -1.17], 0.36, 0.43, 0.87, 6);
      ball('skin', [0, 5.12, -1.2], 0.33, 0.39, 0.33);
      cone('thatch', [0, 5.5, -1.2], 0.54, 0.45);
      break;

    case 'boat': {
      const stations = [
        [-4.5, 0.09, 1.76, 1.01], [-3.1, 1.04, 1.21, 0.23],
        [-1.65, 1.36, 1.12, 0], [2, 1.32, 1.12, 0],
        [3.55, 0.91, 1.31, 0.32], [4.5, 0.25, 1.58, 0.72],
      ];
      add('woodDark', loft(stations.map(([z, w, top, base]) => {
        const h = top!, r = w!, y = base!, v = z!;
        return [[-r, h, v], [-r * 0.52, y, v], [r * 0.52, y, v], [r, h, v]];
      })));
      for (const z of [-1.62, -0.33, 1.02, 2.16]) {
        box('wood', [0, 1.22, z], 2.48, 0.19, 0.4);
      }
      for (const s of [-1, 1]) for (const z of [-1.6, 0, 1.6]) {
        pole('wood', [s * 0.87, 1.47, z], [s * 2.19, 0.66, z + 0.58], 0.09);
        beam('wood', [s * 2.13, 0.69, z + 0.55], [s * 2.63, 0.39, z + 0.78], 0.16, 0.36);
      }
      pole('wood', [0, 1.12, -0.59], [0, 4.5, -0.59], 0.13, 0.09);
      beam('woodDark', [-1.52, 4.18, -0.57], [1.52, 4.18, -0.57], 0.13);
      add('faction', loft([-1.4, 0, 1.4].map(x => {
        const z = Math.abs(x) < 0.1 ? -1.06 : -0.6;
        const y = Math.abs(x) < 0.1 ? 1.63 : 1.86;
        return sectionX(x, [[y, z], [4.14, z], [4.14, z + 0.09], [y, z + 0.09]]);
      })));
      break;
    }

    case 'cannon':
    case 'howitzer': {
      const modern = kind === 'howitzer';
      const r = modern ? 0.9 : 0.83;
      wheel(-1.03, r, r, modern);
      wheel(1.03, r, r, modern);
      beam('woodDark', [-1.04, r, 0], [1.04, r, 0], 0.29);
      for (const s of [-1, 1]) {
        beam(modern ? 'steel' : 'wood', [s * 0.6, r + 0.19, -0.5],
          [s * (modern ? 1.02 : 0.28), 0.17, 2.34], 0.36, 0.42);
      }
      const t = modern ? 'steel' : 'bronze';
      pole(t, [0, r + 0.36, 0.8], [0, r + 1.07, -2.11], 0.46, 0.31, 10);
      pole(t, [0, r + 1.01, -1.88], [0, r + 1.1, -2.22], 0.4, 0.4, 10);
      pole('black', [0, r + 1.095, -2.212], [0, r + 1.108, -2.25], 0.24, 0.24);
      if (modern) {
        for (const s of [-1, 1]) box('steel', [s * 0.79, 1.88, -0.53], 0.96, 1.68, 0.22);
        box('steel', [0, 1.19, -0.53], 0.72, 0.3, 0.22);
      }
      break;
    }

    case 'tank': {
      const track: Profile = [[0, -1.91], [0.52, -2.56], [1.16, -2.29],
        [1.16, 2.24], [0.57, 2.56], [0, 2.03]];
      for (const s of [-1, 1]) {
        prism('black', s * 1.19 - 0.4, s * 1.19 + 0.4, track);
        for (const z of [-1.57, -0.52, 0.53, 1.58]) {
          pole('factionDark', [s * 1.55, 0.55, z], [s * 1.64, 0.55, z], 0.47, 0.47, 8);
        }
      }
      prism('factionDark', -1.48, 1.48, [[0.72, -2.13], [1.13, -2.52],
        [1.7, -1.73], [1.7, 1.98], [1.26, 2.38], [0.72, 2.05]]);
      cyl('faction', [0, 2, -0.19], 0.99, 1.24, 0.85, 8);
      cyl('factionDark', [0.19, 2.54, 0.03], 0.48, 0.52, 0.22);
      pole('faction', [0, 2.13, -0.86], [0, 2.29, -3.46], 0.23, 0.16, 8);
      break;
    }

    case 'banner':
      cyl('stone', [0, 0.21, 0], 0.67, 0.82, 0.42);
      pole('woodDark', [0, 0.32, 0], [0, 7.7, 0], 0.18, 0.12, 8);
      cone('bronze', [0, 7.73, 0], 0.25, 0.54, 6);
      flag(0.12, 7.49, 0, 4.59, 2.52);
      break;

    case 'tent':
      add('canvas', loft([-2.18, 2.18].map(z => [
        [-2.12, 0, z], [2.12, 0, z], [0.13, 3.5, z], [-0.13, 3.5, z],
      ])));
      add('factionDark', loft([-2.24, -2.19].map(z => [
        [-0.89, 0, z], [0.89, 0, z], [0, 2.48, z],
      ])));
      beam('wood', [0, 3.53, -2.32], [0, 3.53, 2.32], 0.14);
      break;

    case 'palisade':
      for (let i = 0; i < 8; i++) {
        const x = (i - 3.5) * 0.75, h = 2.55 + (i % 3) * 0.07;
        box(i % 3 ? 'wood' : 'woodDark', [x, h / 2, 0], 0.75, h, 0.64);
        add('wood', new ConeGeometry(1, 0.51, 4).rotateY(Math.PI / 4)
          .scale(0.375 * Math.SQRT2, 1, 0.32 * Math.SQRT2).translate(x, h + 0.255, 0));
      }
      for (const y of [0.73, 1.93]) box('woodDark', [0, y, 0.36], 6, 0.27, 0.23);
      break;

    case 'watchtower':
      for (const x of [-1.53, 1.53]) for (const z of [-1.53, 1.53]) {
        beam('woodDark', [x, 0, z], [x * 0.8, 7.52, z * 0.8], 0.36);
      }
      for (const s of [-1, 1]) {
        beam('wood', [-1.45, 0.75, s * 1.44], [1.33, 4.88, s * 1.33], 0.24);
        beam('wood', [s * 1.44, 0.75, 1.44], [s * 1.33, 4.88, -1.33], 0.24);
        box('wood', [0, 5.9, s * 1.46], 3.17, 0.74, 0.21);
        box('wood', [s * 1.46, 5.9, 0], 0.21, 0.74, 3.17);
      }
      box('woodDark', [0, 5.18, 0], 3.83, 0.45, 3.83);
      roof('thatch', 0, 7.54, 0, 4.54, 4.43, 1.46);
      break;

    case 'stake':
      pole('woodDark', [0, 0.12, 0.51], [0, 2.51, -0.39], 0.44, 0.35, 7);
      pole('wood', [0, 2.51, -0.39], [0, 3.43, -0.76], 0.35, 0, 7);
      break;

    case 'torch':
      cyl('stone', [0, 0.14, 0], 0.44, 0.53, 0.28);
      pole('woodDark', [0, 0.23, 0], [0, 2.04, 0], 0.18, 0.22);
      cyl('bronze', [0, 2.02, 0], 0.43, 0.26, 0.47);
      ball('fire', [0, 2.45, 0], 0.42, 0.52, 0.38);
      pole('fire', [0, 2.45, 0], [0.2, 3.12, -0.04], 0.31, 0);
      break;

    case 'hut':
    case 'tileHouse': {
      const tiled = kind === 'tileHouse';
      const w = tiled ? 5.6 : 4.65, h = tiled ? 2.77 : 2.44;
      box(tiled ? 'stone' : 'earth', [0, 0.23, 0], w + 0.42, 0.46, 3.83);
      box(tiled ? 'plaster' : 'earth', [0, (h + 0.42) / 2, 0], w, h - 0.42, 3.35);
      box('woodDark', [0, 1.31, -1.7], 1.03, 1.8, 0.12);
      for (const s of [-1, 1]) {
        box('wood', [s * (w / 2 - 0.12), h / 2, -1.71], 0.23, h, 0.2);
        box('woodDark', [s * w * 0.29, 1.7, -1.7], 0.8, 0.83, 0.15);
      }
      roof(tiled ? 'tile' : 'thatch', 0, h + 0.12, 0, w + 1.08, 4.56,
        tiled ? 1.59 : 1.63, tiled ? 0.59 : 0);
      break;
    }

    case 'citadelGate':
      for (const s of [-1, 1]) {
        box('stone', [s * 3.37, 1.86, 0], 3.26, 3.72, 3.34);
        box('brick', [s * 3.37, 3.78, 0], 3.26, 0.44, 3.48);
        box('stone', [s * 1.55, 3.4, 0], 0.46, 0.73, 3.32);
      }
      box('brick', [0, 4.15, 0], 10, 0.74, 3.55);
      box('stone', [0, 4.59, 0], 10, 0.22, 3.78);
      for (const x of [-2.64, 0, 2.64]) for (const z of [-1.13, 1.13]) {
        box('woodDark', [x, 5.37, z], 0.36, 1.5, 0.36);
      }
      box('wood', [0, 4.95, 1.13], 5.6, 0.5, 0.23);
      roof('tile', 0, 6.08, 0, 7.7, 4.05, 1.18, 0.57);
      roof('tile', 0, 6.97, 0, 5.67, 2.82, 0.92, 0.37);
      break;

    case 'citadelWall':
      box('stone', [0, 0.27, 0], 8, 0.54, 2.36);
      box('brick', [0, 1.72, 0], 8, 2.48, 1.96);
      box('stone', [0, 3.04, 0], 8, 0.28, 2.18);
      for (const s of [-1, 1]) {
        for (const x of [-3.55, -1.8, 0, 1.8, 3.55]) {
          box('brick', [x, 3.59, s * 0.8], 0.9, 0.82, 0.42);
        }
      }
      break;

    case 'townHouse':
      box('stone', [0, 0.18, 0], 3.94, 0.36, 4.54);
      box('plaster', [0, 3, 0], 3.7, 5.67, 4.32);
      box('woodDark', [0, 1.35, -2.19], 1.42, 2.14, 0.12);
      for (const x of [-0.97, 0.97]) box('woodDark', [x, 4.35, -2.19], 0.92, 1.36, 0.16);
      box('stone', [0, 3.15, -0.15], 4.01, 0.27, 4.76);
      roof('tile', 0, 5.77, 0, 4.14, 4.7, 0.83);
      break;

    case 'factory':
      box('brick', [-0.33, 1.61, 0], 6.84, 3.22, 4.12);
      for (const x of [-2.53, -0.33, 1.87]) {
        prism('steel', x - 1.1, x + 1.1, [[3.17, -2.16], [4.19, 1.44],
          [3.65, 2.16], [3.17, 2.16]]);
        box('black', [x, 2.02, -2.09], 1.31, 0.88, 0.14);
      }
      cyl('brick', [3.16, 3.3, 0.96], 0.43, 0.7, 6.6, 8);
      cyl('stone', [3.16, 6.74, 0.96], 0.53, 0.53, 0.44, 8);
      break;

    case 'bunker':
      box('earth', [0, 0.32, 0], 4.85, 0.64, 3.81);
      box('stone', [0, 0.91, 0], 4.21, 0.84, 3.24);
      box('stone', [0, 1.57, 0.48], 4.13, 0.58, 2.24);
      for (const s of [-1, 1]) box('stone', [s * 1.72, 1.57, -1.11], 0.72, 0.58, 1);
      box('black', [0, 1.57, -0.66], 2.74, 0.5, 0.09);
      box('stone', [0, 1.99, 0], 4.64, 0.46, 3.64);
      break;

    case 'sandbags':
      for (let row = 0; row < 3; row++) {
        const count = row === 1 ? 4 : 3, pitch = 5 / count;
        for (let i = 0; i < count; i++) {
          add(row === 1 ? 'earth' : 'canvas', new CylinderGeometry(1, 0.94, 0.52, 8)
            .scale(pitch / 2, 1, 0.69 - row * 0.04)
            .translate((i + 0.5 - count / 2) * pitch, 0.26 + row * 0.44, 0));
        }
      }
      break;

    case 'hedgehog':
      beam('steel', [-1.04, 0.11, -0.54], [1.04, 1.73, 0.54], 0.29);
      beam('steel', [1.04, 0.11, -0.54], [-1.04, 1.73, 0.54], 0.29);
      beam('steel', [0, 0.11, 1.27], [0, 1.73, -1.27], 0.32);
      break;

    case 'trench':
      box('earth', [0, 0.05, 0], 8, 0.1, 3.7);
      for (const z of [-1.34, 1.34]) {
        prism('earth', -4, 4, [[0, z - 0.69], [0.78, z - 0.26],
          [0.9, z + 0.12], [0.72, z + 0.36], [0, z + 0.69]]);
      }
      for (const x of [-3, -1.5, 0, 1.5, 3]) box('woodDark', [x, 0.14, 0], 0.74, 0.1, 1.4);
      break;

    case 'airstrip':
      box('stone', [0, 0.065, 0], 46, 0.13, 9);
      for (let x = -18; x <= 18; x += 6) box('plaster', [x, 0.14, 0], 3, 0.02, 0.34);
      break;

    case 'rubble':
      for (let i = 0; i < 7; i++) {
        const a = i * 2.4, r = i === 0 ? 0 : 0.62 + i * 0.13;
        ball(i % 3 ? 'stone' : 'brick', [Math.cos(a) * r, i === 0 ? 0.45 : 0.3, Math.sin(a) * r],
          0.72 - (i % 3) * 0.09, i === 0 ? 0.67 : 0.39, 0.64);
      }
      break;

    case 'bamboo':
      for (let i = 0; i < 5; i++) {
        const a = i * TAU / 5, x = Math.cos(a), z = Math.sin(a);
        const h = 5.12 + ((i * 3) % 5) * 0.34;
        pole(i % 2 ? 'leaf' : 'leafDark', [x * 0.37, 0, z * 0.37],
          [x * 1.12, h, z * 1.12], 0.17, 0.11, 5);
        for (let j = 0; j < 3; j++) {
          const f = 0.56 + j * 0.17;
          leaf(j % 2 ? 'leafLight' : 'leaf', [x * (0.37 + 0.75 * f), h * f, z * (0.37 + 0.75 * f)],
            Math.PI / 2 - a + (j % 2 ? -0.72 : 0.67), 1.42 - j * 0.18, 0.23, 0.53, 0.17);
        }
      }
      break;

    case 'broadleaf':
      pole('woodDark', [0, 0, 0], [0, 3.82, 0], 0.53, 0.28, 7);
      for (let i = 0; i < 3; i++) {
        const a = i * TAU / 3, x = Math.cos(a), z = Math.sin(a);
        pole('wood', [0, 1.87, 0], [x * 1.13, 3.48, z * 1.13], 0.25, 0.14, 5);
        ball(i === 1 ? 'leafDark' : 'leaf', [x * 1.14, 3.71, z * 1.14], 1.69, 1.47, 1.63);
      }
      ball('leafLight', [-0.08, 4.61, 0], 1.76, 1.31, 1.61);
      break;

    case 'palm':
      pole('wood', [-0.32, 0, 0], [-0.16, 2.81, 0], 0.43, 0.31, 7);
      pole('wood', [-0.16, 2.81, 0], [0.59, 5.68, -0.14], 0.31, 0.22, 7);
      for (let i = 0; i < 9; i++) {
        leaf(i % 3 ? 'leaf' : 'leafDark', [0.59, 5.65, -0.14], i * TAU / 9,
          2.72 - (i % 2) * 0.37, 0.51, -0.83 + (i % 2) * 0.93, 0.89);
      }
      ball('woodDark', [0.56, 5.53, -0.13], 0.5, 0.44, 0.48);
      break;

    case 'pine':
      cyl('woodDark', [0, 1.22, 0], 0.28, 0.39, 2.44, 6);
      cone('leafDark', [0, 2.67, 0], 1.83, 2.91, 7);
      cone('leaf', [0, 3.91, 0], 1.45, 2.67, 7);
      cone('leafLight', [0, 4.97, 0], 0.97, 2.06, 7);
      break;

    case 'rock':
      ball('stone', [-0.35, 0.83, 0], 1.53, 1.09, 1.19);
      ball('stone', [0.88, 0.52, -0.28], 0.98, 0.67, 0.91);
      break;

    case 'reed':
      for (let i = 0; i < 6; i++) {
        const a = i * TAU / 6, x = Math.sin(a), z = Math.cos(a);
        leaf(i % 2 ? 'leaf' : 'leafLight', [x * 0.17, 0, z * 0.17], a,
          0.82 + (i % 2) * 0.21, 0.16, 0.92 + (i % 3) * 0.2, 0.24);
        if (i % 2 === 0) {
          pole('leafDark', [x * 0.12, 0, z * 0.12], [x * 0.45, 1.36, z * 0.45], 0.065, 0.045, 5);
          ball('thatch', [x * 0.46, 1.45, z * 0.46], 0.13, 0.27, 0.13);
        }
      }
      break;

    // CS-05: a tuft of grass — three blades fanning out of one root, the middle one tallest. Cheap (one merged
    // geometry per tone) and scattered by plan.ts over open ground, so the table reads as a field, not a board.
    case 'grass':
      for (let i = 0; i < 3; i++) {
        const a = (i - 1) * 0.5, h = 1.05 - Math.abs(i - 1) * 0.22;
        leaf(i === 1 ? 'leafLight' : 'leaf', [Math.sin(a) * 0.1, 0, Math.cos(a) * 0.1], a,
          0.34, 0.075, h, 0.16);
      }
      break;
  }

  const center = bounds.getCenter(new Vector3());
  const heightScale = MODEL_SIZE[kind] / (bounds.max.y - bounds.min.y);
  const parts: Part[] = [];
  for (const [tone, batch] of groups) {
    const geometry = mergeGeometries(batch, false);
    for (const g of batch) g.dispose();
    if (!geometry) throw new Error(`Could not merge ${kind} geometry for ${tone}`);
    geometry.translate(-center.x, -bounds.min.y, -center.z);
    geometry.scale(1, heightScale, 1);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    parts.push({ geometry, tone });
  }
  return parts;
}
