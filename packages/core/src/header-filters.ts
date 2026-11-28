import {
  attachJalaliDatePicker,
  type JalaliDatePickerInstance,
} from "./jalali-picker.js";
import { normalizeDigits, parseJalaliRange } from "./jalali.js";
import type {
  FilterChoice,
  FilterRule,
  TableColumn,
  TableResponse,
  TableState,
} from "./types.js";

export interface HeaderFilterWidgetHandle {
  field: string;
  readFilters(): { rules: FilterRule[]; error?: string };
  applyState(filters: FilterRule[]): void;
  updateChoices?(response: Partial<TableResponse>): void;
  destroy(): void;
}

export function resolveColumnChoices(
  column: TableColumn,
  response: Partial<TableResponse> = {}
): FilterChoice[] {
  if (Array.isArray(column.choices) && column.choices.length > 0) {
    return column.choices.map((c) => ({
      id: c.id,
      text: String(c.text ?? c.title ?? c.id),
      title: c.title,
      className: c.className,
    }));
  }

  const respRecord = response as Record<string, unknown>;
  const choicesMap = (respRecord.choices as Record<string, unknown> | undefined) ?? {};
  const fromChoicesMap = choicesMap[column.field];
  if (Array.isArray(fromChoicesMap)) {
    return fromChoicesMap.map((c) => {
      if (c && typeof c === "object") {
        const obj = c as Record<string, unknown>;
        return {
          id: (obj.id ?? obj.value ?? "") as string | number | boolean,
          text: String(obj.text ?? obj.title ?? obj.label ?? obj.id ?? ""),
          className: typeof obj.className === "string" ? obj.className : undefined,
        };
      }
      return { id: String(c), text: String(c) };
    });
  }

  const extra = column.extra_feature as Record<string, unknown> | undefined;
  if (extra?.distinct === true) {
    const distinctRows = respRecord[`${column.field}_distinc`];
    if (Array.isArray(distinctRows)) {
      return distinctRows.map((row) => {
        const val = row && typeof row === "object" ? (row as Record<string, unknown>)[column.field] : row;
        return { id: String(val ?? ""), text: String(val ?? "") };
      });
    }
  } else if (extra?.distinct === false) {
    const dynamicChoices = respRecord[`${column.field}_choices`];
    if (Array.isArray(dynamicChoices)) {
      return dynamicChoices.map((c) => {
        const obj = c as Record<string, unknown>;
        return { id: (obj.id ?? "") as string | number, text: String(obj.title ?? obj.text ?? obj.id ?? "") };
      });
    }
  }

  const legacyChoices = respRecord[`${column.field}_choices`];
  if (Array.isArray(legacyChoices)) {
    return legacyChoices.map((c) => {
      const obj = c as Record<string, unknown>;
      return { id: (obj.id ?? "") as string | number, text: String(obj.title ?? obj.text ?? obj.id ?? "") };
    });
  }

  const fmt = typeof column.formatter === "string" ? column.formatter : "";
  const fp = column.formatterParams ?? {};

  if (
    (fmt === "relation_list" || fmt === "relation_column_blong_one" || fmt === "relation_list_number") &&
    Array.isArray(respRecord[column.field])
  ) {
    const relCol = String(fp.column ?? "title");
    const appendId = fmt === "relation_list_number";
    return (respRecord[column.field] as Array<Record<string, unknown>>).map((item) => ({
      id: item.id as string | number,
      text: `${appendId ? `${item.id} : ` : ""}${String(item[relCol] ?? "")}`,
    }));
  }

  if (fmt === "boolean_list" && fp.columns && typeof fp.columns === "object") {
    return Object.entries(fp.columns as Record<string, string>).map(([id, text]) => ({
      id,
      text,
    }));
  }

  if (fmt === "list_lookup" && fp.list && typeof fp.list === "object") {
    return Object.entries(fp.list as Record<string, unknown>)
      .filter(([k]) => k !== "default")
      .map(([id, val]) => ({
        id,
        text: val && typeof val === "object" ? String((val as Record<string, unknown>).title ?? id) : String(val ?? id),
      }));
  }

  if (fp.isBoolean || fmt === "boolean_status") {
    return [
      { id: "true", text: String(fp.trueLabel ?? "بله") },
      { id: "false", text: String(fp.falseLabel ?? "خیر") },
    ];
  }

  return [];
}

function formatPriceDisplay(raw: string): string {
  const digits = normalizeDigits(raw).replace(/[^\d]/g, "");
  if (!digits) return "";
  return Number(digits).toLocaleString("en-US");
}

