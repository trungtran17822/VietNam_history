// Offline cartography for the 2D atlas. Both layers share the terrain grid and
// projection used by the interactive markers. No topology decoding in the UI.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PNG } from "pngjs";
import sharp from "sharp";
import { merge, mesh } from "topojson-client";
import { cached, CONTENT, PUBLIC } from "./lib.mjs";
import bounds from "../../frontend/src/content/atlas/viewport.json" with { type: "json" };

const { west, east, north, south } = bounds;
const topology = JSON.parse(
  await readFile(join(CONTENT, "provinces.topo.json"), "utf8"),
);
const { provinces } = topology.objects;
const { width, height, data } = PNG.sync.read(
  await readFile(join(PUBLIC, "terrain.png")),
);
const point = ([lng, lat]) =>
  [
    (((lng - west) * width) / (east - west)).toFixed(2),
    (((north - lat) * height) / (north - south)).toFixed(2),
  ].join(",");
const line = (ring) => "M" + ring.map(point).join(" ");
const land = merge(topology, provinces.geometries)
  .coordinates.flat()
  .map((ring) => line(ring) + "Z")
  .join("");
const borders = mesh(topology, provinces).coordinates.map(line).join("");
const svg = (paths) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${paths}</svg>`,
  );

// The red channel is sqrt(elevation / MAX_H), blue is hillshade (build-terrain).
const palette = [
  "6cae96",
  "478877",
  "266b62",
  "29605a",
  "837e4c",
  "d4a354",
  "efc673",
  "ffe9a0",
].map((hex) => Buffer.from(hex, "hex"));
const pixels = Buffer.alloc(width * height * 3);
for (let i = 0; i < width * height; i++) {
  const elevation = (data[i * 4] / 255) * (palette.length - 1);
  const stop = Math.min(Math.floor(elevation), palette.length - 2);
  const mix = elevation - stop;
  const shade = (data[i * 4 + 2] - 180) * 0.65;
  for (let c = 0; c < 3; c++) {
    const value =
      palette[stop][c] * (1 - mix) + palette[stop + 1][c] * mix + shade;
    pixels[3 * i + c] = Math.min(255, Math.max(0, value));
  }
}

// Stroke *under* the terrain. Some adjacent polygons use separate arcs,
// so stroking the merged outline on top would bake in provincial borders.
const terrain = await sharp(pixels, { raw: { width, height, channels: 3 } })
  .ensureAlpha()
  .composite([
    {
      input: svg(
        `<path d="${land}" fill-rule="evenodd" stroke="black" stroke-width="1.3"/>`,
      ),
      blend: "dest-in",
    },
  ])
  .png()
  .toBuffer();
await sharp({ create: { width, height, channels: 4, background: "#00000000" } })
  .composite([
    {
      input: svg(
        `<path d="${land}" fill="none" stroke="#ffd88c" stroke-width="4" stroke-linejoin="round"/>`,
      ),
    },
    { input: terrain },
  ])
  .webp({ quality: 94 })
  .toFile(join(PUBLIC, "relief.webp"));
await sharp(
  svg(`<path d="${borders}" fill="none" stroke="#ffe6a2" stroke-width="1.4"/>`),
)
  .webp({ lossless: true })
  .toFile(join(PUBLIC, "borders.webp"));

// Pad by a full viewport on each side so zoom and pan share the pin projection.
// Only draw physical context beneath the authoritative Vietnamese outline.
const file = "ne_50m_admin_0_countries.geojson";
const countries = JSON.parse(
  await cached(
    file,
    "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/" +
      file,
    "3e458fc036ad0a66411f2c1e6cac49c5d7bfb81cb1123bc513b22511a2b7fdeb",
  ),
);
const paths = countries.features.flatMap(({ geometry }) => {
  const polygons =
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polygons
    .filter(([ring]) =>
      ring.some(
        ([x, y]) =>
          x >= west - (east - west) &&
          x <= east + (east - west) &&
          y >= south - (north - south) &&
          y <= north + (north - south),
      ),
    )
    .map(
      (rings) =>
        '<path fill-rule="evenodd" d="' +
        rings.map((r) => line(r) + "Z").join("") +
        '"/>',
    );
});
const w = width * 3,
  h = height * 3;
const mask = await sharp(
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
  <g transform="translate(${width} ${height})" fill="#808080" stroke="white" stroke-width="1.6">${paths.join("")}</g>
</svg>`),
)
  .removeAlpha()
  .greyscale()
  .raw()
  .toBuffer();

async function context(name, sea, coast, ground, edge) {
  const rgb = Buffer.alloc(w * h * 3);
  for (let i = 0; i < mask.length; i++) {
    const x = (i % w) - width,
      y = Math.floor(i / w) - height;
    const fade = Math.max(
      0,
      Math.min(1, Math.min(x, y, width - x, height - y) / 95),
    );
    const offset = (y * width + x) * 4;
    const land = mask[i] >= 128;
    const base = land ? ground : sea;
    const target = land ? edge : coast;
    const blend = land
      ? (mask[i] - 128) / 127
      : fade && fade * Math.exp(-data[offset + 1] / 54);
    const shade = land && fade ? (data[offset + 2] - 180) * fade * 0.16 : 0;
    for (let c = 0; c < 3; c++) {
      rgb[i * 3 + c] = Math.max(
        0,
        Math.min(255, base[c] + (target[c] - base[c]) * blend + shade),
      );
    }
  }
  await sharp(rgb, { raw: { width: w, height: h, channels: 3 } })
    .resize(Math.round(w / 2))
    .webp({ quality: 90 })
    .toFile(join(PUBLIC, name + ".webp"));
}
await context(
  "waters",
  [10, 48, 58],
  [26, 101, 104],
  [49, 77, 65],
  [101, 119, 91],
);
await context(
  "paper",
  [183, 214, 209],
  [218, 236, 220],
  [232, 220, 185],
  [168, 151, 113],
);
