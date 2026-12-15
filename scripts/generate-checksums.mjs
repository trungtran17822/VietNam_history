#!/usr/bin/env node
/**
 * Pure Node.js SHA-256 checksum manifest generator for `content/compiled/`.
 * Writes `content/compiled/manifest-checksums.json` with deterministic sorted keys
 * so Offline PWA downloads can verify every file using `crypto.subtle.digest('SHA-256', ...)`.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const compiledDir = path.join(rootDir, 'content', 'compiled');
const outPath = path.join(compiledDir, 'manifest-checksums.json');

if (!fs.existsSync(compiledDir)) {
  console.error('ERROR: content/compiled/ directory does not exist.');
  process.exit(1);
}

function collectFiles(dir, baseDir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, baseDir));
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).replace(/\\/g, '/');
      if (rel === 'manifest-checksums.json') continue;
      results.push({ rel, full });
    }
  }
  return results.sort((a, b) => a.rel.localeCompare(b.rel));
}

const files = collectFiles(compiledDir, compiledDir);
const entries = {};
let totalBytes = 0;

for (const { rel, full } of files) {
  const buf = fs.readFileSync(full);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  entries[rel] = {
    sha256,
    bytes: buf.byteLength
  };
  totalBytes += buf.byteLength;
}

const manifest = {
  schemaVersion: '1.0.0',
  algorithm: 'SHA-256',
  fileCount: files.length,
  totalBytes,
  files: entries
};

fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(`Generated ${path.relative(rootDir, outPath)} (${files.length} files, ${(totalBytes / 1024).toFixed(2)} KB).`);
