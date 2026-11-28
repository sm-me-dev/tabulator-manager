import { describe, it, expect, vi, afterEach } from "vitest";
import {
  attachJalaliDatePicker,
  daysInJalaliMonth,
  formatJalaliDate,
  formatJalaliDatetime,
  isJalaliLeapYear,
  isValidJalaliDate,
  parseJalaliRange,
  StandardJalaliDateAdapter,
} from "../src/index.js";

describe("Jalali leap years, invalid boundaries, datetime & interactive picker", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("handles Jalali leap-year Esfand boundaries and invalid dates strictly", () => {
    const adapter = new StandardJalaliDateAdapter();

    // 1403 is a leap year (Esfand has 30 days -> 2025-03-20)
    expect(isJalaliLeapYear(1403)).toBe(true);
    expect(daysInJalaliMonth(1403, 12)).toBe(30);
    expect(adapter.toGregorian("1403/12/30")).toBe("2025-03-20");
    expect(adapter.toJalali("2025-03-20")).toBe("1403/12/30");
    expect(isValidJalaliDate("1403/12/30")).toBe(true);

    // 1402 is NOT a leap year (Esfand has 29 days)
    expect(isJalaliLeapYear(1402)).toBe(false);
    expect(daysInJalaliMonth(1402, 12)).toBe(29);
    expect(adapter.toGregorian("1402/12/30")).toBeNull();
    expect(isValidJalaliDate("1402/12/30")).toBe(false);

    // 31st of Mehr (month 7) is invalid
    expect(daysInJalaliMonth(1403, 7)).toBe(30);
    expect(adapter.toGregorian("1403/07/31")).toBeNull();

    // Invalid Gregorian dates must return null instead of rolling over
    expect(adapter.toJalali("2024-02-30")).toBeNull();
    expect(adapter.toJalali("2023-02-29")).toBeNull();
    expect(adapter.toJalali("2024-02-29")).toBe("1402/12/10");
  });

  it("parses open-ended, Persian/Arabic digit, and inverted Jalali ranges", () => {
    expect(parseJalaliRange("۱۴۰۳/۰۱/۰۱ تا ۱۴۰۳/۰۶/۳۰")).toEqual({
      from: "1403/01/01",
      to: "1403/06/30",
      valid: true,
      inverted: false,
    });
    expect(parseJalaliRange("١٤٠٣/٠٢/٠١ تا ")).toEqual({
      from: "1403/02/01",
      to: null,
      valid: true,
      inverted: false,
    });
    expect(parseJalaliRange(" تا ۱۴۰۳/۰۶/۳۱")).toEqual({
      from: null,
      to: "1403/06/31",
      valid: true,
      inverted: false,
    });
    expect(parseJalaliRange("1403/08/01 تا 1403/02/01")).toEqual({
      from: "1403/08/01",
      to: "1403/02/01",
      valid: false,
      inverted: true,
    });
    expect(parseJalaliRange("1402/12/30 تا 1403/01/05").valid).toBe(false);
  });

  it("formats Jalali date-only and timezone-aware datetimes safely", () => {
    expect(formatJalaliDate("2024-03-20")).toBe("1403/01/01");
    expect(formatJalaliDate("1403-08-15")).toBe("1403/08/15");
    expect(formatJalaliDatetime("2024-03-20T10:15:00Z", { timeZone: "UTC" })).toBe("10:15 - 1403/01/01");
    expect(formatJalaliDate(null)).toBe("---");
    expect(formatJalaliDate("not-a-date")).toBe("---");
  });

  it("mounts interactive Jalali picker, selects range, handles leap-year Esfand & cleans up", () => {
    const input = document.createElement("input");
    document.body.appendChild(input);

    const onChange = vi.fn();
    const onInvalid = vi.fn();
    const picker = attachJalaliDatePicker(input, {
      mode: "range",
      altInput: true,
      initialValue: "۱۴۰۳/۱۲/۰۱ تا ۱۴۰۳/۱۲/۳۰",
      onChange,
      onInvalid,
    });

    expect(picker.getValue()).toBe("1403/12/01 تا 1403/12/30");
    expect(picker.altInputEl?.value).toContain("اسفند 1403");

    picker.open();
    const calendar = document.querySelector(".tm-jalali-calendar") as HTMLElement;
    expect(calendar).not.toBeNull();
    expect(calendar.style.display).toBe("block");

    // 1403 Esfand has 30 day buttons
    expect(calendar.querySelectorAll(".tm-jalali-day").length).toBe(30);

    // Click day 5 and day 12 to select a new range
    const days = calendar.querySelectorAll<HTMLButtonElement>(".tm-jalali-day");
    days[4].click();
    days[11].click();

    expect(picker.getValue()).toBe("1403/12/05 تا 1403/12/12");
    expect(onChange).toHaveBeenCalledWith("1403/12/05 تا 1403/12/12", {
      from: "1403/12/05",
      to: "1403/12/12",
    });

    picker.setValue("1402/12/30", false);
    expect(onInvalid).toHaveBeenCalledWith("invalid_date", "1402/12/30");

    // Navigate prev/next months, change month/year, hover, reverse click, Today, Clear
    (calendar.querySelector(".tm-jalali-prev") as HTMLButtonElement).click();
    (calendar.querySelector(".tm-jalali-next") as HTMLButtonElement).click();
    const monthSel = calendar.querySelector(".tm-jalali-month-select") as HTMLSelectElement;
    monthSel.value = "1";
    monthSel.dispatchEvent(new Event("change"));
    const yearInp = calendar.querySelector(".tm-jalali-year-input") as HTMLInputElement;
    yearInp.value = "1404";
    yearInp.dispatchEvent(new Event("change"));
    const newDays = calendar.querySelectorAll<HTMLButtonElement>(".tm-jalali-day");
    newDays[15].click();
    newDays[4].dispatchEvent(new Event("mouseenter"));
    newDays[4].click(); // end < start swaps order
    expect(picker.getValue()).toBe("1404/01/05 تا 1404/01/16");

    (calendar.querySelectorAll(".tm-jalali-action-btn")[0] as HTMLButtonElement).click(); // Today
    (calendar.querySelector(".tm-jalali-action-btn.is-danger") as HTMLButtonElement).click(); // Clear
    expect(picker.getValue()).toBe("");

    picker.destroy();
    expect(document.querySelector(".tm-jalali-calendar")).toBeNull();
  });

  it("supports single-date mode with direct Persian typing and Escape/outside close", () => {
    const input = document.createElement("input");
    document.body.appendChild(input);
    const onChange = vi.fn();
    const onInvalid = vi.fn();
    const picker = attachJalaliDatePicker(input, {
      mode: "single",
      altInput: false,
      rtl: false,
      onChange,
      onInvalid,
    });

    input.value = "۱۴۰۳/۰۸/۱۵";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(picker.getValue()).toBe("1403/08/15");
    expect(onChange).toHaveBeenCalledWith("1403/08/15", { from: "1403/08/15", to: null });

    input.value = "bad-date";
    input.dispatchEvent(new Event("change"));
    expect(onInvalid).toHaveBeenCalledWith("invalid_date", "bad-date");

    picker.open();
    const cal = document.querySelector(".tm-jalali-calendar") as HTMLElement;
    (cal.querySelector(".tm-jalali-action-btn") as HTMLButtonElement).click();
    expect(cal.style.display).toBe("none");

    picker.open();
    document.body.click();
    expect(cal.style.display).toBe("none");
    picker.destroy();
  });
});
