// Optional AI reader via OpenRouter. Runs only with the user's own key (stored on the phone), either when they tap
// "Read with AI" or, if they turned it on in Settings, for every new photo.
// Works for any document with appointments (receipts, letters, referral slips, schedules), not just one format.
// The photo goes to OpenRouter with data_collection: 'deny' (providers that store/train on data are excluded).
import { loadBitmap } from './ocr.js';
import { bestAddress, snapProcedure } from './parser.js';

export const prompt = (today, lang = 'English') => `Find every appointment, visit, procedure or other dated event in this photo of a document
(appointment receipt, reminder slip, letter, referral, schedule, screenshot…). Today is ${today}.
Return JSON only, no prose:
{"events":[{"date":"YYYY-MM-DD","start":"HH:MM","end":"HH:MM or \\"\\"","title":"...","title_tr":"...","location":"...","notes":"..."}],
 "phones":["phone numbers to call to cancel or change, as printed"]}
Rules:
- One entry per event. Several procedures with their own times = several entries.
- start = the time printed for that event. end ONLY if the document prints an end for THAT event
  (e.g. "10:00-10:45", "until 11:00" right next to it). Otherwise end = "". Never compute or guess an end.
- A time range for the whole visit printed on its own line, apart from the events' own times (e.g. "Visit: 15:30 to
  18:30"), is NOT an event's end, even when there is only one event and its start equals the range start: leave
  end "" and put the range in notes.
- Ignore dates/times of printing, issue, payment, receipt numbers and cash register lines.
- A label with a time on one line and the event name on the next line belong together (start + title).
- The date may be printed once for the whole document (e.g. "Appointment date: …"): use it for every event.
- If the year is missing, use the next such date on or after today. 24-hour times.
- title = what the event is, as printed (keep the original language and spelling, no added diacritics), short.
- title_tr = the title translated into plain ${lang} (what the event is, e.g. "Physiotherapy (5 sessions)" in English);
  translate the meaning (do not transliterate), in ${lang}'s own alphabet; keep brand, device and code names as they
  are; same as title if it is already in ${lang}.
- location = address or room as printed, "" if none. notes = other useful details (doctor, room, what to bring),
  short, fully in ${lang} (e.g. "Visit 08:00 to 10:10" in English).
- If several documents overlap, read only the one most fully visible. Unreadable value = "".`;

async function photoDataUrl(file) {
  const bmp = await loadBitmap(file, 2000);
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d').drawImage(bmp, 0, 0);
  bmp.close?.();
  return c.toDataURL('image/jpeg', 0.88);
}

const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// translate: use the title translated into lang as the event name and keep the original in the notes.
export async function readWithAI(file, { key, model, knownProcedures = [], knownAddresses = [], translate = true, lang = 'English' }) {
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': 'Snap to Calendar' },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: { type: 'json_object' },
      provider: { data_collection: 'deny' },
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt(localToday(), lang) }, { type: 'image_url', image_url: { url: await photoDataUrl(file) } }] }],
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error?.message || `HTTP ${res.status}`);
  return fromAiJson(body.choices?.[0]?.message?.content || '', { knownProcedures, knownAddresses, translate });
}

// The AI sometimes still takes a whole-visit range ("Visit 16:20 to 17:00", in its notes) as the event's own end.
// Notes may be in any language ("15:30 to 18:30", "з 15:30 до 18:30"): two times close together.
const isVisitRange = (e) => [...e.notes.matchAll(/(\d{1,2})[:.](\d{2})[^\d\n]{1,8}?(\d{1,2})[:.](\d{2})/g)]
  .some((m) => `${m[1].padStart(2, '0')}:${m[2]}` === e.start && `${m[3].padStart(2, '0')}:${m[4]}` === e.end);

// AI answer -> the same shape the OCR parser returns (see parser.js), plus a date per item.
export function fromAiJson(txt, { knownProcedures = [], knownAddresses = [], translate = false } = {}) {
  const j = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
  const hm = (s) => { const m = /^(\d{1,2})[:.](\d{2})$/.exec(String(s || '').trim()); return m && +m[1] < 24 && +m[2] < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : ''; };
  const ymd = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? s : '');
  const events = (Array.isArray(j.events) ? j.events : Array.isArray(j.items) ? j.items : [])
    .map((e) => ({ date: ymd(e.date || j.date), start: hm(e.start), end: hm(e.end), title: String(e.title || e.procedure || '').trim(), titleEn: String(e.title_tr || e.title_en || '').trim(), location: String(e.location || '').trim(), notes: String(e.notes || '').trim() }))
    .filter((e) => e.date || e.start || e.title);
  events.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  const dates = [...new Set(events.map((e) => e.date).filter(Boolean))];
  const locs = events.map((e) => e.location).filter(Boolean);
  const out = {
    source: 'ai',
    date: dates.length === 1 ? dates[0] : '',
    multiDate: dates.length > 1,
    blockStart: '', blockEnd: '',
    address: locs.length ? bestAddress(locs, knownAddresses) || locs[0] : '',
    phones: Array.isArray(j.phones) ? j.phones.map(String).filter(Boolean) : [],
    flags: {}, warnings: [],
    items: events.map((e) => {
      const original = e.title ? snapProcedure(e.title, knownProcedures).name : '';
      const en = translate && e.titleEn && e.titleEn.toLowerCase() !== original.toLowerCase() ? e.titleEn : '';
      const procedure = en || original;
      return {
        date: e.date, start: e.start,
        end: e.end && e.end > e.start && !isVisitRange(e) ? e.end : '',
        procedure, original: en ? original : '',
        notes: [en ? `Original: ${original}` : '', e.notes].filter(Boolean).join('\n'),
        flags: { date: !e.date, start: !e.start, end: false, procedure: !procedure },
      };
    }),
  };
  out.flags.date = !out.multiDate && !out.date;
  if (!out.items.length) out.warnings.push('items');
  return out;
}
