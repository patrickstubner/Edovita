import { readdirSync, readFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@rstest/core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const TEXT_EXT = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.json',
  '.css',
  '.html',
  '.md',
  '.svg',
  '.txt',
]);

/** Import specifiers that would load the prototype demo quantity module. */
const IMPORT_RE =
  /(?:import\s+|from\s+|require\s*\(\s*|import\s*\(\s*)['"][^'"]*share-data(?:\.js)?['"]/;

/** Identifiers and the header sentence of the click-prototype demo table. */
const DEMO_TABLE_RE =
  /\bRECIPE_ING\b|\bEdoShareData\b|\bING_GROUP\b|Invented amounts per serving/;

function textFilesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) {
      continue;
    }
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...textFilesUnder(full));
      continue;
    }
    if (TEXT_EXT.has(extname(entry.name))) {
      out.push(full);
    }
  }
  return out;
}

describe('prototype demo quantities stay out of the app (E15b)', () => {
  it('does not import prototype/data/share-data.js from src/ or content/', () => {
    const roots = [join(ROOT, 'src'), join(ROOT, 'content')];
    const offenders: string[] = [];
    for (const root of roots) {
      for (const file of textFilesUnder(root)) {
        const text = readFileSync(file, 'utf8');
        if (IMPORT_RE.test(text) || DEMO_TABLE_RE.test(text)) {
          offenders.push(relative(ROOT, file));
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
