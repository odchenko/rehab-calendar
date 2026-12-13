// Second look at a line Tesseract cut short. On some photos the full-page pass drops the last word of
// the date line ("U.sakymo data: 2026-12-" without the day). Re-reading just that strip as a single
// text line usually recovers it. No DOM here: `image` is whatever worker.recognize accepts
// (canvas in the browser, PNG buffer in Node).
import { parseDateLine } from './parser.js';

// Tesseract.js default is 6 (single uniform block); the app sets it explicitly and restores it here.
export const PSM_BLOCK = '6';
const PSM_SINGLE_LINE = '7';

// The first pass gave "2026-12-"; the re-read may lose the dashes ("20261222", "202612017").
// Keep year+month from the first pass and take the day from the last two digits after them.
export function dayFromDigits(firstText, rereadText) {
  const ym = /(20\d\d)\s*[-.]\s*([01]\d)/.exec(firstText);
  if (!ym) return '';
  const digits = rereadText.replace(/\D/g, '');
  const at = digits.indexOf(ym[1] + ym[2]);
  if (at < 0) return '';
  const rest = digits.slice(at + 6);
  if (rest.length < 2 || rest.length > 3) return '';
  const day = +rest.slice(-2);
  return day >= 1 && day <= 31 ? `${ym[1]}-${ym[2]}-${String(day).padStart(2, '0')}` : '';
}

// data: Tesseract result with blocks. Returns 'YYYY-MM-DD' or ''.
export async function rereadDate(worker, image, data, imageWidth) {
  const lines = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) lines.push(l);
  const line = lines.find((l) => /dat[ao]/i.test(l.text) && /20\d\d\s*[-.]/.test(l.text));
  if (!line) return '';
  const { x0, y0, y1 } = line.bbox;
  const pad = Math.round((y1 - y0) * 0.35);
  const rectangle = { left: Math.max(0, x0 - pad), top: Math.max(0, y0 - pad), width: imageWidth - Math.max(0, x0 - pad), height: y1 - y0 + 2 * pad };
  await worker.setParameters({ tessedit_pageseg_mode: PSM_SINGLE_LINE });
  try {
    const { data: d2 } = await worker.recognize(image, { rectangle });
    return parseDateLine(d2.text) || dayFromDigits(line.text, d2.text);
  } finally {
    await worker.setParameters({ tessedit_pageseg_mode: PSM_BLOCK });
  }
}
