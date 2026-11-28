<?php

use TabulatorManager\Laravel\JalaliDate;

uses(\Tests\TestCase::class);

it('normalizes Persian and Arabic-Indic digits cleanly', function () {
    expect(JalaliDate::normalizeDigits('۱۴۰۳/۰۸/۱۵'))->toBe('1403/08/15');
    expect(JalaliDate::normalizeDigits('١٤٠٣-١٢-٣٠'))->toBe('1403-12-30');
    expect(JalaliDate::normalizeDigits('۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩'))->toBe('01234567890123456789');
});

it('handles Iranian solar leap years and known Jalali-Gregorian boundaries identically to core', function () {
    // 1403 is leap in 33-year cycle (1403 % 33 === 17)
    expect(JalaliDate::isLeapYear(1403))->toBeTrue();
    expect(JalaliDate::isLeapYear(1402))->toBeFalse();
    expect(JalaliDate::isLeapYear(1404))->toBeFalse();
    expect(JalaliDate::isLeapYear(1408))->toBeTrue();

    expect(JalaliDate::daysInMonth(1403, 12))->toBe(30);
    expect(JalaliDate::daysInMonth(1402, 12))->toBe(29);

    expect(JalaliDate::toGregorian('1403/01/01'))->toBe('2024-03-20');
    expect(JalaliDate::toGregorian('1403/12/30'))->toBe('2025-03-20');
    expect(JalaliDate::toGregorian('1404/01/01'))->toBe('2025-03-21');
    expect(JalaliDate::toGregorian('1402/12/29'))->toBe('2024-03-19');
    expect(JalaliDate::toGregorian('1402/12/30'))->toBeNull();
    expect(JalaliDate::toGregorian('1403/13/01'))->toBeNull();

    expect(JalaliDate::toJalali('2024-03-20'))->toBe('1403/01/01');
    expect(JalaliDate::toJalali('2025-03-20'))->toBe('1403/12/30');
    expect(JalaliDate::toJalali('2025-03-21'))->toBe('1404/01/01');
    expect(JalaliDate::toJalali('2023-02-29'))->toBeNull();
    expect(JalaliDate::toJalali('2024-02-29'))->toBe('1402/12/10');
});

it('parses closed, open-ended, single, invalid, and inverted Jalali ranges', function () {
    expect(JalaliDate::parseRange('۱۴۰۳/۰۸/۱۵ تا ۱۴۰۳/۰۸/۳۰'))->toBe([
        'from' => '1403/08/15',
        'to' => '1403/08/30',
        'valid' => true,
        'inverted' => false,
    ]);

    expect(JalaliDate::parseRange(' تا ۱۴۰۳/۰۶/۳۱'))->toBe([
        'from' => null,
        'to' => '1403/06/31',
        'valid' => true,
        'inverted' => false,
    ]);

    expect(JalaliDate::parseRange('۱۴۰۳/۰۱/۰۱ تا '))->toBe([
        'from' => '1403/01/01',
        'to' => null,
        'valid' => true,
        'inverted' => false,
    ]);

    expect(JalaliDate::parseRange('1403/05/10'))->toBe([
        'from' => '1403/05/10',
        'to' => null,
        'valid' => true,
        'inverted' => false,
    ]);

    $inverted = JalaliDate::parseRange('1403/06/01 تا 1403/01/01');
    expect($inverted['valid'])->toBeFalse();
    expect($inverted['inverted'])->toBeTrue();

    $invalid = JalaliDate::parseRange('1402/12/30 تا 1403/01/05');
    expect($invalid['valid'])->toBeFalse();
    expect($invalid['inverted'])->toBeFalse();
});
