// Pure image operations on grayscale buffers: { w, h, d: Uint8ClampedArray }.
// No DOM here, so the same code runs in the browser (via canvas ImageData) and in Node tests.

export function fromRGBA(rgba, w, h) {
  const d = new Uint8ClampedArray(w * h);
  for (let i = 0, j = 0; i < d.length; i++, j += 4) d[i] = (rgba[j] * 299 + rgba[j + 1] * 587 + rgba[j + 2] * 114) / 1000;
  return { w, h, d };
}

export function toRGBA(img) {
  const out = new Uint8ClampedArray(img.w * img.h * 4);
  for (let i = 0, j = 0; i < img.d.length; i++, j += 4) { out[j] = out[j + 1] = out[j + 2] = img.d[i]; out[j + 3] = 255; }
  return out;
}

export function resize(img, nw, nh) {
  const { w, h, d } = img;
  const o = new Uint8ClampedArray(nw * nh);
  const sx = w / nw, sy = h / nh;
  if (sx >= 2 || sy >= 2) {
    // Downscale with box averaging (avoids aliasing on 12 MP photos).
    for (let y = 0; y < nh; y++) {
      const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
      for (let x = 0; x < nw; x++) {
        const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
        let s = 0;
        for (let yy = y0; yy < y1; yy++) for (let xx = x0, r = yy * w; xx < x1; xx++) s += d[r + xx];
        o[y * nw + x] = s / ((y1 - y0) * (x1 - x0));
      }
    }
    return { w: nw, h: nh, d: o };
  }
  for (let y = 0; y < nh; y++) {
    const fy = Math.min(h - 1, Math.max(0, (y + 0.5) * sy - 0.5)), y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < nw; x++) {
      const fx = Math.min(w - 1, Math.max(0, (x + 0.5) * sx - 0.5)), x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), tx = fx - x0;
      const a = d[y0 * w + x0], b = d[y0 * w + x1], c = d[y1 * w + x0], e = d[y1 * w + x1];
      o[y * nw + x] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + e * tx) * ty;
    }
  }
  return { w: nw, h: nh, d: o };
}

export function scaleToWidth(img, target) {
  const s = target / img.w;
  return resize(img, Math.round(img.w * s), Math.round(img.h * s));
}

// Divide by a smooth background estimate: removes shadows (fingers, curl) and uneven light.
export function normalizeBackground(img, block = 24) {
  const { w, h, d } = img;
  const bw = Math.ceil(w / block), bh = Math.ceil(h / block);
  const small = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    let mx = 0;
    for (let y = by * block; y < Math.min(h, (by + 1) * block); y++)
      for (let x = bx * block; x < Math.min(w, (bx + 1) * block); x++) { const v = d[y * w + x]; if (v > mx) mx = v; }
    small[by * bw + bx] = mx;
  }
  // Max-dilate then blur the small map so text never darkens the background.
  const dil = new Float32Array(bw * bh);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    let m = 0;
    for (let yy = Math.max(0, y - 1); yy <= Math.min(bh - 1, y + 1); yy++)
      for (let xx = Math.max(0, x - 1); xx <= Math.min(bw - 1, x + 1); xx++) m = Math.max(m, small[yy * bw + xx]);
    dil[y * bw + x] = m;
  }
  const blur = new Float32Array(bw * bh);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    let s = 0, n = 0;
    for (let yy = Math.max(0, y - 2); yy <= Math.min(bh - 1, y + 2); yy++)
      for (let xx = Math.max(0, x - 2); xx <= Math.min(bw - 1, x + 2); xx++) { s += dil[yy * bw + xx]; n++; }
    blur[y * bw + x] = s / n;
  }
  const o = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(bh - 1, Math.max(0, (y + 0.5) / block - 0.5)), y0 = Math.floor(fy), y1 = Math.min(bh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(bw - 1, Math.max(0, (x + 0.5) / block - 0.5)), x0 = Math.floor(fx), x1 = Math.min(bw - 1, x0 + 1), tx = fx - x0;
      const bg = (blur[y0 * bw + x0] * (1 - tx) + blur[y0 * bw + x1] * tx) * (1 - ty) + (blur[y1 * bw + x0] * (1 - tx) + blur[y1 * bw + x1] * tx) * ty;
      o[y * w + x] = bg > 8 ? (255 * d[y * w + x]) / bg : 255;
    }
  }
  return { w, h, d: o };
}

// Linear stretch between the lo/hi percentiles.
export function stretch(img, lo = 0.01, hi = 0.6) {
  const hist = new Uint32Array(256);
  for (const v of img.d) hist[v]++;
  const n = img.d.length;
  let a = 0, b = 255, c = 0;
  for (let i = 0; i < 256; i++) { c += hist[i]; if (c >= n * lo) { a = i; break; } }
  c = 0;
  for (let i = 0; i < 256; i++) { c += hist[i]; if (c >= n * hi) { b = i; break; } }
  if (b - a < 10) return img;
  const o = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) o[i] = ((img.d[i] - a) * 255) / (b - a);
  return { w: img.w, h: img.h, d: o };
}

