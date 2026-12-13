// General on-device reader for any document with dates, driven by editable keywords (Settings → Reading without AI).
// Used when the photo is not one of the built-in receipt formats. Pure: no DOM, runs in Node tests.
//
// parseGeneral(text, { keywords, knownProcedures, knownAddresses, today }) -> the same shape as parseReceipt
// (see parser.js), with a date per item and multiDate when the events fall on several days.
import { cleanLines, bestAddress, snapProcedure, cleanProcedure, similarity, fromMin } from './parser.js';

// English by default; every list can be changed (any language) in the app.
export const DEFAULT_KEYWORDS = {
  date: ['appointment date', 'date', 'day', 'on'],
  time: ['appointment time', 'time', 'start', 'starts', 'at', 'from'],
  range: ['to', 'until', 'till'],
  address: ['address', 'location', 'place', 'where'],
  ignore: ['printed', 'issued', 'receipt no', 'payment', 'total', 'paid'],
  weekdays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
  months: ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'],
};
export const KEYWORD_KINDS = Object.keys(DEFAULT_KEYWORDS);

const pad = (n) => String(n).padStart(2, '0');
const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// A keyword as a whole word (or phrase), ignoring case and diacritics.
const wordRe = (k, flags = '') => new RegExp(`(^|[^\\p{L}\\p{N}])${esc(fold(k))}(?=$|[^\\p{L}\\p{N}])`, `u${flags}`);
const hasWord = (f, list) => list.some((k) => k && wordRe(k).test(f));

export function normalizeKeywords(kw = {}) {
  const out = {};
  for (const k of KEYWORD_KINDS) {
    const v = Array.isArray(kw[k]) ? kw[k] : DEFAULT_KEYWORDS[k];
    out[k] = v.map((x) => String(x).trim()).filter(Boolean);
  }
  return out;
}

// Month word -> 1..12. A word matches a month when it starts with the month's first 3 letters
// ("Mar", "March", "Sept."), or, for names in other languages, is close to the whole name.
function monthOf(word, months) {
  const w = fold(word).replace(/\.$/, '');
  if (w.length < 3 || !/^\p{L}+$/u.test(w)) return 0;
  for (let i = 0; i < months.length && i < 12; i++) {
    for (const alt of months[i].split('/')) {
      const m = fold(alt.trim());
      if (m.length < 3) continue;
      if (w === m || (w.length <= m.length + 1 && m.startsWith(w) && w.length >= 3) || (w.length >= 4 && similarity(w, m) >= 0.75)) return i + 1;
    }
  }
  return 0;
}

// "Mon", "Mon.", "Monday," -> a weekday word (dropped from names).
function isWeekday(word, days) {
  const w = fold(word).replace(/[.,:;]+$/, '');
  return w.length >= 2 && /^\p{L}+$/u.test(w) && days.some((d) => { const x = fold(d); return w === x || (w.length >= 3 && x.startsWith(w)); });
}

