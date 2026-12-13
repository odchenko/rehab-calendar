// .ics fallback (Apple Calendar on iPhone, Samsung Calendar, Outlook…). One VEVENT per procedure.
import { TIMEZONE, APP_MARKER } from '../config.js';

const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
// Fold lines at 75 octets (UTF-8 bytes) as RFC 5545 requires, never splitting a character.
const enc = new TextEncoder();
function fold(l) {
  const out = [];
  let cur = '', bytes = 0;
  for (const ch of l) {
    const b = enc.encode(ch).length;
    if (bytes + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}
const dt = (date, hm) => `${date.replace(/-/g, '')}T${hm.replace(':', '')}00`;
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); return (h >>> 0).toString(36); };

const VTIMEZONE = [
  'BEGIN:VTIMEZONE', `TZID:${TIMEZONE}`,
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0300', 'TZNAME:EEST', 'DTSTART:19700329T030000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0300', 'TZOFFSETTO:+0200', 'TZNAME:EET', 'DTSTART:19701025T040000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE',
];

export function buildIcs(events, reminderMinutes) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//rehab-calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', ...VTIMEZONE];
  for (const e of events) {
    L.push('BEGIN:VEVENT',
      `UID:${hash(e.date + e.start + e.summary)}-${e.date.replace(/-/g, '')}@rehab-calendar`,
      `DTSTAMP:${stamp}`,
      `DTSTART;TZID=${TIMEZONE}:${dt(e.date, e.start)}`,
      ...(e.end ? [`DTEND;TZID=${TIMEZONE}:${dt(e.date, e.end)}`] : []), // no DTEND = starts at a moment, no duration
      `SUMMARY:${esc(e.summary)}`,
      ...(e.location ? [`LOCATION:${esc(e.location)}`] : []),
      `DESCRIPTION:${esc(`${e.description || ''}\n\n${APP_MARKER}`.trim())}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.summary)}`, `TRIGGER:-PT${reminderMinutes}M`, 'END:VALARM',
      'END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}
