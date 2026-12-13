// Google Calendar via Google Identity Services (token client, no backend) + Calendar REST API.
// Events created here carry extendedProperties.private.rehabApp = '1' and the APP_MARKER in the description,
// so the app (and apps-script/cleanup.gs) only ever touch their own events.
import { TIMEZONE, APP_MARKER } from '../config.js';
import { similarity } from './parser.js';

const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const SCOPE = 'https://www.googleapis.com/auth/calendar.events';
let token = null, tokenExp = 0, gisLoaded = null;

function loadGis() {
  if (!gisLoaded) gisLoaded = new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = ok; s.onerror = () => { gisLoaded = null; fail(new Error('Google sign-in script failed to load (offline?)')); };
    document.head.appendChild(s);
  });
  return gisLoaded;
}

export function hasToken() { return token && Date.now() < tokenExp - 60_000; }

// Must be called from a click handler (opens Google's consent popup the first time).
export async function signIn(clientId) {
  if (hasToken()) return token;
  await loadGis();
  return new Promise((ok, fail) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (r) => {
        if (r.error) return fail(new Error(r.error_description || r.error));
        token = r.access_token; tokenExp = Date.now() + (r.expires_in || 3600) * 1000;
        ok(token);
      },
      error_callback: (e) => fail(new Error(e?.message || e?.type || 'sign-in cancelled')),
    });
    client.requestAccessToken({ prompt: '' });
  });
}

async function api(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  if (r.status === 204) return null;
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body?.error?.message || `HTTP ${r.status}`);
  return body;
}

// Wall-clock time in the configured time zone -> RFC3339 instant (handles EET/EEST without a tz library).
function localToISO(date, hm) {
  const guess = new Date(`${date}T${hm}:00Z`);
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(guess);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  const asIfUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return new Date(guess.getTime() - (asIfUtc - guess.getTime())).toISOString();
}

async function listOwn(timeMin, timeMax) {
  const out = [];
  let pageToken = '';
  do {
    const q = new URLSearchParams({ privateExtendedProperty: 'rehabApp=1', singleEvents: 'true', maxResults: '250', timeMin, timeMax, ...(pageToken ? { pageToken } : {}) });
    const r = await api(`${API}?${q}`);
    out.push(...(r.items || []));
    pageToken = r.nextPageToken || '';
  } while (pageToken);
  return out;
}

// events: [{ date, start, end?, summary, location, description }]; no end = event at the start time only; returns { added, skipped }.
export async function addEvents(events, reminderMinutes, colorId = '') {
  let added = 0, skipped = 0;
  const dates = [...new Set(events.map((e) => e.date))];
  const existing = [];
  for (const d of dates) existing.push(...(await listOwn(localToISO(d, '00:00'), localToISO(d, '23:59'))));
  for (const e of events) {
    const startISO = localToISO(e.date, e.start);
    // The same receipt scanned twice: same start time and the same (or nearly the same, if re-read differently) name.
    const dup = existing.some((x) => new Date(x.start?.dateTime).getTime() === new Date(startISO).getTime() && similarity(x.summary || '', e.summary) >= 0.6);
    if (dup) { skipped++; continue; }
    await api(API, {
      method: 'POST',
      body: JSON.stringify({
        summary: e.summary,
        location: e.location || undefined,
        description: `${e.description || ''}\n\n${APP_MARKER}`.trim(),
        start: { dateTime: `${e.date}T${e.start}:00`, timeZone: TIMEZONE },
        end: { dateTime: `${e.date}T${e.end || e.start}:00`, timeZone: TIMEZONE },
        reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: reminderMinutes }] },
        ...(colorId ? { colorId } : {}),
        extendedProperties: { private: { rehabApp: '1' } },
      }),
    });
    added++;
    existing.push({ summary: e.summary, start: { dateTime: startISO } });
  }
  return { added, skipped };
}

// RFC3339 instant -> { date: 'YYYY-MM-DD', time: 'HH:MM' } in the configured time zone.
function toLocal(iso) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

// This app's events that have not ended yet (next ~13 months), sorted: the list shown on the main screen.
export async function listUpcoming() {
  const now = new Date();
  const items = await listOwn(now.toISOString(), new Date(now.getTime() + 400 * 864e5).toISOString());
  return items.filter((x) => x.start?.dateTime && x.status !== 'cancelled').map((x) => {
    const s = toLocal(x.start.dateTime), e = x.end?.dateTime ? toLocal(x.end.dateTime) : null;
    return { id: x.id, date: s.date, start: s.time, end: e && e.time !== s.time ? e.time : '', summary: x.summary || '', location: x.location || '', link: x.htmlLink || '' };
  }).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}

// Delete one of this app's events. Without an id (added but not synced yet) it is found by day, time and name.
// Already gone from the calendar counts as deleted.
export async function deleteEvent(e) {
  let id = e.id;
  if (!id) {
    const startISO = localToISO(e.date, e.start);
    const day = await listOwn(localToISO(e.date, '00:00'), localToISO(e.date, '23:59'));
    id = day.find((x) => new Date(x.start?.dateTime).getTime() === new Date(startISO).getTime() && similarity(x.summary || '', e.summary) >= 0.6)?.id;
    if (!id) return false;
  }
  try { await api(`${API}/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
  catch (err) { if (!/not found|deleted|HTTP 404|HTTP 410/i.test(err.message)) throw err; }
  return true;
}

// Give this app's upcoming events another colour ('' = the calendar's own colour). Returns how many changed.
export async function recolorUpcoming(colorId) {
  const now = new Date();
  const items = await listOwn(now.toISOString(), new Date(now.getTime() + 400 * 864e5).toISOString());
  for (const x of items) await api(`${API}/${encodeURIComponent(x.id)}`, { method: 'PATCH', body: JSON.stringify({ colorId: colorId || null }) });
  return items.length;
}

// Delete all of this app's events that have not ended yet. Returns how many.
export async function deleteAllUpcoming() {
  const now = new Date();
  const items = await listOwn(now.toISOString(), new Date(now.getTime() + 400 * 864e5).toISOString());
  for (const x of items) {
    try { await api(`${API}/${encodeURIComponent(x.id)}`, { method: 'DELETE' }); }
    catch (err) { if (!/not found|deleted|HTTP 404|HTTP 410/i.test(err.message)) throw err; }
  }
  return items.length;
}

// Delete this app's events that have already ended (looks back one year).
export async function cleanupPast() {
  const now = new Date();
  const from = new Date(now.getTime() - 365 * 864e5);
  const past = (await listOwn(from.toISOString(), now.toISOString())).filter((x) => x.end?.dateTime && new Date(x.end.dateTime) <= now);
  for (const x of past) await api(`${API}/${encodeURIComponent(x.id)}`, { method: 'DELETE' });
  return past.length;
}
