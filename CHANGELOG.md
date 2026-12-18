# Changelog

## 1.1.0

- **Fix:** more than one `@filter` in a schedule was silently ignored
  (`fajr @working @ramadan` ran on every working day). Filters are now
  ANDed; empty or unknown clauses throw. Single-filter schedules parse exactly as before.
- **New:** `prayerTimesRange(from, days, options)` for timetables, and CLI
  `mawqit timetable [--days N] [--from YYYY-MM-DD]`.
- **New:** CLI honours `--method` and `--sector` on all commands.
- **Input validation:** invalid dates, out-of-range lat/lng, bad `adjustments`
  keys/values, non-integer `count`/`n`, and invalid Hijri dates now throw clear
  TypeError/RangeError messages instead of Intl internals.
- **Types:** `PrayerOptions`, `PrayerName`, method union, typed filters, `prayerTimesRange`.
- Tests: 17 → 23. Known and unchanged: `nextPrayer().current` is `null` before Fajr.

## 1.0.0

- Initial release.
