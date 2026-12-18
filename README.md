# mawqit · مواقيت

A **Saudi-first scheduling engine** for JavaScript: Umm al-Qura prayer times,
Hijri dates, the Saudi working calendar, and a schedule DSL that anchors
jobs to prayers and Hijri dates — the things `node-cron` cannot express.

```js
nextRuns('maghrib+30m @working')  // 30 min after Maghrib, Saudi working days only
nextRuns('fajr-15m @ramadan')     // 15 min before Fajr, during Ramadan
nextRuns('09:00 @hijri:09-01')    // 09:00 on 1 Ramadan, every year
```

Existing tools each cover one slice — `adhan` computes prayer times,
`node-cron` schedules wall-clock times, holiday datasets list dates.
mawqit combines them with the Saudi rules baked in: Fri–Sat weekend,
Eid al-Fitr/Adha breaks (private-sector and government variants),
Founding/National Day, Ramadan working hours, and Umm al-Qura Isha
(Maghrib + 90 min, +120 in Ramadan). Zero dependencies, no network,
ESM + CJS, TypeScript types, CLI.

## Install

```sh
npm install mawqit
```

## Usage

```js
import { prayerTimes, nextRuns, explainSchedule, saudiHolidays, isWorkingDay } from 'mawqit';

const pt = prayerTimes(new Date('2026-12-17T12:00:00+03:00'), { city: 'riyadh' });
console.log('Riyadh', pt.formatted);
console.log('Hijri:', pt.hijri.day, pt.hijri.monthName, pt.hijri.year + 'هـ');

console.log(explainSchedule('maghrib+30m @working'));
for (const d of nextRuns('maghrib+30m @working', { from: new Date('2026-12-17T12:00:00+03:00'), count: 3, city: 'riyadh' }))
  console.log(' run:', d.toISOString());

console.log('1 Ramadan 09:00 ->', nextRuns('09:00 @hijri:09-01', { from: new Date('2026-12-17T12:00:00+03:00'), count: 1 })[0].toISOString());
console.log('Eid al-Fitr 2027:', saudiHolidays(2027).filter(h => h.name.includes('Fitr')).map(h => h.date).join(', '));
console.log('Fri 2026-12-18 working?', isWorkingDay(new Date('2026-12-18T12:00:00+03:00')));
```

Output (actually run):

```
Riyadh {
  fajr: '05:07',
  sunrise: '06:31',
  dhuhr: '11:49',
  asr: '14:48',
  maghrib: '17:07',
  isha: '18:37'
}
Hijri: 8 رجب 1448هـ
Maghrib (المغرب) + 30 min, on Saudi working days (Sun–Thu, excluding public holidays)
 run: 2026-12-17T14:37:00.000Z
 run: 2026-12-20T14:39:00.000Z
 run: 2026-12-21T14:39:00.000Z
1 Ramadan 09:00 -> 2027-02-08T06:00:00.000Z
Eid al-Fitr 2027: 2027-03-09, 2027-03-10, 2027-03-11, 2027-03-12
Fri 2026-12-18 working? false
```

Note the runs skip Friday/Saturday — that is the Saudi weekend.

## CLI

```sh
npx mawqit today --city jeddah
npx mawqit next "maghrib+30m @working" --count 5
npx mawqit timetable --days 30 --city makkah   # tab-separated, paste into a spreadsheet
npx mawqit holidays 2027
npx mawqit explain "fajr-15m @ramadan"
```

## API

- `prayerTimes(date?, { city | lat/lng, method, asrFactor, adjustments, timeZone })`
  — methods: `ummalqura` (default), `mwl`, `egyptian`, `karachi`, `isna`,
  `dubai`, `qatar`, `kuwait`. Cities: riyadh, makkah, madinah, jeddah,
  dammam, khobar, abha, tabuk, hail, jazan, taif, buraidah.
- `prayerTimesRange(from?, days?, options)` — timetable: one `prayerTimes` result per local day (1–400 days).
- `nextPrayer(date?, options)` — current/next prayer + ms until.
- `qibla(lat, lng)` — bearing in degrees from true north.
- `toHijri(date)` / `fromHijri(y, m, d)` / `isRamadan(date)` — Umm al-Qura.
- `saudiHolidays(year, { sector })` — `private` (default) or `government`.
- `isWorkingDay(date)`, `workingHours(date)` (Ramadan-aware),
  `addWorkingDays(date, n)`, `workingDaysBetween(a, b)`.
- `parseSchedule(expr)`, `explainSchedule(expr)`,
  `nextRuns(expr, { from, count, city, ... })`.

### Schedule DSL

`<anchor>[+/-offset] [@filter]`

- anchor: `fajr sunrise dhuhr asr maghrib isha` or `HH:MM`
- offset: `+30m`, `-15m`, `+1h30m`
- several filters are ANDed: `fajr @working @ramadan`
- filter: `@daily` (default), `@working`, `@weekend`, `@ramadan`,
  `@fri` / `@sun,mon`, `@hijri:MM-DD` (also `@hijri:*-01`, `@hijri:09-*`)

## Honest limits

Prayer times are computed astronomically and rounded to the minute; local
mosque timetables may differ by a minute or two — use `adjustments` to match
yours. Eid holiday dates follow the Umm al-Qura calendar and can shift ±1
day with moon sighting and official announcements; treat them as planned
dates, not legal advice.

## License

MIT © Mohammed Alshehri (6afe)
