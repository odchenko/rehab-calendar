// Generates the app icons (calendar page with a check mark) as PNGs. Run once: node tools/icons.mjs
import fs from 'node:fs';
import { PNG } from 'pngjs';
function draw(size, pad) {
  const png = new PNG({ width: size, height: size });
  const S = (v) => v * size;
  const put = (x, y, [r, g, b]) => { const i = (y * size + x) * 4; png.data[i] = r; png.data[i + 1] = g; png.data[i + 2] = b; png.data[i + 3] = 255; };
  const inRound = (x, y, x0, y0, x1, y1, rad) => {
    const cx = Math.min(Math.max(x, x0 + rad), x1 - rad), cy = Math.min(Math.max(y, y0 + rad), y1 - rad);
    return (x - cx) ** 2 + (y - cy) ** 2 <= rad * rad;
  };
  const teal = [15, 118, 110], white = [255, 255, 255], band = [204, 236, 232], ink = [15, 118, 110];
  const p = S(pad), x0 = p + S(0.16), x1 = size - p - S(0.16), y0 = p + S(0.2), y1 = size - p - S(0.14);
  // check mark polyline
  const seg = [[S(0.36), S(0.6)], [S(0.46), S(0.7)], [S(0.66), S(0.48)]];
  const distSeg = (x, y, [ax, ay], [bx, by]) => { const dx = bx - ax, dy = by - ay; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - ax - t * dx, y - ay - t * dy); };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let c = teal;
    if (inRound(x, y, x0, y0, x1, y1, S(0.06))) c = y < y0 + S(0.14) ? band : white;
    if (y > y0 + S(0.14) && Math.min(distSeg(x, y, seg[0], seg[1]), distSeg(x, y, seg[1], seg[2])) < S(0.035)) c = ink;
    for (const rx of [0.36, 0.64]) if (Math.abs(x - S(rx)) < S(0.025) && y > y0 - S(0.06) && y < y0 + S(0.06)) c = [12, 80, 75];
    put(x, y, c);
  }
  return PNG.sync.write(png);
}
fs.mkdirSync('icons', { recursive: true });
fs.writeFileSync('icons/icon-192.png', draw(192, 0));
fs.writeFileSync('icons/icon-180.png', draw(180, 0));
fs.writeFileSync('icons/icon-512.png', draw(512, 0));
fs.writeFileSync('icons/maskable-512.png', draw(512, 0.06));
console.log('icons written');
