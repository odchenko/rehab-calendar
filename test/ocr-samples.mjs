// LOCAL ONLY: runs the full pipeline (preprocess -> Tesseract -> parse) on samples/*.jpg.
// samples/ is gitignored (health data). Usage: npm run ocr [-- --verbose]
import fs from 'node:fs';
import path from 'node:path';
import { createWorker } from 'tesseract.js';
import { loadGray, toPNG } from './img-node.mjs';
import { prepare, rotate, resize } from '../js/preprocess.js';
import { parseReceipt, mergeParses } from '../js/parser.js';
import { rereadDate } from '../js/reread.js';

const root = path.resolve(import.meta.dirname, '..');
const verbose = process.argv.includes('--verbose');
// --stress: also run distorted copies (tilt, darker/low contrast, phone-sized) to estimate robustness.
const stress = process.argv.includes('--stress');
const distort = {
  original: (g) => g,
  ...(stress ? {
    'tilt +7': (g) => rotate(g, 7),
    'tilt -6': (g) => rotate(g, -6),
    'dark, low contrast': (g) => ({ ...g, d: g.d.map((v) => 40 + v * 0.45) }),
    'phone 12MP': (g) => resize(g, g.w * 5, g.h * 5),
    'blurry (half res)': (g) => resize(g, g.w >> 1, g.h >> 1),
  } : {}),
};
// Optional folder argument (relative to samples/), e.g. npm run ocr -- real
const sub = process.argv.slice(2).find((a) => !a.startsWith('--')) || '';
const dir = path.join(root, 'samples', sub);
const files = fs.readdirSync(dir).filter((f) => /\.jpe?g$/i.test(f));
const expected = fs.existsSync(path.join(root, 'samples/expected.json')) ? JSON.parse(fs.readFileSync(path.join(root, 'samples/expected.json'), 'utf8')) : {};
const worker = await createWorker((process.env.LANGS || 'lit+eng').split('+'), 1, { langPath: path.join(root, 'vendor/lang'), cachePath: path.join(root, 'test/out/cache') });
await worker.setParameters({ preserve_interword_spaces: '1', ...(process.env.PSM ? { tessedit_pageseg_mode: process.env.PSM } : {}) });
let fails = 0;
for (const f of files) for (const [dname, dfn] of Object.entries(distort)) {
  const t0 = Date.now();
  const { skew, variants } = prepare(dfn(loadGray(path.join(dir, f))));
  const parses = [], passes = [];
  for (const [name, img] of Object.entries(variants)) {
    const png = toPNG(img);
    const { data } = await worker.recognize(png, {}, { blocks: true });
    if (verbose) console.log(`--- ${f} [${name}]\n${data.text}`);
    parses.push(parseReceipt(data.text));
    passes.push({ png, data, w: img.w });
  }
  const p = mergeParses(parses);
  for (const ps of passes) { if (p.date) break; const d = await rereadDate(worker, ps.png, ps.data, ps.w); if (d) { p.date = d; p.flags.date = false; } }
  console.log(`\n${f} [${dname}]  (skew ${skew}°, ${Date.now() - t0} ms)`);
  console.log(`  date ${p.date}${p.flags.date ? ' ?' : ''}   block ${p.blockStart}${p.flags.blockStart ? '?' : ''}-${p.blockEnd}${p.flags.blockEnd ? '?' : ''}   address: ${p.address}`);
  for (const it of p.items) console.log(`  ${it.start}${it.flags.start ? '?' : ' '} - ${it.end}${it.flags.end ? '?' : ' '}  ${it.procedure}${it.flags.procedure ? ' ?' : ''}`);
  const e = expected[f];
  if (e) {
    const got = { date: p.date, blockStart: p.blockStart, blockEnd: p.blockEnd, items: p.items.map((i) => [i.start, i.end, i.procedure]) };
    const ok = JSON.stringify(got) === JSON.stringify({ date: e.date, blockStart: e.blockStart, blockEnd: e.blockEnd, items: e.items });
    console.log(ok ? '  OK: matches expected' : '  MISMATCH vs expected:\n  ' + JSON.stringify(e.items));
    if (!ok) fails++;
  }
}
await worker.terminate();
process.exit(fails ? 1 : 0);
