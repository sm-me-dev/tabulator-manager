<?php

namespace TabulatorManager\Laravel;

/**
 * Pure PHP Jalali (Solar Hijri) calendar converter & digit normalizer matching
 * `@tabulator-manager/core`'s `StandardJalaliDateAdapter` contract.
 *
 * Date-only values ("YYYY/MM/DD" or "YYYY-MM-DD") are treated as calendar dates
 * without timezone drift. Range separator is strict " تا ".
 */
final class JalaliDate
{
    public const RANGE_SEPARATOR = ' تا ';

    private const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
    private const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
    private const ASCII_DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

    /**
     * 33-year Iranian solar leap cycle remainders matching ICU/Intl Persian calendar
     * across modern dates (1300-1500 SH).
     */
    private const LEAP_REMAINDERS = [1, 5, 9, 13, 17, 22, 26, 30];

    public static function normalizeDigits(string $input): string
    {
        if ($input === '') {
            return '';
        }
        $out = str_replace(self::PERSIAN_DIGITS, self::ASCII_DIGITS, $input);
        return str_replace(self::ARABIC_DIGITS, self::ASCII_DIGITS, $out);
    }

    public static function isLeapYear(int $jy): bool
    {
        $mod = $jy % 33;
        if ($mod < 0) {
            $mod += 33;
        }
        return in_array($mod, self::LEAP_REMAINDERS, true);
    }

    public static function daysInMonth(int $jy, int $jm): int
    {
        if ($jm >= 1 && $jm <= 6) {
            return 31;
        }
        if ($jm >= 7 && $jm <= 11) {
            return 30;
        }
        if ($jm === 12) {
            return self::isLeapYear($jy) ? 30 : 29;
        }
        return 0;
    }

    /**
     * @return array{year:int, month:int, day:int}|null
     */
    public static function parseParts(string $value): ?array
    {
        $normalized = self::normalizeDigits(trim($value));
        if (!preg_match('/^(\d{4})[-\\/](\d{1,2})[-\\/](\d{1,2})$/', $normalized, $m)) {
            return null;
        }
        $y = (int) $m[1];
        $mo = (int) $m[2];
        $d = (int) $m[3];
        if ($mo < 1 || $mo > 12 || $d < 1 || $d > 31) {
            return null;
        }
        return ['year' => $y, 'month' => $mo, 'day' => $d];
    }

    public static function isValidJalali(string $jalali): bool
    {
        $parts = self::parseParts($jalali);
        if ($parts === null || $parts['year'] < 1000 || $parts['year'] > 2000) {
            return false;
        }
        return $parts['day'] <= self::daysInMonth($parts['year'], $parts['month']);
    }

    public static function canonicalJalali(string $jalali): ?string
    {
        $parts = self::parseParts($jalali);
        if ($parts === null || $parts['year'] < 1000 || $parts['year'] > 2000) {
            return null;
        }
        if ($parts['day'] > self::daysInMonth($parts['year'], $parts['month'])) {
            return null;
        }
        return sprintf('%04d/%02d/%02d', $parts['year'], $parts['month'], $parts['day']);
    }

