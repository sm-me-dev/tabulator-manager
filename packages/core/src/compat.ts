import { mountTable, createTableManager } from "./controller.js";
import {
  readTableState,
  writeTableState,
  UrlStateAdapter,
  UrlStateCoordinator,
} from "./url-state.js";
import {
  JalaliDateAdapterFallback,
  StandardJalaliDateAdapter,
  normalizeDigits,
  isValidDateFormat,
} from "./jalali.js";
import { attachJalaliDatePicker } from "./jalali-picker.js";
import { DEFAULT_TABLE_STATE } from "./types.js";
import type {
  TableColumn,
  TableManagerInstance,
  TableManagerOptions,
  TableResponse,
  TableRow,
  TabulatorConstructor,
} from "./types.js";

/**
 * @deprecated
 * Legacy compatibility adapter. Maps the historical
 * `new TabulatorManager(selector, url, options)` constructor pattern (used by
 * legacy Blade views) onto `createTableManager` / `mountTable`.
 *
 * Supports local data, server-hydrated initial responses, and remote `fetchUrl`
 * endpoints while exposing static helpers on `window.TabulatorManager` for
 * plain-script / IIFE consumers.
 */
export class TabulatorManagerCompat {
  private manager: TableManagerInstance | null = null;
  private readonly selectorOrEl: string | HTMLElement;
  private readonly fetchUrl?: string;
  private readonly options: Record<string, unknown>;

  static mountTable = mountTable;
  static createTableManager = createTableManager;
  static readTableState = readTableState;
  static writeTableState = writeTableState;
  static UrlStateAdapter = UrlStateAdapter;
  static UrlStateCoordinator = UrlStateCoordinator;
  static JalaliDateAdapterFallback = JalaliDateAdapterFallback;
  static StandardJalaliDateAdapter = StandardJalaliDateAdapter;
  static attachJalaliDatePicker = attachJalaliDatePicker;
  static normalizeDigits = normalizeDigits;
  static isValidDateFormat = isValidDateFormat;
  static DEFAULT_TABLE_STATE = DEFAULT_TABLE_STATE;

  constructor(
    selector: string | HTMLElement,
    fetchUrl?: string,
    options: Record<string, unknown> = {}
  ) {
    // eslint-disable-next-line no-console
    console.warn(
      "[tabulator-manager] TabulatorManagerCompat is deprecated. Use createTableManager() or mountTable() directly."
    );

    const element =
      typeof selector === "string"
        ? document.querySelector<HTMLElement>(selector)
        : selector;

    if (!element || !(element instanceof HTMLElement)) {
      throw new TypeError(
        `TabulatorManager compat: container not found for selector "${String(
          selector
        )}"`
      );
    }

    const globalTabulator = (
      options.Tabulator ??
      (window as unknown as { Tabulator?: unknown }).Tabulator
    ) as TabulatorConstructor | undefined;

    if (typeof globalTabulator !== "function") {
      throw new TypeError(
        "TabulatorManager compat: a global Tabulator constructor is required."
      );
    }

    this.selectorOrEl = element;
    this.fetchUrl = fetchUrl;
    this.options = options;

    const columns: TableColumn[] = Array.isArray(options.columns)
      ? (options.columns as TableColumn[])
      : [];
    const data: TableRow[] | undefined = Array.isArray(options.data)
      ? (options.data as TableRow[])
      : undefined;

    const managerOptions: TableManagerOptions = {
      element,
      Tabulator: globalTabulator,
      tableId: typeof options.tableId === "string" ? options.tableId : element.id || undefined,
      columns,
      data,
      initialResponse: options.initialResponse as TableResponse | undefined,
      ajaxUrl: fetchUrl || (typeof options.ajaxUrl === "string" ? options.ajaxUrl : undefined),
      baseUrl: typeof options.base_url === "string" ? options.base_url : typeof options.baseUrl === "string" ? options.baseUrl : undefined,
      paginationDataMode: options.paginationDataMode as TableManagerOptions["paginationDataMode"],
      defaultPageSize: (options.defaultPageSize ?? options.paginationSize) as number | undefined,
      locale: options.locale as TableManagerOptions["locale"],
      syncUrl: typeof options.syncUrl === "boolean" ? options.syncUrl : Boolean(options.tableId),
      persistSession: typeof options.persistSession === "boolean" ? options.persistSession : false,
      saveRowBy: typeof options.saveRowBy === "string" ? options.saveRowBy : "id",
      disableResponsiveMode: Boolean(options.disableResponsiveMode),
      rtl: Boolean(options.rtl),
      enableSelection: Boolean(options.enableSelection),
      showToolbar: typeof options.showToolbar === "boolean" ? options.showToolbar : false,
      showBadges: typeof options.showBadges === "boolean" ? options.showBadges : false,
      showPagination: typeof options.showPagination === "boolean" ? options.showPagination : Boolean(fetchUrl || options.initialResponse),
      tabulatorOptions:
        (options.tabulatorOptions as Record<string, unknown> | undefined) ?? undefined,
      onCellEdit: options.onCellEdit as TableManagerOptions["onCellEdit"],
      onToggle: options.onToggle as TableManagerOptions["onToggle"],
      onDelete: options.onDelete as TableManagerOptions["onDelete"],
      onAction: options.onAction as TableManagerOptions["onAction"],
      onCustomPopup: options.onCustomPopup as TableManagerOptions["onCustomPopup"],
      onRecursiveTable: options.onRecursiveTable as TableManagerOptions["onRecursiveTable"],
      onNotify: options.onNotify as TableManagerOptions["onNotify"],
      onError: options.onError as TableManagerOptions["onError"],
      onDataLoaded: options.onDataLoaded as TableManagerOptions["onDataLoaded"],
      fetcher: options.fetcher as TableManagerOptions["fetcher"],
    };

    this.manager = createTableManager(managerOptions);
  }

  getManager(): TableManagerInstance | null {
    return this.manager;
  }

  getTabulator() {
    return this.manager?.tabulator ?? null;
  }

  refresh(): Promise<void> {
    return this.manager?.refresh() ?? Promise.resolve();
  }

  resetTable(): Promise<void> {
    return this.manager?.reset() ?? Promise.resolve();
  }

  destroy(): void {
    this.manager?.destroy();
    this.manager = null;
  }
}

// Install the legacy global in browser environments so existing
// `new TabulatorManager(...)` constructions keep working unchanged.
if (typeof window !== "undefined") {
  (window as unknown as { TabulatorManager?: unknown }).TabulatorManager =
    TabulatorManagerCompat;
}
