// Jalali calendar contract and adapters.
// Strict format contract: "YYYY-MM-DD" or "YYYY/MM/DD" (with 4-digit year, 2-digit month, 2-digit day).
// Range separator: " تا ".
// Supports Persian digits (۰-۹) and Arabic digits (٠-٩).
//
// Date-only & Timezone Rule:
// - Date-only inputs ("YYYY-MM-DD" or "YYYY/MM/DD") are treated as calendar dates without
//   local timezone offsets so calendar boundaries never shift across timezones.
// - Datetime inputs ("YYYY-MM-DDTHH:mm:ssZ" or "YYYY-MM-DD HH:mm:ss") are formatted in the
//   configured `timeZone` (default: "Asia/Tehran").

export interface JalaliDateAdapter {
  // Convert a Jalali date string "jYYYY/jMM/jDD" or "jYYYY-jMM-jDD" to a Gregorian ISO date "YYYY-MM-DD".
  toGregorian(jalali: string): string | null;
  // Convert a Gregorian ISO date "YYYY-MM-DD" to a Jalali date string "jYYYY/jMM/jDD".
  toJalali(gregorianISO: string): string | null;
  // Format a Jalali date for display (locale aware).
  format(jalali: string, options?: Intl.DateTimeFormatOptions): string;
  // Split a range value "from تا to" into [from, to] Jalali date strings.
  splitRange(value: string): [string | null, string | null];
  // Join two Jalali dates into a range value "from تا to".
  joinRange(from: string | null, to: string | null): string;
}

export const RANGE_SEPARATOR = " تا ";

export const JALALI_MONTH_NAMES = [
  "فروردین",
  "اردیبهشت",
  "خرداد",
  "تیر",
  "مرداد",
  "شهریور",
  "مهر",
  "آبان",
  "آذر",
  "دی",
  "بهمن",
  "اسفند",
] as const;

export const JALALI_WEEKDAY_SHORTHAND = [
  "ش",
  "ی",
  "د",
  "س",
  "چ",
  "پ",
  "ج",
] as const;

