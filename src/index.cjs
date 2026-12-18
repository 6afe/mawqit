'use strict';

/**
 * mawqit (مواقيت) — a Saudi-first scheduling engine.
 *
 * Prayer times (Umm al-Qura and other methods, computed astronomically,
 * no network), Umm al-Qura Hijri dates, the Saudi working calendar
 * (Fri–Sat weekend, Eid/Founding/National Day holidays, Ramadan hours),
 * and a schedule DSL that anchors jobs to prayers and Hijri dates:
 *
 *   nextRuns('maghrib+30m @working')   // 30 min after Maghrib, Saudi working days
 *   nextRuns('fajr-15m')               // 15 min before Fajr, daily
 *   nextRuns('09:00 @hijri:09-01')     // 09:00 on 1 Ramadan every year
 *
 * Zero dependencies. Times are real Date instants; the default timezone
 * is Asia/Riyadh.
 */

// ------------------------------------------------------------------ utils
const DEG = Math.PI / 180;
const sin = (d) => Math.sin(d * DEG);
const cos = (d) => Math.cos(d * DEG);
const tan = (d) => Math.tan(d * DEG);
const asin = (x) => Math.asin(x) / DEG;
const acos = (x) => Math.acos(Math.min(1, Math.max(-1, x))) / DEG;
const atan = (x) => Math.atan(x) / DEG;
const atan2 = (y, x) => Math.atan2(y, x) / DEG;
const fixAngle = (a) => ((a % 360) + 360) % 360;
const fixHour = (h) => ((h % 24) + 24) % 24;

const CITIES = {
  riyadh: { name: 'Riyadh', nameAr: 'الرياض', lat: 24.7136, lng: 46.6753 },
  makkah: { name: 'Makkah', nameAr: 'مكة المكرمة', lat: 21.4225, lng: 39.8262 },
  madinah: { name: 'Madinah', nameAr: 'المدينة المنورة', lat: 24.5247, lng: 39.5692 },
  jeddah: { name: 'Jeddah', nameAr: 'جدة', lat: 21.5433, lng: 39.1728 },
  dammam: { name: 'Dammam', nameAr: 'الدمام', lat: 26.4207, lng: 50.0888 },
  khobar: { name: 'Khobar', nameAr: 'الخبر', lat: 26.2172, lng: 50.1971 },
  abha: { name: 'Abha', nameAr: 'أبها', lat: 18.2164, lng: 42.5053 },
  tabuk: { name: 'Tabuk', nameAr: 'تبوك', lat: 28.3838, lng: 36.5550 },
  hail: { name: 'Hail', nameAr: 'حائل', lat: 27.5114, lng: 41.7208 },
  jazan: { name: 'Jazan', nameAr: 'جازان', lat: 16.8892, lng: 42.5511 },
  taif: { name: 'Taif', nameAr: 'الطائف', lat: 21.2703, lng: 40.4158 },
  buraidah: { name: 'Buraidah', nameAr: 'بريدة', lat: 26.3260, lng: 43.9750 },
};

/** Validate and copy a Date argument; throws a clear TypeError instead of an obscure Intl RangeError. */
function asDate(value, label = 'date') {
  const d = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(d.getTime())) throw new TypeError(`${label} must be a valid Date (got ${String(value)})`);
  return d;
}

function checkCoord(value, min, max, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`${label} must be a number between ${min} and ${max} (got ${String(value)})`);
  }
  return value;
}

function resolvePlace(options = {}) {
  if (options.city) {
    const city = CITIES[String(options.city).toLowerCase()];
    if (!city) throw new Error(`unknown city "${options.city}"; known: ${Object.keys(CITIES).join(', ')}`);
    return { ...city, timeZone: options.timeZone || 'Asia/Riyadh', tzOffset: options.tzOffset };
  }
  const lat = checkCoord(options.lat ?? CITIES.riyadh.lat, -90, 90, 'lat');
  const lng = checkCoord(options.lng ?? CITIES.riyadh.lng, -180, 180, 'lng');
  return { name: options.name || 'custom', lat, lng, timeZone: options.timeZone || 'Asia/Riyadh', tzOffset: options.tzOffset };
}

