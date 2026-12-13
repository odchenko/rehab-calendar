// Rule-based parser for "Priminimas" receipts (see CLAUDE.md). Pure: no DOM, runs in Node tests.
//
// parseReceipt(text, { knownProcedures }) -> {
//   date: 'YYYY-MM-DD' | '', blockStart: 'HH:MM' | '', blockEnd: 'HH:MM' | '', address: string,
//   items: [{ start, end, procedure, flags: { start?, end?, procedure? } }],   // flags = "please check"
//   end is '' : the receipt prints only start times, so no end is invented (event = start time only).
//   flags: { date?, blockStart?, blockEnd? }, warnings: [string]
// }

const pad = (n) => String(n).padStart(2, '0');
const toMin = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : NaN; };
export const fromMin = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

// Letters OCR commonly swaps for digits inside time/date tokens.
const DIGITISH = { O: '0', o: '0', D: '0', Q: '0', l: '1', I: '1', i: '1', '|': '1', '!': '1', j: '1', J: '1', Z: '2', z: '2', S: '5', s: '5', B: '8', g: '9', q: '9', b: '6', G: '6', T: '7' };
const digitize = (s) => s.replace(/[OoDQlIi|!jJZzSsBgqbGT]/g, (c) => DIGITISH[c]);

// Strip diacritics and lowercase: "Užsakymo" -> "uzsakymo".
const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const RE_DATE = /(20\d\d|2O\d\d|202\S)\s*[-.,/]\s*([01Oo]?\S)\s*[-.,/]\s*([0-3Oo]\S)/;
const RE_TIME = /([0-2OoIl|]?[0-9OoIlSZB|])\s*[:.;,]\s*([0-5Oo][0-9OoIlSZB|])/g;

export function cleanLines(text) {
  return text.split(/\r?\n/).map((l) => l.replace(/[—–]/g, '-').replace(/\s+/g, ' ').trim()).filter(Boolean);
}

function parseDate(line) {
  const m = RE_DATE.exec(line);
  if (!m) return null;
  const y = digitize(m[1]), mo = digitize(m[2]), d = digitize(m[3]);
  if (!/^20\d\d$/.test(y) || !/^\d{1,2}$/.test(mo) || !/^\d{2}$/.test(d)) return null;
  const M = +mo, D = +d;
  if (M < 1 || M > 12 || D < 1 || D > 31) return null;
  return `${y}-${pad(M)}-${pad(D)}`;
}

export const parseDateLine = (line) => parseDate(line);

function timesIn(line) {
  const out = [];
  for (const m of line.matchAll(RE_TIME)) {
    const h = +digitize(m[1]), mi = +digitize(m[2]);
    if (h <= 23 && mi <= 59) out.push(h * 60 + mi);
  }
  return out;
}

// Repair a broken time token ("6230" -> 16:30, "1110" -> 11:10, "18.00" -> 18:00) using the visit block.
// Returns { min, sure } or null. Candidates must fall inside [lo, hi]; prefer exact parses, then the earliest.
export function repairTime(raw, lo, hi) {
  const s = digitize(raw.replace(/\s+/g, ''));
  const direct = /^([0-2]?\d)[:.;,]([0-5]\d)$/.exec(s);
  const inRange = (m) => (isNaN(lo) || m >= lo) && (isNaN(hi) || m <= hi);
  if (direct) { const m = +direct[1] * 60 + +direct[2]; if (+direct[1] < 24 && inRange(m)) return { min: m, sure: true }; }
  const digits = s.replace(/\D/g, '');
  if (digits.length < 2) return null;
  const mins = digits.slice(-2);
  if (+mins > 59) return null;
  let rest = digits.slice(0, -2);
  const hourOpts = new Set();
  const addH = (h) => { if (h !== '' && +h < 24) hourOpts.add(+h); };
  for (const base of [rest, rest.slice(0, -1)]) { // as read / the ':' was read as a digit
    addH(base);
    if (base.length === 1) for (const p of ['1', '2', '0']) addH(p + base); // leading '1' lost
  }
  if (rest.length >= 2) { addH(rest.slice(-2)); addH(rest.slice(0, 2)); }
  if (rest === '') { /* minutes only: cannot guess the hour here */ }
  const cands = [...hourOpts].map((h) => h * 60 + +mins).filter(inRange).sort((a, b) => a - b);
  return cands.length ? { min: cands[0], sure: false } : null;
}

