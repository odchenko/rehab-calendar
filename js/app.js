import { t, applyI18n } from './i18n.js';
import { store } from './store.js';
import { readReceipt } from './ocr.js';
import { snapProcedure, trustedNames, similarity } from './parser.js';
import { readWithAI } from './ai.js';
import * as gcal from './gcal.js';
import { buildIcs } from './ics.js';
import { DEFAULT_KEYWORDS, KEYWORD_KINDS, normalizeKeywords } from './general.js';
import { GOOGLE_CLIENT_ID, REMINDER_MINUTES, DEFAULT_AI_MODEL, APP_VERSION } from '../config.js';

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k);
  return e;
};

const settings = () => ({
  clientId: GOOGLE_CLIENT_ID || store.get('clientId', ''),
  reminder: store.get('reminder', REMINDER_MINUTES),
  aiKey: store.get('aiKey', ''),
  aiModel: store.get('aiModel', DEFAULT_AI_MODEL),
  aiAuto: store.get('aiAuto', false), // read every new photo with AI first (needs a key)
  color: store.get('color', '2'), // Google Calendar colorId for new events ('' = calendar colour)
  aiTranslate: store.get('aiTranslate', true), // AI: event names translated, original kept in the description
  aiLang: store.get('aiLang', 'English') || 'English', // the language event names are translated into
});
// Remembered translations / calendar names, one set per language ('translations' = English, as before).
const trKey = () => { const l = settings().aiLang.trim().toLowerCase(); return l === 'english' ? 'translations' : `translations:${l}`; };
// Google Calendar's event colours (colorId -> name, swatch).
const COLORS = [['', 'Calendar colour', ''], ['2', 'Sage', '#33b679'], ['10', 'Basil', '#0b8043'], ['7', 'Peacock', '#039be5'], ['9', 'Blueberry', '#3f51b5'],
  ['1', 'Lavender', '#7986cb'], ['3', 'Grape', '#8e24aa'], ['4', 'Flamingo', '#e67c73'], ['11', 'Tomato', '#d50000'], ['6', 'Tangerine', '#f4511e'],
  ['5', 'Banana', '#f6bf26'], ['8', 'Graphite', '#616161']];
const known = () => ({ knownProcedures: store.get('procs', []), knownAddresses: store.get('addrs', []), keywords: normalizeKeywords(store.get('keywords', DEFAULT_KEYWORDS)) });

/** @type {{id:number,file:File,url:string,status:string,progress:number,error?:string,data?:any}[]} */
const receipts = [];
let nextId = 1;
let queue = Promise.resolve(); // OCR one photo at a time (phones have little memory)

function msg(text, kind = '', target = $('#globalMsg')) {
  target.hidden = !text;
  target.textContent = text || '';
  target.className = `msg ${kind}`;
}

// ---------- photos in ----------
function addFiles(files) {
  msg('', '', $('#globalMsg')); // the last "added" result is old news now
  for (const file of files) {
    if (!file.type.startsWith('image/') && !/\.(jpe?g|png|heic|heif|webp)$/i.test(file.name)) continue;
    const r = { id: nextId++, file, url: URL.createObjectURL(file), status: 'queued', progress: 0 };
    receipts.push(r);
    readNew(r);
  }
  render();
}

// Samsung/iPhone "high efficiency" photos (.heic) can't be decoded by Chrome: convert them to JPEG on the device.
async function ensureDecodable(r) {
  try { (await createImageBitmap(r.file)).close?.(); return; } catch { /* not decodable natively */ }
  r.status = 'converting'; r.progress = 0.02; updateStatus(r);
  const { heicTo, isHeic } = await import('../vendor/heic-to.js');
  if (!(await isHeic(r.file))) throw new Error('unsupported image format');
  const jpeg = await heicTo({ blob: r.file, type: 'image/jpeg', quality: 0.92 });
  r.file = new File([jpeg], r.file.name.replace(/\.(heic|heif)$/i, '') + '.jpg', { type: 'image/jpeg' });
  URL.revokeObjectURL(r.url);
  r.url = URL.createObjectURL(r.file);
  const img = document.querySelector(`[data-rid="${r.id}"] .thumb`);
  if (img) img.src = r.url;
}