/** UTC offset (minutes) of an IANA timezone at an instant, via Intl. */
function tzOffsetMinutes(timeZone, date) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23',
    year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric',
  });
  const parts = Object.fromEntries(dtf.formatToParts(date).map((p) => [p.type, p.value]));
  const asUTC = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUTC - date.getTime()) / 60000);
}

/** Local calendar parts {year, month, day, weekday} of an instant in a tz. */
function localParts(date, timeZone) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone, weekday: 'short', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
  });
  const parts = Object.fromEntries(dtf.formatToParts(date).map((p) => [p.type, p.value]));
  const weekdays = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    year: +parts.year, month: +parts.month, day: +parts.day,
    hour: +parts.hour, minute: +parts.minute, weekday: weekdays[parts.weekday],
  };
}

/** Instant for a local wall-clock time (minutes since local midnight) on a local date. */
function localToInstant(year, month, day, minutes, place) {
  const guess = new Date(Date.UTC(year, month - 1, day, 0, minutes));
  const offset = place.tzOffset !== undefined ? place.tzOffset : tzOffsetMinutes(place.timeZone, guess);
  return new Date(Date.UTC(year, month - 1, day, 0, minutes - offset));
}

// ------------------------------------------------------------------ Hijri (Umm al-Qura via Intl)
const hijriFmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
  timeZone: 'Asia/Riyadh', year: 'numeric', month: 'numeric', day: 'numeric',
});
const HIJRI_MONTHS = ['محرم', 'صفر', 'ربيع الأول', 'ربيع الآخر', 'جمادى الأولى', 'جمادى الآخرة',
  'رجب', 'شعبان', 'رمضان', 'شوال', 'ذو القعدة', 'ذو الحجة'];
const HIJRI_MONTHS_EN = ['Muharram', 'Safar', 'Rabi al-awwal', 'Rabi al-thani', 'Jumada al-awla',
  'Jumada al-akhirah', 'Rajab', 'Shaban', 'Ramadan', 'Shawwal', 'Dhul-Qadah', 'Dhul-Hijjah'];

/** Gregorian instant -> Umm al-Qura Hijri {year, month, day, monthName, monthNameEn}. */
function toHijri(date = new Date()) {
  const parts = Object.fromEntries(hijriFmt.formatToParts(date).map((p) => [p.type, p.value]));
  const month = +parts.month;
  return {
    year: +parts.year, month, day: +parts.day,
    monthName: HIJRI_MONTHS[month - 1], monthNameEn: HIJRI_MONTHS_EN[month - 1],
  };
}

/**
 * Umm al-Qura Hijri date -> Gregorian Date at 12:00 Asia/Riyadh
 * (midday, so the calendar day is unambiguous in any nearby timezone).
 * Found by binary search over the platform's Umm al-Qura calendar.
 */
function fromHijri(year, month, day) {
  if (![year, month, day].every(Number.isInteger) || month < 1 || month > 12 || day < 1 || day > 30) {
    throw new RangeError(`invalid Hijri date ${year}-${month}-${day}; month must be 1..12 and day 1..30`);
  }
  const target = year * 372 + month * 31 + day;
  const key = (d) => { const h = toHijri(d); return h.year * 372 + h.month * 31 + h.day; };
  let lo = Date.UTC(year + 578, 0, 1); // Hijri year Y starts around Gregorian Y+578/579
  let hi = Date.UTC(year + 580, 0, 1);
  while (hi - lo > 86400000) {
    const mid = lo + Math.floor((hi - lo) / 2 / 86400000) * 86400000;
    if (key(new Date(mid)) < target) lo = mid + 86400000; else hi = mid;
  }
  for (let t = lo - 2 * 86400000; t <= hi + 2 * 86400000; t += 86400000) {
    const d = new Date(t + 9 * 3600000); // 12:00 Riyadh
    const h = toHijri(d);
    if (h.year === year && h.month === month && h.day === day) return d;
  }
  throw new RangeError(`Hijri date ${year}-${month}-${day} does not exist in Umm al-Qura calendar`);
}

function isRamadan(date = new Date()) {
  return toHijri(date).month === 9;
}