function cleanAddress(l) {
  return l.replace(/^.*?(?=[A-ZĄČĘĖĮŠŲŪŽ]\s?\.\s?[A-ZĄČĘĖĮŠŲŪŽ][a-ząčęėįšųūž]+\s+g\.)/, '') // keep from "J. Street g." on
    .replace(/é/g, 'ė').replace(/É/g, 'Ė') // the receipt alphabet has no "é": OCR misread of "ė"
    .replace(/^[^A-ZĄČĘĖĮŠŲŪŽa-z]*/, '').replace(/\s*-\s*/g, '-').replace(/\s+,/g, ',').replace(/\s+/g, ' ').trim();
}
// Prefer "X. Street g. N-N, City": capitalised street word, a number, a capitalised city.
function addressScore(a) {
  return (/\b[A-ZĄČĘĖĮŠŲŪŽ][a-ząčęėįšųūž]{2,}\s+g\./.test(a) ? 2 : 0) + (/,\s*[A-ZĄČĘĖĮŠŲŪŽ][a-ząčęėįšųūž]{3,}$/.test(a) ? 2 : 0)
    + (/\d+-\d+/.test(a) ? 1 : 0) - (a.match(/[^\w\sĄČĘĖĮŠŲŪŽąčęėįšųūž.,-]/g) || []).length;
}
export function bestAddress(cands, known = []) {
  for (const c of cands) for (const k of known) if (similarity(c, k) >= 0.75) return k;
  return [...cands].sort((a, b) => addressScore(b) - addressScore(a))[0] || '';
}

