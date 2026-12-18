'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const m = require('../src/index.cjs');

const mins = (s) => { const [h, mm] = s.split(':').map(Number); return h * 60 + mm; };
const near = (actual, expected, tol, label) =>
  assert.ok(Math.abs(mins(actual) - mins(expected)) <= tol, `${label}: ${actual} vs ~${expected}`);

test('Riyadh prayer times are astronomically sane (mid-Dec)', () => {
  const pt = m.prayerTimes(new Date('2026-12-17T12:00:00+03:00'), { city: 'riyadh' });
  near(pt.formatted.fajr, '05:12', 8, 'fajr');
  near(pt.formatted.sunrise, '06:31', 5, 'sunrise');
  near(pt.formatted.dhuhr, '11:49', 5, 'dhuhr');
  near(pt.formatted.maghrib, '17:07', 5, 'maghrib');
  // Umm al-Qura: Isha = Maghrib + 90 min outside Ramadan
  assert.equal(mins(pt.formatted.isha) - mins(pt.formatted.maghrib), 90);
  // ordering
  const order = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
  for (let i = 1; i < order.length; i++) assert.ok(pt.times[order[i]] > pt.times[order[i - 1]]);
});

test('summer days are longer; Makkah is later than Riyadh (west)', () => {
  const summer = m.prayerTimes(new Date('2026-06-21T12:00:00+03:00'), { city: 'riyadh' });
  const winter = m.prayerTimes(new Date('2026-12-21T12:00:00+03:00'), { city: 'riyadh' });
  assert.ok(mins(summer.formatted.maghrib) > mins(winter.formatted.maghrib) + 90);
  assert.ok(mins(summer.formatted.fajr) < mins(winter.formatted.fajr) - 60);
  const makkah = m.prayerTimes(new Date('2026-12-17T12:00:00+03:00'), { city: 'makkah' });
  const riyadh = m.prayerTimes(new Date('2026-12-17T12:00:00+03:00'), { city: 'riyadh' });
  assert.ok(makkah.times.maghrib > riyadh.times.maghrib);
});

test('Ramadan Isha is Maghrib + 120 min (Umm al-Qura)', () => {
  // 1 Ramadan 1448 ≈ 8 Feb 2027
  const pt = m.prayerTimes(new Date('2027-02-10T12:00:00+03:00'), { city: 'riyadh' });
  assert.equal(pt.ramadan, true);
  assert.equal(mins(pt.formatted.isha) - mins(pt.formatted.maghrib), 120);
});

test('Hanafi Asr is later than Shafi\'i Asr; adjustments apply', () => {
  const d = new Date('2026-12-17T12:00:00+03:00');
  const shafii = m.prayerTimes(d, { city: 'riyadh', asrFactor: 1 });
  const hanafi = m.prayerTimes(d, { city: 'riyadh', asrFactor: 2 });
  assert.ok(hanafi.times.asr > shafii.times.asr);
  const adj = m.prayerTimes(d, { city: 'riyadh', adjustments: { fajr: 2 } });
  assert.equal(adj.times.fajr - shafii.times.fajr, 2 * 60000);
});

test('other methods differ; unknown city/method throw', () => {
  const d = new Date('2026-12-17T12:00:00+03:00');
  const isna = m.prayerTimes(d, { city: 'riyadh', method: 'isna' });
  const uq = m.prayerTimes(d, { city: 'riyadh', method: 'ummalqura' });
  assert.ok(isna.times.fajr > uq.times.fajr); // 15° vs 18.5°
  assert.throws(() => m.prayerTimes(d, { city: 'atlantis' }), /unknown city/);
  assert.throws(() => m.prayerTimes(d, { method: 'nope' }), /unknown method/);
});

test('nextPrayer wraps to tomorrow Fajr after Isha', () => {
  const evening = m.nextPrayer(new Date('2026-12-17T20:00:00+03:00'), { city: 'riyadh' });
  assert.equal(evening.current.name, 'isha');
  assert.equal(evening.next.name, 'fajr');
  assert.ok(evening.msUntil > 0);
  const morning = m.nextPrayer(new Date('2026-12-17T10:00:00+03:00'), { city: 'riyadh' });
  assert.equal(morning.current.name, 'fajr');
  assert.equal(morning.next.name, 'dhuhr');
});