// ------------------------------------------------------------------ prayer times
const METHODS = {
  ummalqura: { name: 'Umm al-Qura (Saudi Arabia)', fajrAngle: 18.5, ishaMinutes: 90, ishaRamadanMinutes: 120, asrFactor: 1 },
  mwl: { name: 'Muslim World League', fajrAngle: 18, ishaAngle: 17, asrFactor: 1 },
  egyptian: { name: 'Egyptian General Authority', fajrAngle: 19.5, ishaAngle: 17.5, asrFactor: 1 },
  karachi: { name: 'Univ. of Islamic Sciences, Karachi', fajrAngle: 18, ishaAngle: 18, asrFactor: 1 },
  isna: { name: 'ISNA (North America)', fajrAngle: 15, ishaAngle: 15, asrFactor: 1 },
  dubai: { name: 'UAE (Dubai)', fajrAngle: 18.2, ishaAngle: 18.2, asrFactor: 1 },
  qatar: { name: 'Qatar', fajrAngle: 18, ishaMinutes: 90, asrFactor: 1 },
  kuwait: { name: 'Kuwait', fajrAngle: 18, ishaAngle: 17.5, asrFactor: 1 },
};

/** Sun declination (deg) and equation of time (hours) for a Julian day. */
function sunPosition(jd) {
  const D = jd - 2451545.0;
  const g = fixAngle(357.529 + 0.98560028 * D);
  const q = fixAngle(280.459 + 0.98564736 * D);
  const L = fixAngle(q + 1.915 * sin(g) + 0.020 * sin(2 * g));
  const e = 23.439 - 0.00000036 * D;
  let RA = atan2(cos(e) * sin(L), cos(L)) / 15;
  RA = fixHour(RA);
  const declination = asin(sin(e) * sin(L));
  const equation = q / 15 - RA;
  return { declination, equation: equation > 12 ? equation - 24 : equation };
}