    public static function toGregorian(string $jalali): ?string
    {
        $parts = self::parseParts($jalali);
        if ($parts === null) {
            return null;
        }
        $jy = $parts['year'];
        $jm = $parts['month'];
        $jd = $parts['day'];
        if ($jy < 1000 || $jy > 2000 || $jd > self::daysInMonth($jy, $jm)) {
            return null;
        }

        $jy2 = $jy - 979;
        $jm2 = $jm - 1;
        $jd2 = $jd - 1;

        $jDayNo = 365 * $jy2 + intdiv($jy2, 33) * 8 + intdiv(($jy2 % 33) + 3, 4);
        for ($i = 0; $i < $jm2; $i++) {
            $jDayNo += ($i < 6) ? 31 : 30;
        }
        $jDayNo += $jd2;

        $gDayNo = $jDayNo + 79;
        $gy = 1600 + 400 * intdiv($gDayNo, 146097);
        $gDayNo %= 146097;

        $leap = true;
        if ($gDayNo >= 36525) {
            $gDayNo--;
            $gy += 100 * intdiv($gDayNo, 36524);
            $gDayNo %= 36524;
            if ($gDayNo >= 365) {
                $gDayNo++;
            } else {
                $leap = false;
            }
        }

        $gy += 4 * intdiv($gDayNo, 1461);
        $gDayNo %= 1461;

        if ($gDayNo >= 366) {
            $leap = false;
            $gDayNo--;
            $gy += intdiv($gDayNo, 365);
            $gDayNo %= 365;
        }

        $gDaysInMonth = [31, $leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        $gm = 0;
        for (; $gm < 12 && $gDayNo >= $gDaysInMonth[$gm]; $gm++) {
            $gDayNo -= $gDaysInMonth[$gm];
        }

        return sprintf('%04d-%02d-%02d', $gy, $gm + 1, $gDayNo + 1);
    }

    public static function toJalali(string $gregorianIso): ?string
    {
        $parts = self::parseParts($gregorianIso);
        if ($parts === null) {
            return null;
        }
        $gy = $parts['year'];
        $gm = $parts['month'];
        $gd = $parts['day'];
        if (!checkdate($gm, $gd, $gy)) {
            return null;
        }

        $gDaysInMonth = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        $gy2 = $gy - 1600;
        $gm2 = $gm - 1;
        $gd2 = $gd - 1;

        $gDayNo = 365 * $gy2 + intdiv($gy2 + 3, 4) - intdiv($gy2 + 99, 100) + intdiv($gy2 + 399, 400);
        for ($i = 0; $i < $gm2; $i++) {
            $gDayNo += $gDaysInMonth[$i];
        }
        if ($gm2 > 1 && (($gy % 4 === 0 && $gy % 100 !== 0) || ($gy % 400 === 0))) {
            $gDayNo++;
        }
        $gDayNo += $gd2;

        $jDayNo = $gDayNo - 79;
        $jNp = intdiv($jDayNo, 12053);
        $jDayNo %= 12053;

        $jy = 979 + 33 * $jNp + 4 * intdiv($jDayNo, 1461);
        $jDayNo %= 1461;

        if ($jDayNo >= 366) {
            $jy += intdiv($jDayNo - 1, 365);
            $jDayNo = ($jDayNo - 1) % 365;
        }

        $jDaysInMonth = [31, 31, 31, 31, 31, 31, 30, 30, 30, 30, 30, 29];
        $jm = 0;
        for (; $jm < 11 && $jDayNo >= $jDaysInMonth[$jm]; $jm++) {
            $jDayNo -= $jDaysInMonth[$jm];
        }

        return sprintf('%04d/%02d/%02d', $jy, $jm + 1, $jDayNo + 1);
    }

    /**
     * Split a Jalali range string ("from تا to", open-ended, or single date) into validated bounds.
     *
     * @return array{from: ?string, to: ?string, valid: bool, inverted: bool}
     */
    public static function parseRange(string $value): array
    {
        $normalized = self::normalizeDigits(trim($value));
        if ($normalized === '') {
            return ['from' => null, 'to' => null, 'valid' => true, 'inverted' => false];
        }

        $sep = self::RANGE_SEPARATOR;
        $trimmedSep = trim($sep);
        if (str_contains($normalized, $sep)) {
            $parts = array_map('trim', explode($sep, $normalized));
        } elseif (str_contains($normalized, $trimmedSep)) {
            $parts = array_map('trim', explode($trimmedSep, $normalized));
        } else {
            $parts = [$normalized];
        }

        if (count($parts) > 2) {
            return ['from' => null, 'to' => null, 'valid' => false, 'inverted' => false];
        }

        $rawFrom = ($parts[0] ?? '') !== '' ? $parts[0] : null;
        $rawTo = ($parts[1] ?? '') !== '' ? $parts[1] : null;

        $from = $rawFrom !== null ? self::canonicalJalali($rawFrom) : null;
        $to = $rawTo !== null ? self::canonicalJalali($rawTo) : null;

        if (($rawFrom !== null && $from === null) || ($rawTo !== null && $to === null)) {
            return ['from' => $from, 'to' => $to, 'valid' => false, 'inverted' => false];
        }

        if ($from !== null && $to !== null && $from > $to) {
            return ['from' => $from, 'to' => $to, 'valid' => false, 'inverted' => true];
        }

        return ['from' => $from, 'to' => $to, 'valid' => true, 'inverted' => false];
    }
}