// Sauvola adaptive threshold with integral images.
export function sauvola(img, win = 31, k = 0.25) {
  const { w, h, d } = img;
  const W = w + 1;
  const S = new Float64Array(W * (h + 1)), Q = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let rs = 0, rq = 0;
    for (let x = 0; x < w; x++) {
      const v = d[y * w + x]; rs += v; rq += v * v;
      S[(y + 1) * W + x + 1] = S[y * W + x + 1] + rs;
      Q[(y + 1) * W + x + 1] = Q[y * W + x + 1] + rq;
    }
  }
  const r = win >> 1, o = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), n = (y1 - y0) * (x1 - x0);
      const s = S[y1 * W + x1] - S[y0 * W + x1] - S[y1 * W + x0] + S[y0 * W + x0];
      const q = Q[y1 * W + x1] - Q[y0 * W + x1] - Q[y1 * W + x0] + Q[y0 * W + x0];
      const m = s / n, sd = Math.sqrt(Math.max(0, q / n - m * m));
      o[y * w + x] = d[y * w + x] > m * (1 + k * (sd / 128 - 1)) ? 255 : 0;
    }
  }
  return { w, h, d: o };
}

export function rotate(img, deg) {
  if (Math.abs(deg) < 0.05) return img;
  const { w, h, d } = img;
  const a = (deg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const nw = Math.ceil(Math.abs(w * cos) + Math.abs(h * sin)), nh = Math.ceil(Math.abs(w * sin) + Math.abs(h * cos));
  const o = new Uint8ClampedArray(nw * nh).fill(255);
  const cx = w / 2, cy = h / 2, ncx = nw / 2, ncy = nh / 2;
  for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
    const dx = x - ncx, dy = y - ncy;
    const sx = dx * cos + dy * sin + cx, sy = -dx * sin + dy * cos + cy;
    const x0 = Math.floor(sx), y0 = Math.floor(sy);
    if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) continue;
    const tx = sx - x0, ty = sy - y0, i = y0 * w + x0;
    o[y * nw + x] = (d[i] * (1 - tx) + d[i + 1] * tx) * (1 - ty) + (d[i + w] * (1 - tx) + d[i + w + 1] * tx) * ty;
  }
  return { w: nw, h: nh, d: o };
}

// Text skew in degrees (positive = text rises to the right... we return the correction to apply with rotate()).
// Projection profile: the rotation that makes dark-pixel row histograms most "peaky" aligns the text lines.
export function estimateSkew(img, maxDeg = 12) {
  const small = img.w > 700 ? scaleToWidth(img, 700) : img;
  const bin = sauvola(normalizeBackground(small, 16), 25, 0.3);
  const pts = [];
  const { w, h, d } = bin;
  // Only the central part: overlapping receipts at the edges are often rotated differently.
  for (let y = Math.floor(h * 0.2); y < h * 0.8; y += 1)
    for (let x = Math.floor(w * 0.12); x < w * 0.88; x += 2) if (d[y * w + x] === 0) pts.push(x - w / 2, y - h / 2);
  if (pts.length < 200) return 0;
  const score = (deg) => {
    const a = (deg * Math.PI) / 180, s = Math.sin(a), c = Math.cos(a);
    const off = Math.ceil(Math.hypot(w, h) / 2) + 2, hist = new Float64Array(off * 2 + 2);
    for (let i = 0; i < pts.length; i += 2) hist[Math.round(pts[i] * s + pts[i + 1] * c) + off]++;
    let sc = 0;
    for (let i = 1; i < hist.length; i++) { const dd = hist[i] - hist[i - 1]; sc += dd * dd; }
    return sc;
  };
  let best = 0, bs = -1;
  for (let a = -maxDeg; a <= maxDeg; a += 0.5) { const s = score(a); if (s > bs) { bs = s; best = a; } }
  const c0 = best;
  for (let a = c0 - 0.5; a <= c0 + 0.5; a += 0.1) { const s = score(a); if (s > bs) { bs = s; best = a; } }
  return Math.round(best * 10) / 10;
}

// Full pipeline. Returns named variants to OCR; the caller picks / merges the best parse.
export function prepare(img, { targetWidth = 1800 } = {}) {
  let g = img;
  // Keep text big enough for Tesseract (~30 px line height) without blowing up memory on 12 MP photos.
  if (g.w > targetWidth * 1.15 || g.w < targetWidth * 0.85) g = scaleToWidth(g, targetWidth);
  const skew = estimateSkew(g);
  // estimateSkew(rotate(x, a)) == estimateSkew(x) - a, so rotating by the estimate levels the lines.
  if (Math.abs(skew) >= 0.3) g = rotate(g, skew);
  const norm = stretch(normalizeBackground(g), 0.01, 0.5);
  const bin = sauvola(norm, Math.round(g.w / 45) | 1, 0.2);
  return { skew, variants: { norm, bin } };
}