// New photos: AI first when the user turned that on (falls back to on-device reading if AI fails), else on-device.
function readNew(r) {
  const s = settings();
  if (s.aiKey && s.aiAuto) runAi(r, { fallback: true }); else runOcr(r);
}

function runOcr(r) {
  r.status = 'queued'; r.error = undefined; r.progress = 0;
  queue = queue.then(async () => {
    if (!receipts.includes(r)) return;
    try {
      await ensureDecodable(r);
      r.data = await readReceipt(r.file, { ...known(), onStatus: (key, p) => { r.status = key; if (p != null) r.progress = p; updateStatus(r); } });
      if (!r.data.address && !r.data.source) r.data.address = store.get('addrs', [])[0] || ''; // built-in receipt format: the clinic's address
      r.status = 'done';
      snapBatchNames();
    } catch (e) {
      console.error(e);
      r.status = 'failed'; r.error = String(e?.message || e);
    }
    render();
  });
}

function runAi(r, { fallback = false } = {}) {
  const s = settings();
  r.status = 'queued'; r.error = undefined; r.aiError = undefined; r.progress = 0;
  queue = queue.then(async () => {
    if (!receipts.includes(r)) return;
    try {
      await ensureDecodable(r);
      r.status = 'readingAi'; render();
      r.data = await readWithAI(r.file, { key: s.aiKey, model: s.aiModel, translate: s.aiTranslate, lang: s.aiLang, ...known() });
      useSameTranslations(r.data);
      r.status = 'done';
    } catch (e) {
      console.error(e);
      if (fallback) { r.aiError = t('errAi') + (e?.message || e); render(); runOcr(r); return; }
      r.status = 'failed'; r.error = t('errAi') + (e?.message || e);
    }
    render();
  });
  render();
}

// Garbled procedure names (curled paper, OCR) -> the same name read cleanly on other receipts of this batch
// or confirmed earlier. Names the user typed are never changed.
function snapBatchNames() {
  const done = receipts.filter((r) => r.data && r.data.source !== 'ai');
  // Addresses too: the one read identically on several receipts (or confirmed earlier) wins over a misread copy.
  const addrs = trustedNames(store.get('addrs', []), done.map((r) => r.data.address));
  for (const r of done) {
    const a = r.data.address;
    if (r.data.addressEdited || !a || addrs.includes(a)) continue;
    const best = addrs.map((k) => [similarity(a, k), k]).sort((x, y) => y[0] - x[0])[0];
    if (best && best[0] >= 0.7) r.data.address = best[1];
  }
  const canon = trustedNames(store.get('procs', []), done.flatMap((r) => r.data.items.map((it) => it.original || it.procedure)));
  for (const r of done) for (const it of r.data.items) {
    if (it.edited || it.original || canon.includes(it.procedure)) continue;
    const s = snapProcedure(it.procedure, canon);
    if (s.snapped) { it.procedure = s.name; it.flags.procedure = !s.sure; }
  }
  // Names the user gave a calendar title in Remembered names: use the title, keep the name read.
  const tr = store.get(trKey(), {});
  for (const r of done) for (const it of r.data.items) {
    if (it.edited || it.original) continue;
    const title = tr[it.procedure.trim().toLowerCase()];
    if (title && title !== it.procedure) { it.original = it.procedure; it.procedure = title; }
  }
}

// The AI may word one translation differently on another photo ("5 sessions" / "5 times"): keep the first one.
function useSameTranslations(d) {
  const tr = store.get(trKey(), {});
  for (const it of d.items) {
    if (!it.original) continue;
    const k = it.original.toLowerCase();
    if (tr[k]) it.procedure = tr[k]; else tr[k] = it.procedure;
  }
  store.set(trKey(), tr);
}

// ---------- render ----------
function updateStatus(r) {
  const card = document.querySelector(`[data-rid="${r.id}"]`);
  if (!card) return render();
  $('.status-text', card).textContent = statusText(r);
  const bar = $('.progress > i', card);
  if (bar) bar.style.width = `${Math.round(r.progress * 100)}%`;
}

