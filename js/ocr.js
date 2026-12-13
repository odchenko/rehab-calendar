// On-device OCR: image file -> preprocess (js/preprocess.js) -> Tesseract.js (vendored, no CDN) -> parse.
import { fromRGBA, toRGBA, prepare } from './preprocess.js';
import { parseReceipt, mergeParses } from './parser.js';
import { parseGeneral } from './general.js';
import { rereadDate } from './reread.js';

let workerPromise = null;
const abs = (p) => new URL(p, document.baseURI).href;

function getWorker(onStatus) {
  if (!workerPromise) {
    onStatus?.('loadingOcr');
    workerPromise = (async () => {
      const w = await window.Tesseract.createWorker(['lit', 'eng'], 1, {
        workerPath: abs('vendor/worker.min.js'),
        corePath: abs('vendor/core'),
        langPath: abs('vendor/lang'),
        workerBlobURL: false,
      });
      await w.setParameters({ preserve_interword_spaces: '1', tessedit_pageseg_mode: '6' });
      return w;
    })();
    workerPromise.catch(() => { workerPromise = null; });
  }
  return workerPromise;
}

// Decode with EXIF orientation applied; cap the size so 50 MP photos don't exhaust phone memory.
export async function loadBitmap(file, maxSide = 4000) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  if (s === 1) return bmp;
  const r = await createImageBitmap(bmp, { resizeWidth: Math.round(bmp.width * s), resizeHeight: Math.round(bmp.height * s), resizeQuality: 'high' });
  bmp.close?.();
  return r;
}

function bitmapToGray(bmp) {
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  return fromRGBA(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
}

function grayToCanvas(img) {
  const c = document.createElement('canvas');
  c.width = img.w; c.height = img.h;
  c.getContext('2d').putImageData(new ImageData(toRGBA(img), img.w, img.h), 0, 0);
  return c;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

// onStatus(key, progress0to1)
export async function readReceipt(file, { knownProcedures, knownAddresses, keywords, onStatus } = {}) {
  onStatus?.('preparing', 0.05);
  const workerP = getWorker(onStatus); // start loading in parallel with preprocessing
  const bmp = await loadBitmap(file);
  await tick();
  const { variants } = prepare(bitmapToGray(bmp));
  bmp.close?.();
  const worker = await workerP;
  const parses = [], passes = [];
  const names = Object.keys(variants);
  for (let i = 0; i < names.length; i++) {
    onStatus?.('reading', 0.15 + (0.8 * i) / names.length);
    await tick();
    const canvas = grayToCanvas(variants[names[i]]);
    const { data } = await worker.recognize(canvas, {}, { blocks: true });
    // The built-in receipt format first; any other document: the general reader with the user's keywords.
    const r = parseReceipt(data.text, { knownProcedures, knownAddresses });
    parses.push(r.items.length ? r : parseGeneral(data.text, { keywords, knownProcedures, knownAddresses }));
    passes.push({ canvas, data });
  }
  const p = mergeParses(parses);
  // The date's last digits are sometimes dropped: re-read only that line.
  for (const ps of passes) {
    if (p.date || p.source === 'general') break;
    const d = await rereadDate(worker, ps.canvas, ps.data, ps.canvas.width);
    if (d) { p.date = d; p.flags.date = false; p.warnings = p.warnings.filter((w) => w !== 'date'); }
  }
  onStatus?.('reading', 1);
  return p;
}
