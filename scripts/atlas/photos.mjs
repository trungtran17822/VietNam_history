// Downloads the atlas photo set once and stores it locally as WebP (CS-06A): the atlas then never calls
// Wikimedia at runtime. Sources, in order: the landmark's Wikidata P18 image, then its `realPhotos`/`gallery`
// URLs. For each place it keeps the first MAX_PER_PLACE that download, resizes the long side to MAX_SIDE px
// and encodes WebP under MAX_BYTES. Writes frontend/public/atlas/photos/<id>/<n>.webp and
// frontend/src/content/atlas/photos.json:
//   { "<place id>": [{ src, author, license, source }] }   (author/license from the Commons extmetadata)
// Run: node scripts/atlas/photos.mjs [--force] [--only=<id,id>]   (needs network; `convert` from ImageMagick)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
const landmarks = JSON.parse(readFileSync(new URL('frontend/src/content/atlas/landmarks.json', root), 'utf8'));
const outDir = new URL('frontend/public/atlas/photos/', root);
const manifestFile = new URL('frontend/src/content/atlas/photos.json', root);
const tmp = new URL('scripts/atlas/.raw/photos/', root);
const MAX_PER_PLACE = 4;
const MAX_SIDE = 600;
const MAX_BYTES = 80 * 1024;
// Wikimedia asks for a descriptive User-Agent with a contact; set ATLAS_PHOTO_UA to your own e-mail.
const UA = process.env.ATLAS_PHOTO_UA || 'ChamSu-atlas-photo-fetch/1.0 (classroom history demo; contact: repo owner)';
const args = process.argv.slice(2);
const force = args.includes('--force');
const only = args.find((a) => a.startsWith('--only='))?.slice(7).split(',').filter(Boolean);

// Archipelago photos live in places.ts (ARCHIPELAGO_DETAILS); keep this list in step with it. Real photographs
// only (no maps, no satellite diagrams): the sovereignty content must show the islands themselves.
const ARCHIPELAGOS = {
  'hoang-sa': [
    'https://commons.wikimedia.org/wiki/Special:FilePath/Crescent_Group,_Paracel_Islands,_2007-08-11_retouched.jpg?width=1280',
    'https://commons.wikimedia.org/wiki/Special:FilePath/Paracel_Islands_banner_Triton_Island.jpg?width=1280',
    'https://commons.wikimedia.org/wiki/Special:FilePath/ISS006-E-49554_-_View_of_the_Paracel_Islands.jpg?width=1280',
    'https://commons.wikimedia.org/wiki/Special:FilePath/Money_Island_(Paracel_Islands)_2023-04-04.jpg?width=1280',
  ],
  'truong-sa': [
    'https://commons.wikimedia.org/wiki/Special:FilePath/Truong_Sa_lon.JPG?width=1280',
    'https://commons.wikimedia.org/wiki/Special:FilePath/Spratly_island_buddhist_pagoda.png?width=1280',
    'https://commons.wikimedia.org/wiki/Special:FilePath/Spraty_island_the_town_of_Tr%C6%B0%E1%BB%9Dng_Sa.png?width=1280',
    'https://commons.wikimedia.org/wiki/Special:FilePath/Sand_Cay_island.png?width=1280',
  ],
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Commons file name from a Special:FilePath URL, or null for any other URL. */
function commonsFile(url) {
  const m = /commons\.wikimedia\.org\/wiki\/Special:FilePath\/([^?]+)/.exec(url);
  return m ? decodeURIComponent(m[1]) : null;
}

async function getJson(url) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    const text = await res.text();
    // Commons answers a burst with 429 and a plain-text "You are making too many requests": wait and retry.
    if (res.status === 429 && attempt < 4) { await sleep(5000 * (attempt + 1)); continue; }
    if (!res.ok || !text.trim().startsWith('{')) throw new Error(`HTTP ${res.status} ${text.slice(0, 60)}`);
    return JSON.parse(text);
  }
}

