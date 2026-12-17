export interface Place { name: string; nameAr?: string; lat: number; lng: number }
export declare const CITIES: Record<string, Place>;
export declare const METHODS: Record<string, { name: string; [key: string]: unknown }>;
export declare const PRAYERS: string[];
export declare const PRAYER_NAMES_AR: Record<string, string>;
export declare const HIJRI_MONTHS: string[];
export declare const HIJRI_MONTHS_EN: string[];

export interface PlaceOptions {
  city?: string;
  lat?: number;
  lng?: number;
  name?: string;
  timeZone?: string;
  tzOffset?: number;
}

export interface HijriDate {
  year: number; month: number; day: number;
  monthName: string; monthNameEn: string;
}

export interface PrayerTimesResult {
  place: Place & { timeZone: string };
  method: string;
  ramadan: boolean;
  hijri: HijriDate;
  gregorian: { year: number; month: number; day: number; weekday: number };
  times: Record<'fajr' | 'sunrise' | 'dhuhr' | 'asr' | 'maghrib' | 'isha', Date>;
  formatted: Record<'fajr' | 'sunrise' | 'dhuhr' | 'asr' | 'maghrib' | 'isha', string>;
}

export declare function prayerTimes(
  date?: Date,
  options?: PlaceOptions & {
    method?: string;
    asrFactor?: 1 | 2;
    adjustments?: Partial<Record<string, number>>;
  }
): PrayerTimesResult;

export declare function nextPrayer(
  date?: Date,
  options?: PlaceOptions & { method?: string }
): {
  current: { name: string; nameAr: string; time: Date } | null;
  next: { name: string; nameAr: string; time: Date };
  msUntil: number;
};

export declare function qibla(lat: number, lng: number): number;
export declare function toHijri(date?: Date): HijriDate;
export declare function fromHijri(year: number, month: number, day: number): Date;
export declare function isRamadan(date?: Date): boolean;

export interface SaudiHoliday { date: string; name: string; nameAr: string; weekday: number }
export declare function saudiHolidays(
  gregorianYear: number,
  options?: { sector?: 'private' | 'government' }
): SaudiHoliday[];
export declare function isWorkingDay(
  date?: Date,
  options?: { sector?: 'private' | 'government'; timeZone?: string }
): boolean;
export declare function workingHours(
  date?: Date,
  options?: { sector?: 'private' | 'government' }
): { working: boolean; ramadan: boolean; hours: number; start?: string; end?: string; note?: string };
export declare function addWorkingDays(date: Date, n: number, options?: PlaceOptions & { sector?: string }): Date;
export declare function workingDaysBetween(a: Date, b: Date, options?: { sector?: string; timeZone?: string }): number;

export interface Schedule {
  anchor: { type: 'prayer'; prayer: string } | { type: 'clock'; minutes: number };
  offsetMinutes: number;
  filter: { type: string; days?: number[]; month?: number | null; day?: number | null };
  source: string;
}
export declare function parseSchedule(expr: string): Schedule;
export declare function explainSchedule(expr: string | Schedule): string;
export declare function nextRuns(
  expr: string | Schedule,
  options?: PlaceOptions & { from?: Date | string; count?: number; method?: string; sector?: string }
): Date[];
export default prayerTimes;
