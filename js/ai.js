// Optional AI reader via OpenRouter. Only runs when the user taps "Read with AI" and has saved their own key.
// The photo goes to OpenRouter with data_collection: 'deny' (providers that store/train on data are excluded).
import { loadBitmap } from './ocr.js';
import { bestAddress, snapProcedure, cleanProcedure } from './parser.js';

const PROMPT = `This is a photo of a rehabilitation clinic appointment receipt ("Priminimas").
It may be tilted or curled, and other receipts may overlap it: read ONLY the receipt whose "Priminimas" header is most fully visible.
Return JSON only, no prose:
{"date":"YYYY-MM-DD","blockStart":"HH:MM","blockEnd":"HH:MM","address":"street, city as printed","phones":["+NNN ..."],
 "items":[{"start":"HH:MM","procedure":"name exactly as printed"}]}
- date = "U.sakymo data" (NOT the print date near "Kvitas Nr.").
- blockStart/blockEnd = "Laikas: HH:MM iki HH:MM".
- items = every "U.sakymo laikas: HH:MM" followed by the procedure name on the next line, in order.
- Keep the receipt's spelling (no diacritics added). If a value is unreadable use "".`;

async function photoDataUrl(file) {
  const bmp = await loadBitmap(file, 2000);
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d').drawImage(bmp, 0, 0);
  bmp.close?.();
  return c.toDataURL('image/jpeg', 0.88);
}

export async function readWithAI(file, { key, model, knownProcedures = [], knownAddresses = [] }) {
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': 'Rehab Calendar' },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: { type: 'json_object' },
      provider: { data_collection: 'deny' },
      messages: [{ role: 'user', content: [{ type: 'text', text: PROMPT }, { type: 'image_url', image_url: { url: await photoDataUrl(file) } }] }],
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error?.message || `HTTP ${res.status}`);
  const txt = body.choices?.[0]?.message?.content || '';
  const j = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
  const hm = (s) => (/^\d{1,2}:\d{2}$/.test(s || '') ? s.padStart(5, '0') : '');
  const items = (j.items || []).map((it) => ({ start: hm(it.start), procedure: snapProcedure(cleanProcedure(it.procedure || ''), knownProcedures).name }));
  const out = {
    date: /^\d{4}-\d{2}-\d{2}$/.test(j.date || '') ? j.date : '',
    blockStart: hm(j.blockStart), blockEnd: hm(j.blockEnd),
    address: bestAddress([j.address || ''].filter(Boolean), knownAddresses),
    phones: Array.isArray(j.phones) ? j.phones : [],
    flags: {}, warnings: [],
    items: items.map((it, k) => ({
      start: it.start,
      end: items[k + 1]?.start || hm(j.blockEnd),
      procedure: it.procedure,
      flags: { start: !it.start, end: false, procedure: !it.procedure },
    })),
  };
  out.flags.date = !out.date; out.flags.blockStart = !out.blockStart; out.flags.blockEnd = !out.blockEnd;
  return out;
}