/** Author and licence of a Commons file, from the API's extmetadata. */
async function commonsMeta(file) {
  const api = `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(`File:${file}`)}&prop=imageinfo&iiprop=extmetadata|url&format=json`;
  const page = Object.values((await getJson(api))?.query?.pages ?? {})[0];
  const info = page?.imageinfo?.[0];
  if (!info) return null;
  const meta = info.extmetadata ?? {};
  const text = (key) => String(meta[key]?.value ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return { author: text('Artist') || 'Không rõ tác giả', license: text('LicenseShortName') || 'Xem trang nguồn', source: info.descriptionurl ?? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file)}` };
}

/** The Wikidata P18 image file of each Q-id, in batches. */
async function p18Files(qids) {
  const out = new Map();
  for (let i = 0; i < qids.length; i += 40) {
    const batch = qids.slice(i, i + 40);
    try {
      const data = await getJson(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${batch.join('|')}&props=claims&format=json`);
      for (const q of batch) {
        const file = data.entities?.[q]?.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
        if (typeof file === 'string') out.set(q, file);
      }
    } catch (error) {
      console.warn(`  Wikidata batch ${i}: ${error.message}`);
    }
    await sleep(1000);
  }
  return out;
}

/** The lead image of the Vietnamese Wikipedia article of that name (pageimages), or null. */
async function wikipediaImage(name) {
  try {
    const data = await getJson(`https://vi.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(name)}&prop=pageimages&piprop=original&format=json&redirects=1`);
    const page = Object.values(data?.query?.pages ?? {})[0];
    const url = page?.original?.source;
    return typeof url === 'string' ? url.split('?')[0] : null; // drop the utm_* tracking parameters
  } catch {
    return null;
  }
}

/**
 * Commons search for the place name, keeping only files whose name contains every word of the name (so
 * "Đồn Ngọc Hồi" never picks "Ngọc Hồi District.png" or a ship). Returns up to `limit` file names.
 */
async function commonsSearch(name, limit = 2) {
  try {
    const data = await getJson(`https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(name)}&gsrnamespace=6&gsrlimit=10&prop=imageinfo&iiprop=url&iiurlwidth=800&format=json`);
    const words = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').split(/\s+/).filter((w) => w.length > 1);
    const pages = Object.values(data?.query?.pages ?? {});
    return pages
      .map((p) => String(p.title ?? '').replace(/^File:/, ''))
      .filter((file) => /\.(jpe?g|png|webp)$/i.test(file))
      .filter((file) => !/(district|map|banner|logo|flag|locator|\.png$)/i.test(file)) // maps and diagrams are not photos
      .filter((file) => {
        const folded = file.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
        return words.every((w) => folded.includes(w));
      })
      .slice(0, limit);
  } catch {
    return [];
  }
}

async function download(url) {
  let res;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetch(url, { headers: { 'User-Agent': UA } });
    } catch (error) {
      // A dropped connection (upload.wikimedia.org does this under load) is retried like a 429.
      if (attempt >= 4) throw error;
      await sleep(3000 * (attempt + 1));
      continue;
    }
    if (res.status !== 429 || attempt >= 4) break;
    await sleep(5000 * (attempt + 1));
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get('content-type') ?? '';
  if (!/^image\//.test(type)) throw new Error(`not an image (${type})`);
  return Buffer.from(await res.arrayBuffer());
}

/** Resize to MAX_SIDE and encode WebP; tries lower quality until the file is under MAX_BYTES. */
function toWebp(input, output) {
  for (const quality of [82, 74, 66, 58, 50, 42, 34]) {
    execFileSync('convert', [input, '-auto-orient', '-resize', `${MAX_SIDE}x${MAX_SIDE}>`, '-strip', '-quality', String(quality), '-define', 'webp:method=6', output]);
    if (readFileSync(output).length <= MAX_BYTES) return quality;
  }
  // Still too big at the lowest quality: shrink the picture instead (the long side is a maximum, not a target).
  execFileSync('convert', [input, '-auto-orient', '-resize', '420x420>', '-strip', '-quality', '50', '-define', 'webp:method=6', output]);
  return 50;
}