const validDate = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && d <= new Date(y, m, 0).getDate();
// No year printed: the next such date on or after today.
function withYear(m, d, today) {
  const t = new Date(today + 'T00:00:00');
  let y = t.getFullYear();
  if (new Date(y, m - 1, d) < new Date(t.getFullYear(), t.getMonth(), t.getDate())) y++;
  return validDate(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : '';
}

// Dates on a line, with the text spans they cover (removed before looking for times and names).
export function findDates(line, months, today) {
  const out = [];
  const add = (iso, m) => { if (iso) out.push({ iso, from: m.index, to: m.index + m[0].length }); };
  for (const m of line.matchAll(/\b(\d{4})[-./](\d{1,2})[-./](\d{1,2})\b/g)) // 2027-03-14
    if (validDate(+m[1], +m[2], +m[3])) add(`${m[1]}-${pad(+m[2])}-${pad(+m[3])}`, m);
  for (const m of line.matchAll(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})\b/g)) { // 14.03.2027 (day first)
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    if (validDate(y, +m[2], +m[1])) add(`${y}-${pad(+m[2])}-${pad(+m[1])}`, m);
  }
  // 14 March 2027 / 14th of March / March 14, 2027 / March 14
  for (const m of line.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\.?\s+(?:of\s+)?(\p{L}{3,}\.?)(?:,?\s+(\d{4}))?/gu)) {
    const mo = monthOf(m[2], months);
    if (mo) add(m[3] ? (validDate(+m[3], mo, +m[1]) ? `${m[3]}-${pad(mo)}-${pad(+m[1])}` : '') : withYear(mo, +m[1], today), m);
  }
  for (const m of line.matchAll(/(\p{L}{3,}\.?)\s+(\d{1,2})(?:st|nd|rd|th)?\b(?!:)(?:,?\s+(\d{4}))?/gu)) {
    const mo = monthOf(m[1], months);
    if (mo && !out.some((o) => m.index < o.to && m.index + m[0].length > o.from))
      add(m[3] ? (validDate(+m[3], mo, +m[2]) ? `${m[3]}-${pad(mo)}-${pad(+m[2])}` : '') : withYear(mo, +m[2], today), m);
  }
  return out.sort((a, b) => a.from - b.from);
}

// Times on a line: 14:30, 9.15, 2 pm, 2:30 p.m. Returns minutes and spans.
export function findTimes(line) {
  const out = [];
  for (const m of line.matchAll(/\b(\d{1,2})(?:[:.](\d{2}))?\s*([ap])\.?\s?m\b\.?/gi)) {
    let h = +m[1]; const mi = +(m[2] || 0);
    if (h < 1 || h > 12 || mi > 59) continue;
    if (/p/i.test(m[3]) && h < 12) h += 12; if (/a/i.test(m[3]) && h === 12) h = 0;
    out.push({ min: h * 60 + mi, from: m.index, to: m.index + m[0].length });
  }
  for (const m of line.matchAll(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/g)) {
    if (out.some((o) => m.index < o.to && m.index + m[0].length > o.from)) continue;
    out.push({ min: +m[1] * 60 + +m[2], from: m.index, to: m.index + m[0].length });
  }
  return out.sort((a, b) => a.from - b.from);
}

const blank = (s, spans) => { let r = s; for (const { from, to } of spans) r = r.slice(0, from) + ' '.repeat(to - from) + r.slice(to); return r; };