function statusText(r) {
  if (r.status === 'done' && r.added) return t('inCalendar');
  if (r.status === 'done') return (r.data?.source === 'ai' ? t('readDoneAi') : t('readDone')) + (r.aiError ? ` — ${r.aiError}` : '');
  if (r.status === 'failed') return `${t('readFailed')}${r.error ? ` (${r.error})` : ''}`;
  if (r.status === 'queued') return t('reading');
  return t(r.status);
}

function render() {
  const root = $('#receipts');
  root.replaceChildren(...receipts.map(renderCard));
  $('#actionBar').hidden = !receipts.some((r) => r.data);
  refreshCount();
}

function input(value, { flag, type = 'text', onchange, list, label, cls = '' }) {
  const i = el('input', { type, value: value || '', class: flag ? 'flag' : '', list, 'aria-label': label });
  i.addEventListener('input', () => { i.classList.remove('flag'); onchange(i.value); refreshCount(); });
  return el('label', { class: cls }, el('span', {}, label), i);
}

// Receipts already added to Google count no more: the button then says so and stays off until something new comes.
function refreshCount() {
  const n = allEvents().length, all = allEvents({ includeAdded: true }).length;
  $('#addGoogleBtn').textContent = !n && all ? t('allAdded') : t('addToGoogle', n);
  $('#addGoogleBtn').disabled = !n;
  $('#icsBtn').disabled = !all;
}

function renderCard(r) {
  const busy = !['done', 'failed'].includes(r.status);
  const s = settings();
  const head = el('div', { class: 'card-head' },
    el('img', { class: 'thumb', src: r.url, alt: '', onclick: () => { $('#photoBig').src = r.url; $('#photoDlg').showModal(); } }),
    el('div', { class: 'card-status' },
      el('div', { class: 'name' }, r.file.name || 'photo'),
      el('div', { class: r.added ? 'status-text added' : 'status-text muted' }, statusText(r)),
      busy ? el('div', { class: 'progress' }, el('i', { style: `width:${Math.round(r.progress * 100)}%` })) : null,
      el('div', { class: 'card-btns' },
        el('button', { type: 'button', disabled: busy, onclick: () => { r.aiError = undefined; runOcr(r); render(); } }, t('reread')),
        s.aiKey ? el('button', { type: 'button', disabled: busy, onclick: () => runAi(r) }, t('readAi')) : null,
        el('button', { type: 'button', onclick: () => { receipts.splice(receipts.indexOf(r), 1); URL.revokeObjectURL(r.url); render(); } }, t('remove')),
      ),
    ),
  );
  const card = el('article', { class: 'card', 'data-rid': r.id }, head);
  // A date or time picked: redraw so a row that is (no longer) in the past shows it.
  card.addEventListener('change', (e) => { if (['date', 'time'].includes(e.target.type)) render(); });
  // Changing a receipt that was already added makes it addable again (capture: runs before the count refresh).
  card.addEventListener('input', () => { if (r.added) { r.added = false; const st = $('.status-text', card); st.className = 'status-text muted'; st.textContent = statusText(r); } }, true);
  if (!r.data) return card;
  const d = r.data;
  card.append(el('p', { class: 'muted' }, t('reviewHint')));
  card.append(el('div', { class: 'fields' },
    d.multiDate ? null : input(d.date, { type: 'date', flag: d.flags?.date, label: t('date'), onchange: (v) => (d.date = v) }),
    input(d.address, { flag: !d.address, label: t('location'), list: 'addrList', onchange: (v) => { d.address = v; d.addressEdited = true; } }),
  ));
  const items = el('div', { class: 'items' });
  if (!d.items.length) items.append(el('p', { class: 'muted' }, t('noItems')));
  d.items.forEach((it, k) => {
    const past = isPast(d.multiDate ? it.date : d.date, it);
    items.append(el('div', { class: `${d.multiDate ? 'item dated' : 'item'}${past ? ' past' : ''}` },
      d.multiDate ? input(it.date, { type: 'date', flag: it.flags?.date, label: t('date'), cls: 'f-date', onchange: (v) => (it.date = v) }) : null,
      input(it.start, { type: 'time', flag: it.flags?.start, label: t('start'), cls: 'f-start', onchange: (v) => (it.start = v) }),
      input(it.end, { type: 'time', flag: it.flags?.end, label: t('end'), cls: 'f-end', onchange: (v) => (it.end = v) }),
      input(it.procedure, { flag: it.flags?.procedure, label: t('procedure'), list: 'procList', cls: 'proc', onchange: (v) => { it.procedure = v; it.edited = true; } }),
      el('button', { type: 'button', class: 'del', title: t('delRow'), 'aria-label': t('delRow'), onclick: () => { d.items.splice(k, 1); render(); } }, '×'),
      past ? el('p', { class: 'past-note' }, t('pastRow')) : null,
    ));
  });
  card.append(items);
  card.append(el('button', {
    type: 'button', class: 'secondary add-row',
    onclick: () => {
      const last = d.items[d.items.length - 1];
      r.added = false;
      d.items.push({ date: last?.date || d.date || '', start: '', end: '', procedure: '', flags: { start: true, procedure: true } });
      render();
    },
  }, t('addRow')));
  return card;
}

