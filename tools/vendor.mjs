// Copies Tesseract.js runtime + language data from node_modules into vendor/,
// so the app works fully offline and never calls a CDN.
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const nm = (...p) => path.join(root, 'node_modules', ...p);
const out = (...p) => path.join(root, 'vendor', ...p);
fs.rmSync(out(), { recursive: true, force: true });
for (const d of ['', 'core', 'lang']) fs.mkdirSync(out(d), { recursive: true });
const copy = (from, to) => { fs.copyFileSync(from, to); console.log('vendor/' + path.relative(out(), to).replace(/\\/g, '/'), (fs.statSync(to).size / 1e6).toFixed(2) + ' MB'); };
copy(nm('tesseract.js/dist/tesseract.min.js'), out('tesseract.min.js'));
copy(nm('tesseract.js/dist/worker.min.js'), out('worker.min.js'));
// Only the LSTM builds are needed (oem 1); tesseract.js picks simd / relaxedsimd / plain at runtime.
for (const f of fs.readdirSync(nm('tesseract.js-core')))
  if (/-lstm\.wasm\.js$/.test(f)) copy(nm('tesseract.js-core', f), out('core', f));
// HEIC/HEIF decoder (Samsung/iPhone "high efficiency" photos; Chrome cannot decode them natively). Loaded only when needed.
copy(nm('heic-to/dist/heic-to.js'), out('heic-to.js'));
copy(nm('@tesseract.js-data/lit/4.0.0_best_int/lit.traineddata.gz'), out('lang/lit.traineddata.gz'));
copy(nm('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'), out('lang/eng.traineddata.gz'));
