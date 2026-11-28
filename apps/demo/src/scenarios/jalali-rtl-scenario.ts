import { TabulatorFull as Tabulator } from "tabulator-tables";
import {
  attachJalaliDatePicker,
  createTableManager,
  normalizeDigits,
  parseJalaliRange,
  StandardJalaliDateAdapter,
  type TableManagerInstance,
  type TabulatorConstructor,
} from "@tabulator-manager/core";
import { createApiFetcher, type DemoContext } from "./shared.js";

const TabCtor = Tabulator as unknown as TabulatorConstructor;
const jalaliAdapter = new StandardJalaliDateAdapter();

export function initJalaliRtlScenario(ctx: DemoContext): { reload: () => Promise<void>; destroy: () => void } {
  const tableHost = document.getElementById("jalali-table-container");
  const rangeInput = document.getElementById("jalali-range-input") as HTMLInputElement | null;
  const rawEl = document.getElementById("debug-raw-input");
  const normEl = document.getElementById("debug-normalized");
  const gregEl = document.getElementById("debug-gregorian");
  const errorBox = document.getElementById("jalali-validation-error");
  const viewModeBtn = document.getElementById("btn-jalali-view-mode");
  const toggleEmailBtn = document.getElementById("btn-jalali-toggle-email");

  let currentViewMode: "table" | "collapse" = "table";
  let emailVisible = true;
  let jalaliMgr: TableManagerInstance | null = null;

  const updateConversionDisplay = (raw: string): boolean => {
    const normalized = normalizeDigits(raw).trim();
    if (rawEl) rawEl.textContent = raw || "(خالی)";
    if (normEl) normEl.textContent = normalized || "(empty)";
    if (errorBox) {
      errorBox.classList.add("hidden");
      errorBox.textContent = "";
    }

    if (!normalized) {
      if (gregEl) gregEl.textContent = "No filter (all rows)";
      return true;
    }

    const parsed = parseJalaliRange(normalized, jalaliAdapter);
    if (!parsed.valid) {
      if (gregEl) gregEl.textContent = parsed.inverted ? "Invalid: inverted range (from > to)" : "Invalid Jalali date";
      if (errorBox) {
        errorBox.textContent = parsed.inverted
          ? "بازه تاریخ معکوس است (تاریخ شروع از پایان بزرگ‌تر است)."
          : "تاریخ جلالی نامعتبر است (مثال: ۱۴۰۲/۱۲/۳۰ سال کبیسه نیست).";
        errorBox.classList.remove("hidden");
      }
      return false;
    }

    const fromGreg = parsed.from ? jalaliAdapter.toGregorian(parsed.from) : "∞";
    const toGreg = parsed.to ? jalaliAdapter.toGregorian(parsed.to) : "∞";
    if (gregEl) gregEl.textContent = `${fromGreg} → ${toGreg}`;
    return true;
  };

  if (tableHost) {
    jalaliMgr = createTableManager({
      element: tableHost,
      Tabulator: TabCtor,
      tableId: "jalali_rtl_users",
      rtl: true,
      locale: "fa",
      defaultPageSize: 6,
      pageSizeOptions: [6, 12, 20],
      syncUrl: false,
      persistSession: false,
      showToolbar: true,
      showBadges: true,
      showPagination: true,
      fetcher: createApiFetcher(ctx.transport, "/api/users", "users"),
      columns: [
        { title: "شناسه", field: "id", width: 65, tmHelperId: true, headerSort: true },
        { title: "نام کامل", field: "name", type: "text", formatter: "plaintext", headerSort: true },
        { title: "ایمیل", field: "email", type: "text", formatter: "plaintext", visible: true },
        { title: "وضعیت", field: "status", type: "select", formatter: "lable_status" },
        { title: "تاریخ جلالی", field: "jalali_date", type: "range_date", formatter: "jalali_date", headerSort: true },
        { title: "زمان میلادی → شمسی", field: "created_at", formatter: "jalali_datetime", headerSort: true },
      ],
    });
  }

  let pickerHandle: ReturnType<typeof attachJalaliDatePicker> | null = null;
  if (rangeInput) {
    pickerHandle = attachJalaliDatePicker(rangeInput, {
      mode: "range",
      rtl: true,
      onChange: (val) => {
        updateConversionDisplay(val);
      },
      onInvalid: () => {
        updateConversionDisplay(rangeInput.value);
      },
    });
    updateConversionDisplay(rangeInput.value);
  }

  const applyRange = async (rawValue: string) => {
    if (rangeInput) {
      rangeInput.value = rawValue;
      pickerHandle?.setValue(rawValue, false);
    }
    const ok = updateConversionDisplay(rawValue);
    if (!ok) {
      ctx.notify("error", "بازه تاریخ نامعتبر است و ارسال نشد.");
      return;
    }
    const normalized = normalizeDigits(rawValue).trim();
    await jalaliMgr?.setState({
      page: 1,
      filters: normalized ? [{ field: "jalali_date", operator: "jalali_date_range", value: normalized }] : [],
    });
  };

  document.getElementById("apply-jalali-filter")?.addEventListener("click", () => {
    void applyRange(rangeInput?.value ?? "");
  });

  document.querySelectorAll<HTMLButtonElement>(".jalali-preset").forEach((btn) => {
    btn.addEventListener("click", () => {
      void applyRange(btn.dataset.range ?? "");
    });
  });

  viewModeBtn?.addEventListener("click", () => {
    currentViewMode = currentViewMode === "table" ? "collapse" : "table";
    jalaliMgr?.setViewMode(currentViewMode);
    viewModeBtn.textContent = currentViewMode === "collapse" ? "نمای جدولی (Desktop)" : "نمای کارت موبایل (Collapse)";
  });

  toggleEmailBtn?.addEventListener("click", () => {
    emailVisible = !emailVisible;
    jalaliMgr?.setColumnVisibility("email", emailVisible);
    toggleEmailBtn.textContent = emailVisible ? "مخفی کردن ستون ایمیل" : "نمایش ستون ایمیل";
  });

  return {
    reload: async () => {
      await jalaliMgr?.refresh();
    },
    destroy: () => {
      pickerHandle?.destroy();
      jalaliMgr?.destroy();
    },
  };
}