function renderDatalists() {
  for (const [id, key] of [['procList', 'procs'], ['addrList', 'addrs']]) {
    let dl = document.getElementById(id);
    if (!dl) { dl = el('datalist', { id }); document.body.append(dl); }
    dl.replaceChildren(...store.get(key, []).map((v) => el('option', { value: v })));
  }
}

// ---------- events out ----------
function allEvents({ includeAdded = false } = {}) {
  const out = [];
  // Clinic phones: from this receipt, else another photo, else remembered from earlier receipts.
  const anyPhones = receipts.find((r) => r.data?.phones?.length)?.data.phones || store.get('phones', []);
  for (const r of receipts) {
    if (!r.data || (r.added && !includeAdded)) continue;
    const d = r.data;
    const receipt = !d.source; // the built-in receipt format (not AI, not the general reader)
    const phones = d.phones?.length ? d.phones : receipt ? anyPhones : [];
    for (const it of d.items) {
      const date = d.multiDate ? it.date : d.date;
      if (!rowOk(date, it) || isPast(date, it)) continue;
      const desc = [
        d.blockStart && d.blockEnd ? `${t('visit')}: ${d.blockStart}–${d.blockEnd}` : '',
        it.notes || '',
        it.original && !String(it.notes || '').includes(it.original) ? `${t('originalName')}: ${it.original}` : '',
        phones.length ? `${receipt ? t('descCancel') : t('phones')}: ${phones.join(', ')}` : '',
      ].filter(Boolean).join('\n');
      out.push({ date, start: it.start, end: it.end || '', summary: it.procedure.trim(), location: d.address || (receipt ? store.get('addrs', [])[0] || '' : ''), description: desc });
    }
  }
  // Same procedure from two photos of the same receipt -> once.
  const seen = new Set();
  return out.filter((e) => { const k = `${e.date} ${e.start} ${e.summary}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

// End time is optional (most receipts print only the start); if given it must be after the start.
const rowOk = (date, it) => !!(date && it.start && it.procedure.trim() && (!it.end || it.end > it.start));
// A row whose date/time has already passed is not added (it would be removed again by the past-events cleanup).
const isPast = (date, it) => !!(date && it.start && `${date}T${it.end || it.start}` <= nowLocal());
const pastRows = () => receipts.filter((r) => r.data && !r.added).flatMap((r) => r.data.items.filter((it) => isPast(r.data.multiDate ? it.date : r.data.date, it))).length;
const incompleteReceipt = (r) => r.data.items.some((it) => { const date = r.data.multiDate ? it.date : r.data.date; return !rowOk(date, it) && !isPast(date, it); });
function incomplete() {
  return receipts.some((r) => r.data && !r.added && incompleteReceipt(r));
}

function rememberConfirmed(events) {
  const tr = store.get(trKey(), {});
  for (const r of receipts) for (const it of r.data?.items || []) if (it.original && it.procedure.trim()) tr[it.original.toLowerCase()] = it.procedure.trim();
  store.set(trKey(), tr);
  store.remember('procs', receipts.flatMap((r) => (r.data?.items || []).map((it) => it.original || it.procedure)));
  store.remember('addrs', events.map((e) => e.location));
  store.remember('phones', receipts.flatMap((r) => r.data?.phones || []), 4);
  renderDatalists();
}

async function addToGoogle() {
  const skippedPast = pastRows();
  const events = allEvents();
  if (!events.length) return;
  const bar = $('#barMsg');
  if (incomplete()) return msg(t('invalid'), 'error', bar);
  const s = settings();
  if (!s.clientId) return msg(t('needClientId'), 'error', bar);
  const btn = $('#addGoogleBtn');
  btn.disabled = true;
  msg(t('adding'), '', bar);
  try {
    await gcal.signIn(s.clientId);
    const { added, skipped } = await gcal.addEvents(events, +s.reminder || REMINDER_MINUTES, s.color);
    rememberConfirmed(events);
    for (const r of receipts) if (r.data && !incompleteReceipt(r)) r.added = true;
    let text = t('added', added, skipped);
    if (skippedPast) text += ' ' + t('notAddedPast', skippedPast);
    addToUpcoming(events);
    try { const n = await gcal.cleanupPast(); if (n) text += ' ' + t('cleaned', n); } catch (e) { console.warn('cleanup', e); }
    try { await syncUpcoming(); } catch (e) { console.warn('sync', e); }
    // Added photos are no longer needed: clear them and show the result above the upcoming list.
    for (const r of receipts.filter((x) => x.added)) { receipts.splice(receipts.indexOf(r), 1); URL.revokeObjectURL(r.url); }
    msg('', '', bar);
    render();
    const box = $('#globalMsg');
    msg(text, 'ok', box);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    $('#listBtn').animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 600, iterations: 2 });
    const first = events.map((e) => e.date).sort()[0];
    box.append(' ', el('button', { type: 'button', class: 'linkish', onclick: () => $('#listBtn').click() }, t('showList')), ' · ');
    box.append(el('a', { href: `https://calendar.google.com/calendar/r/day/${first.replace(/-/g, '/')}`, target: '_blank', rel: 'noopener' }, t('openCalendar')));
  } catch (e) {
    console.error(e);
    msg(t('errGoogle') + (e?.message || e), 'error', bar);
    refreshCount();
  }
}

function downloadIcs() {
  const events = allEvents({ includeAdded: true });
  if (!events.length) return;
  if (incomplete()) return msg(t('invalid'), 'error');
  const blob = new Blob([buildIcs(events, +settings().reminder || REMINDER_MINUTES)], { type: 'text/calendar;charset=utf-8' });
  const a = el('a', { href: URL.createObjectURL(blob), download: `rehab-${events.map((e) => e.date).sort()[0]}.ics` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  rememberConfirmed(events);
}

// ---------- upcoming list (kept on this phone, synced from Google Calendar) ----------
const nowLocal = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
const notPast = (e) => `${e.date}T${e.end || e.start}` > nowLocal();

function saveUpcoming(list, synced) {
  store.set('upcoming', list.filter(notPast).map(({ id, date, start, end, summary, location }) => ({ id, date, start, end, summary, location })));
  if (synced) store.set('syncedAt', new Date().toISOString());
  renderUpcoming();
}
// After adding: put the new events in the list right away (Google sync below replaces it with the calendar's view).
function addToUpcoming(events) {
  const key = (e) => `${e.date} ${e.start} ${e.summary}`;
  const cur = store.get('upcoming', []), have = new Set(cur.map(key));
  saveUpcoming([...cur, ...events.filter((e) => !have.has(key(e)))].sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)), false);
}
async function syncUpcoming() {
  saveUpcoming(await gcal.listUpcoming(), true);
}

function renderUpcoming() {
  const list = store.get('upcoming', []).filter(notPast);
  const at = store.get('syncedAt', '');
  $('#listCount').hidden = !list.length;
  $('#deleteAllBtn').hidden = !list.length;
  $('#listCount').textContent = list.length > 99 ? '99+' : String(list.length);
  $('#syncInfo').textContent = at ? t('syncedAt', new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })) : t('notSynced');
  const days = new Map();
  for (const e of list) { if (!days.has(e.date)) days.set(e.date, []); days.get(e.date).push(e); }
  const fmt = (d) => new Date(`${d}T12:00`).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  $('#upcomingList').replaceChildren(...(list.length ? [...days].flatMap(([d, evs]) => [
    el('h3', {}, fmt(d)),
    el('ul', {}, evs.map((e) => el('li', {},
      el('span', { class: 'tm' }, e.end ? `${e.start}–${e.end}` : e.start),
      el('span', { class: 'ev-name' }, e.summary),
      el('button', { type: 'button', class: 'ev-del', title: t('deleteEvent'), 'aria-label': t('deleteEvent'), onclick: (ev) => onDeleteEvent(e, ev.currentTarget) }, t('delete'))))),
  ]) : [el('p', { class: 'muted' }, t('nothingUpcoming'))]));
}