// Levenshtein similarity in [0..1].
export function similarity(a, b) {
  a = fold(a); b = fold(b);
  if (!a.length || !b.length) return 0;
  const prev = new Array(b.length + 1).fill(0).map((_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]; prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
}

export function cleanProcedure(s) {
  return s
    .replace(/^[^A-Za-zĄČĘĖĮŠŲŪŽąčęėįšųūž]+/, '') // leading noise like "| ", "„m "
    .replace(/^(?:\S{1,2}\s+)+(?=[A-ZĄČĘĖĮŠŲŪŽ][a-ząčęėįšųūž]{3,})/, '') // margin junk "A Vertikali", "ss Anbulatorine"
    .replace(/\s+[|„"'`~_]+\s*$/, '')
    .replace(/(?:\s+[a-ząčęėįšųūž]{1,2})+\s*$/, '') // trailing OCR crumbs "BONUSAS a of", "5 kartai iš"
    .replace(/(?:\+\s*|\s[t+])[1lI|]a[zZ2]\b/g, ' +laz').replace(/\s+\+laz/, ' +laz') // "+1az" / "+1a2" / "tlaz" -> "+laz"
    .replace(/\s+/g, ' ')
    .trim();
}

// Snap a noisy procedure name to one the user already confirmed on this device (learned list).
// "Vertikali vonia BONUSAS" vs "Vertikali vonia 5 kartai": same start, clearly different ending = another procedure.
function differentTail(a, b) {
  a = fold(a); b = fold(b);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const ta = a.slice(i).trim(), tb = b.slice(i).trim();
  return i >= 6 && ta.length >= 3 && tb.length >= 3 && similarity(ta, tb) < 0.5;
}
// Close match (>= 0.8), or a weaker one that is clearly closer to one name than to any other (then "sure" is false
// and the field is shown yellow for checking).
export function snapProcedure(name, known = []) {
  const sc = [...new Set(known)].filter((k) => !differentTail(name, k)).map((k) => [similarity(name, k), k]).sort((a, b) => b[0] - a[0]);
  const [bs, best] = sc[0] || [0, null], second = sc[1]?.[0] || 0;
  if (bs >= 0.8 || (bs >= 0.6 && bs - second >= 0.08)) return { name: best, snapped: bs < 1, sure: bs >= 0.85 };
  return { name, snapped: false, sure: true };
}

// Names to snap to: confirmed earlier on this device, plus names read identically on 2+ receipts of this batch.
export function trustedNames(known, batchNames) {
  const count = new Map();
  for (const n of batchNames) { const k = n.trim(); if (k) count.set(k, (count.get(k) || 0) + 1); }
  return [...new Set([...known, ...[...count].filter(([, c]) => c >= 2).map(([n]) => n)])];
}

const isOrderLine = (f) => timesIn(f).length < 2 && (
  /(u.?\s?[sz]?s?a\s?k\s?y\s?[mn]\s?o|sakym|akymo|uzsak)\S*[\s,.]*\S?(l\s?a\s?[il1]\s?k|laik|aik[ao]s)/.test(f) // "U.sakymo laikas", "U.sakymo Taikas"
  || /^\W*[il1|]?a[il1]ka[s5]\b/.test(f) && !/\biki\b|\bik[il1]\b/.test(f));                               // "laikas:" with the start lost
const isBlockLine = (f) => /\bi?ki\b|\bik[il1|]\b|\bl?ki\b/.test(f) && timesIn(f).length >= 2;
const isFooter = (f) => /negale|atvykt|ispeti|telefon|aciu|lankot|nefiskal|kvitas|saugos|eka\s?nr|modulio/.test(f);

export function parseReceipt(text, { knownProcedures = [], knownAddresses = [] } = {}) {
  const lines = cleanLines(text);
  const F = lines.map(fold);
  const res = { date: '', blockStart: '', blockEnd: '', address: '', items: [], flags: {}, warnings: [] };

  // Everything after the "cancel 24h" note / "Kvitas" is footer (contains the print date): cut it off.
  let end = F.findIndex((f, i) => i > 2 && isFooter(f) && !isOrderLine(f));
  if (end < 0) end = lines.length;

  // Date: the line with "data", else the first date before the footer.
  let dateIdx = F.findIndex((f, i) => i < end && /dat[ao]/.test(f) && parseDate(lines[i]));
  if (dateIdx < 0) dateIdx = F.findIndex((f, i) => i < end && parseDate(lines[i]));
  if (dateIdx >= 0) res.date = parseDate(lines[dateIdx]);
  else { res.flags.date = true; res.warnings.push('date'); }

  // Visit block "Laikas: 15:30 iki 18:30".
  let blockIdx = F.findIndex((f, i) => i < end && isBlockLine(f));
  // Fallback: the first line with two times before any order line (the "iki" was misread).
  if (blockIdx < 0) blockIdx = F.findIndex((f, i) => i < end && timesIn(f).length >= 2 && !F.slice(0, i).some(isOrderLine));
  if (blockIdx < 0) blockIdx = F.findIndex((f, i) => i < end && /^l?a?[il1]kas/.test(f) && !isOrderLine(f));
  let lo = NaN, hi = NaN;
  if (blockIdx >= 0) {
    const t = timesIn(lines[blockIdx]);
    if (t.length >= 2 && t[1] > t[0]) { lo = t[0]; hi = t[1]; }
    else {
      const parts = lines[blockIdx].split(/\b[il1]?k[il1|]\b/i);
      if (parts.length === 2) {
        const a = repairTime(parts[0].replace(/^.*?:\s*/, ''), NaN, NaN), b = repairTime(parts[1], NaN, NaN);
        if (a) lo = a.min; if (b) hi = b.min;
        res.flags.blockStart = !a || !a.sure; res.flags.blockEnd = !b || !b.sure;
      }
    }
  }
  if (!isNaN(lo)) res.blockStart = fromMin(lo); else { res.flags.blockStart = true; }
  if (!isNaN(hi)) res.blockEnd = fromMin(hi); else { res.flags.blockEnd = true; }
  if (isNaN(lo) || isNaN(hi)) res.warnings.push('block');

  // Address line: "<street> g. 12 - 4, <city>" (street + number + city): in the header, or in the contacts
  // printed under the receipt (the header is often cut off or covered on photos).
  const addrIdx = dateIdx >= 0 ? dateIdx : blockIdx >= 0 ? blockIdx : end;
  res.addressCandidates = lines
    .filter((l, i) => (i < addrIdx || i >= end) && /\bg\.?\s*\d+/.test(F[i]) && /[a-z]{4,}/.test(F[i].replace(/.*\d/, '')))
    .map(cleanAddress);
  res.address = bestAddress(res.addressCandidates, knownAddresses);

  // Order pairs: "U.sakymo laikas: HH:MM" + procedure on the next line.
  const start = Math.max(blockIdx, dateIdx) + 1;
  for (let i = start; i < end; i++) {
    if (!isOrderLine(F[i])) continue;
    let rawMin; // a time that was read but doesn't fit the block (repaired later)
    const rawTail = lines[i].replace(/^.*?(laikas|aikas|lkas|kas)\s*[:;.,]?/i, '');
    let t = timesIn(rawTail)[0];
    let sure = t !== undefined && (isNaN(lo) || (t >= lo && t <= hi));
    if (!sure) {
      const r = repairTime(rawTail.trim(), lo, hi);
      if (r) { t = r.min; sure = r.sure; } else { rawMin = t; t = undefined; }
    }
    // Procedure: the next line that is not another order line.
    let proc = '';
    let j = i + 1;
    if (j < end && !isOrderLine(F[j])) { proc = lines[j]; i = j; }
    // A time can also land at the end of the procedure line on badly aligned photos.
    if (t === undefined && proc) { const tt = timesIn(proc); if (tt.length) t = tt[tt.length - 1]; }
    proc = proc.replace(RE_TIME, ' ');
    proc = cleanProcedure(proc);
    const snap = snapProcedure(proc, knownProcedures);
    res.items.push({ startMin: t, rawMin: t === undefined ? rawMin : undefined, procedure: snap.name, flags: { start: !sure, procedure: !proc } });
  }

  // On curled or tilted photos the right-aligned times drift onto the line above or below
  // ("U.sakymo laikas:" alone, time at the end of the previous procedure line). If the times found
  // in the order section match the number of orders, fit the block and go up, assign them in order.
  {
    const free = [];
    for (let i = start; i < end; i++) if (i !== blockIdx && i !== dateIdx) free.push(...timesIn(lines[i]));
    const fits = free.every((m, k) => (isNaN(lo) || (m >= lo && m < hi)) && (k === 0 || m > free[k - 1]));
    if (res.items.length && free.length === res.items.length && fits)
      res.items.forEach((it, k) => { it.startMin = free[k]; it.rawMin = undefined; it.flags.start = false; });
  }

  // A time at/after the block end with no procedure is a misread header line, not an appointment.
  res.items = res.items.filter((it) => !(it.flags.procedure && it.startMin !== undefined && !isNaN(hi) && it.startMin >= hi));
  // Order and fill gaps: first item starts with the block; missing times are guessed between neighbours.
  const items = res.items;
  if (items.length && items[0].startMin === undefined && !isNaN(lo)) { items[0].startMin = lo; items[0].flags.start = true; }
  for (let k = 0; k < items.length; k++) {
    const it = items[k];
    const prev = k > 0 ? items[k - 1].startMin : undefined;
    if (it.startMin !== undefined && prev !== undefined && it.startMin < prev) { it.flags.start = true; }
    if (it.startMin === undefined) {
      const next = items.slice(k + 1).find((x) => x.startMin !== undefined)?.startMin ?? hi;
      const p = prev ?? lo;
      const fix = it.rawMin !== undefined ? oneDigitFix(fromMin(it.rawMin), p, next, prev === undefined) : null;
      it.startMin = fix ? toMin(fix) : !isNaN(p) && !isNaN(next) ? Math.round((p + next) / 2 / 5) * 5 : p;
      it.flags.start = true;
    }
  }
  if (!isNaN(lo) && items.length && items[0].startMin !== lo) items[0].flags.start = true;
  res.items = dropEchoes(items.map((it) => ({
    start: it.startMin !== undefined && !isNaN(it.startMin) ? fromMin(it.startMin) : '',
    end: '',
    procedure: it.procedure,
    flags: { ...it.flags, end: false },
  })));
  if (!items.length) res.warnings.push('items');
  // Clinic phones from the "cancel 24h ahead" note (used in the event description).
  res.phones = [...new Set((text.match(/\+\d{3}\s?\d{3}\s?\d{5}/g) || []).map((x) => x.replace(/\s/g, '').replace(/^(\+\d{3})/, '$1 ')))];
  return res;
}

// Same name, allowing OCR typos and a missing tail ("Vertikali vonia" / "Vartikali vonia 5 kartai"):
// word by word, every word of the shorter name must match the word at the same place in the longer one.
// Different last words ("... MAS" / "... StimaWel", "Proc A" / "Proc B") mean different procedures.
function sameName(a, b) {
  const wa = fold(a).split(/\s+/).filter(Boolean), wb = fold(b).split(/\s+/).filter(Boolean);
  if (!wa.length || !wb.length) return false;
  const [x, y] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  if (x.join(' ').length < 8) return false;
  return x.every((w, i) => (w.length <= 2 || y[i].length <= 2 ? w === y[i] : similarity(w, y[i]) >= 0.6));
}
// A procedure line read twice (split or broken "U.sakymo laikas" line) becomes a second item with a guessed time.
// Drop such echoes: a neighbour with the same name whose start was guessed.
function dropEchoes(items) {
  const out = [];
  for (const it of items) {
    const prev = out[out.length - 1];
    // Time read but the name went to a second row that got a guessed time: one procedure.
    const split = prev && ((!prev.procedure.trim() && it.flags.start && !prev.flags.start) || (!it.procedure.trim() && prev.flags.start && !it.flags.start));
    if (split) {
      const keep = prev.flags.start ? it : prev;
      keep.procedure = prev.procedure.trim() ? prev.procedure : it.procedure;
      keep.flags.procedure = (prev.procedure.trim() ? prev : it).flags.procedure;
      out[out.length - 1] = keep;
      continue;
    }
    if (prev && sameName(prev.procedure, it.procedure) && (it.flags.start || prev.flags.start)) {
      const keep = prev.flags.start && !it.flags.start ? it : prev;
      if (it.procedure.length > keep.procedure.length && !it.flags.procedure) keep.procedure = it.procedure;
      out[out.length - 1] = keep;
      continue;
    }
    out.push(it);
  }
  return out;
}

// "11:30" read for "16:30": try every single-digit change, keep those strictly inside (lo, hi)
// (or equal to lo for the first item), and return the one closest to the middle of the gap.
function oneDigitFix(hm, lo, hi, allowLo) {
  if (isNaN(lo) || isNaN(hi) || !/^\d\d:\d\d$/.test(hm)) return null;
  const d = hm.replace(':', ''), mid = (lo + hi) / 2, cands = [];
  for (let i = 0; i < 4; i++) for (let v = 0; v <= 9; v++) {
    if (String(v) === d[i]) continue;
    const c = d.slice(0, i) + v + d.slice(i + 1), h = +c.slice(0, 2), m = +c.slice(2);
    if (h > 23 || m > 59) continue;
    const min = h * 60 + m;
    if ((min > lo || (allowLo && min === lo)) && min < hi) cands.push(min);
  }
  cands.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid));
  return cands.length ? fromMin(cands[0]) : null;
}

// Combine several OCR passes of the same photo: take the parse with the most "sure" fields,
// then fill its flagged fields from other passes where those are sure.
export function mergeParses(parses) {
  // Prefer the built-in receipt format when any pass found it; the general reader otherwise.
  if (parses.some((p) => !p.source && p.items.length)) parses = parses.filter((p) => !p.source);
  if (parses.every((p) => p.source === 'general')) {
    const best = structuredClone([...parses].sort((a, b) => b.items.length - a.items.length || (b.date ? 1 : 0) - (a.date ? 1 : 0))[0]);
    if (!best.address) best.address = parses.map((p) => p.address).find(Boolean) || '';
    return best;
  }
  const score = (p) => (p.date ? 3 : 0) + (p.blockStart && !p.flags.blockStart ? 2 : 0) + (p.blockEnd && !p.flags.blockEnd ? 2 : 0)
    + p.items.reduce((s, it) => s + 2 + (it.flags.start ? 0 : 2) + (it.flags.procedure ? 0 : 1), 0);
  const sorted = [...parses].sort((a, b) => score(b) - score(a));
  const best = structuredClone(sorted[0]);
  for (const other of sorted.slice(1)) {
    if (!best.date && other.date) best.date = other.date;
    if (best.flags.blockStart && other.blockStart && !other.flags.blockStart) { best.blockStart = other.blockStart; best.flags.blockStart = false; }
    if (best.flags.blockEnd && other.blockEnd && !other.flags.blockEnd) { best.blockEnd = other.blockEnd; best.flags.blockEnd = false; }
    if (!best.phones?.length && other.phones?.length) best.phones = other.phones;
    best.addressCandidates = [...(best.addressCandidates || []), ...(other.addressCandidates || [])];
    if (other.items.length === best.items.length) {
      best.items.forEach((it, k) => {
        const o = other.items[k];
        // Take the other pass's time only if it fits this pass's block and keeps the order.
        const inBlock = (!best.blockStart || o.start >= best.blockStart) && (!best.blockEnd || o.start < best.blockEnd);
        const prev = best.items[k - 1], next = best.items[k + 1];
        const ordered = (!prev || o.start > prev.start) && (!next || next.flags.start || o.start < next.start);
        if (it.flags.start && !o.flags.start && inBlock && ordered) { it.start = o.start; it.flags.start = false; }
        if (it.procedure.length < 4 && o.procedure.length >= 4) { it.procedure = o.procedure; it.flags.procedure = o.flags.procedure; }
      });
    }
  }
  best.address = bestAddress(best.addressCandidates || []);
  // Anything outside the visit block or out of order is suspicious: flag it for review.
  best.items.forEach((it, k) => {
    const prev = best.items[k - 1];
    if ((best.blockStart && it.start < best.blockStart) || (best.blockEnd && it.start >= best.blockEnd) || (prev && it.start <= prev.start)) {
      it.flags.start = true;
      // Best guess: change one digit so the time fits between its neighbours, nearest to the middle.
      const lo = toMin(prev?.start || best.blockStart), next = best.items[k + 1];
      const hi = toMin(next && !next.flags.start && next.start > (prev?.start || '') ? next.start : best.blockEnd);
      const fix = oneDigitFix(it.start, lo, hi, k === 0 && !prev);
      if (fix) it.start = fix;
    }
  });
  best.items = dropEchoes(best.items);
  best.warnings = best.warnings.filter((w) => !(w === 'date' && best.date));
  return best;
}
