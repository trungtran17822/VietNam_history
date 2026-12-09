// CS-06B: replaces photos that turned out to be maps or diagrams (not photographs) with real ones. The atlas
// shows "ảnh chụp thực tế", so a map, a location SVG or a historical chart must not stand in for a photo.
// Each entry lists the Commons files to use for a place; the script downloads, encodes and rewrites that
// place's entry in photos.json. Run: node scripts/atlas/fix-photos.mjs   (needs network; `convert`)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
const outDir = new URL('frontend/public/atlas/photos/', root);
const manifestFile = new URL('frontend/src/content/atlas/photos.json', root);
const tmp = new URL('scripts/atlas/.raw/photos/', root);
const MAX_PER_PLACE = 4;
const MAX_SIDE = 600;
const MAX_BYTES = 80 * 1024;
const UA = process.env.ATLAS_PHOTO_UA || 'ChamSu-atlas-photo-fetch/1.0 (classroom history demo; contact: repo owner)';

// place id -> Commons file names (real photographs only).
const REPLACE = {
  'dien-bien-phu': ['Mường_Thanh_Valley.jpg', 'Dien_Bien_Phu_-_panoramio.jpg', 'The_Museum_of_Dien_Bien_Phu_Victory_(front,_2022).jpg', 'Thành_phố_Điện_Biên_Phủ.jpg'],
  'nhu-nguyet': ['Sông_Cầu,_đoạn_qua_Bắc_Giang.JPG', 'Thái_Nguyên_-_Cầu_River_from_Bến_Tượng_bridge_Feb_2024.jpg', 'Song_Cau.JPG'],
  'hang-con-moong': ['Forest_in_Cuc_Phuong_National_Park_(15706323528).jpg', 'Cuc.Phuong.National.Park.jpg', 'Cúc_phương1.jpg'],
  'thanh-dia-cat-tien': ['Hop_gom_dung_Linga.jpg', 'Terracotta_brucks.JPG', 'Mini_linga&linga-yoni.jpg', 'Golden_piece_with_lotus_motif.JPG'],
  'indrapura': ['Tháp_Đồng_Dương.jpg', 'Đồng_Dương_ruins.jpg', 'Đồng_Dương_2011.jpg', 'Tháp_Đồng_Dương_2.jpg'],
  'kinh-thanh-hue': ['Vietnam,_Hue,_Imperial_City_of_Hue,_The_Meridian_Gate.jpg', 'Vietnam,_Hue,_Imperial_City_of_Hue,_Thế_Miếu.jpg', 'Aerial_view_hoang_thanh_hue.jpg', 'Vietnam,_Hue,_Imperial_City_of_Hue,_Moat.jpg'],
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJson(url) {
  for (let a = 0; ; a++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    const text = await res.text();
    if (res.status === 429 && a < 4) { await sleep(5000 * (a + 1)); continue; }
    if (!res.ok || !text.trim().startsWith('{')) throw new Error(`HTTP ${res.status} ${text.slice(0, 60)}`);
    return JSON.parse(text);
  }
}
async function commonsMeta(file) {
  const api = `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(`File:${file}`)}&prop=imageinfo&iiprop=extmetadata|url&format=json`;
  const page = Object.values((await getJson(api))?.query?.pages ?? {})[0];
  const info = page?.imageinfo?.[0];
  if (!info) return null;
  const meta = info.extmetadata ?? {};
  const text = (key) => String(meta[key]?.value ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return { author: text('Artist') || 'Không rõ tác giả', license: text('LicenseShortName') || 'Xem trang nguồn', source: info.descriptionurl ?? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file)}` };
}
async function download(url) {
  let res;
  for (let a = 0; ; a++) {
    try { res = await fetch(url, { headers: { 'User-Agent': UA } }); } catch (e) { if (a >= 4) throw e; await sleep(3000 * (a + 1)); continue; }
    if (res.status !== 429 || a >= 4) break;
    await sleep(5000 * (a + 1));
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get('content-type') ?? '';
  if (!/^image\//.test(type)) throw new Error(`not an image (${type})`);
  return Buffer.from(await res.arrayBuffer());
}
function toWebp(input, output) {
  for (const quality of [82, 74, 66, 58, 50, 42, 34]) {
    execFileSync('convert', [input, '-auto-orient', '-resize', `${MAX_SIDE}x${MAX_SIDE}>`, '-strip', '-quality', String(quality), '-define', 'webp:method=6', output]);
    if (readFileSync(output).length <= MAX_BYTES) return;
  }
  execFileSync('convert', [input, '-auto-orient', '-resize', '420x420>', '-strip', '-quality', '50', '-define', 'webp:method=6', output]);
}

mkdirSync(tmp, { recursive: true });
const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
for (const [id, files] of Object.entries(REPLACE)) {
  const dir = new URL(`${id}/`, outDir);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const entries = [];
  for (const file of files) {
    if (entries.length >= MAX_PER_PLACE) break;
    try {
      const meta = await commonsMeta(file);
      const bytes = await download(`https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=1280`);
      const raw = new URL(`${id}-${entries.length}.bin`, tmp);
      writeFileSync(raw, bytes);
      const name = `${entries.length}.webp`;
      toWebp(fileURLToPath(raw), fileURLToPath(new URL(name, dir)));
      rmSync(raw, { force: true });
      entries.push({ src: `atlas/photos/${id}/${name}`, author: meta?.author ?? 'Không rõ tác giả', license: meta?.license ?? 'Xem trang nguồn', source: meta?.source ?? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file)}` });
    } catch (error) {
      console.warn(`  skip ${id} ${file}: ${error.message}`);
    }
    await sleep(2500);
  }
  if (entries.length) manifest[id] = entries;
  else delete manifest[id];
  writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`${id}: ${entries.length} ảnh`);
}
console.log('fix-photos: xong');
