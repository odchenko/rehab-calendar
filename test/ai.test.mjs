// AI answer mapping on SYNTHETIC answers (no network).
import assert from 'node:assert/strict';
const { fromAiJson } = await import('../js/ai.js').catch(() => ({}));
const t = (name, fn) => { try { fn(); console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n', e.message); process.exitCode = 1; } };

t('receipt: one date, starts only, no invented ends', () => {
  const d = fromAiJson('```json\n{"events":[{"date":"2031-03-07","start":"9:00","end":"","title":"Proc A","location":"J. Pavyzdzio g. 12-4, Helsinki"},{"date":"2031-03-07","start":"09:30","end":"","title":"Proc B","location":""}],"phones":["+358 600 00000"]}\n```');
  assert.equal(d.date, '2031-03-07'); assert.equal(d.multiDate, false);
  assert.deepEqual(d.items.map((i) => [i.start, i.end, i.procedure]), [['09:00', '', 'Proc A'], ['09:30', '', 'Proc B']]);
  assert.equal(d.address, 'J. Pavyzdzio g. 12-4, Helsinki');
});

t('any document: several dates, explicit end kept, bad end dropped', () => {
  const d = fromAiJson('{"events":[{"date":"2031-04-02","start":"14:00","end":"14:45","title":"Прийом лікаря","notes":"каб. 12"},{"date":"2031-04-01","start":"10.15","end":"09:00","title":"Аналіз крові"}]}');
  assert.equal(d.multiDate, true); assert.equal(d.date, '');
  assert.deepEqual(d.items.map((i) => [i.date, i.start, i.end, i.procedure]), [['2031-04-01', '10:15', '', 'Аналіз крові'], ['2031-04-02', '14:00', '14:45', 'Прийом лікаря']]);
  assert.equal(d.items[1].notes, 'каб. 12');
});

t('translation: English name, original kept in the notes', () => {
  const j = '{"events":[{"date":"2031-03-07","start":"09:00","end":"","title":"Physiotherapie 5 Sitzungen","title_en":"Physiotherapy (5 sessions)","location":"","notes":""}]}';
  const d = fromAiJson(j, { translate: true });
  assert.equal(d.items[0].procedure, 'Physiotherapy (5 sessions)');
  assert.equal(d.items[0].original, 'Physiotherapie 5 Sitzungen');
  assert.match(d.items[0].notes, /Original: Physiotherapie 5 Sitzungen/);
  assert.equal(fromAiJson(j).items[0].procedure, 'Physiotherapie 5 Sitzungen');
});

t('a whole-visit range is not the end of a single event', () => {
  const d = fromAiJson('{"events":[{"date":"2031-03-07","start":"16:20","end":"17:00","title":"Massage","notes":"Visit 16:20 to 17:00"},{"date":"2031-03-08","start":"10:00","end":"10:45","title":"Doctor","notes":"Room 4"}]}');
  assert.deepEqual(d.items.map((i) => [i.start, i.end]), [['16:20', ''], ['10:00', '10:45']]);
});

t('translation into another language (title_tr), visit range in that language', () => {
  const d = fromAiJson('{"events":[{"date":"2031-03-07","start":"16:20","end":"17:00","title":"Physiotherapie","title_tr":"Фізіотерапія","notes":"Візит з 16:20 до 17:00"}]}', { translate: true });
  assert.equal(d.items[0].procedure, 'Фізіотерапія');
  assert.equal(d.items[0].end, '');
});
