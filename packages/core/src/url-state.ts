import {
  DEFAULT_TABLE_STATE,
  type FilterOperator,
  type TableState,
} from "./types.js";

const ROOT = "tm";
const OPS = new Set<FilterOperator>([
  "=",
  "!=",
  ">",
  ">=",
  "<",
  "<=",
  "contains",
  "starts_with",
  "ends_with",
  "in",
  "not_in",
  "between",
  "date_range",
  "jalali_date_range",
  "is_null",
  "is_not_null",
]);

function positiveInt(v: string | null, fallback: number): number {
  if (!v || !/^\d+$/.test(v)) return fallback;
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
}

/** Prefix used for a single table's namespaced query keys. */
function tablePrefix(tableId: string): string {
  return `${ROOT}[${tableId}]`;
}

function normalizeSearchString(search?: string): string {
  let searchStr =
    search ?? (typeof window !== "undefined" ? window.location.search : "");
  if (searchStr.includes("#")) {
    searchStr = searchStr.slice(0, searchStr.indexOf("#"));
  }
  if (searchStr.includes("?")) {
    searchStr = searchStr.slice(searchStr.indexOf("?"));
  }
  return searchStr;
}

/**
 * Returns true when the query string contains any parameter scoped to `tm[tableId][...]`.
 */
export function hasTableStateInUrl(tableId: string, search?: string): boolean {
  const searchStr = normalizeSearchString(search);
  if (!searchStr) return false;
  const p = new URLSearchParams(searchStr);
  const prefix = `${tablePrefix(tableId)}[`;
  let found = false;
  p.forEach((_, k) => {
    if (k.startsWith(prefix)) {
      found = true;
    }
  });
  return found;
}

/**
 * Resolve initial table state using strict precedence:
 * 1. Explicit URL state under `tm[tableId][...]`
 * 2. Persisted session state (when URL has no keys for this table)
 * 3. Initial options / defaults
 */
export function resolveInitialTableState(options: {
  tableId: string;
  search?: string;
  sessionState?: Partial<TableState> | null;
  initialState?: Partial<TableState> | null;
  defaultPageSize?: number;
  maxPageSize?: number;
}): TableState {
  const maxSize = Math.max(1, options.maxPageSize ?? 100);
  const baseSize = Math.min(maxSize, Math.max(1, options.defaultPageSize ?? DEFAULT_TABLE_STATE.size));
  const defaults: TableState = {
    page: Math.max(1, options.initialState?.page ?? DEFAULT_TABLE_STATE.page),
    size: Math.min(maxSize, Math.max(1, options.initialState?.size ?? baseSize)),
    sort: options.initialState?.sort ? [...options.initialState.sort] : [],
    filters: options.initialState?.filters ? [...options.initialState.filters] : [],
  };

  if (hasTableStateInUrl(options.tableId, options.search)) {
    const fromUrl = readTableState(options.tableId, options.search);
    return {
      ...fromUrl,
      size: Math.min(maxSize, Math.max(1, fromUrl.size)),
    };
  }

  if (options.sessionState) {
    return {
      page: Math.max(1, options.sessionState.page ?? defaults.page),
      size: Math.min(maxSize, Math.max(1, options.sessionState.size ?? defaults.size)),
      sort: options.sessionState.sort ? [...options.sessionState.sort] : defaults.sort,
      filters: options.sessionState.filters ? [...options.sessionState.filters] : defaults.filters,
    };
  }

  return defaults;
}

/**
 * Read table state for a single table from a query string.
 * Only reads keys under `tm[tableId][...]`; ignores all other keys.
 */
