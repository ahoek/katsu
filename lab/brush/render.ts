import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

import { writeCharacter } from '../../src/kanji/brush/character';
import { InkLayer, Paper, Sheet } from '../../src/kanji/brush/ink';
import { LARGE, LETTER } from '../../src/kanji/brush/style';

/** node dist/render.mjs out.png 永火木 [cell px] [columns] [ink] [large|letter] [weight] */
const [out, text, cellArg = '460', columnsArg = '4', inkArg = '0.85', styleArg = 'large', weightArg = '1'] = process.argv.slice(2);
const cell = Number(cellArg);
const characters: Character[] = JSON.parse(readFileSync(new URL('./characters.json', import.meta.url), 'utf8'));
const wanted = [...text].map(k => characters.find(c => c.kanji === k)!).filter(Boolean);
const columns = Math.min(wanted.length, Number(columnsArg));
const rows = Math.ceil(wanted.length / columns);
const scale = cell / 109;
const paper = new Paper(cell, scale);
const layer = new InkLayer(cell, scale);
const image = new Uint8Array(columns * cell * rows * cell * 3);
const rgba = new Uint8ClampedArray(cell * cell * 4);

let spent = 0;
wanted.forEach((character, n) => {
  const sheet = new Sheet(paper);
  const started = performance.now();
  const hand = { style: styleArg === 'letter' ? LETTER : LARGE, ink: Number(inkArg), weight: Number(weightArg) };
  writeCharacter(sheet, layer, character, hand, character.kanji.codePointAt(0)!);
  spent += performance.now() - started;
  sheet.paint(rgba);
  const ox = (n % columns) * cell;
  const oy = Math.floor(n / columns) * cell;
  for (let y = 0; y < cell; y++) {
    for (let x = 0; x < cell; x++) {
      const from = (y * cell + x) * 4;
      const to = ((oy + y) * columns * cell + ox + x) * 3;
      image[to] = rgba[from];
      image[to + 1] = rgba[from + 1];
      image[to + 2] = rgba[from + 2];
    }
  }
});

function chunk(name: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(name), data]);
  let crc = ~0;
  for (const byte of body) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  const frame = Buffer.alloc(8 + body.length);
  frame.writeUInt32BE(data.length, 0);
  body.copy(frame, 4);
  frame.writeUInt32BE(~crc >>> 0, 4 + body.length);
  return frame;
}

const width = columns * cell;
const height = rows * cell;
const raw = Buffer.alloc(height * (width * 3 + 1));
for (let y = 0; y < height; y++) {
  Buffer.from(image.buffer, y * width * 3, width * 3).copy(raw, y * (width * 3 + 1) + 1);
}
const header = Buffer.alloc(13);
header.writeUInt32BE(width, 0);
header.writeUInt32BE(height, 4);
header.set([8, 2, 0, 0, 0], 8);
writeFileSync(out, Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
]));
const strokes = wanted.reduce((n, c) => n + c.strokes.length, 0);
console.log(`${wanted.length} kanji, ${strokes} strokes, ${(spent / strokes).toFixed(1)} ms per stroke`);