test('qibla bearings', () => {
  assert.ok(Math.abs(m.qibla(24.7136, 46.6753) - 243.8) < 1); // Riyadh ~244°
  assert.ok(Math.abs(m.qibla(21.5433, 39.1728) - 101) < 3); // Jeddah ~101°
});

test('Hijri conversion round-trips and matches known dates', () => {
  const h = m.toHijri(new Date('2026-12-17T12:00:00+03:00'));
  assert.deepEqual([h.year, h.month], [1448, 7]); // Rajab 1448
  const g = m.fromHijri(1448, 9, 1); // 1 Ramadan 1448
  const back = m.toHijri(g);
  assert.deepEqual([back.year, back.month, back.day], [1448, 9, 1]);
  assert.equal(g.toISOString().slice(0, 10), '2027-02-08');
  assert.equal(m.isRamadan(g), true);
  assert.equal(m.isRamadan(new Date('2026-12-17T12:00:00+03:00')), false);
});

test('Saudi holidays 2027 match the official pattern', () => {
  const holidays = m.saudiHolidays(2027);
  const dates = holidays.map((h) => h.date);
  assert.ok(dates.includes('2027-02-22')); // Founding Day
  assert.ok(dates.includes('2027-09-23')); // National Day
  assert.ok(dates.includes('2027-03-09')); // Eid al-Fitr starts
  assert.ok(dates.includes('2027-05-15')); // Arafah
  assert.equal(holidays.filter((h) => h.name.includes('Fitr')).length, 4);
  assert.equal(holidays.filter((h) => h.name.includes('Adha')).length, 4);
  const gov = m.saudiHolidays(2027, { sector: 'government' });
  assert.ok(gov.length > holidays.length); // longer government breaks
});

test('working days: Fri-Sat weekend, holidays excluded', () => {
  // Thu 17 Dec 2026 working, Fri 18 + Sat 19 weekend, Sun 20 working
  assert.equal(m.isWorkingDay(new Date('2026-12-17T12:00:00+03:00')), true);
  assert.equal(m.isWorkingDay(new Date('2026-12-18T12:00:00+03:00')), false);
  assert.equal(m.isWorkingDay(new Date('2026-12-19T12:00:00+03:00')), false);
  assert.equal(m.isWorkingDay(new Date('2026-12-20T12:00:00+03:00')), true);
  // National Day Wed 23 Sep 2026 is a holiday
  assert.equal(m.isWorkingDay(new Date('2026-09-23T12:00:00+03:00')), false);
  assert.equal(m.isWorkingDay(new Date('2026-09-22T12:00:00+03:00')), true);
});

test('addWorkingDays / workingDaysBetween skip weekend + holidays', () => {
  const thu = new Date('2026-12-17T09:00:00+03:00');
  const plus1 = m.addWorkingDays(thu, 1);
  assert.equal(plus1.toISOString().slice(0, 10), '2026-12-20'); // Sunday
  const plus5 = m.addWorkingDays(thu, 5);
  assert.equal(plus5.toISOString().slice(0, 10), '2026-12-24'); // next Thursday
  assert.equal(m.workingDaysBetween(thu, plus5), 5);
  assert.equal(m.workingDaysBetween(plus5, thu), -5);
  // across Eid al-Fitr 2027 (9-12 Mar): Mon 8 Mar +1 working day = Sun 14 Mar
  const beforeEid = m.addWorkingDays(new Date('2027-03-08T09:00:00+03:00'), 1);
  assert.equal(beforeEid.toISOString().slice(0, 10), '2027-03-14');
});

