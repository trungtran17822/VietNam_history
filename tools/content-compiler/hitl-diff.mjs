#!/usr/bin/env node
/**
 * HITL Structural JSON Diff Tool for Chạm Sử Content Compiler.
 * Compares an old JSON file and a new draft JSON file and outputs a clean,
 * reviewer-friendly terminal diff (`+ ADDED`, `- REMOVED`, `~ CHANGED`).
 *
 * Usage:
 *   node tools/content-compiler/hitl-diff.mjs <old.json> <new.json>
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (args.length < 2 || process.argv.includes('--help')) {
  console.log('Usage: node tools/content-compiler/hitl-diff.mjs <old.json> <new.json>');
  process.exit(args.length < 2 && !process.argv.includes('--help') ? 1 : 0);
}

const [oldPath, newPath] = args.map((p) => path.resolve(process.cwd(), p));
if (!fs.existsSync(oldPath)) {
  console.error(`ERROR: Old file not found: ${oldPath}`);
  process.exit(1);
}
if (!fs.existsSync(newPath)) {
  console.error(`ERROR: New file not found: ${newPath}`);
  process.exit(1);
}

const oldObj = JSON.parse(fs.readFileSync(oldPath, 'utf8'));
const newObj = JSON.parse(fs.readFileSync(newPath, 'utf8'));

const changes = [];

function preview(val) {
  const s = typeof val === 'string' ? val : JSON.stringify(val);
  return s.length > 100 ? `${s.slice(0, 97)}...` : s;
}

function diffValues(a, b, keyPath) {
  if (a === b) return;
  if (a === undefined) {
    changes.push({ kind: '+', path: keyPath, detail: preview(b) });
    return;
  }
  if (b === undefined) {
    changes.push({ kind: '-', path: keyPath, detail: preview(a) });
    return;
  }
  if (typeof a !== typeof b || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) {
    changes.push({ kind: '~', path: keyPath, detail: `${preview(a)}  ==>  ${preview(b)}` });
    return;
  }
  if (Array.isArray(a)) {
    const maxLen = Math.max(a.length, b.length);
    for (let i = 0; i < maxLen; i++) {
      diffValues(a[i], b[i], `${keyPath}[${i}]`);
    }
    return;
  }
  if (typeof a === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of [...keys].sort()) {
      diffValues(a[k], b[k], keyPath ? `${keyPath}.${k}` : k);
    }
    return;
  }
  changes.push({ kind: '~', path: keyPath, detail: `${preview(a)}  ==>  ${preview(b)}` });
}

diffValues(oldObj, newObj, '');

console.log(`=== HITL Diff ===`);
console.log(`Old : ${oldPath}`);
console.log(`New : ${newPath}`);
console.log(`Diff: ${changes.length} change(s)\n`);

if (changes.length === 0) {
  console.log('No structural differences detected (files are identical).');
  process.exit(0);
}

for (const c of changes) {
  const tag = c.kind === '+' ? '[+ ADDED  ]' : c.kind === '-' ? '[- REMOVED]' : '[~ CHANGED]';
  console.log(`${tag} ${c.path}: ${c.detail}`);
}
process.exit(0);