// Remove an event from Google Calendar and from this list (asks first: it cannot be undone from the app).
async function onDeleteEvent(e, btn) {
  if (!confirm(t('confirmDelete', `${e.date} ${e.start} ${e.summary}`))) return;
  const s = settings();
  if (!s.clientId) return msg(t('needClientId'), 'error', $('#upcomingMsg'));
  btn.disabled = true;
  try {
    await gcal.signIn(s.clientId);
    await gcal.deleteEvent(e);
    const key = (x) => `${x.date} ${x.start} ${x.summary}`;
    saveUpcoming(store.get('upcoming', []).filter((x) => key(x) !== key(e)), false);
    msg(t('deleted'), 'ok', $('#upcomingMsg'));
  } catch (err) {
    console.error(err);
    btn.disabled = false;
    msg(t('errGoogle') + (err?.message || err), 'error', $('#upcomingMsg'));
  }
}

async function onDeleteAll() {
  const n = store.get('upcoming', []).filter(notPast).length;
  if (!n || !confirm(t('confirmDeleteAll', n))) return;
  const s = settings(), btn = $('#deleteAllBtn');
  if (!s.clientId) return msg(t('needClientId'), 'error', $('#upcomingMsg'));
  btn.disabled = true;
  try {
    await gcal.signIn(s.clientId);
    const gone = await gcal.deleteAllUpcoming();
    saveUpcoming([], true);
    msg(t('deletedAll', gone), 'ok', $('#upcomingMsg'));
  } catch (e) { console.error(e); msg(t('errGoogle') + (e?.message || e), 'error', $('#upcomingMsg')); }
  finally { btn.disabled = false; }
}

