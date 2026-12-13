// General reader tests on SYNTHETIC documents (made-up dates). Never paste real document text here.
import assert from 'node:assert/strict';
import { parseGeneral, findDates, findTimes, DEFAULT_KEYWORDS } from '../js/general.js';

const t = async (name, fn) => { try { await fn(); console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n', e.message); process.exitCode = 1; } };
const rows = (p) => p.items.map((i) => [i.date, i.start, i.end, i.procedure]);
const today = '2031-01-10';

t('English letter: label lines, name on the next line', () => {
  const p = parseGeneral(`Sunny Clinic
Address: 12 Example Street, Springfield
Appointment date: 14 March 2031
Time: 09:30
Physiotherapy
Time: 10:15
Massage
Printed 2031-01-02 08:00`, { today });
  assert.deepEqual(rows(p), [['2031-03-14', '09:30', '', 'Physiotherapy'], ['2031-03-14', '10:15', '', 'Massage']]);
  assert.equal(p.date, '2031-03-14'); assert.equal(p.multiDate, false);
  assert.equal(p.address, '12 Example Street, Springfield');
});

t('schedule: several days, names on the same line, end only when printed', () => {
  const p = parseGeneral(`Schedule
Mon 03.02.2031 10:00 - 10:45 Dentist
04.02.2031 2:30 pm Blood test
February 5, 2031 at 9.15 Eye doctor`, { today });
  assert.deepEqual(rows(p), [['2031-02-03', '10:00', '10:45', 'Dentist'], ['2031-02-04', '14:30', '', 'Blood test'], ['2031-02-05', '09:15', '', 'Eye doctor']]);
  assert.equal(p.multiDate, true);
});

t('whole-visit range above events is not an event', () => {
  const p = parseGeneral(`Date: 2031-03-07
Visit: 15:30 to 18:30
Time: 15:30
Bath
Time: 16:30
Exercise`, { today });
  assert.deepEqual(rows(p).map((r) => r.slice(1)), [['15:30', '', 'Bath'], ['16:30', '', 'Exercise']]);
  assert.equal(p.blockStart, '15:30'); assert.equal(p.blockEnd, '18:30');
});

t('keywords in another language', () => {
  const kw = { ...DEFAULT_KEYWORDS, date: ['termin'], time: ['uhrzeit'], range: ['bis'], months: ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'], ignore: ['gedruckt'] };
  const p = parseGeneral(`Termin: 14. März 2031
Uhrzeit: 9:00 bis 9:45 Krankengymnastik
Gedruckt am 01.01.2031 12:00`, { keywords: kw, today });
  assert.deepEqual(rows(p), [['2031-03-14', '09:00', '09:45', 'Krankengymnastik']]);
});

t('year missing: next such date', () => {
  assert.equal(findDates('on 5 Jan', DEFAULT_KEYWORDS.months, '2031-01-10')[0].iso, '2032-01-05');
  assert.equal(findDates('March 3rd', DEFAULT_KEYWORDS.months, '2031-01-10')[0].iso, '2031-03-03');
});

t('times: 24h, dots, am/pm, not dates', () => {
  assert.deepEqual(findTimes('9:05, 14.30, 2 pm, 12 am').map((x) => x.min), [545, 870, 840, 0]);
});
