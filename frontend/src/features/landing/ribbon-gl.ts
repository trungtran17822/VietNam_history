// A small WebGL2 renderer for the landing ribbon (no three.js on the public page).
// Geometry comes from ribbon-math.ts; this file only uploads and draws it.
import { CARD_H, CARD_W, NX, NY, buildPath, cardState, fovFor, perspective, poseGrid, poseRibbon, type RibbonPath, type View } from "./ribbon-math";

const VS = `#version 300 es
in vec3 position; in vec2 uv;
uniform mat4 projection;
out vec2 vUv;
void main() { vUv = uv; gl_Position = projection * vec4(position, 1.0); }`;

// Rounded card, image "cover"-fitted, a faint gilded rim (Chạm Sử gold).
const FS = `#version 300 es
precision highp float;
uniform sampler2D map;
uniform vec2 cover;
uniform float aspect, ready, radius;
in vec2 vUv;
out vec4 color;
void main() {
  vec2 q = (abs(vUv - .5) - .5) * vec2(aspect, 1.) + radius;
  float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - radius;
  float px = fwidth(d), a = 1. - smoothstep(-px, px, d);
  if (a < .01) discard;
  vec2 uv = vUv; if (!gl_FrontFacing) uv.x = 1. - uv.x;
  vec3 base = vec3(.105, .094, .082);
  vec3 c = mix(base, texture(map, (uv - .5) * cover + .5).rgb, ready);
  float edge = smoothstep(-.012 - px, -.012, d);
  c = mix(c, vec3(.878, .761, .545), edge * .32);
  color = vec4(c, a);
}`;

type Card = { vbo: WebGLBuffer; tex: WebGLTexture; verts: Float32Array; cover: [number, number]; ready: number; visible: boolean; depth: number };

export type Ribbon = {
  render(p: number): void;
  resize(view: View, dpr: number): void;
  destroy(): void;
};

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? "shader");
  return shader;
}

/** Returns null when WebGL2 is unavailable; the hero then shows its static grid. */
export function createRibbon(canvas: HTMLCanvasElement, images: string[], onChange: () => void): Ribbon | null {
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: false, powerPreference: "low-power" });
  if (!gl) return null;
  let program: WebGLProgram;
  try {
    program = gl.createProgram()!;
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VS));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "link");
  } catch {
    return null;
  }

  const path: RibbonPath = buildPath();
  let view: View = { width: 1, height: 1 };
  let disposed = false;
  const loc = {
    position: gl.getAttribLocation(program, "position"),
    uv: gl.getAttribLocation(program, "uv"),
    projection: gl.getUniformLocation(program, "projection"),
    cover: gl.getUniformLocation(program, "cover"),
    aspect: gl.getUniformLocation(program, "aspect"),
    ready: gl.getUniformLocation(program, "ready"),
    radius: gl.getUniformLocation(program, "radius"),
    map: gl.getUniformLocation(program, "map"),
  };

  // shared plane topology: uv + indices
  const uvs = new Float32Array((NX + 1) * (NY + 1) * 2);
  for (let iy = 0; iy <= NY; iy++) for (let ix = 0; ix <= NX; ix++) {
    const k = (iy * (NX + 1) + ix) * 2;
    uvs[k] = ix / NX; uvs[k + 1] = 1 - iy / NY;
  }
  const indices = new Uint16Array(NX * NY * 6);
  let n = 0;
  for (let iy = 0; iy < NY; iy++) for (let ix = 0; ix < NX; ix++) {
    const a = ix + (NX + 1) * iy, b = ix + (NX + 1) * (iy + 1), c = ix + 1 + (NX + 1) * (iy + 1), d = ix + 1 + (NX + 1) * iy;
    indices.set([a, b, d, b, c, d], n); n += 6;
  }
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const uvBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, uvBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, uvs, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(loc.uv);
  gl.vertexAttribPointer(loc.uv, 2, gl.FLOAT, false, 0, 0);
  const indexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

  const cards: Card[] = images.map(src => {
    const vbo = gl.createBuffer()!;
    const verts = new Float32Array((NX + 1) * (NY + 1) * 3);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, verts.byteLength, gl.DYNAMIC_DRAW);
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([27, 24, 21, 255]));
    const card: Card = { vbo, tex, verts, cover: [1, 1], ready: 0, visible: false, depth: 0 };
    const img = new Image();
    img.decoding = "async";
    img.src = src;
    img.decode().then(() => {
      if (disposed) return;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const va = img.naturalWidth / img.naturalHeight, ca = CARD_W / CARD_H;
      card.cover = va > ca ? [ca / va, 1] : [1, va / ca];
      card.ready = 1;
      onChange();
    }).catch(() => { /* the card keeps its plain lacquer face */ });
    return card;
  });

  gl.useProgram(program);
  gl.uniform1i(loc.map, 0);
  gl.uniform1f(loc.aspect, CARD_W / CARD_H);
  gl.uniform1f(loc.radius, 0.018);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.enable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);
  gl.clearColor(0, 0, 0, 0);

  return {
    resize(next, dpr) {
      view = next;
      canvas.width = Math.max(1, Math.round(next.width * dpr));
      canvas.height = Math.max(1, Math.round(next.height * dpr));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(program);
      gl.uniformMatrix4fv(loc.projection, false, perspective(fovFor(next), next.width / next.height));
    },
    render(p) {
      if (disposed) return;
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      cards.forEach((card, i) => {
        const state = cardState(i, p, path, cards.length, view);
        card.visible = state.kind !== "hidden";
        if (state.kind === "ribbon") poseRibbon(card.verts, i, state.head, path);
        else if (state.kind === "grid") poseGrid(card.verts, i, state.q, view);
        if (card.visible) {
          let z = 0;
          for (let k = 2; k < card.verts.length; k += 3) z += card.verts[k];
          card.depth = z;
        }
      });
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      // far to near, so the soft edges blend over what is behind them
      for (const card of cards.filter(c => c.visible).sort((a, b) => a.depth - b.depth)) {
        gl.bindBuffer(gl.ARRAY_BUFFER, card.vbo);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, card.verts);
        gl.enableVertexAttribArray(loc.position);
        gl.vertexAttribPointer(loc.position, 3, gl.FLOAT, false, 0, 0);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, card.tex);
        gl.uniform2f(loc.cover, card.cover[0], card.cover[1]);
        gl.uniform1f(loc.ready, card.ready);
        gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
      }
    },
    destroy() {
      disposed = true;
      for (const card of cards) { gl.deleteBuffer(card.vbo); gl.deleteTexture(card.tex); }
      gl.deleteBuffer(uvBuffer); gl.deleteBuffer(indexBuffer); gl.deleteVertexArray(vao); gl.deleteProgram(program);
    },
  };
}