async function onSyncClick() {
  const s = settings(), btn = $('#syncBtn');
  if (!s.clientId) return msg(t('needClientId'), 'error');
  btn.disabled = true; btn.textContent = t('syncing');
  try { await gcal.signIn(s.clientId); await syncUpcoming(); msg('', ''); } catch (e) { console.error(e); msg(t('errGoogle') + (e?.message || e), 'error'); }
  finally { btn.disabled = false; btn.textContent = t('sync'); }
}

// ---------- settings ----------
function openSettings() {
  const s = settings();
  $('#setReminder').value = s.reminder;
  $('#setClientId').value = store.get('clientId', '') || GOOGLE_CLIENT_ID;
  $('#setClientId').disabled = !!GOOGLE_CLIENT_ID;
  $('#setAiKey').value = s.aiKey;
  $('#setAiModel').value = s.aiModel;
  $('#setAiAuto').checked = s.aiAuto;
  $('#setAiTranslate').checked = s.aiTranslate;
  $('#setAiLang').value = s.aiLang;
  $('#colorPick').replaceChildren(...COLORS.map(([id, name, hex]) => el('label', { title: name },
    el('input', { type: 'radio', name: 'evColor', value: id, checked: id === s.color, 'aria-label': id ? name : t('colorDefault') }),
    el('span', { class: id ? '' : 'none', style: hex ? `background:${hex}` : false }))));
  renderLearnedCount();
  msg('', '', $('#settingsMsg'));
  $('#settingsDlg').showModal();
}

function renderLearnedCount() {
  $('#learnedInfo').textContent = t('learnedCount', store.get('procs', []).length, store.get('addrs', []).length);
}

// ---------- remembered names ----------
// The phone matches what it reads to these names; a name can carry the title the event gets in the calendar.
const delBtn = () => el('button', { type: 'button', class: 'del', title: t('delete'), 'aria-label': t('delete'), onclick: (e) => e.currentTarget.parentElement.remove() }, '×');
const nameRow = (name, title) => el('div', { class: 'name-row' },
  el('div', { class: 'name-fields' },
    el('label', {}, el('span', {}, t('nameAsRead')), el('input', { type: 'text', class: 'n-name', value: name, spellcheck: 'false' })),
    el('label', {}, el('span', {}, t('nameInCalendar')), el('input', { type: 'text', class: 'n-title', value: title, placeholder: t('sameAsRead') }))),
  delBtn());
