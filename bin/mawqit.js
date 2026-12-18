#!/usr/bin/env node
'use strict';
const m = require('../src/index.cjs');

const [cmd, ...args] = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : fallback;
};
const city = opt('city', 'riyadh');
const method = opt('method', undefined);
const sector = opt('sector', 'private');

function usage() {
  console.log(`mawqit (مواقيت) — Saudi prayer / Hijri / working-calendar scheduling

Usage:
  mawqit today [--city riyadh]        prayer times + Hijri date + working day?
  mawqit timetable [--days 30] [--from YYYY-MM-DD] [--city riyadh]
                                      prayer timetable for N days (CSV-like columns)
  mawqit next "<expr>" [--count 5]    next runs of a schedule, e.g. "maghrib+30m @working"
  mawqit explain "<expr>"             explain a schedule expression
  mawqit holidays [year]              Saudi public holidays
  mawqit cities                       known city presets

Common options: --city <key>  --method <ummalqura|mwl|egyptian|karachi|isna|dubai|qatar|kuwait>  --sector <private|government>`);
}

try {
  if (cmd === 'today' || cmd === undefined) {
    const now = new Date();
    const pt = m.prayerTimes(now, { city, method });
    console.log(`${pt.place.name} (${pt.place.nameAr || ''}) — ${pt.gregorian.year}-${pt.gregorian.month}-${pt.gregorian.day} = ${pt.hijri.day} ${pt.hijri.monthName} ${pt.hijri.year}هـ`);
    for (const p of m.PRAYERS) console.log(`  ${m.PRAYER_NAMES_AR[p].padEnd(8)} ${p.padEnd(8)} ${pt.formatted[p]}`);
    const np = m.nextPrayer(now, { city, method });
    console.log(`next: ${np.next.name} at ${np.next.time.toISOString()} (in ${Math.round(np.msUntil / 60000)} min)`);
    console.log(`working day: ${m.isWorkingDay(now, { sector }) ? 'yes' : 'no'} · qibla: ${m.qibla(pt.place.lat, pt.place.lng).toFixed(1)}°`);
  } else if (cmd === 'next') {
    const expr = args[0];
    if (!expr) { usage(); process.exit(1); }
    console.log(m.explainSchedule(expr));
    for (const d of m.nextRuns(expr, { city, method, sector, count: +(opt('count', 5)) })) {
      console.log(' ', d.toISOString(), '·', m.toHijri(d).day, m.toHijri(d).monthNameEn, m.toHijri(d).year + 'H');
    }
  } else if (cmd === 'timetable') {
    const from = opt('from') ? new Date(opt('from') + 'T12:00:00+03:00') : new Date();
    const rows = m.prayerTimesRange(from, +(opt('days', 30)), { city, method });
    console.log(['date', 'hijri', ...m.PRAYERS].join('\t'));
    for (const r of rows) {
      const g = r.gregorian;
      const date = `${g.year}-${String(g.month).padStart(2, '0')}-${String(g.day).padStart(2, '0')}`;
      console.log([date, `${r.hijri.year}-${String(r.hijri.month).padStart(2, '0')}-${String(r.hijri.day).padStart(2, '0')}`, ...m.PRAYERS.map((p) => r.formatted[p])].join('\t'));
    }
  } else if (cmd === 'explain') {
    console.log(m.explainSchedule(args[0]));
  } else if (cmd === 'holidays') {
    const year = +(args[0] || new Date().getFullYear());
    for (const h of m.saudiHolidays(year, { sector: opt('sector', 'private') })) {
      console.log(`${h.date}  ${h.name} (${h.nameAr})`);
    }
  } else if (cmd === 'cities') {
    for (const [key, c] of Object.entries(m.CITIES)) console.log(`${key.padEnd(10)} ${c.name} ${c.nameAr} ${c.lat},${c.lng}`);
  } else {
    usage();
    process.exit(cmd === '--help' || cmd === '-h' ? 0 : 1);
  }
} catch (err) {
  console.error('mawqit:', err.message);
  process.exit(1);
}