function parseNumericBound(raw: string): { present: boolean; value: number | null; rawNormalized: string } {
  const normalized = normalizeDigits(raw).replace(/,/g, "").trim();
  if (normalized === "") {
    return { present: false, value: null, rawNormalized: "" };
  }
  const num = Number(normalized);
  if (!Number.isFinite(num)) {
    return { present: true, value: null, rawNormalized: normalized };
  }
  return { present: true, value: num, rawNormalized: String(num) };
}

/**
 * Create a self-contained header filter widget for a column inside `hostEl`.
 */
export function mountHeaderFilterWidget(params: {
  column: TableColumn;
  hostEl: HTMLElement;
  initialFilters: FilterRule[];
  response: Partial<TableResponse>;
  rtl: boolean;
  onCommit: () => void;
  onValidationError: (message: string) => void;
}): HeaderFilterWidgetHandle {
  const { column, hostEl, initialFilters, response, rtl, onCommit, onValidationError } = params;
  const field = column.field;
  const type = column.type ?? "text";

  hostEl.innerHTML = "";
  hostEl.classList.add("tm-hf-host");

  if (type === "range_number") {
    const wrap = document.createElement("div");
    wrap.className = "tm-hf-range";

    const minInput = document.createElement("input");
    minInput.type = "text";
    minInput.inputMode = "numeric";
    minInput.className = "tm-input tm-range-min";
    minInput.placeholder = "از";
    minInput.setAttribute("aria-label", `${column.title} از`);

    const maxInput = document.createElement("input");
    maxInput.type = "text";
    maxInput.inputMode = "numeric";
    maxInput.className = "tm-input tm-range-max";
    maxInput.placeholder = "تا";
    maxInput.setAttribute("aria-label", `${column.title} تا`);

    const applyFromState = (filters: FilterRule[]) => {
      const ge = filters.find((f) => f.field === field && (f.operator === ">=" || f.operator === ">"));
      const le = filters.find((f) => f.field === field && (f.operator === "<=" || f.operator === "<"));
      const between = filters.find((f) => f.field === field && f.operator === "between");
      if (between) {
        const [a, b] = between.value.split(",").map((v) => v.trim());
        minInput.value = a ?? "";
        maxInput.value = b ?? "";
      } else {
        minInput.value = ge?.value ?? "";
        maxInput.value = le?.value ?? "";
      }
    };

    const readFilters = (): { rules: FilterRule[]; error?: string } => {
      const minParsed = parseNumericBound(minInput.value);
      const maxParsed = parseNumericBound(maxInput.value);
      if (minParsed.present && minParsed.value === null) {
        return { rules: [], error: `مقدار نامعتبر در فیلتر ${column.title}` };
      }
      if (maxParsed.present && maxParsed.value === null) {
        return { rules: [], error: `مقدار نامعتبر در فیلتر ${column.title}` };
      }
      if (minParsed.value !== null && maxParsed.value !== null && minParsed.value > maxParsed.value) {
        return { rules: [], error: `بازه ${column.title} نامعتبر است (حداقل از حداکثر بیشتر است)` };
      }
      const rules: FilterRule[] = [];
      if (minParsed.value !== null) {
        rules.push({ field, operator: ">=", value: String(minParsed.value) });
      }
      if (maxParsed.value !== null) {
        rules.push({ field, operator: "<=", value: String(maxParsed.value) });
      }
      return { rules };
    };

    const handleTrigger = () => {
      const { error } = readFilters();
      if (error) {
        onValidationError(error);
        return;
      }
      onCommit();
    };

    [minInput, maxInput].forEach((inp) => {
      inp.addEventListener("change", handleTrigger);
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          handleTrigger();
        }
      });
    });

    wrap.append(minInput, maxInput);
    hostEl.appendChild(wrap);
    applyFromState(initialFilters);

    return {
      field,
      readFilters,
      applyState: applyFromState,
      destroy: () => {
        hostEl.innerHTML = "";
      },
    };
  }

  if (type === "range_price") {
    const wrap = document.createElement("div");
    wrap.className = "tm-hf-price";

    const displayInput = document.createElement("input");
    displayInput.type = "text";
    displayInput.readOnly = true;
    displayInput.className = "tm-input pri-input";
    displayInput.placeholder = `${column.title}...`;
    displayInput.setAttribute("aria-label", column.title);

    const popover = document.createElement("div");
    popover.className = "tm-price-popover";
    popover.style.display = "none";

    const fromInput = document.createElement("input");
    fromInput.type = "text";
    fromInput.inputMode = "numeric";
    fromInput.className = "tm-input pri-from-input";
    fromInput.placeholder = "از مبلغ";

    const toInput = document.createElement("input");
    toInput.type = "text";
    toInput.inputMode = "numeric";
    toInput.className = "tm-input pri-to-input";
    toInput.placeholder = "تا مبلغ";

    const actions = document.createElement("div");
    actions.className = "tm-price-popover-actions";
    const applyBtn = document.createElement("button");
    applyBtn.type = "button";
    applyBtn.className = "tm-btn tm-btn-primary pri-submit-btn";
    applyBtn.textContent = "تایید";
    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "tm-btn tm-btn-secondary pri-clear-btn";
    clearBtn.textContent = "پاک کردن";
    actions.append(applyBtn, clearBtn);

    popover.append(fromInput, toInput, actions);
    wrap.append(displayInput, popover);
    hostEl.appendChild(wrap);

    const syncSummary = () => {
      const a = fromInput.value.trim();
      const b = toInput.value.trim();
      if (a && b) displayInput.value = `${formatPriceDisplay(a)} تا ${formatPriceDisplay(b)}`;
      else if (a) displayInput.value = `از ${formatPriceDisplay(a)}`;
      else if (b) displayInput.value = `تا ${formatPriceDisplay(b)}`;
      else displayInput.value = "";
    };

    const applyFromState = (filters: FilterRule[]) => {
      const ge = filters.find((f) => f.field === field && (f.operator === ">=" || f.operator === ">"));
      const le = filters.find((f) => f.field === field && (f.operator === "<=" || f.operator === "<"));
      fromInput.value = ge?.value ?? "";
      toInput.value = le?.value ?? "";
      syncSummary();
    };

    const readFilters = (): { rules: FilterRule[]; error?: string } => {
      const minParsed = parseNumericBound(fromInput.value);
      const maxParsed = parseNumericBound(toInput.value);
      if (minParsed.present && minParsed.value === null) {
        return { rules: [], error: `مبلغ نامعتبر در ${column.title}` };
      }
      if (maxParsed.present && maxParsed.value === null) {
        return { rules: [], error: `مبلغ نامعتبر در ${column.title}` };
      }
      if (minParsed.value !== null && maxParsed.value !== null && minParsed.value > maxParsed.value) {
        return { rules: [], error: `بازه قیمت ${column.title} نامعتبر است` };
      }
      const rules: FilterRule[] = [];
      if (minParsed.value !== null) {
        rules.push({ field, operator: ">=", value: String(minParsed.value) });
      }
      if (maxParsed.value !== null) {
        rules.push({ field, operator: "<=", value: String(maxParsed.value) });
      }
      return { rules };
    };

    const closePopover = () => {
      popover.style.display = "none";
    };

    const onDisplayClick = (e: Event) => {
      e.stopPropagation();
      popover.style.display = popover.style.display === "none" ? "flex" : "none";
    };

    const onDocClick = (e: MouseEvent) => {
      if (!wrap.contains(e.target as Node)) {
        closePopover();
      }
    };

    displayInput.addEventListener("click", onDisplayClick);
    document.addEventListener("click", onDocClick);

    applyBtn.addEventListener("click", () => {
      const { error } = readFilters();
      if (error) {
        onValidationError(error);
        return;
      }
      syncSummary();
      closePopover();
      onCommit();
    });

    clearBtn.addEventListener("click", () => {
      fromInput.value = "";
      toInput.value = "";
      syncSummary();
      closePopover();
      onCommit();
    });

    applyFromState(initialFilters);

    return {
      field,
      readFilters,
      applyState: applyFromState,
      destroy: () => {
        document.removeEventListener("click", onDocClick);
        hostEl.innerHTML = "";
      },
    };
  }

  if (type === "range_date") {
    const input = document.createElement("input");
    input.type = "text";
    input.className = "tm-input range-date";
    input.placeholder = "۱۴۰۳/۰۱/۰۱ تا ۱۴۰۳/۰۶/۳۰";
    input.setAttribute("aria-label", column.title);
    hostEl.appendChild(input);

    let picker: JalaliDatePickerInstance | null = null;
    const readFilters = (): { rules: FilterRule[]; error?: string } => {
      const val = normalizeDigits(input.value).trim();
      if (!val) return { rules: [] };
      const parsed = parseJalaliRange(val);
      if (!parsed.valid) {
        return {
          rules: [],
          error: parsed.inverted
            ? `بازه تاریخ ${column.title} معکوس است`
            : `فرمت تاریخ ${column.title} نامعتبر است`,
        };
      }
      const op = column.filterOperator ?? "=";
      const normalizedVal =
        parsed.from && parsed.to
          ? `${parsed.from} تا ${parsed.to}`
          : parsed.from
            ? `${parsed.from} تا `
            : ` تا ${parsed.to}`;
      return {
        rules: [{ field, operator: op, value: normalizedVal }],
      };
    };

    picker = attachJalaliDatePicker(input, {
      mode: "range",
      rtl,
      onChange: () => {
        const { error } = readFilters();
        if (error) {
          onValidationError(error);
          return;
        }
        onCommit();
      },
      onInvalid: (reason) => {
        onValidationError(
          reason === "inverted_range"
            ? `بازه تاریخ ${column.title} معکوس است`
            : `تاریخ نامعتبر در ${column.title}`
        );
      },
    });

    const applyFromState = (filters: FilterRule[]) => {
      const rule = filters.find((f) => f.field === field);
      picker?.setValue(rule?.value ?? "", false);
    };

    applyFromState(initialFilters);

    return {
      field,
      readFilters,
      applyState: applyFromState,
      destroy: () => {
        picker?.destroy();
        picker = null;
        hostEl.innerHTML = "";
      },
    };
  }

  if (type === "select" || type === "select2") {
    const multiple = Boolean(column.extra_feature?.multiple ?? type === "select2");
    const select = document.createElement("select");
    select.className = "tm-select";
    select.multiple = multiple;
    select.setAttribute("aria-label", column.title);

    const populate = (resp: Partial<TableResponse>, selectedVals: string[]) => {
      const choices = resolveColumnChoices(column, resp);
      select.innerHTML = "";
      if (!multiple) {
        const blank = document.createElement("option");
        blank.value = "";
        blank.textContent = "همه";
        select.appendChild(blank);
      }
      for (const ch of choices) {
        const opt = document.createElement("option");
        opt.value = String(ch.id);
        opt.textContent = ch.text;
        if (selectedVals.includes(String(ch.id))) {
          opt.selected = true;
        }
        select.appendChild(opt);
      }
    };

    const readSelectedFromState = (filters: FilterRule[]): string[] => {
      const rule = filters.find((f) => f.field === field);
      if (!rule || rule.value === "") return [];
      if (rule.operator === "in" || rule.operator === "not_in") {
        return rule.value.split(",").map((s) => s.trim()).filter((s) => s !== "");
      }
      return [rule.value];
    };

    populate(response, readSelectedFromState(initialFilters));
    select.addEventListener("change", () => onCommit());
    hostEl.appendChild(select);

    return {
      field,
      readFilters: () => {
        const vals = Array.from(select.selectedOptions)
          .map((o) => o.value)
          .filter((v) => v !== "");
        if (vals.length === 0) return { rules: [] };
        if (vals.length === 1 && !multiple) {
          return { rules: [{ field, operator: column.filterOperator ?? "=", value: vals[0] }] };
        }
        if (vals.length === 1) {
          return { rules: [{ field, operator: column.filterOperator ?? "in", value: vals[0] }] };
        }
        return { rules: [{ field, operator: "in", value: vals.join(",") }] };
      },
      applyState: (filters: FilterRule[]) => {
        const vals = readSelectedFromState(filters);
        Array.from(select.options).forEach((opt) => {
          opt.selected = vals.includes(opt.value);
        });
      },
      updateChoices: (resp: Partial<TableResponse>) => {
        const current = Array.from(select.selectedOptions).map((o) => o.value);
        populate(resp, current);
      },
      destroy: () => {
        hostEl.innerHTML = "";
      },
    };
  }

  // Default: text filter
  const input = document.createElement("input");
  input.type = "text";
  input.className = "tm-input text-header-filter";
  input.placeholder = `جستجو در ${column.title}...`;
  input.setAttribute("aria-label", column.title);

  const applyFromState = (filters: FilterRule[]) => {
    const rule = filters.find((f) => f.field === field);
    input.value = rule?.value ?? "";
  };

  let timer: ReturnType<typeof setTimeout> | null = null;
  input.addEventListener("input", () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => onCommit(), 250);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (timer) clearTimeout(timer);
      onCommit();
    }
  });

  hostEl.appendChild(input);
  applyFromState(initialFilters);

  return {
    field,
    readFilters: () => {
      const val = input.value.trim();
      if (val === "") return { rules: [] };
      return {
        rules: [{ field, operator: column.filterOperator ?? "contains", value: val }],
      };
    },
    applyState: applyFromState,
    destroy: () => {
      if (timer) clearTimeout(timer);
      hostEl.innerHTML = "";
    },
  };
}

export function collectHeaderFilterState(
  widgets: Map<string, HeaderFilterWidgetHandle>
): { filters: FilterRule[]; errors: string[] } {
  const filters: FilterRule[] = [];
  const errors: string[] = [];
  for (const handle of widgets.values()) {
    const res = handle.readFilters();
    if (res.error) errors.push(res.error);
    else filters.push(...res.rules);
  }
  return { filters, errors };
}

export function applyStateToHeaderWidgets(
  widgets: Map<string, HeaderFilterWidgetHandle>,
  state: TableState
): void {
  for (const handle of widgets.values()) {
    handle.applyState(state.filters);
  }
}
