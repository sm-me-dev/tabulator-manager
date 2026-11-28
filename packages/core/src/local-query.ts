import { StandardJalaliDateAdapter, normalizeDigits, parseJalaliRange } from "./jalali.js";
import { getNestedProperty } from "./security.js";
import type {
  FilterRule,
  PaginationMeta,
  TableErrorInfo,
  TableRow,
  TableState,
} from "./types.js";

const DEFAULT_JALALI = new StandardJalaliDateAdapter();

function toComparableNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  const norm = normalizeDigits(String(val)).replace(/,/g, "").trim();
  if (!norm) return null;
  const n = Number(norm);
  return Number.isFinite(n) ? n : null;
}

function resolveFieldValue(row: TableRow, field: string): unknown {
  if (Object.prototype.hasOwnProperty.call(row, field)) {
    return row[field];
  }
  return getNestedProperty(row, field);
}

function extractComparableString(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (Array.isArray(val)) {
    return val
      .map((item) =>
        item && typeof item === "object"
          ? String((item as Record<string, unknown>).id ?? (item as Record<string, unknown>).title ?? (item as Record<string, unknown>).name ?? "")
          : String(item ?? "")
      )
      .join(",");
  }
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    return String(obj.id ?? obj.title ?? obj.name ?? "");
  }
  return String(val);
}

function matchesDateRange(rowVal: unknown, rawFilterVal: string): boolean {
  const parsed = parseJalaliRange(rawFilterVal, DEFAULT_JALALI);
  if (!parsed.valid) return false;
  const rowStr = normalizeDigits(String(rowVal ?? "")).trim();
  if (!rowStr) return false;

  // Normalize row date to canonical YYYY/MM/DD Jalali if Gregorian ISO
  let rowJalali = rowStr.slice(0, 10).replace(/-/g, "/");
  if (/^\d{4}\/\d{2}\/\d{2}$/.test(rowJalali)) {
    const year = Number(rowJalali.slice(0, 4));
    if (year >= 1700) {
      rowJalali = DEFAULT_JALALI.toJalali(rowJalali) ?? rowJalali;
    }
  } else {
    return false;
  }

  if (parsed.from && rowJalali < parsed.from) return false;
  if (parsed.to && rowJalali > parsed.to) return false;
  return true;
}

export function matchesFilterRule(row: TableRow, rule: FilterRule): boolean {
  const rawVal = resolveFieldValue(row, rule.field);
  const filterVal = rule.value;

  if (rule.operator === "is_null") {
    return rawVal === null || rawVal === undefined || rawVal === "";
  }
  if (rule.operator === "is_not_null") {
    return rawVal !== null && rawVal !== undefined && rawVal !== "";
  }

  if (rule.operator === "date_range" || rule.operator === "jalali_date_range") {
    return matchesDateRange(rawVal, filterVal);
  }

  if (
    rule.operator === "=" &&
    (filterVal.includes(" تا ") || filterVal.trim().startsWith("تا ") || filterVal.trim().endsWith(" تا"))
  ) {
    return matchesDateRange(rawVal, filterVal);
  }

  if (rule.operator === "between") {
    const [rawMin, rawMax] = filterVal.includes(" تا ")
      ? filterVal.split(" تا ").map((s) => s.trim())
      : filterVal.split(",").map((s) => s.trim());
    const rowNum = toComparableNumber(rawVal);
    const minNum = toComparableNumber(rawMin);
    const maxNum = toComparableNumber(rawMax);
    if (rowNum !== null && (minNum !== null || maxNum !== null)) {
      if (minNum !== null && rowNum < minNum) return false;
      if (maxNum !== null && rowNum > maxNum) return false;
      return true;
    }
    const rowStr = normalizeDigits(extractComparableString(rawVal));
    if (rawMin && rowStr < normalizeDigits(rawMin)) return false;
    if (rawMax && rowStr > normalizeDigits(rawMax)) return false;
    return true;
  }

  if (rule.operator === "in" || rule.operator === "not_in") {
    const targets = filterVal
      .split(",")
      .map((s) => normalizeDigits(s.trim().toLowerCase()))
      .filter((s) => s !== "");
    if (targets.length === 0) return true;

    let candidates: string[];
    if (Array.isArray(rawVal)) {
      candidates = rawVal.map((item) =>
        item && typeof item === "object"
          ? normalizeDigits(String((item as Record<string, unknown>).id ?? "").toLowerCase())
          : normalizeDigits(String(item ?? "").toLowerCase())
      );
    } else if (rawVal && typeof rawVal === "object" && "id" in rawVal) {
      candidates = [normalizeDigits(String((rawVal as Record<string, unknown>).id ?? "").toLowerCase())];
    } else {
      candidates = [normalizeDigits(String(rawVal ?? "").toLowerCase())];
    }

    const hit = candidates.some((c) => targets.includes(c));
    return rule.operator === "in" ? hit : !hit;
  }

  const normalizedFilter = normalizeDigits(filterVal);
  const strVal = normalizeDigits(extractComparableString(rawVal));

  switch (rule.operator) {
    case "contains":
      return strVal.toLowerCase().includes(normalizedFilter.toLowerCase());
    case "starts_with":
      return strVal.toLowerCase().startsWith(normalizedFilter.toLowerCase());
    case "ends_with":
      return strVal.toLowerCase().endsWith(normalizedFilter.toLowerCase());
    case "=": {
      const a = toComparableNumber(rawVal);
      const b = toComparableNumber(filterVal);
      if (a !== null && b !== null) return a === b;
      return strVal.toLowerCase() === normalizedFilter.toLowerCase();
    }
    case "!=": {
      const a = toComparableNumber(rawVal);
      const b = toComparableNumber(filterVal);
      if (a !== null && b !== null) return a !== b;
      return strVal.toLowerCase() !== normalizedFilter.toLowerCase();
    }
    case ">":
    case ">=":
    case "<":
    case "<=": {
      const a = toComparableNumber(rawVal);
      const b = toComparableNumber(filterVal);
      const cmp =
        a !== null && b !== null
          ? a - b
          : strVal.localeCompare(normalizedFilter);
      if (rule.operator === ">") return cmp > 0;
      if (rule.operator === ">=") return cmp >= 0;
      if (rule.operator === "<") return cmp < 0;
      return cmp <= 0;
    }
    default:
      return true;
  }
}