async function main() {
  mkdirSync(tmp, { recursive: true });
  const manifest = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, 'utf8')) : {};
  const places = [
    ...landmarks.map((l) => ({ id: l.id, name: l.name, qid: l.qid, urls: [...(l.realPhotos ?? []), ...(l.gallery ?? []).map((g) => g.url)] })),
    ...Object.entries(ARCHIPELAGOS).map(([id, urls]) => ({ id, qid: undefined, urls })),
  ].filter((p) => (p.qid || p.urls.length) && (!only || only.includes(p.id)));
  // A place whose photos are recorded is skipped (unless --force); one that failed before is tried again.
  const todo = places.filter((p) => force || only || !manifest[p.id]?.length);
  const p18 = await p18Files(todo.map((p) => p.qid).filter(Boolean));

  let kept = 0, skipped = places.length - todo.length, failed = 0;
  for (const place of todo) {
    const dir = new URL(`${place.id}/`, outDir);
    // Skip a place only when its photos are already recorded: an empty folder from a failed run is retried.
    if (manifest[place.id]?.length && existsSync(dir) && !force) { skipped++; continue; }
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const candidates = [];
    const p18File = place.qid ? p18.get(place.qid) : undefined;
    if (p18File) candidates.push({ file: p18File, url: `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(p18File)}?width=1280` });
    for (const url of place.urls) candidates.push({ file: commonsFile(url), url });
    // Last resort: the lead image of the Vietnamese Wikipedia article (many battle sites have no Wikidata image).
    // Always tried: the preset URLs of many landmarks are stale, so an empty candidate list is not the only case.
    if (place.name) {
      // The article title, then the name without its type word ("Đồn Hạ Hồi" → "Hạ Hồi").
      const short = place.name.replace(/^(Đồn|Thành|Rạch|An toàn khu \(ATK\)) /, '');
      const url = (await wikipediaImage(place.name)) ?? (short !== place.name ? await wikipediaImage(short) : null);
      if (url) candidates.push({ file: commonsFile(url), url });
      // Then a Commons search, but only files whose name really contains the place's name.
      const found = [...(await commonsSearch(place.name)), ...(short !== place.name ? await commonsSearch(short) : [])];
      for (const file of found) candidates.push({ file, url: `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=1280` });
    }

    const entries = [];
    const seen = new Set();
    for (const { file, url } of candidates) {
      if (entries.length >= MAX_PER_PLACE) break;
      if (file && seen.has(file)) continue;
      if (file) seen.add(file);
      try {
        const meta = file ? await commonsMeta(file) : null;
        const bytes = await download(url);
        const raw = new URL(`${place.id}-${entries.length}.bin`, tmp);
        writeFileSync(raw, bytes);
        const name = `${entries.length}.webp`;
        toWebp(fileURLToPath(raw), fileURLToPath(new URL(name, dir)));
        rmSync(raw, { force: true });
        entries.push({ src: `atlas/photos/${place.id}/${name}`, author: meta?.author ?? 'Không rõ tác giả', license: meta?.license ?? 'Xem trang nguồn', source: meta?.source ?? url });
        kept++;
      } catch (error) {
        failed++;
        console.warn(`  skip ${place.id} ${file ?? url}: ${error.message}`);
      }
      await sleep(2500); // be gentle with the Commons API (it rate-limits bursts)
    }
    if (entries.length) manifest[place.id] = entries;
    else delete manifest[place.id];
    // Write after every place, so a timeout or a crash keeps the photos already fetched (a re-run skips them).
    writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`${place.id}: ${entries.length} ảnh`);
  }
  writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`xong: ${kept} ảnh, ${skipped} địa danh đã có (dùng --force để làm lại), ${failed} lỗi`);
}

main().catch((error) => { console.error(error); process.exit(1); });