const addrRow = (a) => el('div', { class: 'name-row' },
  el('input', { type: 'text', class: 'n-addr', value: a, placeholder: t('location'), 'aria-label': t('location'), spellcheck: 'false' }),
  delBtn());

function renderKeywords(kw) {
  $('#kwFields').replaceChildren(...KEYWORD_KINDS.map((k) => el('label', {}, el('span', {}, t('kw_' + k)),
    el('input', { type: 'text', 'data-kw': k, value: kw[k].join(', '), spellcheck: 'false', autocomplete: 'off' }))));
}

function openNames() {
  renderKeywords(normalizeKeywords(store.get('keywords', DEFAULT_KEYWORDS)));
  const tr = store.get(trKey(), {});
  $('#nameRows').replaceChildren(...store.get('procs', []).map((n) => nameRow(n, tr[n.toLowerCase()] || '')));
  $('#addrRows').replaceChildren(...store.get('addrs', []).map(addrRow));
  msg('', '', $('#namesMsg'));
  $('#namesDlg').showModal();
}

function saveNames(e) {
  e.preventDefault();
  const kw = Object.fromEntries([...$('#kwFields').querySelectorAll('input')].map((i) => [i.dataset.kw, i.value.split(',').map((x) => x.trim()).filter(Boolean)]));
  if (kw.months.length !== 12) return msg(t('kwMonths'), 'error', $('#namesMsg'));
  store.set('keywords', kw);
  const uniq = (xs) => [...new Map(xs.filter(Boolean).map((x) => [x.toLowerCase(), x])).values()];
  const rows = [...$('#nameRows').children].map((r) => [r.querySelector('.n-name').value.trim(), r.querySelector('.n-title').value.trim()]).filter(([n]) => n);
  const oldNames = new Set(store.get('procs', []).map((n) => n.toLowerCase()));
  // Keep translations of names that are not in this list (none normally); replace the rest with what is on screen.
  const tr = Object.fromEntries(Object.entries(store.get(trKey(), {})).filter(([k]) => !oldNames.has(k)));
  for (const [n, title] of rows) if (title && title !== n) tr[n.toLowerCase()] = title;
  store.set('procs', uniq(rows.map(([n]) => n)));
  store.set('addrs', uniq([...$('#addrRows').querySelectorAll('.n-addr')].map((i) => i.value.trim())));
  store.set(trKey(), tr);
  renderDatalists(); renderLearnedCount();
  $('#namesDlg').close();
  msg(t('namesSaved'), 'ok', $('#settingsMsg'));
}

async function saveSettings() {
  const oldColor = settings().color;
  const newColor = $('#colorPick input:checked')?.value ?? oldColor;
  store.set('color', newColor);
  store.set('reminder', Math.max(0, parseInt($('#setReminder').value, 10) || REMINDER_MINUTES));
  if (!GOOGLE_CLIENT_ID) store.set('clientId', $('#setClientId').value.trim());
  store.set('aiKey', $('#setAiKey').value.trim());
  store.set('aiModel', $('#setAiModel').value.trim() || DEFAULT_AI_MODEL);
  store.set('aiAuto', $('#setAiAuto').checked);
  store.set('aiTranslate', $('#setAiTranslate').checked);
  store.set('aiLang', $('#setAiLang').value.trim() || 'English');
  applyI18n();
  render();
  // New colour: repaint the events already in the calendar too.
  if (newColor !== oldColor && store.get('upcoming', []).length && settings().clientId) {
    try { await gcal.signIn(settings().clientId); msg(t('recolored', await gcal.recolorUpcoming(newColor)), 'ok'); }
    catch (e) { console.error(e); msg(t('errGoogle') + (e?.message || e), 'error'); }
  }
}


