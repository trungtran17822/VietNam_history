// Builds a self-contained HTML contact sheet of every atlas photo, for a person to review before publishing
// (CS-06B: the photos are fetched from Wikidata/Commons and are not yet human-checked). Each tile shows the
// photo, its place, author and licence. Open the file in a browser; nothing is fetched at view time.
// Usage: node scripts/atlas/photo-review.mjs [out.html]
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT, PUBLIC, ROOT } from './lib.mjs';

const out = process.argv[2] ?? join(ROOT, 'photo-review.html');
const photos = JSON.parse(readFileSync(join(CONTENT, 'photos.json'), 'utf8'));
const landmarks = JSON.parse(readFileSync(join(CONTENT, 'landmarks.json'), 'utf8'));
const names = new Map(landmarks.map((l) => [l.id, l.name]));
names.set('hoang-sa', 'Quần đảo Hoàng Sa');
names.set('truong-sa', 'Quần đảo Trường Sa');

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const dataUri = (src) => {
  const bytes = readFileSync(join(PUBLIC, src.replace(/^atlas\//, '')));
  return `data:image/webp;base64,${bytes.toString('base64')}`;
};

const ids = Object.keys(photos).sort((a, b) => (names.get(a) ?? a).localeCompare(names.get(b) ?? b, 'vi'));
let tiles = '';
let count = 0;
for (const id of ids) {
  for (const [i, p] of photos[id].entries()) {
    count++;
    tiles += `<figure class="tile">
  <img src="${dataUri(p.src)}" alt="${esc(names.get(id) ?? id)} — ảnh ${i + 1}" loading="lazy">
  <figcaption>
    <strong>${esc(names.get(id) ?? id)}</strong>
    <span class="credit">Ảnh: ${esc(p.author)} · ${esc(p.license)}</span>
    <a href="${esc(p.source)}" target="_blank" rel="noreferrer">nguồn ↗</a>
  </figcaption>
</figure>`;
  }
}

const html = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Duyệt ảnh Atlas — ${count} ảnh</title>
<style>
  :root { --silk: #f7f2e7; --ink: #2b2926; --rule: #c59b47; --muted: #6e5a44; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--silk); color: var(--ink); font: 15px/1.5 system-ui, -apple-system, 'Segoe UI', sans-serif; }
  header { position: sticky; top: 0; z-index: 2; background: #efe6d5; border-bottom: 2px solid var(--rule); padding: 14px 20px; }
  h1 { margin: 0 0 4px; font-size: 20px; }
  header p { margin: 0; color: var(--muted); font-size: 13px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 14px; padding: 20px; }
  .tile { margin: 0; background: #fff; border: 1px solid var(--rule); border-radius: 10px; overflow: hidden; display: flex; flex-direction: column; }
  .tile img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; background: #eee; display: block; }
  figcaption { padding: 8px 10px; display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
  figcaption strong { font-size: 14px; }
  .credit { color: var(--muted); }
  figcaption a { color: #8c2d23; font-size: 12px; }
  .arch { border-color: #9e2a22; box-shadow: 0 0 0 2px #9e2a22 inset; }
</style>
</head>
<body>
<header>
  <h1>Duyệt ảnh Atlas — ${count} ảnh, ${ids.length} địa danh</h1>
  <p>Ảnh lấy từ Wikidata/Commons, <strong>chưa có người kiểm duyệt</strong>. Xem từng ảnh: đúng địa danh, đúng thời kỳ, rõ nét, không nhạy cảm. Hoàng Sa và Trường Sa (viền đỏ) cần xem kỹ nhất.</p>
</header>
<div class="grid">
${tiles}
</div>
</body>
</html>
`;

writeFileSync(out, html);
console.log(`photo-review: ${count} photos, ${ids.length} places → ${out}`);
