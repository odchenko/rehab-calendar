// Parser tests on SYNTHETIC receipts (made-up dates/times). Never paste real receipt text here.
import assert from 'node:assert/strict';
import { parseReceipt, repairTime, mergeParses } from '../js/parser.js';

const t = (name, fn) => { try { fn(); console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n', e.message); process.exitCode = 1; } };
const rows = (p) => p.items.map((i) => [i.start, i.end, i.procedure]);

const clean = `UAB "Pavyzdine klinika"
Im. k. 123456789
J. Pavyzdzio g. 12 - 4, Helsinki
Priminimas
U.sakymo data: 2031-03-07
Laikas: 09:00 iki 11:00
U.sakymo laikas: 09:00
Magnetoterapija 10 kartu
U.sakymo laikas: 09:30
Masazas nugaros
U.sakymo laikas: 10:15
Kineziterapija grupine +laz
Jei negalesite atvykti, prasome ispeti ne veliau kaip pries 24 val.
telefonu +358 600 00000
Aciu, kad lankotes.
Nefiskalinis
Kvitas Nr. 999
2031-03-01`;

t('clean receipt', () => {
  const p = parseReceipt(clean);
  assert.equal(p.date, '2031-03-07');
  assert.equal(p.blockStart, '09:00'); assert.equal(p.blockEnd, '11:00');
  assert.equal(p.address, 'J. Pavyzdzio g. 12-4, Helsinki');
  assert.deepEqual(rows(p), [['09:00', '09:30', 'Magnetoterapija 10 kartu'], ['09:30', '10:15', 'Masazas nugaros'], ['10:15', '11:00', 'Kineziterapija grupine +laz']]);
  assert.ok(p.items.every((i) => !i.flags.start));
});

t('noisy OCR: diacritics, pipes, broken times, +1az', () => {
  const noisy = `| H. Pavyzdzio g. 1 - 2, Vienna
| Priminimas
| Užsakymo data: 2031-O3-07
| Laikas; 15:30 iki 18:30
© U.sakyno laikas:            15:30
A   Vonia 5 kartai
m U.sakymo laikas: į 6230
| Reabilitacija StimaWel +1az
" U,sakymo laikas: j 18.00
„m Reabilitacija MAS
CNN ed negalėsite atvykti, mame
Kvitas Nr, 4/56
2031-02-21`;
  const p = parseReceipt(noisy);
  assert.equal(p.date, '2031-03-07');
  assert.deepEqual(rows(p), [['15:30', '16:30', 'Vonia 5 kartai'], ['16:30', '18:00', 'Reabilitacija StimaWel +laz'], ['18:00', '18:30', 'Reabilitacija MAS']]);
  assert.equal(p.items[1].flags.start, true, 'repaired time is flagged for review');
});

t('unreadable time is guessed and flagged', () => {
  const p = parseReceipt(`Priminimas\nU.sakymo data: 2031-05-02\nLaikas: 10:40 iki 11:40\nU.sakymo laikas: 10:40\nProcedura A\nU.sakymo laikas; bay at allo\nProcedura B\nJei negalesite atvykti`);
  assert.equal(p.items.length, 2);
  assert.equal(p.items[1].flags.start, true);
  assert.ok(p.items[1].start > '10:40' && p.items[1].start < '11:40');
  assert.equal(p.items[1].end, '11:40');
});

t('footer print date is ignored', () => {
  const p = parseReceipt(`Priminimas\nLaikas: 08:00 iki 09:00\nU.sakymo laikas: 08:00\nX procedura\nKvitas Nr. 1\n2031-01-01`);
  assert.equal(p.date, '');
  assert.ok(p.warnings.includes('date'));
});

t('learned procedure names snap noisy text', () => {
  const p = parseReceipt(`Priminimas\nU.sakymo data: 2031-05-02\nLaikas: 10:00 iki 11:00\nU.sakymo laikas: 10:00\nAnbulator ine reabilitacija MAS`, { knownProcedures: ['Ambulatorine reabilitacija MAS'] });
  assert.equal(p.items[0].procedure, 'Ambulatorine reabilitacija MAS');
});

t('repairTime', () => {
  assert.deepEqual(repairTime('6230', 15 * 60 + 30, 18 * 60 + 30), { min: 16 * 60 + 30, sure: false });
  assert.deepEqual(repairTime('11:10', 600, 700), { min: 670, sure: true });
  assert.equal(repairTime('xx', 0, 100), null);
});

t('mergeParses fills flagged fields from another pass', () => {
  const a = parseReceipt(`Priminimas\nU.sakymo data: 2031-05-02\nLaikas: 10:40 iki 11:40\nU.sakymo laikas: 10:40\nProc A\nU.sakymo laikas: ?? \nProc B`);
  const b = parseReceipt(`Priminimas\nU.sakymo data: 2031-05-02\nLaikas: 10:40 iki 11:40\nU.sakymo laikas: 10:40\nProc A\nU.sakymo laikas: 11:10\nProc B`);
  const m = mergeParses([a, b]);
  assert.deepEqual(rows(m), [['10:40', '11:10', 'Proc A'], ['11:10', '11:40', 'Proc B']]);
});

t('out-of-block time is repaired by one digit and flagged', () => {
  const a = parseReceipt(`Priminimas\nU.sakymo data: 2031-05-02\nLaikas: 15:30 iki 18:30\nU.sakymo laikas: 15:30\nProc A\nU.sakymo laikas: 11:30\nProc B\nU.sakymo laikas: 18:00\nProc C`);
  const m = mergeParses([a]);
  assert.deepEqual(rows(m), [['15:30', '16:30', 'Proc A'], ['16:30', '18:00', 'Proc B'], ['18:00', '18:30', 'Proc C']]);
  assert.equal(m.items[1].flags.start, true);
});

t('times drifted to neighbouring lines (curled receipt) are assigned in order', () => {
  const p = parseReceipt(`Priminimas\nU.sakymo data: 2031-05-02\nLaikas: 08:00 iki 10:10\n------------------ 08:00\nU.sakymo laikas:\nProc A 08:30\nU.sakymo laikas:\nProc B\n09:40\nU.sakymo laikas:\nProc C\n-----------\nJei negalesite atvykti`);
  assert.deepEqual(rows(p), [['08:00', '08:30', 'Proc A'], ['08:30', '09:40', 'Proc B'], ['09:40', '10:10', 'Proc C']]);
  assert.ok(p.items.every((i) => !i.flags.start));
});

t('date day recovered from a re-read without dashes', async () => {
  const { dayFromDigits } = await import('../js/reread.js');
  assert.equal(dayFromDigits('o data: 2031-04-', 'no datas 20310422'), '2031-04-22');
  assert.equal(dayFromDigits('op data: 2031-04~', 'no data: 203104017'), '2031-04-17');
  assert.equal(dayFromDigits('data: 2031-04-', 'ata: 2031313322'), '');
});