test('workingHours: Ramadan reduction', () => {
  const ramadanDay = new Date('2027-02-14T12:00:00+03:00'); // Sunday in Ramadan
  assert.equal(m.workingHours(ramadanDay).hours, 6);
  assert.equal(m.workingHours(ramadanDay, { sector: 'government' }).hours, 5);
  const normal = new Date('2026-12-20T12:00:00+03:00');
  assert.equal(m.workingHours(normal).hours, 8);
  assert.equal(m.workingHours(new Date('2026-12-18T12:00:00+03:00')).working, false);
});

test('DSL parsing', () => {
  assert.deepEqual(m.parseSchedule('maghrib+30m @working').offsetMinutes, 30);
  assert.deepEqual(m.parseSchedule('fajr-15m').offsetMinutes, -15);
  assert.deepEqual(m.parseSchedule('isha+1h30m').offsetMinutes, 90);
  assert.equal(m.parseSchedule('09:00 @hijri:09-01').filter.type, 'hijri');
  assert.deepEqual(m.parseSchedule('dhuhr @fri').filter.days, [5]);
  assert.throws(() => m.parseSchedule('brunch+5m'), /unknown anchor/);
  assert.throws(() => m.parseSchedule('25:00'), /invalid time/);
  assert.throws(() => m.parseSchedule('09:00 @whenever'), /unknown filter/);
  assert.match(m.explainSchedule('maghrib+30m @working'), /Maghrib.*\+ 30 min.*Saudi working days/);
  assert.match(m.explainSchedule('09:00 @hijri:09-01'), /Ramadan day 1/);
});

test('nextRuns: prayer-anchored, working-day filtered', () => {
  const from = new Date('2026-12-17T12:00:00+03:00'); // Thursday noon
  const runs = m.nextRuns('maghrib+30m @working', { from, count: 3, city: 'riyadh' });
  assert.equal(runs.length, 3);
  // Thu evening, then Sun (Fri/Sat skipped), then Mon
  assert.deepEqual(runs.map((d) => d.toISOString().slice(0, 10)),
    ['2026-12-17', '2026-12-20', '2026-12-21']);
  const pt = m.prayerTimes(from, { city: 'riyadh' });
  assert.equal(runs[0] - pt.times.maghrib, 30 * 60000);
  for (const r of runs) assert.ok(r > from);
});

test('nextRuns: clock, hijri yearly, ramadan-only, weekday filters', () => {
  const from = new Date('2026-12-17T12:00:00+03:00');
  const ramadanStart = m.nextRuns('09:00 @hijri:09-01', { from, count: 2 });
  assert.deepEqual(ramadanStart.map((d) => d.toISOString().slice(0, 10)),
    ['2027-02-08', '2028-01-28']);
  const fridays = m.nextRuns('dhuhr @fri', { from, count: 2, city: 'riyadh' });
  assert.deepEqual(fridays.map((d) => d.toISOString().slice(0, 10)),
    ['2026-12-18', '2026-12-25']);
  const ramadanNights = m.nextRuns('isha+1h @ramadan', { from, count: 3, city: 'riyadh' });
  for (const r of ramadanNights) assert.equal(m.isRamadan(r), true);
  assert.ok(ramadanNights[0] > new Date('2027-02-07T00:00:00+03:00'));
});

test('CLI works', () => {
  const bin = path.join(__dirname, '..', 'bin', 'mawqit.js');
  const out = execFileSync(process.execPath, [bin, 'next', 'maghrib+30m @working', '--count', '2'], { encoding: 'utf8' });
  assert.match(out, /Maghrib/);
  const hol = execFileSync(process.execPath, [bin, 'holidays', '2027'], { encoding: 'utf8' });
  assert.match(hol, /2027-09-23 {2}National Day/);
});

test('ESM entry', async () => {
  const esm = await import('../src/index.mjs');
  assert.equal(typeof esm.prayerTimes, 'function');
  assert.equal(typeof esm.nextRuns, 'function');
  assert.equal(esm.default, esm.prayerTimes);
});

