import {
  JALALI_MONTH_NAMES,
  JALALI_WEEKDAY_SHORTHAND,
  RANGE_SEPARATOR,
  StandardJalaliDateAdapter,
  daysInJalaliMonth,
  normalizeDigits,
  parseDateParts,
  parseJalaliRange,
} from "./jalali.js";

export interface JalaliDatePickerOptions {
  mode?: "range" | "single";
  initialValue?: string;
  placeholder?: string;
  altInput?: boolean;
  rtl?: boolean;
  appendTo?: HTMLElement;
  onChange?: (value: string, range: { from: string | null; to: string | null }) => void;
  onInvalid?: (reason: "invalid_date" | "inverted_range", rawValue: string) => void;
}

export interface JalaliDatePickerInstance {
  getValue(): string;
  setValue(value: string, emit?: boolean): void;
  clear(emit?: boolean): void;
  open(): void;
  close(): void;
  destroy(): void;
  readonly input: HTMLInputElement;
  readonly altInputEl: HTMLInputElement | null;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function formatHumanJalali(dateStr: string): string {
  const parts = parseDateParts(dateStr);
  if (!parts) return dateStr;
  const monthName = JALALI_MONTH_NAMES[parts.month - 1] ?? String(parts.month);
  return `${parts.day} ${monthName} ${parts.year}`;
}

function formatMachineJalali(year: number, month: number, day: number): string {
  return `${year}/${pad2(month)}/${pad2(day)}`;
}

/**
 * Determine weekday index in Jalali Saturday-first order (0 = Saturday ... 6 = Friday).
 */
function firstWeekdayOfJalaliMonth(year: number, month: number, adapter: StandardJalaliDateAdapter): number {
  const greg = adapter.toGregorian(formatMachineJalali(year, month, 1));
  if (!greg) return 0;
  const d = new Date(`${greg}T00:00:00Z`);
  // JS getUTCDay(): 0=Sun, 1=Mon, ..., 6=Sat. Jalali wants 0=Sat, 1=Sun, ..., 6=Fri.
  return (d.getUTCDay() + 1) % 7;
}

/**
 * Attach a framework-neutral interactive Jalali calendar picker to an <input>.
 */
export function attachJalaliDatePicker(
  input: HTMLInputElement,
  options: JalaliDatePickerOptions = {}
): JalaliDatePickerInstance {
  const adapter = new StandardJalaliDateAdapter();
  const mode = options.mode ?? "range";
  const rtl = options.rtl ?? true;

  const todayJalali = adapter.toJalali(new Date().toISOString().slice(0, 10)) ?? "1403/01/01";
  const todayParts = parseDateParts(todayJalali) ?? { year: 1403, month: 1, day: 1 };

  let viewYear = todayParts.year;
  let viewMonth = todayParts.month;
  let selectedFrom: string | null = null;
  let selectedTo: string | null = null;
  let hoverDate: string | null = null;
  let isOpen = false;
  let destroyed = false;

  input.classList.add("tm-jalali-input");
  if (options.placeholder) {
    input.placeholder = options.placeholder;
  }

  let altInputEl: HTMLInputElement | null = null;
  if (options.altInput) {
    input.type = "hidden";
    altInputEl = document.createElement("input");
    altInputEl.type = "text";
    altInputEl.readOnly = true;
    altInputEl.className = `${input.className} tm-jalali-alt-input`.trim();
    altInputEl.placeholder = options.placeholder ?? (mode === "range" ? "از تاریخ تا تاریخ" : "انتخاب تاریخ");
    altInputEl.dir = rtl ? "rtl" : "ltr";
    input.insertAdjacentElement("afterend", altInputEl);
  }

  const popup = document.createElement("div");
  popup.className = "tm-jalali-calendar";
  popup.dir = rtl ? "rtl" : "ltr";
  popup.setAttribute("role", "dialog");
  popup.setAttribute("aria-label", "تقویم جلالی");
  popup.style.display = "none";

  const mountTarget = options.appendTo ?? document.body;

  const syncInputs = () => {
    const val =
      mode === "range"
        ? selectedFrom && selectedTo
          ? `${selectedFrom}${RANGE_SEPARATOR}${selectedTo}`
          : selectedFrom
            ? `${selectedFrom}${RANGE_SEPARATOR}`
            : selectedTo
              ? `${RANGE_SEPARATOR}${selectedTo}`
              : ""
        : selectedFrom ?? "";
    input.value = val;
    if (altInputEl) {
      if (selectedFrom && selectedTo) {
        altInputEl.value = `${formatHumanJalali(selectedFrom)}${RANGE_SEPARATOR}${formatHumanJalali(selectedTo)}`;
      } else if (selectedFrom) {
        altInputEl.value = formatHumanJalali(selectedFrom);
      } else {
        altInputEl.value = "";
      }
    }
  };

  const emitChange = () => {
    options.onChange?.(input.value, { from: selectedFrom, to: selectedTo });
  };

  const applyStringValue = (raw: string, emit = false): boolean => {
    const trimmed = normalizeDigits(raw).trim();
    if (!trimmed) {
      selectedFrom = null;
      selectedTo = null;
      syncInputs();
      if (emit) emitChange();
      return true;
    }

    if (mode === "single") {
      const parsed = parseDateParts(trimmed);
      if (!parsed) {
        options.onInvalid?.("invalid_date", raw);
        return false;
      }
      const canonical = formatMachineJalali(parsed.year, parsed.month, parsed.day);
      if (!adapter.toGregorian(canonical)) {
        options.onInvalid?.("invalid_date", raw);
        return false;
      }
      selectedFrom = canonical;
      selectedTo = null;
      viewYear = parsed.year;
      viewMonth = parsed.month;
      syncInputs();
      if (emit) emitChange();
      return true;
    }

    const parsedRange = parseJalaliRange(trimmed, adapter);
    if (!parsedRange.valid) {
      options.onInvalid?.(parsedRange.inverted ? "inverted_range" : "invalid_date", raw);
      return false;
    }
    selectedFrom = parsedRange.from;
    selectedTo = parsedRange.to;
    const anchor = parseDateParts(selectedFrom ?? selectedTo ?? "");
    if (anchor) {
      viewYear = anchor.year;
      viewMonth = anchor.month;
    }
    syncInputs();
    if (emit) emitChange();
    return true;
  };

  const positionPopup = () => {
    const anchor = altInputEl ?? input;
    const rect = anchor.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
    const viewportHeight = document.documentElement.clientHeight || window.innerHeight;
    const popupWidth = 280;
    const popupHeight = popup.offsetHeight || 290;
    const gap = 4;

    const maxLeft = Math.max(8, viewportWidth - popupWidth - 8);
    const left = Math.max(8, Math.min(rect.left, maxLeft));
    const fitsBelow = rect.bottom + gap + popupHeight <= viewportHeight - 8;
    const top = fitsBelow
      ? rect.bottom + gap + window.scrollY
      : Math.max(8 + window.scrollY, rect.top - popupHeight - gap + window.scrollY);

    popup.style.position = "absolute";
    popup.style.left = `${left + window.scrollX}px`;
    popup.style.top = `${top}px`;
    popup.style.zIndex = "1250";
  };

  const renderCalendar = () => {
    popup.innerHTML = "";

    // Header
    const header = document.createElement("div");
    header.className = "tm-jalali-header";

    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "tm-jalali-nav tm-jalali-prev";
    prevBtn.setAttribute("aria-label", "ماه قبل");
    prevBtn.textContent = "‹";
    prevBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (viewMonth === 1) {
        viewMonth = 12;
        viewYear -= 1;
      } else {
        viewMonth -= 1;
      }
      renderCalendar();
    });

