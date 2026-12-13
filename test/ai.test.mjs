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
  const j = '{"events":[{"date":"2031-03-07","start":"09:00","end":"","title":"Vertikali vonia 5 kartai","title_en":"Vertical bath (5 sessions)","location":"","notes":""}]}';
  const d = fromAiJson(j, { translate: true });
  assert.equal(d.items[0].procedure, 'Vertical bath (5 sessions)');
  assert.equal(d.items[0].original, 'Vertikali vonia 5 kartai');
  assert.match(d.items[0].notes, /Original: Vertikali vonia 5 kartai/);
  assert.equal(fromAiJson(j).items[0].procedure, 'Vertikali vonia 5 kartai');
});
