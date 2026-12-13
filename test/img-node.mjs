// Node-only helpers: decode JPEG to gray, encode gray to PNG.
import fs from 'node:fs';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { fromRGBA } from '../js/preprocess.js';
export function loadGray(file) {
  const j = jpeg.decode(fs.readFileSync(file), { useTArray: true, maxMemoryUsageInMB: 1024 });
  return fromRGBA(j.data, j.width, j.height);
}
export function toPNG(img) {
  const png = new PNG({ width: img.w, height: img.h });
  for (let i = 0, j = 0; i < img.d.length; i++, j += 4) { png.data[j] = png.data[j + 1] = png.data[j + 2] = img.d[i]; png.data[j + 3] = 255; }
  return PNG.sync.write(png);
}