    const titleWrap = document.createElement("div");
    titleWrap.className = "tm-jalali-title";

    const monthSelect = document.createElement("select");
    monthSelect.className = "tm-jalali-month-select";
    monthSelect.setAttribute("aria-label", "ماه");
    JALALI_MONTH_NAMES.forEach((name, idx) => {
      const opt = document.createElement("option");
      opt.value = String(idx + 1);
      opt.textContent = name;
      if (idx + 1 === viewMonth) opt.selected = true;
      monthSelect.appendChild(opt);
    });
    monthSelect.addEventListener("change", () => {
      viewMonth = Number(monthSelect.value);
      renderCalendar();
    });

    const yearInput = document.createElement("input");
    yearInput.type = "number";
    yearInput.className = "tm-jalali-year-input";
    yearInput.setAttribute("aria-label", "سال");
    yearInput.min = "1300";
    yearInput.max = "1500";
    yearInput.value = String(viewYear);
    yearInput.addEventListener("change", () => {
      const y = Number(normalizeDigits(yearInput.value));
      if (Number.isInteger(y) && y >= 1300 && y <= 1500) {
        viewYear = y;
        renderCalendar();
      }
    });

    titleWrap.append(monthSelect, yearInput);

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "tm-jalali-nav tm-jalali-next";
    nextBtn.setAttribute("aria-label", "ماه بعد");
    nextBtn.textContent = "›";
    nextBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (viewMonth === 12) {
        viewMonth = 1;
        viewYear += 1;
      } else {
        viewMonth += 1;
      }
      renderCalendar();
    });

    header.append(prevBtn, titleWrap, nextBtn);
    popup.appendChild(header);

    // Weekdays
    const weekdays = document.createElement("div");
    weekdays.className = "tm-jalali-weekdays";
    JALALI_WEEKDAY_SHORTHAND.forEach((wd) => {
      const cell = document.createElement("span");
      cell.className = "tm-jalali-weekday";
      cell.textContent = wd;
      weekdays.appendChild(cell);
    });
    popup.appendChild(weekdays);

    // Days Grid
    const daysGrid = document.createElement("div");
    daysGrid.className = "tm-jalali-days";
    const startOffset = firstWeekdayOfJalaliMonth(viewYear, viewMonth, adapter);
    const totalDays = daysInJalaliMonth(viewYear, viewMonth);

    for (let i = 0; i < startOffset; i++) {
      const pad = document.createElement("span");
      pad.className = "tm-jalali-day-empty";
      daysGrid.appendChild(pad);
    }

    const previewEnd = selectedFrom && !selectedTo && hoverDate ? hoverDate : selectedTo;
    const rangeStart = selectedFrom && previewEnd && selectedFrom > previewEnd ? previewEnd : selectedFrom;
    const rangeEnd = selectedFrom && previewEnd && selectedFrom > previewEnd ? selectedFrom : previewEnd;

    for (let d = 1; d <= totalDays; d++) {
      const dateStr = formatMachineJalali(viewYear, viewMonth, d);
      const dayBtn = document.createElement("button");
      dayBtn.type = "button";
      dayBtn.className = "tm-jalali-day";
      dayBtn.dataset.date = dateStr;
      dayBtn.textContent = String(d);

      if (dateStr === todayJalali) dayBtn.classList.add("is-today");
      if (dateStr === selectedFrom || dateStr === selectedTo) {
        dayBtn.classList.add("is-selected");
      } else if (rangeStart && rangeEnd && dateStr >= rangeStart && dateStr <= rangeEnd) {
        dayBtn.classList.add("is-in-range");
      }

      dayBtn.addEventListener("mouseenter", () => {
        if (mode === "range" && selectedFrom && !selectedTo) {
          hoverDate = dateStr;
          daysGrid.querySelectorAll<HTMLButtonElement>(".tm-jalali-day").forEach((btn) => {
            const ds = btn.dataset.date ?? "";
            const lo = selectedFrom! <= dateStr ? selectedFrom! : dateStr;
            const hi = selectedFrom! <= dateStr ? dateStr : selectedFrom!;
            btn.classList.toggle("is-in-range", ds >= lo && ds <= hi);
          });
        }
      });

      dayBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (mode === "single") {
          selectedFrom = dateStr;
          selectedTo = null;
          syncInputs();
          renderCalendar();
          emitChange();
          close();
          return;
        }

        if (!selectedFrom || (selectedFrom && selectedTo)) {
          selectedFrom = dateStr;
          selectedTo = null;
          hoverDate = null;
          syncInputs();
          renderCalendar();
        } else {
          if (dateStr < selectedFrom) {
            selectedTo = selectedFrom;
            selectedFrom = dateStr;
          } else {
            selectedTo = dateStr;
          }
          hoverDate = null;
          syncInputs();
          renderCalendar();
          emitChange();
          close();
        }
      });

      daysGrid.appendChild(dayBtn);
    }

    popup.appendChild(daysGrid);

    // Footer actions
    const footer = document.createElement("div");
    footer.className = "tm-jalali-footer";

    const todayBtn = document.createElement("button");
    todayBtn.type = "button";
    todayBtn.className = "tm-jalali-action-btn";
    todayBtn.textContent = "امروز";
    todayBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      viewYear = todayParts.year;
      viewMonth = todayParts.month;
      if (mode === "single") {
        selectedFrom = todayJalali;
        selectedTo = null;
        syncInputs();
        emitChange();
        close();
      } else {
        renderCalendar();
      }
    });

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "tm-jalali-action-btn is-danger";
    clearBtn.textContent = "پاک کردن";
    clearBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      clear(true);
      close();
    });

    footer.append(todayBtn, clearBtn);
    popup.appendChild(footer);
  };

  const open = () => {
    if (destroyed || isOpen) return;
    if (!popup.parentElement) {
      mountTarget.appendChild(popup);
    }
    isOpen = true;
    renderCalendar();
    popup.style.display = "block";
    positionPopup();
  };

  const close = () => {
    if (!isOpen) return;
    isOpen = false;
    popup.style.display = "none";
  };

  const clear = (emit = false) => {
    selectedFrom = null;
    selectedTo = null;
    hoverDate = null;
    syncInputs();
    if (isOpen) renderCalendar();
    if (emit) emitChange();
  };

  const triggerEl = altInputEl ?? input;
  const onTriggerClick = (e: Event) => {
    e.stopPropagation();
    if (isOpen) close();
    else open();
  };
  const onTriggerFocus = () => open();

  const onInputKeydown = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (applyStringValue(input.value, true)) {
        close();
      }
    } else if (e.key === "Escape") {
      close();
    }
  };

  const onInputChange = () => {
    if (!options.altInput) {
      applyStringValue(input.value, true);
    }
  };

  const onDocumentClick = (e: MouseEvent) => {
    const target = e.target as Node | null;
    if (!target) return;
    if (popup.contains(target) || triggerEl.contains(target) || input.contains(target)) {
      return;
    }
    close();
  };

  const onWindowResize = () => {
    if (isOpen) positionPopup();
  };

  triggerEl.addEventListener("click", onTriggerClick);
  triggerEl.addEventListener("focus", onTriggerFocus);
  if (!options.altInput) {
    input.addEventListener("keydown", onInputKeydown);
    input.addEventListener("change", onInputChange);
  }
  document.addEventListener("click", onDocumentClick);
  window.addEventListener("resize", onWindowResize);

  if (options.initialValue) {
    applyStringValue(options.initialValue, false);
  }

  return {
    getValue: () => input.value,
    setValue: (value: string, emit = false) => {
      applyStringValue(value, emit);
      if (isOpen) renderCalendar();
    },
    clear,
    open,
    close,
    destroy: () => {
      destroyed = true;
      close();
      triggerEl.removeEventListener("click", onTriggerClick);
      triggerEl.removeEventListener("focus", onTriggerFocus);
      if (!options.altInput) {
        input.removeEventListener("keydown", onInputKeydown);
        input.removeEventListener("change", onInputChange);
      }
      document.removeEventListener("click", onDocumentClick);
      window.removeEventListener("resize", onWindowResize);
      popup.remove();
      if (altInputEl) {
        altInputEl.remove();
        input.type = "text";
      }
    },
    input,
    altInputEl,
  };
}