export function queryLocalRows<TRow extends TableRow>(
  allRows: TRow[],
  state: TableState,
  options: { stableOrderColumn?: string } = {}
): { data: TRow[]; meta: PaginationMeta; clampedPage: number } {
  const stableCol = options.stableOrderColumn ?? "id";
  let rows = [...allRows];

  for (const rule of state.filters) {
    if (
      rule.value === "" &&
      rule.operator !== "is_null" &&
      rule.operator !== "is_not_null"
    ) {
      continue;
    }
    rows = rows.filter((row) => matchesFilterRule(row, rule));
  }

  const sorts = [...state.sort];
  const hasStableSort = sorts.some((s) => s.field === stableCol);
  rows.sort((a, b) => {
    for (const s of sorts) {
      const va = resolveFieldValue(a, s.field);
      const vb = resolveFieldValue(b, s.field);
      const cmp = compareValues(va, vb);
      if (cmp !== 0) return s.dir === "desc" ? -cmp : cmp;
    }
    if (!hasStableSort) {
      const sa = resolveFieldValue(a, stableCol);
      const sb = resolveFieldValue(b, stableCol);
      return compareValues(sa, sb);
    }
    return 0;
  });

  const total = rows.length;
  const perPage = Math.max(1, state.size);
  const lastPage = Math.max(1, Math.ceil(total / perPage));
  const clampedPage = Math.min(Math.max(1, state.page), lastPage);
  const start = (clampedPage - 1) * perPage;
  const data = rows.slice(start, start + perPage);

  return {
    data,
    clampedPage,
    meta: {
      current_page: clampedPage,
      per_page: perPage,
      total,
      last_page: lastPage,
      from: total === 0 ? 0 : start + 1,
      to: total === 0 ? 0 : start + data.length,
    },
  };
}

function compareValues(va: unknown, vb: unknown): number {
  if (va === vb) return 0;
  if (va === null || va === undefined) return -1;
  if (vb === null || vb === undefined) return 1;
  if (typeof va === "number" && typeof vb === "number") {
    return va - vb;
  }
  return String(va).localeCompare(String(vb), undefined, { numeric: true });
}

export function classifyFetchError(err: unknown, status = 0, details?: unknown): TableErrorInfo {
  if (err instanceof DOMException && err.name === "AbortError") {
    return {
      status: 0,
      category: "aborted",
      message: "درخواست قبلی لغو شد.",
      retryable: true,
    };
  }
  if (status === 422) {
    const serverMsg =
      details && typeof details === "object" && "message" in details
        ? String((details as Record<string, unknown>).message)
        : "ورودی یا فیلتر ارسالی معتبر نیست.";
    return {
      status,
      category: "validation",
      message: serverMsg,
      retryable: false,
      details,
    };
  }
  if (status === 401 || status === 403) {
    return {
      status,
      category: "authentication",
      message: "دسترسی شما مجاز نیست یا نشست منقضی شده است.",
      retryable: false,
      details,
    };
  }
  if (status === 419) {
    return {
      status,
      category: "csrf",
      message: "نشست امنیتی منقضی شده است. صفحه را بازنشانی کنید.",
      retryable: false,
      details,
    };
  }
  if (status === 429) {
    return {
      status,
      category: "throttled",
      message: "تعداد درخواست‌ها بیش از حد مجاز است. کمی صبر کنید و دوباره تلاش کنید.",
      retryable: true,
      details,
    };
  }
  if (status >= 500) {
    const rawMsg =
      details && typeof details === "object" && "message" in details
        ? String((details as Record<string, unknown>).message).trim()
        : "";
    const serverMsg = rawMsg
      ? rawMsg.includes(String(status))
        ? rawMsg
        : `${rawMsg} (${status})`
      : `خطای سرور (${status}). برای دریافت مجدد اطلاعات روی تلاش مجدد کلیک کنید.`;
    return {
      status,
      category: "server",
      message: serverMsg,
      retryable: true,
      details,
    };
  }
  if (status >= 400) {
    const clientMsg =
      details && typeof details === "object" && "message" in details && String((details as Record<string, unknown>).message).trim()
        ? String((details as Record<string, unknown>).message)
        : `خطا در پاسخ سرور (${status}).`;
    return {
      status,
      category: "http_error",
      message: clientMsg,
      retryable: true,
      details,
    };
  }
  if (err instanceof SyntaxError) {
    return {
      status: 200,
      category: "malformed_response",
      message: "پاسخ دریافتی از سرور JSON معتبر نیست.",
      retryable: true,
    };
  }
  const msg = err instanceof Error ? err.message : "";
  if (msg.toLowerCase().includes("timeout")) {
    return {
      status: 0,
      category: "timeout",
      message: "پاسخ سرور در زمان مقرر دریافت نشد.",
      retryable: true,
    };
  }
  return {
    status,
    category: "transport",
    message: msg || "ارتباط با سرور برقرار نشد.",
    retryable: true,
  };
}
