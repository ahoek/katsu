/**
 * Builds the brush lab into lab/brush/dist: one self-contained page to write
 * on, and a command that renders characters to a PNG. Needs nothing but node:
 *   node lab/brush/build.mjs
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';

import { fetchSvg } from '../../src/kanji/tools/kanjivg.mjs';

const here = new URL('./', import.meta.url);
const dist = new URL('dist/', here);

/** Joins a module and what it imports, in order. Two equal top level names fail loudly. */
async function bundle(entry) {
  const seen = new Set();
  const parts = [];
  const visit = async url => {
    if (seen.has(url.href)) {
      return;
    }
    seen.add(url.href);
    const source = await readFile(url, 'utf8');
    for (const [, path] of source.matchAll(/^(?:import|export)\s[^;]*?from\s+'(\.[^']+)';/gm)) {
      await visit(new URL(`${path}.ts`, url));
    }
    const script = stripTypeScriptTypes(source, { mode: 'transform' });
    parts.push(script
      .replace(/^import\s[^;]*?from\s+['"]\.[^'"]+['"];/gm, '')
      .replace(/^export\s+\{[^}]*\};?/gm, '')
      .replace(/^export\s+/gm, ''));
  };
  await visit(new URL(entry, here));
  return parts.join('\n');
}

const data = JSON.parse(await readFile(new URL('../../src/assets/data/kanji/strokes.json', here), 'utf8'));
const characters = [];
for (const { kanji, strokes } of data.characters) {
  const svg = await fetchSvg(kanji);
  const types = [...svg.matchAll(/<path id="kvg:[^"]*?-s(\d+)"([^>]*?)\sd="/g)]
    .sort((a, b) => a[1] - b[1])
    .map(([, , attributes]) => /kvg:type="([^"]*)"/.exec(attributes)?.[1] ?? '');
  characters.push({ kanji, strokes, types });
}

await mkdir(dist, { recursive: true });
await writeFile(new URL('characters.json', dist), JSON.stringify(characters));
await writeFile(new URL('render.mjs', dist), await bundle('render.ts'));

const page = await readFile(new URL('page.html', here), 'utf8').catch(() => '');
if (page) {
  const script = await bundle('page.ts');
  await writeFile(new URL('index.html', dist), page
    .replace('/*characters*/', () => JSON.stringify(characters))
    .replace('/*script*/', () => script));
}