const PERSIAN_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];
const ARABIC_DIGITS = ["٠", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩"];

/**
 * Normalize Persian and Arabic-Indic digits to standard ASCII digits (0-9).
 */
export function normalizeDigits(input: string): string {
  if (!input) return "";
  let result = String(input);
  for (let i = 0; i < 10; i++) {
    result = result.split(PERSIAN_DIGITS[i]).join(String(i));
    result = result.split(ARABIC_DIGITS[i]).join(String(i));
  }
  return result;
}

const STRICT_DATE_REGEX = /^(\d{4})[-/](\d{2})[-/](\d{2})$/;
const LOOSE_DATE_REGEX = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/;

/**
 * Validate that a date string matches strict YYYY-MM-DD or YYYY/MM/DD format.
 */
export function isValidDateFormat(value: string): boolean {
  const normalized = normalizeDigits(value.trim());
  return STRICT_DATE_REGEX.test(normalized);
}

/**
 * Parse a date string into year, month, and day integers.
 */
export function parseDateParts(
  value: string,
  strict = false
): { year: number; month: number; day: number } | null {
  const normalized = normalizeDigits(value.trim());
  const regex = strict ? STRICT_DATE_REGEX : LOOSE_DATE_REGEX;
  const match = regex.exec(normalized);
  if (!match) return null;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

/**
 * Pad a number with leading zeroes to 2 digits.
 */
function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

const PERSIAN_FORMATTER = new Intl.DateTimeFormat("en-u-ca-persian", {
  timeZone: "UTC",
  year: "numeric",
  month: "numeric",
  day: "numeric",
});

function getPersianPartsFromUtcDate(date: Date): { year: number; month: number; day: number } | null {
  const fparts = PERSIAN_FORMATTER.formatToParts(date);
  const year = Number(fparts.find((p) => p.type === "year")?.value);
  const month = Number(fparts.find((p) => p.type === "month")?.value);
  const day = Number(fparts.find((p) => p.type === "day")?.value);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return null;
  }
  return { year, month, day };
}

/**
 * Determine whether a Jalali year is a leap year (Esfand has 30 days)
 * using the astronomical Persian calendar exposed by Intl.
 */
export function isJalaliLeapYear(jalaliYear: number): boolean {
  return new StandardJalaliDateAdapter().toGregorian(`${jalaliYear}/12/30`) !== null;
}

/**
 * Return the exact number of days in a given Jalali year and month (1-12).
 */
export function daysInJalaliMonth(jalaliYear: number, month: number): number {
  if (month >= 1 && month <= 6) return 31;
  if (month >= 7 && month <= 11) return 30;
  if (month === 12) return isJalaliLeapYear(jalaliYear) ? 30 : 29;
  return 0;
}

/**
 * Validate whether a Jalali calendar date exists (e.g., rejects 1402/12/30 and 1403/07/31).
 */
export function isValidJalaliDate(jalali: string): boolean {
  return new StandardJalaliDateAdapter().toGregorian(jalali) !== null;
}

export interface ParsedJalaliRange {
  from: string | null;
  to: string | null;
  valid: boolean;
  inverted: boolean;
}

/**
 * Parse a Jalali range expression ("from تا to", open-ended, or single date),
 * normalizing Persian/Arabic digits and validating calendar boundaries and order.
 */
export function parseJalaliRange(
  value: string,
  adapter: JalaliDateAdapter = new StandardJalaliDateAdapter()
): ParsedJalaliRange {
  if (!value || value.trim() === "") {
    return { from: null, to: null, valid: true, inverted: false };
  }
  const normalized = normalizeDigits(value).trim();
  const [rawFrom, rawTo] = adapter.splitRange(normalized);

  if (rawFrom === null && rawTo === null) {
    return { from: null, to: null, valid: false, inverted: false };
  }

  const fromNorm = rawFrom ? normalizeJalaliDateString(rawFrom, adapter) : null;
  const toNorm = rawTo ? normalizeJalaliDateString(rawTo, adapter) : null;

  if ((rawFrom && !fromNorm) || (rawTo && !toNorm)) {
    return { from: fromNorm, to: toNorm, valid: false, inverted: false };
  }

  if (fromNorm && toNorm && fromNorm > toNorm) {
    return { from: fromNorm, to: toNorm, valid: false, inverted: true };
  }

  return { from: fromNorm, to: toNorm, valid: true, inverted: false };
}

function normalizeJalaliDateString(raw: string, adapter: JalaliDateAdapter): string | null {
  const parts = parseDateParts(raw);
  if (!parts) return null;
  const canonical = `${parts.year}/${pad2(parts.month)}/${pad2(parts.day)}`;
  return adapter.toGregorian(canonical) ? canonical : null;
}

/**
 * Format a Gregorian ISO date/datetime or Jalali date string as a Jalali date string.
 * Date-only values stay timezone-independent; timestamps default to "Asia/Tehran".
 */
export function formatJalaliDate(
  value: unknown,
  options: { format?: string; timeZone?: string; fallback?: string } = {}
): string {
  const fallback = options.fallback ?? "---";
  if (value === null || value === undefined) return fallback;
  const raw = normalizeDigits(String(value).trim());
  if (!raw) return fallback;

  const adapter = new StandardJalaliDateAdapter();
  const dateOnly = parseDateParts(raw);
  if (dateOnly) {
    // If year < 1700 treat as Jalali date-only, otherwise Gregorian ISO date-only.
    let jy: number;
    let jm: number;
    let jd: number;
    if (dateOnly.year < 1700) {
      if (!adapter.toGregorian(raw)) return fallback;
      jy = dateOnly.year;
      jm = dateOnly.month;
      jd = dateOnly.day;
    } else {
      const jalali = adapter.toJalali(raw);
      if (!jalali) return fallback;
      const jp = parseDateParts(jalali)!;
      jy = jp.year;
      jm = jp.month;
      jd = jp.day;
    }
    return applyJalaliPattern(options.format || "YYYY/MM/DD", {
      year: jy,
      month: jm,
      day: jd,
      hour: 0,
      minute: 0,
      second: 0,
    });
  }

  const parsed = parseTimestamp(raw);
  if (!parsed) return fallback;
  const parts = getJalaliTimestampParts(parsed, options.timeZone || "Asia/Tehran");
  if (!parts) return fallback;
  return applyJalaliPattern(options.format || "YYYY/MM/DD", parts);
}

/**
 * Format a timestamp or date string as Jalali datetime (default "HH:mm - YYYY/MM/DD").
 */
export function formatJalaliDatetime(
  value: unknown,
  options: { format?: string; timeZone?: string; fallback?: string } = {}
): string {
  return formatJalaliDate(value, {
    format: options.format || "HH:mm - YYYY/MM/DD",
    timeZone: options.timeZone || "Asia/Tehran",
    fallback: options.fallback ?? "---",
  });
}

function parseTimestamp(raw: string): Date | null {
  const isoCandidate = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(raw)
    ? raw.replace(" ", "T") + "Z"
    : raw;
  const d = new Date(isoCandidate);
  return Number.isNaN(d.getTime()) ? null : d;
}

function getJalaliTimestampParts(
  date: Date,
  timeZone: string
): { year: number; month: number; day: number; hour: number; minute: number; second: number } | null {
  try {
    const formatter = new Intl.DateTimeFormat("en-u-ca-persian", {
      timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    const parts = formatter.formatToParts(date);
    const getNum = (t: string): number => Number(parts.find((p) => p.type === t)?.value ?? NaN);
    const year = getNum("year");
    const month = getNum("month");
    const day = getNum("day");
    const hourRaw = getNum("hour");
    const hour = hourRaw === 24 ? 0 : hourRaw;
    const minute = getNum("minute");
    const second = getNum("second");
    if ([year, month, day, hour, minute, second].some((n) => Number.isNaN(n))) {
      return null;
    }
    return { year, month, day, hour, minute, second };
  } catch {
    return null;
  }
}

function applyJalaliPattern(
  pattern: string,
  parts: { year: number; month: number; day: number; hour: number; minute: number; second: number }
): string {
  return pattern
    .split("YYYY").join(String(parts.year))
    .split("MM").join(pad2(parts.month))
    .split("DD").join(pad2(parts.day))
    .split("HH").join(pad2(parts.hour))
    .split("mm").join(pad2(parts.minute))
    .split("ss").join(pad2(parts.second));
}

/**
 * Standard production-grade Jalali date adapter with bidirectional conversion,
 * Persian/Arabic digit normalization, leap-year boundary validation, and range parsing.
 */
export class StandardJalaliDateAdapter implements JalaliDateAdapter {
  toGregorian(jalali: string): string | null {
    if (!jalali) return null;
    const parts = parseDateParts(jalali);
    if (!parts) return null;
    const { year: jy, month: jm, day: jd } = parts;
    if (jy < 1000 || jy > 2000) return null;

    // Day of year in Jalali calendar
    const dayOfYear =
      jm <= 6 ? (jm - 1) * 31 + jd : 186 + (jm - 7) * 30 + jd;
    const base = Date.UTC(jy + 621, 2, 20);
    const approx = new Date(base + (dayOfYear - 1) * 86400000);

    for (let offset = -4; offset <= 4; offset++) {
      const testDate = new Date(approx.getTime() + offset * 86400000);
      const persian = getPersianPartsFromUtcDate(testDate);
      if (persian && persian.year === jy && persian.month === jm && persian.day === jd) {
        return testDate.toISOString().slice(0, 10);
      }
    }

    return null;
  }

  toJalali(gregorianISO: string): string | null {
    if (!gregorianISO) return null;
    const parts = parseDateParts(gregorianISO);
    if (!parts) return null;
    const { year: gy, month: gm, day: gd } = parts;

    const date = new Date(Date.UTC(gy, gm - 1, gd));
    if (
      Number.isNaN(date.getTime()) ||
      date.getUTCFullYear() !== gy ||
      date.getUTCMonth() !== gm - 1 ||
      date.getUTCDate() !== gd
    ) {
      return null;
    }

    const persian = getPersianPartsFromUtcDate(date);
    if (!persian) return null;
    return `${persian.year}/${pad2(persian.month)}/${pad2(persian.day)}`;
  }

  format(jalali: string, _options?: Intl.DateTimeFormatOptions): string {
    const normalized = normalizeDigits(jalali.trim());
    const parts = parseDateParts(normalized);
    if (!parts) return normalized;
    return `${parts.year}/${pad2(parts.month)}/${pad2(parts.day)}`;
  }

  splitRange(value: string): [string | null, string | null] {
    if (!value || value.trim() === "") return [null, null];
    const normalized = normalizeDigits(value);
    if (normalized.includes(RANGE_SEPARATOR)) {
      const parts = normalized.split(RANGE_SEPARATOR).map((p) => p.trim());
      if (parts.length === 2) return [parts[0] || null, parts[1] || null];
      return [null, null];
    }
    const trimmedSeparator = RANGE_SEPARATOR.trim();
    if (normalized.includes(trimmedSeparator)) {
      const parts = normalized.split(trimmedSeparator).map((p) => p.trim());
      if (parts.length === 2) return [parts[0] || null, parts[1] || null];
      return [null, null];
    }
    return [normalized.trim() || null, null];
  }

  joinRange(from: string | null, to: string | null): string {
    const a = from ? normalizeDigits(from.trim()) : "";
    const b = to ? normalizeDigits(to.trim()) : "";
    if (!a && !b) return "";
    if (!a) return b;
    if (!b) return a;
    return `${a}${RANGE_SEPARATOR}${b}`;
  }
}

/**
 * Minimal fallback adapter that operates on Jalali strings without conversion.
 * Preserves legacy fallback behaviour.
 */
export class JalaliDateAdapterFallback implements JalaliDateAdapter {
  toGregorian(_jalali: string): string | null {
    return null;
  }

  toJalali(_gregorianISO: string): string | null {
    return null;
  }

  format(jalali: string, _options?: Intl.DateTimeFormatOptions): string {
    return jalali;
  }

  splitRange(value: string): [string | null, string | null] {
    if (!value || value.trim() === "") return [null, null];
    const parts = value.split(RANGE_SEPARATOR).map((p) => p.trim());
    if (parts.length === 2) return [parts[0] || null, parts[1] || null];
    if (parts.length === 1) return [parts[0] || null, null];
    return [null, null];
  }

  joinRange(from: string | null, to: string | null): string {
    const a = from ?? "";
    const b = to ?? "";
    if (!a && !b) return "";
    if (!a) return b;
    if (!b) return a;
    return `${a}${RANGE_SEPARATOR}${b}`;
  }
}