// ---------- wire up ----------
// Photos shared into the app (see receiveShare in sw.js).
let takingShared = false; // no automatic reload for a new version while shared photos are being picked up
async function takeSharedPhotos() {
  if (!new URLSearchParams(location.search).has('shared') || !('caches' in window)) return;
  takingShared = true;
  try {
    const cache = await caches.open('share-inbox');
    const reqs = await cache.keys(), files = [];
    for (const req of reqs) {
      const res = await cache.match(req);
      const blob = await res.blob();
      files.push(new File([blob], decodeURIComponent(res.headers.get('X-Name') || 'photo.jpg'), { type: blob.type || 'image/jpeg' }));
    }
    if (files.length) addFiles(files);
    else {
      const q = new URLSearchParams(location.search);
      msg(t('shareNothing', q.get('shared'), q.get('fields'), q.get('err') || ''), 'error');
    }
    for (const req of reqs) await cache.delete(req); // only once they are on screen
    history.replaceState(null, '', location.pathname);
  } finally { takingShared = false; }
}

function init() {
  applyI18n();
  renderDatalists();
  render();
  renderUpcoming();
  takeSharedPhotos().catch(console.warn);
  $('#appVer').textContent = APP_VERSION;
  setInterval(renderUpcoming, 60_000); // past procedures drop off the list
  $('#syncBtn').addEventListener('click', onSyncClick);
  $('#deleteAllBtn').addEventListener('click', onDeleteAll);
  $('#listBtn').addEventListener('click', () => { renderUpcoming(); msg('', '', $('#upcomingMsg')); $('#upcomingDlg').showModal(); });
  $('#fileInput').addEventListener('change', (e) => { addFiles([...e.target.files]); e.target.value = ''; });
  document.addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length) addFiles(f); });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => { e.preventDefault(); addFiles([...(e.dataTransfer?.files || [])]); });
  $('#settingsBtn').addEventListener('click', openSettings);
  $('#saveSettings').addEventListener('click', saveSettings);
  $('#addGoogleBtn').addEventListener('click', addToGoogle);
  $('#icsBtn').addEventListener('click', downloadIcs);
  $('#forgetBtn').addEventListener('click', () => {
    if (!confirm(t('confirmForget'))) return;
    store.set('procs', []); store.set('addrs', []);
    for (const k of Object.keys(localStorage)) if (k.startsWith('rehabcal.translations')) localStorage.removeItem(k);
    renderDatalists(); renderLearnedCount(); msg(t('forgotten'), 'ok', $('#settingsMsg'));
  });
  $('#editNamesBtn').addEventListener('click', openNames);
  $('#addNameBtn').addEventListener('click', () => { $('#nameRows').append(nameRow('', '')); $('#nameRows').lastElementChild.querySelector('input').focus(); });
  $('#addAddrBtn').addEventListener('click', () => { $('#addrRows').append(addrRow('')); $('#addrRows').lastElementChild.querySelector('input').focus(); });
  $('#saveNames').addEventListener('click', saveNames);
  $('#kwResetBtn').addEventListener('click', () => renderKeywords(DEFAULT_KEYWORDS));
  $('#signInBtn').addEventListener('click', async () => {
    const id = $('#setClientId').value.trim() || settings().clientId;
    if (!id) return msg(t('needClientId'), 'error', $('#settingsMsg'));
    if (!GOOGLE_CLIENT_ID) store.set('clientId', id);
    try { await gcal.signIn(id); msg('✓', 'ok', $('#settingsMsg')); } catch (e) { msg(t('errGoogle') + e.message, 'error', $('#settingsMsg')); }
  });
  $('#cleanupBtn').addEventListener('click', async () => {
    const id = $('#setClientId').value.trim() || settings().clientId;
    if (!id) return msg(t('needClientId'), 'error', $('#settingsMsg'));
    try { await gcal.signIn(id); msg(t('cleaned', await gcal.cleanupPast()), 'ok', $('#settingsMsg')); } catch (e) { msg(t('errGoogle') + e.message, 'error', $('#settingsMsg')); }
  });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
      reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch(console.warn);
    // A new version took over: reload once to show it, unless photos are being worked on.
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !receipts.length && !takingShared) location.reload(); });
  }
}

init();
// Test hook (local dev only): lets automated checks feed a photo URL without a file picker.
if (['localhost', '127.0.0.1'].includes(location.hostname)) window.__rehab = { addFiles, receipts, allEvents };
