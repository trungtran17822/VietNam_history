/** Polite cached download: one request at a time, ≥ 1.2 s apart, generic User-Agent. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UA } from './sources.mjs';

export const RAW_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '.raw');
let last = 0;

export async function cached(name, url) {
  const file = path.join(RAW_DIR, name);
  if (fs.existsSync(file)) return file;
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, last + 1200 - Date.now())));
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(90_000) });
  last = Date.now();
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  fs.mkdirSync(RAW_DIR, { recursive: true });
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  console.log(`  downloaded ${name}`);
  return file;
}