test('combined filters are ANDed (and no longer silently dropped)', () => {
  const s = m.parseSchedule('fajr @working @ramadan');
  assert.equal(s.filter.type, 'all');
  assert.equal(s.filter.filters.length, 2);
  assert.match(m.explainSchedule('fajr @working @ramadan'), /working days.* and during Ramadan/);
  const runs = m.nextRuns('fajr @working @ramadan', { from: new Date('2027-02-01T00:00:00+03:00'), count: 3 });
  assert.equal(runs.length, 3);
  for (const r of runs) {
    assert.equal(m.isRamadan(r), true);
    assert.equal(m.isWorkingDay(r), true);
  }
  // a single filter keeps its old shape
  assert.equal(m.parseSchedule('fajr @working').filter.type, 'working');
});

test('empty / unknown filter clauses are rejected', () => {
  assert.throws(() => m.parseSchedule('fajr @working @'), /empty filter/);
  assert.throws(() => m.parseSchedule('fajr @working @nope'), /unknown filter/);
});

test('prayerTimesRange builds a timetable across month and Ramadan boundaries', () => {
  const rows = m.prayerTimesRange(new Date('2027-02-07T12:00:00+03:00'), 3, { city: 'makkah' });
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => r.gregorian.day), [7, 8, 9]);
  // Umm al-Qura Isha goes from +90 to +120 min at the start of Ramadan
  const gap = (r) => mins(r.formatted.isha) - mins(r.formatted.maghrib);
  assert.deepEqual(rows.map(gap), [90, 120, 120]);
  const year = m.prayerTimesRange(new Date('2026-12-30T12:00:00+03:00'), 4);
  assert.deepEqual(year.map((r) => `${r.gregorian.month}-${r.gregorian.day}`), ['12-30', '12-31', '1-1', '1-2']);
  assert.throws(() => m.prayerTimesRange(new Date(), 0), /days/);
});

test('invalid input gives clear errors instead of Intl internals', () => {
  assert.throws(() => m.prayerTimes(new Date('nope')), /valid Date/);
  assert.throws(() => m.prayerTimes(new Date(), { lat: 99 }), /lat must be/);
  assert.throws(() => m.prayerTimes(new Date(), { lng: 'x' }), /lng must be/);
  assert.throws(() => m.prayerTimes(new Date(), { adjustments: { fajr: 'x' } }), /minutes/);
  assert.throws(() => m.prayerTimes(new Date(), { adjustments: { zuhr: 1 } }), /unknown prayer/);
  assert.throws(() => m.fromHijri(1448, 13, 1), /invalid Hijri date/);
  assert.throws(() => m.nextRuns('fajr', { count: 1.5 }), /count/);
  assert.throws(() => m.addWorkingDays(new Date(), 1.5), /integer/);
  // valid adjustments still work
  const base = m.prayerTimes(new Date('2026-12-17T12:00:00+03:00'));
  const adj = m.prayerTimes(new Date('2026-12-17T12:00:00+03:00'), { adjustments: { fajr: -2 } });
  assert.equal(mins(base.formatted.fajr) - mins(adj.formatted.fajr), 2);
});

test('CLI timetable and --method', () => {
  const bin = path.join(__dirname, '..', 'bin', 'mawqit.js');
  const out = execFileSync(process.execPath, [bin, 'timetable', '--days', '2', '--from', '2027-02-08', '--city', 'riyadh'], { encoding: 'utf8' }).trim().split('\n');
  assert.equal(out.length, 3);
  assert.match(out[0], /^date\thijri\tfajr/);
  assert.match(out[1], /^2027-02-08\t1448-09-01\t\d\d:\d\d/);
  const mwl = execFileSync(process.execPath, [bin, 'timetable', '--days', '1', '--from', '2027-02-08', '--method', 'mwl'], { encoding: 'utf8' });
  const uq = execFileSync(process.execPath, [bin, 'timetable', '--days', '1', '--from', '2027-02-08'], { encoding: 'utf8' });
  assert.notEqual(mwl, uq);
});

test('ESM exports prayerTimesRange', async () => {
  const esm = await import('../src/index.mjs');
  assert.equal(esm.prayerTimesRange, m.prayerTimesRange);
});