export function readTableState(
  tableId: string,
  search?: string
): TableState {
  const searchStr = normalizeSearchString(search);
  const p = new URLSearchParams(searchStr);
  const prefix = `${tablePrefix(tableId)}[`;
  const s: TableState = {
    page: positiveInt(p.get(`${prefix}page]`), 1),
    size: Math.min(100, positiveInt(p.get(`${prefix}size]`), 20)),
    sort: [],
    filters: [],
  };

  for (let i = 0; i < 20; i++) {
    const field = p.get(`${prefix}sort][${i}][field]`);
    const dir = p.get(`${prefix}sort][${i}][dir]`);
    if (field && (dir === "asc" || dir === "desc")) {
      s.sort.push({ field, dir });
    }
  }

  // Also support single unindexed sort rule: tm[tableId][sort][field]=...&tm[tableId][sort][dir]=...
  if (s.sort.length === 0) {
    const singleField = p.get(`${prefix}sort][field]`);
    const singleDir = p.get(`${prefix}sort][dir]`);
    if (singleField && (singleDir === "asc" || singleDir === "desc")) {
      s.sort.push({ field: singleField, dir: singleDir });
    }
  }

  for (let i = 0; i < 50; i++) {
    const field = p.get(`${prefix}filters][${i}][field]`);
    const op = p.get(
      `${prefix}filters][${i}][operator]`
    ) as FilterOperator | null;
    const value = p.get(`${prefix}filters][${i}][value]`);
    if (field && op && OPS.has(op) && value !== null) {
      s.filters.push({ field, operator: op, value });
    }
  }

  return s;
}

/**
 * Serialize a TableState into URLSearchParams keys under `tm[tableId][...]`.
 */
export function appendTableStateToParams(
  params: URLSearchParams,
  tableId: string,
  state: TableState
): URLSearchParams {
  const prefix = `${tablePrefix(tableId)}[`;
  const keysToDelete = new Set<string>();
  params.forEach((_, k) => {
    if (k.startsWith(prefix)) {
      keysToDelete.add(k);
    }
  });
  for (const k of keysToDelete) {
    params.delete(k);
  }

  params.set(`${prefix}page]`, String(Math.max(1, Math.floor(state.page))));
  params.set(
    `${prefix}size]`,
    String(Math.min(100, Math.max(1, Math.floor(state.size))))
  );
  state.sort.slice(0, 20).forEach((x, i) => {
    params.set(`${prefix}sort][${i}][field]`, x.field);
    params.set(`${prefix}sort][${i}][dir]`, x.dir);
  });
  state.filters.slice(0, 50).forEach((x, i) => {
    params.set(`${prefix}filters][${i}][field]`, x.field);
    params.set(`${prefix}filters][${i}][operator]`, x.operator);
    params.set(`${prefix}filters][${i}][value]`, x.value);
  });
  return params;
}

/**
 * Write table state for a single table using non-destructive namespaced keys.
 * Only removes keys under `tm[tableId][...]`; preserves unrelated query keys
 * and other tables' `tm[otherTableId][...]` state. Never erases another
 * component's state.
 */
export function writeTableState(
  tableId: string,
  state: TableState,
  mode: "push" | "replace" = "replace"
): void {
  const url = new URL(
    typeof window !== "undefined" ? window.location.href : "http://localhost/"
  );
  appendTableStateToParams(url.searchParams, tableId, state);

  if (typeof window !== "undefined" && window.history) {
    window.history[mode === "push" ? "pushState" : "replaceState"](
      {},
      "",
      url.toString()
    );
  }
}

/**
 * Per-table URL state adapter/coordinator. Each instance is bound to a single
 * `tableId` and only touches that table's `tm[tableId][...]` query keys.
 */
export class UrlStateAdapter {
  private listeners = new Set<(s: TableState) => void>();
  private readonly tableId: string;
  private onPop = () => this.emit(readTableState(this.tableId));

  constructor(tableId: string) {
    this.tableId = tableId;
    if (typeof window !== "undefined") {
      window.addEventListener("popstate", this.onPop);
    }
  }

  current(): TableState {
    return readTableState(this.tableId);
  }

  update(s: TableState, mode: "push" | "replace" = "replace"): void {
    writeTableState(this.tableId, s, mode);
    this.emit(s);
  }

  subscribe(fn: (s: TableState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  destroy(): void {
    if (typeof window !== "undefined") {
      window.removeEventListener("popstate", this.onPop);
    }
    this.listeners.clear();
  }

  private emit(s: TableState): void {
    this.listeners.forEach((fn) => fn(s));
  }
}

export { UrlStateAdapter as UrlStateCoordinator };