// The words left on a line once dates, times, labels ("Time:", "Date:") and range words are removed:
// a name if 3+ letters remain.
function leftover(line, spans, kw, nTimes) {
  let s = blank(line, spans).replace(/\s+/g, ' ').trim();
  const labels = [...kw.date, ...kw.time, ...kw.address].map(fold).sort((a, b) => b.length - a.length);
  for (let guard = 0; guard < 5; guard++) {
    const f = fold(s);
    if (f.length !== s.length) break;
    const k = labels.find((x) => new RegExp(`^[^\\p{L}\\p{N}]*${esc(x)}(?=$|[^\\p{L}\\p{N}])`, 'u').test(f));
    if (!k) break;
    s = s.slice(f.indexOf(k) + k.length).trim();
  }
  s = s.split(' ').filter((w) => !isWeekday(w, kw.weekdays)).join(' ');
  if (nTimes >= 2) for (const k of kw.range) s = s.replace(new RegExp(`(^|\\s)${esc(k)}(?=\\s|$)`, 'giu'), ' ');
  s = s.replace(/^[^\p{L}\p{N}]+|[-–—:;,|•*#([\s]+$/gu, '').replace(/\s+/g, ' ').trim();
  return (s.match(/\p{L}/gu) || []).length >= 3 ? cleanProcedure(s) : '';
}

export function parseGeneral(text, { keywords, knownProcedures = [], knownAddresses = [], today } = {}) {
  const kw = normalizeKeywords(keywords);
  const now = new Date();
  today = today || `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const lines = cleanLines(text);
  const res = { source: 'general', date: '', multiDate: false, blockStart: '', blockEnd: '', address: '', addressCandidates: [], items: [], flags: {}, warnings: [], phones: [] };
  let curDate = '', firstDate = '';
  let free = null; // last line with only text (no date/time), not yet used as a name: { i, name }
  let waiting = null; // an event whose name is expected on the next line
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], f = fold(line);
    if (hasWord(f, kw.ignore)) { free = null; continue; }
    const dates = findDates(line, kw.months, today);
    const times = findTimes(blank(line, dates));
    if (dates.length) { curDate = dates[0].iso; firstDate ||= curDate; }
    // Address: the text after an address label (or the next line).
    if (kw.address.some((k) => new RegExp(`^\\W*${esc(fold(k))}\\b`, 'u').test(f)) && !times.length) {
      const a = line.replace(/^[^:]*:\s*/, '').trim();
      const val = a && a !== line ? a : lines[i + 1] || '';
      if (val) res.addressCandidates.push(val);
      free = null; continue;
    }
    const name = leftover(line, [...dates, ...times], kw, times.length);
    if (!times.length) {
      if (name && !dates.length) {
        if (waiting) { waiting.procedure = name; waiting = null; free = null; }
        else free = { i, name };
      } else free = null;
      continue;
    }
    // Two times with "-" or a range word between them: start and end.
    let end = '';
    if (times.length >= 2) {
      const between = fold(line.slice(times[0].to, times[1].from)).trim();
      if (/^[-–—~]$/.test(between) || hasWord(between, kw.range) || between === '') end = times[1].min > times[0].min ? fromMin(times[1].min) : '';
    }
    // "Visit: 15:30 to 18:30": a label before a range, nothing after it, is not a name.
    const label = end && /^[^:]{1,30}:\s*$/.test(line.slice(0, times[0].from)) && !line.slice(times[times.length - 1].to).trim();
    const it = { date: curDate, start: fromMin(times[0].min), end, procedure: label ? '' : name, line: i };
    if (!name && free && free.i === i - 1) { it.procedure = free.name; free = null; }
    waiting = it.procedure ? null : it;
    if (it.procedure) free = null;
    res.items.push(it);
  }
  // A range with no name of its own, above events with their own times, is the whole visit, not an event.
  const rangeOnly = res.items.findIndex((it) => it.end && !it.procedure);
  if (rangeOnly >= 0 && res.items.some((it, k) => k > rangeOnly && !it.end)) {
    const b = res.items.splice(rangeOnly, 1)[0];
    res.blockStart = b.start; res.blockEnd = b.end;
  }
  // Dates: events before the first date printed get that date.
  for (const it of res.items) if (!it.date) it.date = firstDate;
  const dates = [...new Set(res.items.map((it) => it.date).filter(Boolean))];
  res.multiDate = dates.length > 1;
  res.date = dates.length === 1 ? dates[0] : res.items.length ? '' : firstDate;
  res.items = res.items.map((it) => {
    const snap = it.procedure ? snapProcedure(it.procedure, knownProcedures) : { name: '' };
    return { date: it.date, start: it.start, end: it.end, procedure: snap.name, flags: { date: !it.date, start: false, end: false, procedure: !snap.name } };
  });
  // Address: a labelled one, else a remembered address that appears in the text.
  if (!res.addressCandidates.length) for (const l of lines) for (const a of knownAddresses) if (similarity(fold(l), fold(a)) >= 0.75) res.addressCandidates.push(a);
  res.address = bestAddress(res.addressCandidates, knownAddresses) || res.addressCandidates[0] || '';
  res.flags.date = !res.multiDate && !res.date;
  if (res.flags.date) res.warnings.push('date');
  if (!res.items.length) res.warnings.push('items');
  res.phones = [...new Set((text.match(/\+\d[\d ]{7,14}\d/g) || []).map((x) => x.trim()))];
  return res;
}