const PRAYERS = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
const PRAYER_NAMES_AR = { fajr: 'الفجر', sunrise: 'الشروق', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء' };

/**
 * Prayer times for the local calendar day containing `date`.
 * options: { city | lat/lng, method='ummalqura', timeZone='Asia/Riyadh',
 *            asrFactor (1=Shafi'i/Saudi, 2=Hanafi), adjustments: {fajr: minutes,...} }
 * Returns { date, hijri, place, method, times: {fajr: Date,...}, formatted: {fajr:'05:21',...} }
 */
function prayerTimes(date = new Date(), options = {}) {
  date = asDate(date);
  const place = resolvePlace(options);
  const method = METHODS[options.method || 'ummalqura'];
  if (!method) throw new Error(`unknown method "${options.method}"; known: ${Object.keys(METHODS).join(', ')}`);
  const asrFactor = options.asrFactor ?? method.asrFactor ?? 1;
  const local = localParts(date, place.timeZone);
  const offsetMin = place.tzOffset !== undefined ? place.tzOffset : tzOffsetMinutes(place.timeZone, date);
  const tzHours = offsetMin / 60;

  const jd = Date.UTC(local.year, local.month - 1, local.day) / 86400000 + 2440587.5 - place.lng / (15 * 24);
  const sun = sunPosition(jd);
  const noon = fixHour(12 + tzHours - place.lng / 15 - sun.equation);

  const hourAngle = (altitude) =>
    acos((-sin(altitude) - sin(sun.declination) * sin(place.lat)) /
      (cos(sun.declination) * cos(place.lat))) / 15;

  const asrAltitude = -atan(1 / (asrFactor + tan(Math.abs(place.lat - sun.declination))));
  const hours = {
    fajr: noon - hourAngle(method.fajrAngle),
    sunrise: noon - hourAngle(0.833),
    dhuhr: noon,
    asr: noon + hourAngle(asrAltitude),
    maghrib: noon + hourAngle(0.833),
  };
  const middayInstant = localToInstant(local.year, local.month, local.day, 12 * 60, place);
  const ramadan = isRamadan(middayInstant);
  if (method.ishaMinutes !== undefined) {
    const mins = ramadan && method.ishaRamadanMinutes ? method.ishaRamadanMinutes : method.ishaMinutes;
    hours.isha = hours.maghrib + mins / 60;
  } else {
    hours.isha = noon + hourAngle(method.ishaAngle);
  }

  const adjustments = options.adjustments || {};
  for (const [k, v] of Object.entries(adjustments)) {
    if (!PRAYERS.includes(k)) throw new Error(`unknown prayer "${k}" in adjustments; use ${PRAYERS.join(', ')}`);
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new TypeError(`adjustments.${k} must be a number of minutes`);
  }
  const times = {};
  const formatted = {};
  for (const p of PRAYERS) {
    const mins = Math.round(hours[p] * 60) + (adjustments[p] || 0);
    times[p] = localToInstant(local.year, local.month, local.day, mins, place);
    const m = ((mins % 1440) + 1440) % 1440;
    formatted[p] = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  }
  return {
    place, method: options.method || 'ummalqura', ramadan,
    hijri: toHijri(middayInstant),
    gregorian: { year: local.year, month: local.month, day: local.day, weekday: local.weekday },
    times, formatted,
  };
}

/**
 * Prayer times for `days` consecutive local calendar days starting at the
 * day containing `from` (a timetable). Returns an array of prayerTimes results.
 */
function prayerTimesRange(from = new Date(), days = 30, options = {}) {
  from = asDate(from, 'from');
  if (!Number.isInteger(days) || days < 1 || days > 400) throw new RangeError('days must be an integer between 1 and 400');
  const place = resolvePlace(options);
  let key = keyOfInstant(from, place.timeZone);
  const out = [];
  for (let i = 0; i < days; i++) {
    const [y, m, d] = key.split('-').map(Number);
    out.push(prayerTimes(localToInstant(y, m, d, 12 * 60, place), options));
    key = addDaysKey(key, 1);
  }
  return out;
}

/** Current and next prayer at an instant. */
function nextPrayer(date = new Date(), options = {}) {
  date = asDate(date);
  const today = prayerTimes(date, options);
  const order = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
  let current = null;
  for (const p of order) {
    if (today.times[p] <= date) current = { name: p, nameAr: PRAYER_NAMES_AR[p], time: today.times[p] };
    else return { current, next: { name: p, nameAr: PRAYER_NAMES_AR[p], time: today.times[p] }, msUntil: today.times[p] - date };
  }
  const tomorrow = prayerTimes(new Date(date.getTime() + 86400000), options);
  return {
    current,
    next: { name: 'fajr', nameAr: PRAYER_NAMES_AR.fajr, time: tomorrow.times.fajr },
    msUntil: tomorrow.times.fajr - date,
  };
}

/** Qibla bearing in degrees clockwise from true north. */
function qibla(lat, lng) {
  const kaaba = { lat: 21.4225, lng: 39.8262 };
  const dLng = kaaba.lng - lng;
  const y = sin(dLng);
  const x = cos(lat) * tan(kaaba.lat) - sin(lat) * cos(dLng);
  return fixAngle(atan2(y, x));
}

// ------------------------------------------------------------------ Saudi working calendar
const DAY_MS = 86400000;
function dateKey(y, m, d) { return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; }
function keyOfInstant(date, timeZone = 'Asia/Riyadh') {
  const p = localParts(date, timeZone);
  return dateKey(p.year, p.month, p.day);
}
function addDaysKey(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return dateKey(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}
function weekdayOfKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
function hijriKeyToGregorianKey(hy, hm, hd) {
  return keyOfInstant(fromHijri(hy, hm, hd));
}

/**
 * Saudi public holidays for a Gregorian year.
 * sector 'private' (default): Eid al-Fitr 4 days from the day after
 * 29 Ramadan, Eid al-Adha 4 days from Arafah (9 Dhul-Hijjah), Founding
 * Day 22 Feb, National Day 23 Sep.
 * sector 'government': Fitr break 25 Ramadan–5 Shawwal, Adha 5–15 Dhul-Hijjah.
 * Eid dates follow Umm al-Qura and can shift ±1 day by moon sighting /
 * official announcement — treat as planned dates.
 */
function saudiHolidays(gregorianYear, options = {}) {
  const sector = options.sector || 'private';
  const out = [];
  const push = (key, name, nameAr) => {
    if (key.startsWith(`${gregorianYear}-`)) out.push({ date: key, name, nameAr, weekday: weekdayOfKey(key) });
  };
  push(dateKey(gregorianYear, 2, 22), 'Founding Day', 'يوم التأسيس');
  push(dateKey(gregorianYear, 9, 23), 'National Day', 'اليوم الوطني');

  // Hijri years overlapping this Gregorian year
  const hStart = toHijri(new Date(Date.UTC(gregorianYear, 0, 15))).year;
  for (const hy of [hStart - 1, hStart, hStart + 1]) {
    try {
      if (sector === 'government') {
        let key = hijriKeyToGregorianKey(hy, 9, 25);
        for (let i = 0; i < 11; i++) { push(key, 'Eid al-Fitr break (government)', 'إجازة عيد الفطر'); key = addDaysKey(key, 1); }
        key = hijriKeyToGregorianKey(hy, 12, 5);
        for (let i = 0; i < 11; i++) { push(key, 'Eid al-Adha break (government)', 'إجازة عيد الأضحى'); key = addDaysKey(key, 1); }
      } else {
        // Day after 29 Ramadan: 30 Ramadan if it exists, else 1 Shawwal.
        let start;
        try { start = hijriKeyToGregorianKey(hy, 9, 30); }
        catch { start = hijriKeyToGregorianKey(hy, 10, 1); }
        for (let i = 0; i < 4; i++) push(addDaysKey(start, i), 'Eid al-Fitr', 'عيد الفطر');
        const arafah = hijriKeyToGregorianKey(hy, 12, 9);
        for (let i = 0; i < 4; i++) {
          push(addDaysKey(arafah, i), i === 0 ? 'Day of Arafah / Eid al-Adha' : 'Eid al-Adha', i === 0 ? 'يوم عرفة / عيد الأضحى' : 'عيد الأضحى');
        }
      }
    } catch { /* hijri year out of range for this gregorian year */ }
  }
  const seen = new Set();
  return out
    .filter((h) => (seen.has(h.date + h.name) ? false : seen.add(h.date + h.name)))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function holidaySetForYears(years, sector) {
  const set = new Map();
  for (const y of years) for (const h of saudiHolidays(y, { sector })) set.set(h.date, h);
  return set;
}

/** Is this instant a Saudi working day? (Sun–Thu, not a public holiday.) */
function isWorkingDay(date = new Date(), options = {}) {
  const key = keyOfInstant(date, options.timeZone || 'Asia/Riyadh');
  return isWorkingKey(key, options);
}
function isWorkingKey(key, options = {}) {
  const wd = weekdayOfKey(key);
  if (wd === 5 || wd === 6) return false; // Fri–Sat weekend
  const year = +key.slice(0, 4);
  return !holidaySetForYears([year], options.sector || 'private').has(key);
}

/** Working-hours profile for a day: Ramadan shortens the day by law. */
function workingHours(date = new Date(), options = {}) {
  const sector = options.sector || 'private';
  const ramadan = isRamadan(date);
  if (!isWorkingDay(date, options)) return { working: false, ramadan, hours: 0 };
  if (sector === 'government') {
    return ramadan
      ? { working: true, ramadan, hours: 5, start: '10:00', end: '15:00' }
      : { working: true, ramadan, hours: 7, start: '07:30', end: '14:30' };
  }
  return { working: true, ramadan, hours: ramadan ? 6 : 8, note: ramadan ? 'Ramadan: max 6h/day, 36h/week (Muslim employees)' : 'max 8h/day, 48h/week' };
}

function addWorkingDays(date, n, options = {}) {
  date = asDate(date);
  if (!Number.isInteger(n)) throw new TypeError('n must be an integer number of working days');
  let key = keyOfInstant(date, options.timeZone || 'Asia/Riyadh');
  const step = n >= 0 ? 1 : -1;
  let remaining = Math.abs(n);
  while (remaining > 0) {
    key = addDaysKey(key, step);
    if (isWorkingKey(key, options)) remaining--;
  }
  const [y, m, d] = key.split('-').map(Number);
  const place = resolvePlace(options);
  const local = localParts(date, place.timeZone);
  return localToInstant(y, m, d, local.hour * 60 + local.minute, place);
}

function workingDaysBetween(a, b, options = {}) {
  a = asDate(a, 'a'); b = asDate(b, 'b');
  let ka = keyOfInstant(a, options.timeZone || 'Asia/Riyadh');
  const kb = keyOfInstant(b, options.timeZone || 'Asia/Riyadh');
  if (ka === kb) return 0;
  const step = ka < kb ? 1 : -1;
  let count = 0;
  while (ka !== kb) {
    ka = addDaysKey(ka, step);
    if (isWorkingKey(ka, options)) count += step;
  }
  return count;
}

// ------------------------------------------------------------------ schedule DSL
const WEEKDAYS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Parse one `@filter` clause (text after the @). */
function parseFilter(raw, expr) {
  const f = raw.trim().toLowerCase();
  if (!f) throw new Error(`empty filter in "${expr}"`);
  if (f === 'daily') return { type: 'daily' };
  if (f === 'working' || f === 'saudi-working') return { type: 'working' };
  if (f === 'weekend') return { type: 'weekend' };
  if (f === 'ramadan') return { type: 'ramadan' };
  if (f.startsWith('hijri:')) {
    const hm = f.slice(6).match(/^(\*|\d{1,2})-(\*|\d{1,2})$/);
    if (!hm) throw new Error(`invalid hijri filter "${raw}"; use @hijri:MM-DD`);
    const filter = {
      type: 'hijri',
      month: hm[1] === '*' ? null : +hm[1],
      day: hm[2] === '*' ? null : +hm[2],
    };
    if (filter.month !== null && (filter.month < 1 || filter.month > 12)) throw new Error('hijri month must be 1..12');
    if (filter.day !== null && (filter.day < 1 || filter.day > 30)) throw new Error('hijri day must be 1..30');
    return filter;
  }
  const days = f.split(',').map((x) => x.trim());
  if (!days.every((d) => d in WEEKDAYS)) throw new Error(`unknown filter "${raw}"`);
  return { type: 'weekdays', days: days.map((d) => WEEKDAYS[d]) };
}

/**
 * Parse a mawqit schedule expression:
 *   <anchor>[+/-offset] [@filter]
 * anchor: fajr|sunrise|dhuhr|asr|maghrib|isha | HH:MM
 * offset: +30m, -15m, +1h, +1h30m, -45s
 * filter: @daily (default) | @working | @weekend | @ramadan |
 *         @sun,mon,... (comma list) | @hijri:MM-DD | @hijri:*-DD | @hijri:MM-*
 *   Several filters are ANDed: `fajr @working @ramadan`.
 */
function parseSchedule(expr) {
  if (typeof expr !== 'string' || !expr.trim()) throw new Error('schedule expression must be a non-empty string');
  const [main, ...filterParts] = expr.trim().split(/\s*@\s*/);
  const m = main.match(/^([a-z]+|\d{1,2}:\d{2})\s*([+-]\s*(?:\d+h)?\s*(?:\d+m)?\s*(?:\d+s)?)?$/i);
  if (!m) throw new Error(`cannot parse schedule "${expr}"`);
  const anchorRaw = m[1].toLowerCase();
  let anchor;
  if (PRAYERS.includes(anchorRaw)) anchor = { type: 'prayer', prayer: anchorRaw };
  else if (/^\d{1,2}:\d{2}$/.test(anchorRaw)) {
    const [h, min] = anchorRaw.split(':').map(Number);
    if (h > 23 || min > 59) throw new Error(`invalid time "${anchorRaw}"`);
    anchor = { type: 'clock', minutes: h * 60 + min };
  } else {
    throw new Error(`unknown anchor "${anchorRaw}"; use a prayer name or HH:MM`);
  }
  let offsetMinutes = 0;
  if (m[2]) {
    const sign = m[2].trim().startsWith('-') ? -1 : 1;
    const h = /(\d+)h/.exec(m[2]); const min = /(\d+)m/.exec(m[2]); const s = /(\d+)s/.exec(m[2]);
    offsetMinutes = sign * ((h ? +h[1] * 60 : 0) + (min ? +min[1] : 0) + (s ? +s[1] / 60 : 0));
  }
  let filter = { type: 'daily' };
  if (filterParts.length) {
    const parsed = filterParts.map((f) => parseFilter(f, expr));
    filter = parsed.length === 1 ? parsed[0] : { type: 'all', filters: parsed };
  }
  return { anchor, offsetMinutes, filter, source: expr };
}

function explainSchedule(expr) {
  const s = typeof expr === 'string' ? parseSchedule(expr) : expr;
  const anchorText = s.anchor.type === 'prayer'
    ? `${s.anchor.prayer[0].toUpperCase() + s.anchor.prayer.slice(1)} (${PRAYER_NAMES_AR[s.anchor.prayer]})`
    : `${String(Math.floor(s.anchor.minutes / 60)).padStart(2, '0')}:${String(s.anchor.minutes % 60).padStart(2, '0')}`;
  const offsetText = s.offsetMinutes === 0 ? ''
    : ` ${s.offsetMinutes > 0 ? '+' : '−'} ${Math.abs(s.offsetMinutes)} min`;
  const describe = (filter) => {
  let filterText;
  switch (filter.type) {
    case 'working': filterText = 'on Saudi working days (Sun–Thu, excluding public holidays)'; break;
    case 'weekend': filterText = 'on the Saudi weekend (Fri–Sat)'; break;
    case 'ramadan': filterText = 'during Ramadan only'; break;
    case 'weekdays': filterText = 'on ' + filter.days.map((d) => WEEKDAY_NAMES[d]).join(', '); break;
    case 'hijri':
      filterText = `on Hijri ${filter.month === null ? 'any month' : HIJRI_MONTHS_EN[filter.month - 1]}${filter.day === null ? '' : ' day ' + filter.day}`;
      break;
    default: filterText = 'every day';
  }
  return filterText;
  };
  const filterText = s.filter.type === 'all' ? s.filter.filters.map(describe).join(' and ') : describe(s.filter);
  return `${anchorText}${offsetText}, ${filterText}`;
}

function dayMatchesFilter(key, filter, options) {
  const wd = weekdayOfKey(key);
  switch (filter.type) {
    case 'daily': return true;
    case 'all': return filter.filters.every((f) => dayMatchesFilter(key, f, options));
    case 'weekend': return wd === 5 || wd === 6;
    case 'weekdays': return filter.days.includes(wd);
    case 'working': return isWorkingKey(key, options);
    case 'ramadan': {
      const [y, m, d] = key.split('-').map(Number);
      return toHijri(new Date(Date.UTC(y, m - 1, d, 9))).month === 9;
    }
    case 'hijri': {
      const [y, m, d] = key.split('-').map(Number);
      const h = toHijri(new Date(Date.UTC(y, m - 1, d, 9)));
      return (filter.month === null || h.month === filter.month) &&
        (filter.day === null || h.day === filter.day);
    }
    default: return false;
  }
}

/**
 * Next N run instants for a schedule expression.
 * options: { from=now, count=5, city|lat/lng, method, timeZone, sector }
 */
function nextRuns(expr, options = {}) {
  const schedule = typeof expr === 'string' ? parseSchedule(expr) : expr;
  const from = options.from ? asDate(options.from, 'from') : new Date();
  const count = options.count ?? 5;
  if (!Number.isInteger(count) || count < 0) throw new RangeError('count must be a non-negative integer');
  const place = resolvePlace(options);
  const results = [];
  let key = keyOfInstant(from, place.timeZone);
  // Search up to ~6 years of days (covers yearly Hijri dates comfortably).
  for (let i = 0; i < 2200 && results.length < count; i++) {
    if (dayMatchesFilter(key, schedule.filter, options)) {
      const [y, m, d] = key.split('-').map(Number);
      let instant;
      if (schedule.anchor.type === 'clock') {
        instant = localToInstant(y, m, d, schedule.anchor.minutes + schedule.offsetMinutes, place);
      } else {
        const midday = localToInstant(y, m, d, 12 * 60, place);
        const pt = prayerTimes(midday, options);
        instant = new Date(pt.times[schedule.anchor.prayer].getTime() + schedule.offsetMinutes * 60000);
      }
      if (instant > from) results.push(instant);
    }
    key = addDaysKey(key, 1);
  }
  return results;
}

module.exports = {
  CITIES, METHODS, PRAYERS, PRAYER_NAMES_AR, HIJRI_MONTHS, HIJRI_MONTHS_EN,
  prayerTimes, prayerTimesRange, nextPrayer, qibla,
  toHijri, fromHijri, isRamadan,
  saudiHolidays, isWorkingDay, workingHours, addWorkingDays, workingDaysBetween,
  parseSchedule, explainSchedule, nextRuns,
};
module.exports.default = prayerTimes;
