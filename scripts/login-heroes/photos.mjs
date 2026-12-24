#!/usr/bin/env node
// Rebuilds the login page's hero portraits (frontend/public/assets/heroes/<id>.webp, 420 × 560, 3:4) from the
// Wikimedia Commons files cited in frontend/src/content/heroes/login-heroes.json.
//
//   node scripts/login-heroes/photos.mjs [--out <dir>]
//
// Downloads go to the git-ignored scripts/login-heroes/.raw/. Crops are fractions of the downloaded image, so they
// hold at any download size. Check a new photo's licence on its Commons page before adding it to the JSON.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const outArg = process.argv.indexOf('--out');
const outDir = outArg > 0 ? process.argv[outArg + 1] : join(root, 'frontend/public/assets/heroes');
const rawDir = join(root, 'scripts/login-heroes/.raw');
const { heroes } = JSON.parse(readFileSync(join(root, 'frontend/src/content/heroes/login-heroes.json'), 'utf8'));

/** Download width and framing per hero: `crop` = [left, top, width, height] as fractions, else cover at `position`. */
const FRAMING = {
  'ho-chi-minh': { width: 960, position: 'top' },
  'tran-van-on': { width: 1280, crop: [0.1797, 0, 0.5625, 0.4802] },
  'la-van-cau': { crop: [0.1224, 0, 0.7535, 0.8174] },
  'vo-thi-sau': {},
  'be-van-dan': {},
  'vo-nguyen-giap': { position: 'top' },
  'nguyen-thi-dinh': {},
  'nguyen-van-troi': { crop: [0, 0, 1, 0.4445] },
  'dang-thuy-tram': { crop: [0.25, 0.125, 0.4, 0.4] }
};

const UA = { 'User-Agent': 'ChamSu-asset-fetch/1.0' };

async function downloadUrl(fileTitle, width) {
  const query = new URLSearchParams({ action: 'query', prop: 'imageinfo', iiprop: 'url|size', format: 'json', titles: fileTitle });
  if (width) query.set('iiurlwidth', String(width));
  const res = await fetch(`https://commons.wikimedia.org/w/api.php?${query}`, { headers: UA });
  if (!res.ok) throw new Error(`Commons API ${res.status} for ${fileTitle}`);
  const page = Object.values((await res.json()).query.pages)[0];
  const info = page?.imageinfo?.[0];
  if (!info) throw new Error(`Không thấy tệp trên Commons: ${fileTitle}`);
  return info.thumburl ?? info.url;
}

mkdirSync(rawDir, { recursive: true });
mkdirSync(outDir, { recursive: true });
for (const hero of heroes) {
  const framing = FRAMING[hero.id];
  if (!framing) throw new Error(`Thiếu khung cắt cho ${hero.id} trong FRAMING`);
  const fileTitle = decodeURIComponent(new URL(hero.photo.source).pathname.replace(/^\/wiki\//, '')).replace(/_/g, ' ');
  const rawPath = join(rawDir, `${hero.id}.jpg`);
  if (!existsSync(rawPath)) {
    const url = await downloadUrl(fileTitle, framing.width);
    const res = await fetch(url, { headers: UA });
    if (!res.ok) throw new Error(`Tải ảnh lỗi ${res.status}: ${url}`);
    writeFileSync(rawPath, Buffer.from(await res.arrayBuffer()));
    await new Promise((r) => setTimeout(r, 800)); // be gentle with upload.wikimedia.org
  }
  let image = sharp(rawPath).rotate();
  if (framing.crop) {
    const { width, height } = await image.metadata();
    const [l, t, w, h] = framing.crop;
    image = image.extract({ left: Math.round(l * width), top: Math.round(t * height), width: Math.round(w * width), height: Math.round(h * height) });
  }
  await image
    .resize(420, 560, { fit: 'cover', position: framing.position ?? 'centre' })
    .webp({ quality: 70, effort: 6 })
    .toFile(join(outDir, `${hero.id}.webp`));
  console.log(`${hero.id}.webp ← ${fileTitle} (${hero.photo.license})`);
}
