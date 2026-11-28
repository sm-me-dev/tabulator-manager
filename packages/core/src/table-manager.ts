import {
  calculateDropdownMenuPosition,
  convertViewportPositionToContainingBlock,
  createBuiltinFormatters,
  createGridViewCollapseFormatter,
} from "./formatters.js";
import {
  applyStateToHeaderWidgets,
  collectHeaderFilterState,
  mountHeaderFilterWidget,
  resolveColumnChoices,
  type HeaderFilterWidgetHandle,
} from "./header-filters.js";
import { normalizeDigits } from "./jalali.js";
import { classifyFetchError, queryLocalRows } from "./local-query.js";
import { SessionStore } from "./sessions.js";
import { createModalShell, copyTextToClipboard, renderPaginationBar, type ModalShellHandle } from "./ui-helpers.js";
import {
  appendTableStateToParams,
  resolveInitialTableState,
  UrlStateAdapter,
} from "./url-state.js";
import type {
  FilterRule,
  FormatterRuntimeContext,
  HistoryMode,
  OperationItem,
  PaginationMeta,
  SortRule,
  TableColumn,
  TableErrorInfo,
  TableManagerInstance,
  TableManagerOptions,
  TableResponse,
  TableRow,
  TableState,
  TabulatorConstructor,
  TabulatorLike,
  TabulatorRowLike,
} from "./types.js";

let managerSeq = 0;

const formatterContextByElement = new WeakMap<Element, () => FormatterRuntimeContext>();
const extendedFormatterCtors = new WeakSet<object>();
let fallbackFormatterContext: (() => FormatterRuntimeContext) | null = null;

function resolveFormatterContextForCell(cell?: {
  getElement?: () => HTMLElement;
  getTable?: () => TabulatorLike;
}): FormatterRuntimeContext {
  const cellEl = cell?.getElement?.();
  const wrapperEl =
    cellEl?.closest?.(".tm-table-wrapper") ??
    cell?.getTable?.()?.element?.closest?.(".tm-table-wrapper");
  if (wrapperEl) {
    const getter = formatterContextByElement.get(wrapperEl);
    if (getter) return getter();
  }
  const mountEl = cell?.getTable?.()?.element;
  if (mountEl) {
    const getter = formatterContextByElement.get(mountEl);
    if (getter) return getter();
  }
  if (fallbackFormatterContext) {
    return fallbackFormatterContext();
  }
  throw new Error("Formatter runtime context unavailable.");
}

function isMobileViewport(): boolean {
  return typeof window !== "undefined" ? window.innerWidth <= 768 : false;
}

function sameSorts(a: SortRule[], b: SortRule[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((item, idx) => item.field === b[idx]?.field && item.dir === b[idx]?.dir);
}

export class TabulatorManagerController<TRow extends TableRow = TableRow>
  implements TableManagerInstance<TRow>
{
  readonly tableId: string;
  tabulator: TabulatorLike | null = null;

  private readonly options: TableManagerOptions<TRow>;
  private readonly hostElement: HTMLElement;
  private readonly TabulatorCtor: TabulatorConstructor;
  private readonly urlAdapter: UrlStateAdapter | null;
  private readonly sessionStore: SessionStore | null;

  private wrapperEl!: HTMLDivElement;
  private headerEl!: HTMLDivElement;
  private actionsLeftEl!: HTMLDivElement;
  private selectionBannerEl!: HTMLDivElement;
  private badgesEl!: HTMLDivElement;
  private loadingEl!: HTMLDivElement;
  private errorEl!: HTMLDivElement;
  private tableMountEl!: HTMLDivElement;
  private paginateEl!: HTMLDivElement;
  private viewModeBtn: HTMLButtonElement | null = null;
  private filterModalBtn: HTMLButtonElement | null = null;
  private collapseSelectAllWrap: HTMLElement | null = null;
  private collapseSelectAllCheckbox: HTMLInputElement | null = null;

  private columns: TableColumn[];
  private localDataset: TRow[];
  private currentRows: TRow[] = [];
  private currentMeta: PaginationMeta;
  private currentResponse: Record<string, unknown> = {};
  private allIds: Array<string | number> = [];
  private state: TableState;
  private viewMode: "table" | "collapse";
  private manualViewLocked = false;
  private lastMobileViewport = isMobileViewport();

  private headerWidgets = new Map<string, HeaderFilterWidgetHandle>();
  private headerSlotEls = new Map<string, HTMLElement>();
  private selectedIds = new Set<string | number>();
  private selectedDataMap = new Map<string | number, TRow>();

  private activeRequestId = 0;
  private abortController: AbortController | null = null;
  private suppressSortSync = false;
  private suppressCellEdit = false;
  private tableBuiltReady = false;
  private pendingTabulatorData: TRow[] | null = null;
  private destroyed = false;
  private childManager: TableManagerInstance | null = null;
  private childModal: ModalShellHandle | null = null;
  private openModal: ModalShellHandle | null = null;

  private unsubscribeUrl: (() => void) | null = null;
  private resizeTimer: ReturnType<typeof setTimeout> | null = null;
  private onResizeBound = () => this.handleWindowResize();
  private onDocClickBound = (e: MouseEvent) => this.handleDocumentClick(e);

  constructor(options: TableManagerOptions<TRow>) {
    this.options = options;

    const target =
      typeof options.element === "string"
        ? document.querySelector<HTMLElement>(options.element)
        : options.element;
    if (!(target instanceof HTMLElement)) {
      throw new TypeError(
        `Tabulator container element not found or not an HTMLElement: ${String(options.element)}`
      );
    }
    this.hostElement = target;

    const ctor =
      options.Tabulator ??
      (typeof window !== "undefined"
        ? (window as unknown as { Tabulator?: TabulatorConstructor }).Tabulator
        : undefined);
    if (typeof ctor !== "function") {
      throw new TypeError("TabulatorManager requires a Tabulator constructor.");
    }
    this.TabulatorCtor = ctor;

    managerSeq += 1;
    this.tableId = options.tableId ?? target.id ?? `tm_${managerSeq}`;
    this.columns = [...(options.columns ?? options.initialResponse?.columns ?? [])];
    this.localDataset = [...(options.data ?? options.initialResponse?.data ?? [])];

    const persistSession = options.persistSession !== false;
    this.sessionStore = persistSession ? new SessionStore(this.tableId) : null;
    this.urlAdapter = options.syncUrl !== false ? new UrlStateAdapter(this.tableId) : null;

    const sessionDetails = this.sessionStore?.getSessionPagerDetails();
    this.state = resolveInitialTableState({
      tableId: this.tableId,
      sessionState: sessionDetails
        ? {
            page: sessionDetails.pageNumber,
            size: sessionDetails.pageSize,
          }
        : null,
      defaultPageSize: options.defaultPageSize ?? 20,
      maxPageSize: options.maxPageSize ?? 100,
    });

    this.currentMeta = options.initialResponse?.meta ?? {
      current_page: this.state.page,
      per_page: this.state.size,
      total: this.localDataset.length,
      last_page: Math.max(1, Math.ceil(this.localDataset.length / this.state.size)),
    };

    if (options.viewMode === "collapse" || options.viewMode === "table") {
      this.viewMode = options.viewMode;
      this.manualViewLocked = true;
    } else if (!options.disableResponsiveMode && isMobileViewport()) {
      this.viewMode = "collapse";
    } else {
      this.viewMode = "table";
    }

    this.buildDomShell();
    this.bindGlobalEvents();
    void this.bootstrapInitialData();
  }

  private buildDomShell(): void {
    this.hostElement.innerHTML = "";
    this.wrapperEl = document.createElement("div");
    this.wrapperEl.className = "tbl-mgr-container";
    this.wrapperEl.dataset.tableId = this.tableId;
    if (this.options.rtl) {
      this.wrapperEl.dir = "rtl";
    }

    this.headerEl = document.createElement("div");
    this.headerEl.className = "tbl-mgr-tabulator-manager-header";

    this.actionsLeftEl = document.createElement("div");
    this.actionsLeftEl.className = "tabulator-manager-actions";

    if (!this.options.disableResponsiveMode && this.options.showToolbar !== false) {
      this.viewModeBtn = document.createElement("button");
      this.viewModeBtn.type = "button";
      this.viewModeBtn.className = "tm-btn tm-view-mode-btn";
      this.viewModeBtn.addEventListener("click", () => {
        this.setViewMode(this.viewMode === "collapse" ? "table" : "collapse");
      });
      this.actionsLeftEl.appendChild(this.viewModeBtn);
    }

    if (this.options.showToolbar !== false) {
      this.filterModalBtn = document.createElement("button");
      this.filterModalBtn.type = "button";
      this.filterModalBtn.className = "tm-btn tm-open-filter-modal-btn";
      this.filterModalBtn.textContent = "فیلتر پیشرفته";
      this.filterModalBtn.addEventListener("click", () => this.openFilterModal());
      this.actionsLeftEl.appendChild(this.filterModalBtn);
    }

    this.selectionBannerEl = document.createElement("div");
    this.selectionBannerEl.className = "tm-selection-banner";
    this.selectionBannerEl.style.display = "none";

    this.collapseSelectAllWrap = document.createElement("label");
    this.collapseSelectAllWrap.className = "tm-collapse-select-all-label";
    this.collapseSelectAllWrap.style.display = "none";
    this.collapseSelectAllCheckbox = document.createElement("input");
    this.collapseSelectAllCheckbox.type = "checkbox";
    this.collapseSelectAllCheckbox.className = "collapse-select-all";
    this.collapseSelectAllCheckbox.addEventListener("change", () => {
      this.handleSelectAllToggle(this.collapseSelectAllCheckbox!.checked);
    });
    const selLabelText = document.createElement("span");
    selLabelText.textContent = "انتخاب همه";
    this.collapseSelectAllWrap.append(this.collapseSelectAllCheckbox, selLabelText);

    this.headerEl.append(this.actionsLeftEl, this.selectionBannerEl, this.collapseSelectAllWrap);

    this.badgesEl = document.createElement("div");
    this.badgesEl.className = "tbl-mgr-filters-badge";
    if (this.options.showBadges === false) {
      this.badgesEl.style.display = "none";
    }

    this.errorEl = document.createElement("div");
    this.errorEl.className = "tbl-mgr-tbl-error";
    this.errorEl.setAttribute("role", "alert");
    this.errorEl.style.display = "none";

    const tableRegion = document.createElement("div");
    tableRegion.style.position = "relative";

    this.loadingEl = document.createElement("div");
    this.loadingEl.className = "tbl-mgr-loading-overlay";
    this.loadingEl.setAttribute("role", "status");
    this.loadingEl.setAttribute("aria-live", "polite");
    this.loadingEl.style.display = "none";
    this.loadingEl.innerHTML = `<div class="tbl-mgr-loading-spinner"></div><span>لطفا منتظر بمانید...</span>`;

    this.tableMountEl = document.createElement("div");
    this.tableMountEl.className = "tbl-mgr-tabulator-container";

    tableRegion.append(this.loadingEl, this.tableMountEl);

    this.paginateEl = document.createElement("div");
    this.paginateEl.className = "tbl-mgr-tabulator-paginate";
    if (this.options.showPagination === false) {
      this.paginateEl.style.display = "none";
    }

    this.wrapperEl.append(
      this.headerEl,
      this.badgesEl,
      this.errorEl,
      tableRegion,
      this.paginateEl
    );
    this.hostElement.appendChild(this.wrapperEl);
    this.updateViewModeControls();
  }

  private bindGlobalEvents(): void {
    if (this.urlAdapter) {
      this.unsubscribeUrl = this.urlAdapter.subscribe((nextState) => {
        if (this.destroyed) return;
        const changed = JSON.stringify(nextState) !== JSON.stringify(this.state);
        if (!changed) return;
        this.state = nextState;
        applyStateToHeaderWidgets(this.headerWidgets, this.state);
        this.syncTabulatorSortHeaders();
        void this.loadCurrentState({ writeUrl: false });
      });
    }

    if (typeof window !== "undefined" && !this.options.disableResponsiveMode) {
      window.addEventListener("resize", this.onResizeBound);
    }
    if (typeof document !== "undefined") {
      document.addEventListener("click", this.onDocClickBound);
    }
  }

  private handleDocumentClick(e: MouseEvent): void {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (!target.closest(".tm-ops-dropdown")) {
      this.closeAllDropdowns();
    }
  }

  private closeAllDropdowns(): void {
    this.wrapperEl.querySelectorAll<HTMLElement>(".tm-dropdown-menu").forEach((menu) => {
      menu.style.display = "none";
      menu.dataset.tmOpen = "false";
    });
    this.wrapperEl.querySelectorAll<HTMLElement>(".toggle_dropdown").forEach((btn) => {
      btn.setAttribute("aria-expanded", "false");
    });
  }

  private toggleDropdownMenu(toggleBtn: HTMLElement): void {
    const dropdown = toggleBtn.closest(".tm-ops-dropdown");
    const menu = dropdown?.querySelector<HTMLElement>(".tm-dropdown-menu");
    if (!menu) return;
    const isOpen = menu.dataset.tmOpen === "true";
    this.closeAllDropdowns();
    if (isOpen) return;

    const toggleRect = toggleBtn.getBoundingClientRect();
    const isRtl = Boolean(this.options.rtl) || document.dir === "rtl";
    menu.style.position = "fixed";
    menu.style.display = "flex";
    menu.style.flexDirection = "column";
    menu.style.visibility = "hidden";
    menu.style.zIndex = "9999";

    const menuRect = menu.getBoundingClientRect();
    const containingBlock = menu.closest(".tabulator") as HTMLElement | null;
    const viewportPos = calculateDropdownMenuPosition({
      toggleRect,
      menuRect: { width: menuRect.width || 165, height: menuRect.height || 120 },
      viewportWidth: window.innerWidth || document.documentElement.clientWidth,
      viewportHeight: window.innerHeight || document.documentElement.clientHeight,
      isRtl,
    });
    const finalPos = convertViewportPositionToContainingBlock({
      position: viewportPos,
      containingBlockRect: containingBlock?.getBoundingClientRect(),
      containingBlockClientLeft: containingBlock?.clientLeft ?? 0,
      containingBlockClientTop: containingBlock?.clientTop ?? 0,
    });

    menu.style.left = `${finalPos.left}px`;
    menu.style.top = `${finalPos.top}px`;
    menu.style.visibility = "visible";
    menu.dataset.tmOpen = "true";
    toggleBtn.setAttribute("aria-expanded", "true");
  }

  private handleWindowResize(): void {
    if (this.options.disableResponsiveMode || this.manualViewLocked) return;
    if (this.resizeTimer) clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => {
      if (this.destroyed) return;
      const isMobile = isMobileViewport();
      if (isMobile === this.lastMobileViewport) return;
      if (this.openModal || this.childModal || this.wrapperEl.querySelector(".tabulator-editing")) {
        return;
      }
      this.lastMobileViewport = isMobile;
      this.applyViewMode(isMobile ? "collapse" : "table");
    }, 150);
  }

  private async bootstrapInitialData(): Promise<void> {
    if (this.options.initialResponse) {
      this.applyResponse(this.options.initialResponse as TableResponse<TRow>);
      this.mountTabulator();
      this.restoreSessionRowSelection();
      this.options.onDataLoaded?.(this.options.initialResponse);
      return;
    }

    const isRemote = Boolean(this.options.ajaxUrl || this.options.fetcher);
    if (!isRemote) {
      const res = this.computeLocalResponse();
      this.applyResponse(res);
      this.mountTabulator();
      this.restoreSessionRowSelection();
      this.options.onDataLoaded?.(res);
      return;
    }

    this.mountTabulator();
    await this.loadCurrentState({ writeUrl: false });
  }

  private isServerHydratedOnly(): boolean {
    return (
      !this.options.ajaxUrl &&
      !this.options.fetcher &&
      (this.options.paginationDataMode === "remote" ||
        this.options.paginationDataMode === "server-hydrated")
    );
  }

  private computeLocalResponse(): TableResponse<TRow> {
    if (this.isServerHydratedOnly()) {
      return {
        data: [...this.localDataset],
        meta: { ...this.currentMeta },
      };
    }
    const { data, meta, clampedPage } = queryLocalRows(this.localDataset, this.state);
    this.state = { ...this.state, page: clampedPage };
    return { data, meta };
  }

  private buildFormatterContext(): FormatterRuntimeContext {
    return {
      baseUrl: this.options.baseUrl ?? (typeof window !== "undefined" ? window.location.origin : ""),
      currentPage: this.currentMeta.current_page,
      pageSize: this.currentMeta.per_page,
      currentResponse: this.currentResponse,
      hooks: this.options.formatterHooks,
      onCopy: (text: string) => {
        void copyTextToClipboard(text).then((ok) => {
          this.notify(ok ? "success" : "error", ok ? "لینک در کلیپ‌بورد کپی شد." : "امکان کپی در کلیپ‌بورد وجود ندارد.");
        });
      },
      onAction: (action) => {
        if (action.kind === "button" && action.item?.route) return;
        void this.handleOperationAction(action);
      },
    };
  }

  private buildTabulatorColumns(): Record<string, unknown>[] {
    const builtinFormatters = createBuiltinFormatters(() => this.buildFormatterContext());
    const result: Record<string, unknown>[] = [];
    const hasSelectionCol = this.columns.some((c) => c.formatter === "rowSelection");
    const saveRowBy = this.options.saveRowBy ?? "id";

    if (this.options.enableSelection && !hasSelectionCol) {
      result.push({
        formatter: "rowSelection",
        titleFormatter: "rowSelection",
        hozAlign: "center",
        headerSort: false,
        width: 44,
        resizable: false,
        responsive: 9998,
      });
    }

    const hasPlainIdCol = this.columns.some(
      (c) => c.field === saveRowBy && (!c.formatter || c.formatter === "plaintext")
    );
    if (!hasPlainIdCol) {
      result.push({
        field: saveRowBy,
        title: "ID",
        tmHelperId: true,
        formatter: builtinFormatters.plaintext,
        visible: this.viewMode === "collapse",
        width: 0,
        minWidth: 0,
        maxWidth: 0,
        resizable: false,
        responsive: 9999,
        headerSort: false,
      });
    }

    for (const col of this.columns) {
      const {
        type: _colType,
        filterOperator: _filterOp,
        choices: _colChoices,
        tmHelperId: _helperId,
        extra_feature: _extraFeature,
        ...cleanCol
      } = col;
      const def: Record<string, unknown> = { ...cleanCol };
      const origFormatter = col.formatter;
      if (typeof origFormatter === "string" && builtinFormatters[origFormatter]) {
        const fn = builtinFormatters[origFormatter];
        def.formatter = (cell: unknown, params: Record<string, unknown>) =>
          fn(cell as Parameters<typeof fn>[0], params);
      }

      if (col.headerFilter !== false && (col.type || col.headerFilter === true)) {
        const field = col.field;
        def.headerFilter = () => {
          const slot = document.createElement("div");
          slot.className = "tm-hf-slot";
          slot.dataset.field = field;
          this.headerSlotEls.set(field, slot);
          this.mountSingleHeaderWidget(col, slot);
          return slot;
        };
        def.headerFilterLiveFilter = false;
      }

      def.headerSort = col.headerSort ?? false;
      if (def.headerSort) {
        def.headerSortTristate = true;
      }
      result.push(def);
    }

    return result;
  }

  private mountSingleHeaderWidget(col: TableColumn, slot: HTMLElement): void {
    this.headerWidgets.get(col.field)?.destroy();
    const handle = mountHeaderFilterWidget({
      column: col,
      hostEl: slot,
      initialFilters: this.state.filters,
      response: this.currentResponse as Partial<TableResponse>,
      rtl: Boolean(this.options.rtl),
      onCommit: () => {
        const { filters, errors } = collectHeaderFilterState(this.headerWidgets);
        if (errors.length > 0) {
          this.notify("error", errors[0]);
          return;
        }
        void this.setState({ filters, page: 1 });
      },
      onValidationError: (msg) => {
        this.notify("error", msg);
      },
    });
    this.headerWidgets.set(col.field, handle);
  }

  private mountTabulator(): void {
    this.destroyTabulatorInstance();
    this.headerSlotEls.clear();
    this.headerWidgets.clear();

    const ctxGetter = () => this.buildFormatterContext();
    formatterContextByElement.set(this.wrapperEl, ctxGetter);
    formatterContextByElement.set(this.tableMountEl, ctxGetter);
    fallbackFormatterContext = ctxGetter;

    const TabulatorCls = this.TabulatorCtor as unknown as {
      extendModule?: (mod: string, name: string, defs: Record<string, unknown>) => void;
    };
    if (typeof TabulatorCls.extendModule === "function" && !extendedFormatterCtors.has(TabulatorCls)) {
      try {
        TabulatorCls.extendModule(
          "format",
          "formatters",
          createBuiltinFormatters((cell) => resolveFormatterContextForCell(cell))
        );
        extendedFormatterCtors.add(TabulatorCls);
      } catch {
        // Ignore if mock Tabulator doesn't implement format module extension
      }
    }

    const columns = this.buildTabulatorColumns();
    const isRemoteSort = Boolean(this.options.ajaxUrl || this.options.fetcher) || !this.isServerHydratedOnly();

    const collapseFormatter = createGridViewCollapseFormatter({
      getTabulator: () => this.tabulator,
      hasSelection: () => Boolean(this.options.enableSelection),
      onRowSelectToggle: (row, checked) => {
        if (checked) row.select();
        else row.deselect();
      },
      onCardEditOpen: (row, field, title, currentVal) => {
        this.openCardEditorModal(row, field, title, currentVal);
      },
    });

    const tabulatorOptions: Record<string, unknown> = {
      layout: "fitColumns",
      placeholder: this.options.emptyMessage ?? "داده‌ای یافت نشد.",
      ...(this.options.tabulatorOptions ?? {}),
      index: this.options.saveRowBy ?? "id",
      columns,
      data: [...this.currentRows],
      pagination: false,
      sortMode: isRemoteSort ? "remote" : "local",
      initialSort: this.state.sort.map((s) => ({ column: s.field, dir: s.dir })),
      responsiveLayout: this.viewMode === "collapse" ? "collapse" : false,
      responsiveLayoutCollapseUseFormatters: true,
      responsiveLayoutCollapseFormatter: collapseFormatter,
    };

    this.tableBuiltReady = false;
    this.pendingTabulatorData = null;
    this.tabulator = new this.TabulatorCtor(this.tableMountEl, tabulatorOptions);
    const tabWithLoader = this.tabulator as unknown as {
      dataLoader?: { load?: (data: unknown, ...args: unknown[]) => Promise<void> | void };
    };
    if (isRemoteSort && tabWithLoader?.dataLoader && typeof tabWithLoader.dataLoader.load === "function") {
      const origLoad = tabWithLoader.dataLoader.load.bind(tabWithLoader.dataLoader);
      tabWithLoader.dataLoader.load = (data: unknown, ...args: unknown[]) =>
        data === null || data === undefined ? Promise.resolve() : origLoad(data, ...args);
    }
    this.bindTabulatorEvents();
    this.renderBadges();
    this.renderPaginator();
  }

  private bindTabulatorEvents(): void {
    const t = this.tabulator;
    if (!t || typeof t.on !== "function") return;

    t.on("tableBuilt", () => {
      if (this.destroyed) return;
      this.tableBuiltReady = true;
      if (this.pendingTabulatorData !== null) {
        const queued = this.pendingTabulatorData;
        this.pendingTabulatorData = null;
        void this.safeSetTabulatorData(queued).then(() => {
          if (!this.destroyed) {
            this.syncRowSelectionToTabulator();
            this.restoreSessionRowSelection();
          }
        });
      }
      this.syncTabulatorSortHeaders();
      this.syncRowSelectionToTabulator();
      this.updateViewModeControls();
      this.restoreSessionRowSelection();
      if (this.viewMode === "collapse") {
        this.forceCollapseAllColumns();
      }
    });

    t.on("dataSorting", (sortersArg: unknown) => {
      if (this.destroyed || this.suppressSortSync) return;
      const list = Array.isArray(sortersArg) ? sortersArg : [];
      const nextSort: SortRule[] = list
        .map((s: Record<string, unknown>) => ({
          field: String(s.field ?? ""),
          dir: s.dir === "desc" ? ("desc" as const) : ("asc" as const),
        }))
        .filter((s) => Boolean(s.field));

      if (!sameSorts(nextSort, this.state.sort)) {
        void this.setState({ sort: nextSort, page: 1 });
      }
    });

    t.on("rowSelected", (rowArg: unknown) => {
      const row = rowArg as TabulatorRowLike;
      const data = row.getData?.() as TRow | undefined;
      if (!data) return;
      const key = (data[this.options.saveRowBy ?? "id"] ?? row.getIndex?.()) as string | number;
      if (key !== undefined && key !== null) {
        this.selectedIds.add(key);
        this.selectedDataMap.set(key, data);
        this.sessionStore?.saveRowAndPage(key, this.state.page, this.state.size);
        this.updateSelectionUI();
      }
    });

    t.on("rowDeselected", (rowArg: unknown) => {
      const row = rowArg as TabulatorRowLike;
      const data = row.getData?.() as TRow | undefined;
      const key = (data?.[this.options.saveRowBy ?? "id"] ?? row.getIndex?.()) as string | number;
      if (key !== undefined && key !== null) {
        this.selectedIds.delete(key);
        this.selectedDataMap.delete(key);
        this.updateSelectionUI();
      }
    });

    t.on("cellClick", (_e: unknown, cellArg: unknown) => {
      const cell = cellArg as { getData?: () => TableRow; getElement?: () => HTMLElement };
      const target = (_e as Event)?.target as HTMLElement | null;
      if (target?.closest(".toggle_dropdown")) {
        this.toggleDropdownMenu(target.closest(".toggle_dropdown") as HTMLElement);
        return;
      }
      const data = cell.getData?.();
      const rowId = data?.[this.options.saveRowBy ?? "id"] as string | number | undefined;
      if (rowId !== undefined && rowId !== null) {
        this.sessionStore?.saveRowAndPage(rowId, this.state.page, this.state.size);
      }
    });

    t.on("cellEdited", (cellArg: unknown) => {
      if (this.suppressCellEdit || this.destroyed) return;
      const cell = cellArg as {
        getField?: () => string;
        getColumn: () => { getField: () => string; getDefinition: () => Record<string, unknown> };
        getValue: () => unknown;
        getOldValue?: () => unknown;
        setValue: (v: unknown, mutate?: boolean) => void;
        getRow: () => TabulatorRowLike;
      };
      const field = cell.getColumn().getField();
      const colDef = cell.getColumn().getDefinition() as TableColumn;
      const row = cell.getRow();
      const rowData = row.getData();
      const rowId = (rowData[this.options.saveRowBy ?? "id"] ?? row.getIndex?.()) as string | number;
      const oldValue = cell.getOldValue?.();
      const newValue = cell.getValue();

      void this.commitCellEdit({
        cell,
        row,
        rowData,
        rowId,
        field,
        colDef,
        oldValue,
        newValue,
      });
    });
  }

  private async commitCellEdit(params: {
    cell: { setValue: (v: unknown, mutate?: boolean) => void };
    row: TabulatorRowLike;
    rowData: TableRow;
    rowId: string | number;
    field: string;
    colDef: TableColumn;
    oldValue: unknown;
    newValue: unknown;
  }): Promise<void> {
    try {
      let updatedPartial: Partial<TableRow> | void = undefined;
      if (this.options.onCellEdit) {
        updatedPartial = await this.options.onCellEdit({
          row: params.rowData,
          rowId: params.rowId,
          field: params.field,
          oldValue: params.oldValue,
          newValue: params.newValue,
          column: params.colDef,
        });
      } else if (typeof params.colDef.editorParams?.update_route === "string") {
        const route = params.colDef.editorParams.update_route;
        const routeParam = String(params.colDef.editorParams.route_param ?? "id");
        const url = route.includes("{id}")
          ? route.replace("{id}", encodeURIComponent(String(params.rowData[routeParam] ?? params.rowId)))
          : `${route}${encodeURIComponent(String(params.rowData[routeParam] ?? params.rowId))}`;
        const resp = await fetch(url, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ [params.field]: params.newValue }),
        });
        if (!resp.ok) {
          const body = await resp.json().catch(() => null);
          throw new Error(body?.message || `HTTP ${resp.status}`);
        }
        updatedPartial = (await resp.json().catch(() => undefined)) as Partial<TableRow> | undefined;
      }

      if (updatedPartial && typeof updatedPartial === "object") {
        const merged = "data" in updatedPartial && typeof updatedPartial.data === "object"
          ? (updatedPartial.data as Partial<TableRow>)
          : updatedPartial;
        params.row.update?.(merged);
        this.updateLocalRowById(params.rowId, merged);
      } else {
        this.updateLocalRowById(params.rowId, { [params.field]: params.newValue });
      }
      this.notify("success", "تغییرات با موفقیت ذخیره شد.");
    } catch (err) {
      this.suppressCellEdit = true;
      try {
        params.cell.setValue(params.oldValue, false);
      } finally {
        this.suppressCellEdit = false;
      }
      const msg = err instanceof Error ? err.message : "خطا در ذخیره تغییر.";
      this.notify("error", msg);
    }
  }

  private updateLocalRowById(rowId: string | number, patch: Partial<TableRow>): void {
    const key = this.options.saveRowBy ?? "id";
    this.localDataset = this.localDataset.map((r) =>
      String(r[key]) === String(rowId) ? { ...r, ...patch } : r
    );
    this.currentRows = this.currentRows.map((r) =>
      String(r[key]) === String(rowId) ? { ...r, ...patch } : r
    );
  }

  private forceCollapseAllColumns(): void {
    const t = this.tabulator as unknown as {
      modules?: {
        responsiveLayout?: {
          hiddenColumns: Array<{ hide: (a: boolean, b: boolean) => void }>;
          generateCollapsedContent: () => void;
        };
      };
      getColumns?: () => Array<{ _column?: { hide: (a: boolean, b: boolean) => void } }>;
    } | null;
    const responsive = t?.modules?.responsiveLayout;
    if (!responsive || !t?.getColumns) return;
    const cols = t.getColumns().map((c) => c._column).filter(Boolean) as Array<{
      hide: (a: boolean, b: boolean) => void;
    }>;
    let changed = false;
    for (const col of cols.reverse()) {
      if (!responsive.hiddenColumns.includes(col)) {
        col.hide(true, true);
        responsive.hiddenColumns.unshift(col);
        changed = true;
      }
    }
    if (changed) {
      responsive.generateCollapsedContent();
    }
  }

  private isTabulatorReadyForData(): boolean {
    if (this.destroyed || !this.tabulator) return false;
    const t = this.tabulator as unknown as {
      initialized?: boolean;
      rowManager?: { renderer?: unknown };
    };
    if (this.tableBuiltReady) return true;
    if ("initialized" in t && t.initialized === false) return false;
    if (t.rowManager && !t.rowManager.renderer) return false;
    return true;
  }

  private async safeSetTabulatorData(rows: TRow[]): Promise<void> {
    if (this.destroyed || !this.tabulator) return;
    if (!this.isTabulatorReadyForData()) {
      this.pendingTabulatorData = [...rows];
      return;
    }
    try {
      await this.tabulator.setData?.(rows);
    } catch (err) {
      if (!this.destroyed) {
        throw err;
      }
    }
  }

  private syncTabulatorSortHeaders(): void {
    const t = this.tabulator as
      | (TabulatorLike & { getSorters?: () => Array<{ field?: string; dir?: string }> })
      | null;
    if (!t || typeof t.setSort !== "function" || !this.isTabulatorReadyForData()) return;
    this.suppressSortSync = true;
    try {
      if (this.state.sort.length === 0) {
        const activeSorters = t.getSorters?.() ?? [];
        if (activeSorters.length > 0 || !t.getSorters) {
          t.clearSort?.();
        }
      } else {
        t.setSort(this.state.sort.map((s) => ({ column: s.field, dir: s.dir })));
      }
    } catch {
      // Ignore if mock Tabulator lacks setSort
    } finally {
      this.suppressSortSync = false;
    }
  }

  private applyResponse(response: TableResponse<TRow>): void {
    this.currentResponse = response as Record<string, unknown>;
    this.currentRows = [...(response.data ?? [])];
    this.currentMeta = response.meta ?? {
      current_page: this.state.page,
      per_page: this.state.size,
      total: this.currentRows.length,
      last_page: 1,
    };
    if (Array.isArray(response.allIds)) {
      this.allIds = [...response.allIds];
    } else {
      const key = this.options.saveRowBy ?? "id";
      this.allIds = this.currentRows
        .map((r) => r[key] as string | number)
        .filter((v) => v !== undefined && v !== null);
    }
    for (const widget of this.headerWidgets.values()) {
      widget.updateChoices?.(response);
    }
    this.renderBadges();
    this.renderPaginator();
  }

  private async loadCurrentState(opts: {
    writeUrl?: boolean;
    historyMode?: HistoryMode;
    isRetry?: boolean;
  } = {}): Promise<void> {
    if (this.destroyed) return;

    if (opts.writeUrl !== false && this.urlAdapter) {
      this.urlAdapter.update(this.state, opts.historyMode ?? this.options.historyMode ?? "replace");
    }
    this.sessionStore?.savePageNumber(this.state.page, this.state.size);
    this.options.onStateChange?.({ ...this.state });

    const isRemote = Boolean(this.options.ajaxUrl || this.options.fetcher);
    if (!isRemote) {
      const localRes = this.computeLocalResponse();
      this.applyResponse(localRes);
      await this.safeSetTabulatorData(localRes.data);
      this.syncRowSelectionToTabulator();
      this.options.onDataLoaded?.(localRes);
      return;
    }

    this.abortController?.abort();
    const controller = new AbortController();
    this.abortController = controller;
    const requestId = ++this.activeRequestId;

    this.setLoading(true);
    this.clearErrorBanner();

    try {
      const url = this.buildRequestUrl();
      let response: TableResponse<TRow>;
      if (this.options.fetcher) {
        response = (await this.options.fetcher(this.state, {
          tableId: this.tableId,
          url,
          signal: controller.signal,
          isRetry: Boolean(opts.isRetry),
        })) as TableResponse<TRow>;
      } else {
        const res = await fetch(url, {
          method: "GET",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        if (!res.ok) {
          const details = await res.json().catch(() => undefined);
          const errInfo = classifyFetchError(new Error(`HTTP ${res.status}`), res.status, details);
          throw Object.assign(new Error(errInfo.message), { errInfo });
        }
        response = (await res.json()) as TableResponse<TRow>;
      }

      if (this.destroyed || requestId !== this.activeRequestId) {
        return;
      }

      if (!response || !Array.isArray(response.data) || !response.meta) {
        throw Object.assign(new SyntaxError("Malformed table payload"), {
          errInfo: classifyFetchError(new SyntaxError("Malformed table payload"), 200),
        });
      }

      // Clamp page if server reports total > 0 and current page exceeds last_page
      if (response.meta.total > 0 && this.state.page > response.meta.last_page) {
        this.state = { ...this.state, page: Math.max(1, response.meta.last_page) };
        this.setLoading(false);
        await this.loadCurrentState({ writeUrl: true, historyMode: "replace" });
        return;
      }

      this.setLoading(false);
      this.clearErrorBanner();
      this.applyResponse(response);
      await this.safeSetTabulatorData(response.data);
      this.syncRowSelectionToTabulator();
      this.restoreSessionRowSelection();
      this.options.onDataLoaded?.(response);
    } catch (err) {
      if (this.destroyed || requestId !== this.activeRequestId) return;
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      this.setLoading(false);
      const isDirectErrInfo =
        err !== null &&
        typeof err === "object" &&
        "category" in err &&
        "retryable" in err &&
        "status" in err;
      const errInfo = isDirectErrInfo
        ? (err as TableErrorInfo)
        : (err as { errInfo?: TableErrorInfo }).errInfo ?? classifyFetchError(err);
      this.showErrorBanner(errInfo);
      this.options.onError?.(errInfo);
      this.options.onDiagnostic?.({ type: "fetch_failure", detail: errInfo });
    }
  }

  private buildRequestUrl(): string {
    const base = this.options.ajaxUrl ?? "";
    const hasWindow = typeof window !== "undefined";
    const parsed = new URL(base, hasWindow ? window.location.href : "http://localhost/");
    appendTableStateToParams(parsed.searchParams, this.tableId, this.state);
    return base.startsWith("http://") || base.startsWith("https://")
      ? parsed.toString()
      : `${parsed.pathname}${parsed.search}`;
  }

  private setLoading(loading: boolean): void {
    this.loadingEl.style.display = loading ? "flex" : "none";
  }

  private clearErrorBanner(): void {
    this.errorEl.innerHTML = "";
    this.errorEl.style.display = "none";
  }

  private showErrorBanner(errInfo: TableErrorInfo): void {
    this.errorEl.innerHTML = "";
    const msg = document.createElement("span");
    msg.className = "tm-error-message";
    msg.textContent = errInfo.message;
    this.errorEl.appendChild(msg);

    if (errInfo.retryable) {
      const retryBtn = document.createElement("button");
      retryBtn.type = "button";
      retryBtn.className = "tm-btn tm-btn-primary tbl-mgr-error-action";
      retryBtn.textContent = "تلاش مجدد";
      retryBtn.addEventListener("click", () => void this.retry());
      this.errorEl.appendChild(retryBtn);
    }
    this.errorEl.style.display = "flex";
  }

  private renderBadges(): void {
    if (this.options.showBadges === false) return;
    this.badgesEl.innerHTML = "";

    if (this.state.filters.length > 0) {
      const clearAllBtn = document.createElement("button");
      clearAllBtn.type = "button";
      clearAllBtn.className = "tm-badge is-danger tm-clear-all-filters-btn";
      clearAllBtn.textContent = "× حذف همه فیلترها";
      clearAllBtn.addEventListener("click", () => void this.clearAllFilters());
      this.badgesEl.appendChild(clearAllBtn);

      const seenFields = new Set<string>();
      for (const f of this.state.filters) {
        if (seenFields.has(f.field)) continue;
        seenFields.add(f.field);

        const col = this.columns.find((c) => c.field === f.field);
        const title = col?.title ?? f.field;
        const related = this.state.filters.filter((x) => x.field === f.field);
        const summary = related
          .map((r) => (r.operator === "contains" ? r.value : `${r.operator} ${r.value}`))
          .join(" , ");

        const badge = document.createElement("span");
        badge.className = "tm-badge current-filter-badge";
        badge.dataset.field = f.field;

        const labelSpan = document.createElement("span");
        labelSpan.textContent = `${title}: ${summary}`;

        const dismiss = document.createElement("button");
        dismiss.type = "button";
        dismiss.className = "tm-badge-dismiss current-filter-badge-dismiss";
        dismiss.setAttribute("aria-label", `حذف فیلتر ${title}`);
        dismiss.textContent = "×";
        dismiss.addEventListener("click", () => {
          const remaining = this.state.filters.filter((x) => x.field !== f.field);
          void this.setState({ filters: remaining, page: 1 }).then(() => {
            applyStateToHeaderWidgets(this.headerWidgets, this.state);
          });
        });

        badge.append(dismiss, labelSpan);
        this.badgesEl.appendChild(badge);
      }
    }

    if (this.state.sort.length > 0) {
      const primary = this.state.sort[0];
      const col = this.columns.find((c) => c.field === primary.field);
      const sortBadge = document.createElement("span");
      sortBadge.className = "tm-badge is-sort current-sort-badge";
      sortBadge.dataset.field = primary.field;

      const dismiss = document.createElement("button");
      dismiss.type = "button";
      dismiss.className = "tm-badge-dismiss current-sort-badge-dismiss";
      dismiss.setAttribute("aria-label", "حذف مرتب‌سازی");
      dismiss.textContent = "×";
      dismiss.addEventListener("click", () => {
        void this.setState({ sort: [], page: 1 }).then(() => this.syncTabulatorSortHeaders());
      });

      const dirLabel = primary.dir === "desc" ? "نزولی" : "صعودی";
      const txt = document.createElement("span");
      txt.textContent = `مرتب‌سازی: ${col?.title ?? primary.field} (${dirLabel})`;
      sortBadge.append(dismiss, txt);
      this.badgesEl.appendChild(sortBadge);
    }

    const countBadge = document.createElement("span");
    countBadge.className = "tm-badge tabulator-founded-count-btn";
    countBadge.textContent = `${this.currentMeta.total} مورد یافت شد`;
    this.badgesEl.appendChild(countBadge);
  }

  private renderPaginator(): void {
    if (this.options.showPagination === false) return;
    renderPaginationBar({
      container: this.paginateEl,
      meta: this.currentMeta,
      pageSizeOptions: this.options.pageSizeOptions ?? [5, 10, 20, 50],
      onPageChange: (page) => void this.setState({ page }),
      onPageSizeChange: (size) => void this.setState({ size, page: 1 }),
    });
  }

  private updateViewModeControls(): void {
    if (this.viewModeBtn) {
      this.viewModeBtn.textContent = this.viewMode === "collapse" ? "نمایش جدولی" : "نمایش کارتی";
      this.viewModeBtn.setAttribute("aria-pressed", String(this.viewMode === "collapse"));
    }
    if (this.collapseSelectAllWrap) {
      this.collapseSelectAllWrap.style.display =
        this.options.enableSelection && this.viewMode === "collapse" ? "inline-flex" : "none";
    }
  }

  private applyViewMode(mode: "table" | "collapse"): void {
    if (this.viewMode === mode) return;
    this.viewMode = mode;
    this.updateViewModeControls();
    this.mountTabulator();
  }

  private handleSelectAllToggle(checked: boolean): void {
    const scope = this.options.selectAllScope ?? "page";
    const key = this.options.saveRowBy ?? "id";

    if (!checked) {
      this.unselectAll();
      return;
    }

    if (scope === "allIds" && this.allIds.length > 0) {
      for (const id of this.allIds) {
        this.selectedIds.add(id);
      }
      for (const row of this.currentRows) {
        const id = row[key] as string | number;
        if (id !== undefined) this.selectedDataMap.set(id, row);
      }
    } else {
      for (const row of this.currentRows) {
        const id = row[key] as string | number;
        if (id !== undefined) {
          this.selectedIds.add(id);
          this.selectedDataMap.set(id, row);
        }
      }
    }
    this.syncRowSelectionToTabulator();
    this.updateSelectionUI();
  }

  private syncRowSelectionToTabulator(): void {
    const t = this.tabulator;
    if (!t?.getRows) return;
    const key = this.options.saveRowBy ?? "id";
    for (const row of t.getRows()) {
      const data = row.getData?.();
      const id = (data?.[key] ?? row.getIndex?.()) as string | number;
      if (this.selectedIds.has(id)) {
        if (!row.isSelected()) row.select();
      } else if (row.isSelected()) {
        row.deselect();
      }
    }
    this.updateSelectionUI();
  }

  private restoreSessionRowSelection(): void {
    const details = this.sessionStore?.getSessionPagerDetails();
    const rowId = details?.row;
    if (rowId === null || rowId === undefined) return;
    const t = this.tabulator;
    if (!t?.getRows) return;
    const key = this.options.saveRowBy ?? "id";
    const match = t.getRows().find((r) => String(r.getData?.()?.[key] ?? r.getIndex?.()) === String(rowId));
    if (!match) return;
    const el = match.getElement?.();
    if (el) {
      el.classList.add("tm-restored-row");
    }
    if (this.options.enableSelection && !match.isSelected()) {
      match.select();
    }
  }

  private updateSelectionUI(): void {
    const count = this.selectedIds.size;
    if (count > 0) {
      this.selectionBannerEl.innerHTML = "";
      this.selectionBannerEl.style.display = "inline-flex";
      this.selectionBannerEl.style.alignItems = "center";
      this.selectionBannerEl.style.gap = "0.35rem";

      const badge = document.createElement("span");
      badge.className = "tm-badge select-stats";
      badge.textContent = `${count} ردیف انتخاب شده`;

      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "tm-btn tm-unselect-all-btn";
      clearBtn.textContent = "لغو انتخاب";
      clearBtn.addEventListener("click", () => this.unselectAll());

      this.selectionBannerEl.append(badge, clearBtn);
    } else {
      this.selectionBannerEl.style.display = "none";
      this.selectionBannerEl.innerHTML = "";
    }

    if (this.collapseSelectAllCheckbox) {
      const scopeIds =
        this.options.selectAllScope === "allIds"
          ? this.allIds
          : this.currentRows.map((r) => r[this.options.saveRowBy ?? "id"] as string | number);
      const selectedInScope = scopeIds.filter((id) => this.selectedIds.has(id)).length;
      this.collapseSelectAllCheckbox.checked = scopeIds.length > 0 && selectedInScope === scopeIds.length;
      this.collapseSelectAllCheckbox.indeterminate =
        selectedInScope > 0 && selectedInScope < scopeIds.length;
    }

    this.options.onSelectionChange?.(this.getSelectedItems(), this.getSelectedData());
  }

  private openCardEditorModal(
    row: TabulatorRowLike,
    field: string,
    title: string,
    currentVal: string
  ): void {
    const modal = createModalShell({
      title: `ویرایش ${title}`,
      rtl: Boolean(this.options.rtl),
      onClose: () => {
        this.openModal = null;
      },
    });
    this.openModal = modal;

    const textarea = document.createElement("textarea");
    textarea.className = "tm-input field-editor";
    textarea.rows = 4;
    textarea.value = currentVal;
    modal.bodyEl.appendChild(textarea);

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "tm-btn tm-btn-primary confirm-btn";
    saveBtn.textContent = "ذخیره";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "tm-btn";
    cancelBtn.textContent = "انصراف";

    cancelBtn.addEventListener("click", () => modal.close());
    saveBtn.addEventListener("click", () => {
      const cell = row.getCell?.(field);
      cell?.setValue(textarea.value);
      modal.close();
    });

    modal.footerEl.append(cancelBtn, saveBtn);
  }

  private async handleOperationAction(action: {
    kind: string;
    item?: OperationItem;
    row: TableRow;
    rowId: string | number;
    event: Event;
    element: HTMLElement;
  }): Promise<void> {
    this.closeAllDropdowns();
    const item = action.item;
    if (!item) return;

    if (action.kind === "delete") {
      const confirmed = await this.askConfirmation(
        item.confirmation_message ?? "آیا از حذف این رکورد اطمینان دارید؟",
        typeof item.title === "string" ? item.title : "حذف"
      );
      if (!confirmed) return;

      try {
        if (this.options.onDelete) {
          await this.options.onDelete({ row: action.row, rowId: action.rowId });
        } else if (item.route) {
          const url = item.route.replace("{id}", encodeURIComponent(String(action.rowId)));
          const resp = await fetch(url, { method: "DELETE", headers: { Accept: "application/json" } });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        } else {
          const key = this.options.saveRowBy ?? "id";
          this.localDataset = this.localDataset.filter((r) => String(r[key]) !== String(action.rowId));
        }
        this.selectedIds.delete(action.rowId);
        this.selectedDataMap.delete(action.rowId);
        await this.refresh();
        this.notify("success", "رکورد با موفقیت حذف شد.");
      } catch (err) {
        this.notify("error", err instanceof Error ? err.message : "خطا در حذف رکورد.");
      }
      return;
    }

    if (action.kind === "toggleStatus" || action.kind === "toggleStatusElse") {
      const col = String(item.item ?? "status");
      const previousValue = action.row[col];
      const nextValue =
        action.kind === "toggleStatus"
          ? String(previousValue) === String(item.values?.[0])
            ? item.values?.[1]
            : item.values?.[0]
          : String(previousValue) === String(item.value)
            ? item.value_back
            : item.value;

      if (item.confirmation) {
        const label = Array.isArray(item.title) ? item.title[0] : item.title ?? "تغییر وضعیت";
        const ok = await this.askConfirmation(`آیا از ${label} اطمینان دارید؟`, label);
        if (!ok) return;
      }

      try {
        if (this.options.onToggle) {
          const updated = await this.options.onToggle({
            row: action.row,
            rowId: action.rowId,
            column: col,
            nextValue,
            previousValue,
            item,
          });
          if (updated && typeof updated === "object") {
            this.updateLocalRowById(action.rowId, updated);
          } else {
            this.updateLocalRowById(action.rowId, { [col]: nextValue });
          }
        } else {
          this.updateLocalRowById(action.rowId, { [col]: nextValue });
        }
        await this.refresh();
        this.notify("success", "وضعیت با موفقیت بروزرسانی شد.");
      } catch (err) {
        this.notify("error", err instanceof Error ? err.message : "خطا در تغییر وضعیت.");
      }
      return;
    }

    if (action.kind === "confirmation_call_route" || action.kind === "confirmation_call_form") {
      const route = (item.route ?? "").replace("{id}", encodeURIComponent(String(action.rowId)));
      if (action.kind === "confirmation_call_form" && item.form_params) {
        const formData = await this.askFormConfirmation(
          String(item.title ?? "تایید فرم"),
          item.form_params
        );
        if (!formData) return;
        try {
          await this.options.onAction?.({ row: action.row, rowId: action.rowId, route, item, formData });
          await this.refresh();
          this.notify("success", "عملیات با موفقیت انجام شد.");
        } catch (err) {
          this.notify("error", err instanceof Error ? err.message : "خطا در اجرای عملیات.");
        }
        return;
      }

      const ok = await this.askConfirmation(
        item.confirmation_message ?? `آیا از ${String(item.title ?? "این عملیات")} اطمینان دارید؟`,
        String(item.title ?? "تایید")
      );
      if (!ok) return;
      try {
        await this.options.onAction?.({ row: action.row, rowId: action.rowId, route, item });
        await this.refresh();
        this.notify("success", "عملیات با موفقیت انجام شد.");
      } catch (err) {
        this.notify("error", err instanceof Error ? err.message : "خطا در اجرای عملیات.");
      }
      return;
    }

    if (action.kind === "show_custom_popup") {
      await this.openCustomPopupModal(action.row, action.rowId, item);
      return;
    }

    if (action.kind === "recursiveInlineTable") {
      await this.openRecursiveChildTable(action.row, action.rowId, item);
      return;
    }

    if (action.kind === "toggle_modal" && item.id) {
      const targetModal = document.getElementById(item.id);
      if (targetModal) {
        targetModal.dataset.rowId = String(action.rowId);
        targetModal.dispatchEvent(new CustomEvent("tm:open-modal", { detail: { row: action.row, rowId: action.rowId } }));
      }
      await this.options.onAction?.({
        row: action.row,
        rowId: action.rowId,
        route: item.route ?? "",
        item,
      });
    }
  }

  private askConfirmation(message: string, confirmLabel: string): Promise<boolean> {
    return new Promise((resolve) => {
      let settled = false;
      const modal = createModalShell({
        title: confirmLabel,
        rtl: Boolean(this.options.rtl),
        onClose: () => {
          this.openModal = null;
          if (!settled) {
            settled = true;
            resolve(false);
          }
        },
      });
      this.openModal = modal;

      const p = document.createElement("p");
      p.textContent = message;
      modal.bodyEl.appendChild(p);

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "tm-btn tm-confirm-cancel";
      cancelBtn.textContent = "انصراف";

      const confirmBtn = document.createElement("button");
      confirmBtn.type = "button";
      confirmBtn.className = "tm-btn tm-btn-danger tbl-mgr-confirm-btn";
      confirmBtn.textContent = confirmLabel;

      cancelBtn.addEventListener("click", () => {
        if (!settled) {
          settled = true;
          modal.close();
          resolve(false);
        }
      });

      confirmBtn.addEventListener("click", () => {
        if (!settled) {
          settled = true;
          modal.close();
          resolve(true);
        }
      });

      modal.footerEl.append(cancelBtn, confirmBtn);
    });
  }

  private askFormConfirmation(
    title: string,
    formParams: NonNullable<OperationItem["form_params"]>
  ): Promise<Record<string, unknown> | null> {
    return new Promise((resolve) => {
      let settled = false;
      const modal = createModalShell({
        title,
        rtl: Boolean(this.options.rtl),
        onClose: () => {
          this.openModal = null;
          if (!settled) {
            settled = true;
            resolve(null);
          }
        },
      });
      this.openModal = modal;

      const inputs = new Map<string, HTMLInputElement | HTMLSelectElement>();
      for (const [key, cfg] of Object.entries(formParams)) {
        const wrap = document.createElement("div");
        wrap.className = "tm-filter-field-row";
        const lbl = document.createElement("label");
        lbl.textContent = cfg.label ?? key;
        const inp = document.createElement("input");
        inp.type = "text";
        inp.className = "tm-input";
        inp.name = key;
        wrap.append(lbl, inp);
        modal.bodyEl.appendChild(wrap);
        inputs.set(key, inp);
      }

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "tm-btn";
      cancelBtn.textContent = "انصراف";
      const submitBtn = document.createElement("button");
      submitBtn.type = "button";
      submitBtn.className = "tm-btn tm-btn-primary tbl-mgr-confirm-btn";
      submitBtn.textContent = "ارسال";

      cancelBtn.addEventListener("click", () => {
        if (!settled) {
          settled = true;
          modal.close();
          resolve(null);
        }
      });
      submitBtn.addEventListener("click", () => {
        if (!settled) {
          settled = true;
          const result: Record<string, unknown> = {};
          for (const [k, el] of inputs) result[k] = el.value;
          modal.close();
          resolve(result);
        }
      });
      modal.footerEl.append(cancelBtn, submitBtn);
    });
  }

  private async openCustomPopupModal(
    row: TableRow,
    rowId: string | number,
    item: OperationItem
  ): Promise<void> {
    const modal = createModalShell({
      title: String(item.message_title ?? item.title ?? "جزئیات"),
      rtl: Boolean(this.options.rtl),
      onClose: () => {
        this.openModal = null;
      },
    });
    this.openModal = modal;

    if (item.attribute === "select" && item.options) {
      const select = document.createElement("select");
      select.className = "tm-select";
      for (const pair of item.options.split(",")) {
        const [val, label] = pair.split("/");
        if (val !== undefined) {
          const opt = document.createElement("option");
          opt.value = val.trim();
          opt.textContent = (label ?? val).trim();
          select.appendChild(opt);
        }
      }
      modal.bodyEl.appendChild(select);

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "tm-btn";
      cancelBtn.textContent = "بستن";
      cancelBtn.addEventListener("click", () => modal.close());

      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "tm-btn tm-btn-primary";
      saveBtn.textContent = "ذخیره";
      saveBtn.addEventListener("click", async () => {
        try {
          await this.options.onAction?.({
            row,
            rowId,
            route: (item.route ?? "").replace("{id}", encodeURIComponent(String(rowId))),
            item,
            formData: { value: select.value },
          });
          modal.close();
          await this.refresh();
          this.notify("success", "مقدار جدید ذخیره شد.");
        } catch (err) {
          this.notify("error", err instanceof Error ? err.message : "خطا در ذخیره.");
        }
      });
      modal.footerEl.append(cancelBtn, saveBtn);
      return;
    }

    if (this.options.onCustomPopup) {
      await this.options.onCustomPopup({
        row,
        rowId,
        item,
        modalBody: modal.bodyEl,
        close: () => modal.close(),
      });
    } else {
      const pre = document.createElement("pre");
      pre.style.margin = "0";
      pre.style.fontSize = "0.75rem";
      pre.style.overflowX = "auto";
      pre.textContent = JSON.stringify(row, null, 2);
      modal.bodyEl.appendChild(pre);
    }

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "tm-btn";
    closeBtn.textContent = "بستن";
    closeBtn.addEventListener("click", () => modal.close());
    modal.footerEl.appendChild(closeBtn);
  }

  private async openRecursiveChildTable(
    parentRow: TableRow,
    parentId: string | number,
    item: OperationItem
  ): Promise<void> {
    this.destroyChildTable();
    const route = (item.route ?? "").replace("{id}", encodeURIComponent(String(parentId)));
    const title = String(item.title ?? `جزئیات #${parentId}`);

    this.childModal = createModalShell({
      title,
      size: "xl",
      rtl: Boolean(this.options.rtl),
      onClose: () => {
        this.destroyChildTable();
      },
    });

    const childMount = document.createElement("div");
    childMount.className = "tbl-mgr-recursive-inline-table";
    this.childModal.bodyEl.appendChild(childMount);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "tm-btn";
    closeBtn.textContent = "بستن";
    closeBtn.addEventListener("click", () => this.childModal?.close());
    this.childModal.footerEl.appendChild(closeBtn);

    const overrides = this.options.onRecursiveTable
      ? await this.options.onRecursiveTable({ parentRow, parentId, route, title })
      : {};

    this.childManager = new TabulatorManagerController({
      Tabulator: this.TabulatorCtor,
      rtl: this.options.rtl,
      showToolbar: false,
      persistSession: false,
      syncUrl: false,
      tableId: `${this.tableId}_child_${String(parentId)}`,
      ajaxUrl: overrides.ajaxUrl ?? (overrides.data || overrides.fetcher ? undefined : route),
      ...overrides,
      element: childMount,
    });
  }

  private destroyChildTable(): void {
    const child = this.childManager;
    this.childManager = null;
    child?.destroy();
    const modal = this.childModal;
    this.childModal = null;
    modal?.close();
  }

  openFilterModal(): void {
    const filterableCols = this.columns.filter(
      (c) => !c.tmHelperId && c.formatter !== "operations" && c.formatter !== "rowSelection" && c.headerFilter !== false
    );
    const modal = createModalShell({
      title: "فیلتر پیشرفته",
      rtl: Boolean(this.options.rtl),
      onClose: () => {
        this.openModal = null;
      },
    });
    this.openModal = modal;

    const pickerRow = document.createElement("div");
    pickerRow.style.display = "flex";
    pickerRow.style.gap = "0.5rem";

    const fieldSelect = document.createElement("select");
    fieldSelect.className = "tm-select";
    fieldSelect.name = "tabulatorSearchBySelect";
    const defOpt = document.createElement("option");
    defOpt.value = "";
    defOpt.textContent = "انتخاب ستون...";
    fieldSelect.appendChild(defOpt);
    for (const c of filterableCols) {
      const opt = document.createElement("option");
      opt.value = c.field;
      opt.textContent = c.title;
      fieldSelect.appendChild(opt);
    }

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "tm-btn tm-btn-primary add-filter-field";
    addBtn.textContent = "+ افزودن";
    pickerRow.append(fieldSelect, addBtn);

    const fieldsContainer = document.createElement("div");
    fieldsContainer.className = "header-filter-container";
    fieldsContainer.style.display = "flex";
    fieldsContainer.style.flexDirection = "column";
    fieldsContainer.style.gap = "0.5rem";

    modal.bodyEl.append(pickerRow, fieldsContainer);

    const modalHandles = new Map<string, HeaderFilterWidgetHandle>();

    const addFieldRow = (col: TableColumn) => {
      if (modalHandles.has(col.field)) return;
      const row = document.createElement("div");
      row.className = "tm-filter-field-row filter-field-container";
      row.dataset.field = col.field;

      const hdr = document.createElement("div");
      hdr.className = "tm-filter-field-row-header";
      const lbl = document.createElement("strong");
      lbl.textContent = col.title;
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "tm-btn tm-btn-danger remove-filter-field";
      removeBtn.textContent = "×";
      removeBtn.addEventListener("click", () => {
        modalHandles.get(col.field)?.destroy();
        modalHandles.delete(col.field);
        row.remove();
      });
      hdr.append(lbl, removeBtn);

      const widgetHost = document.createElement("div");
      const handle = mountHeaderFilterWidget({
        column: col,
        hostEl: widgetHost,
        initialFilters: this.state.filters,
        response: this.currentResponse as Partial<TableResponse>,
        rtl: Boolean(this.options.rtl),
        onCommit: () => {},
        onValidationError: (msg) => this.notify("error", msg),
      });
      modalHandles.set(col.field, handle);

      row.append(hdr, widgetHost);
      fieldsContainer.appendChild(row);
    };

    // Pre-populate currently active filters
    for (const f of this.state.filters) {
      const col = filterableCols.find((c) => c.field === f.field);
      if (col) addFieldRow(col);
    }

    addBtn.addEventListener("click", () => {
      const col = filterableCols.find((c) => c.field === fieldSelect.value);
      if (!col) {
        this.notify("error", "لطفا یک ستون انتخاب کنید.");
        return;
      }
      addFieldRow(col);
      fieldSelect.value = "";
    });

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "tm-btn tm-btn-danger clear-filters-btn";
    clearBtn.textContent = "پاک کردن همه";
    clearBtn.addEventListener("click", () => {
      for (const h of modalHandles.values()) h.destroy();
      modalHandles.clear();
      modal.close();
      void this.clearAllFilters();
    });

    const applyBtn = document.createElement("button");
    applyBtn.type = "button";
    applyBtn.className = "tm-btn tm-btn-primary search-btn";
    applyBtn.textContent = "اعمال فیلتر";
    applyBtn.addEventListener("click", () => {
      const { filters, errors } = collectHeaderFilterState(modalHandles);
      if (errors.length > 0) {
        this.notify("error", errors[0]);
        return;
      }
      for (const h of modalHandles.values()) h.destroy();
      modalHandles.clear();
      modal.close();
      void this.setState({ filters, page: 1 }).then(() => {
        applyStateToHeaderWidgets(this.headerWidgets, this.state);
      });
    });

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "tm-btn";
    cancelBtn.textContent = "انصراف";
    cancelBtn.addEventListener("click", () => {
      for (const h of modalHandles.values()) h.destroy();
      modalHandles.clear();
      modal.close();
    });

    modal.footerEl.append(cancelBtn, clearBtn, applyBtn);
  }

  private notify(type: "success" | "error" | "info" | "warning", message: string): void {
    this.options.onNotify?.({ type, message });
  }

  getState(): TableState {
    return {
      page: this.state.page,
      size: this.state.size,
      sort: [...this.state.sort],
      filters: [...this.state.filters],
    };
  }

  async setState(
    partial: Partial<TableState>,
    opts: { fetch?: boolean; historyMode?: HistoryMode } = {}
  ): Promise<void> {
    this.state = {
      page: Math.max(1, partial.page ?? this.state.page),
      size: Math.min(this.options.maxPageSize ?? 100, Math.max(1, partial.size ?? this.state.size)),
      sort: partial.sort ? [...partial.sort] : [...this.state.sort],
      filters: partial.filters ? [...partial.filters] : [...this.state.filters],
    };
    applyStateToHeaderWidgets(this.headerWidgets, this.state);
    this.syncTabulatorSortHeaders();
    if (opts.fetch !== false) {
      await this.loadCurrentState({
        writeUrl: true,
        historyMode: opts.historyMode,
      });
    } else {
      if (this.urlAdapter) {
        this.urlAdapter.update(this.state, opts.historyMode ?? this.options.historyMode ?? "replace");
      }
      this.renderBadges();
    }
  }

  async refresh(): Promise<void> {
    await this.loadCurrentState({ writeUrl: false });
  }

  async reset(): Promise<void> {
    this.selectedIds.clear();
    this.selectedDataMap.clear();
    this.sessionStore?.removeSessionPagerDetails();
    await this.setState({
      page: 1,
      size: this.options.defaultPageSize ?? 20,
      sort: [],
      filters: [],
    });
    this.updateSelectionUI();
  }

  async retry(): Promise<void> {
    await this.loadCurrentState({ writeUrl: false, isRetry: true });
  }

  setViewMode(mode: "table" | "collapse"): void {
    this.manualViewLocked = true;
    this.applyViewMode(mode);
  }

  getViewMode(): "table" | "collapse" {
    return this.viewMode;
  }

  setColumnVisibility(field: string, visible: boolean): void {
    this.columns = this.columns.map((c) => (c.field === field ? { ...c, visible } : c));
    const col = this.tabulator?.getColumn?.(field);
    if (col) {
      if (visible) col.show?.();
      else col.hide?.();
    }
  }

  async clearAllFilters(): Promise<void> {
    await this.setState({ filters: [], page: 1 });
    applyStateToHeaderWidgets(this.headerWidgets, this.state);
  }

  getSelectedItems(): Array<string | number> {
    return Array.from(this.selectedIds);
  }

  getSelectedData(): TRow[] {
    return Array.from(this.selectedDataMap.values());
  }

  unselectAll(): void {
    this.selectedIds.clear();
    this.selectedDataMap.clear();
    this.tabulator?.deselectRow?.();
    this.updateSelectionUI();
  }

  getData(): TRow[] {
    return [...this.currentRows];
  }

  getMeta(): PaginationMeta {
    return { ...this.currentMeta };
  }

  private destroyTabulatorInstance(): void {
    this.tableBuiltReady = false;
    this.pendingTabulatorData = null;
    for (const handle of this.headerWidgets.values()) {
      handle.destroy();
    }
    this.headerWidgets.clear();
    this.headerSlotEls.clear();
    if (this.tabulator) {
      try {
        this.tabulator.destroy();
      } catch {
        // Ignore teardown errors on already-detached elements
      }
      this.tabulator = null;
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.abortController?.abort();
    if (this.resizeTimer) clearTimeout(this.resizeTimer);
    if (typeof window !== "undefined") {
      window.removeEventListener("resize", this.onResizeBound);
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("click", this.onDocClickBound);
    }
    this.unsubscribeUrl?.();
    this.urlAdapter?.destroy();
    this.destroyChildTable();
    this.openModal?.close();
    this.destroyTabulatorInstance();
    formatterContextByElement.delete(this.wrapperEl);
    formatterContextByElement.delete(this.tableMountEl);
    this.hostElement.innerHTML = "";
  }
}

export function createTableManager<TRow extends TableRow = TableRow>(
  options: TableManagerOptions<TRow>
): TableManagerInstance<TRow> {
  return new TabulatorManagerController<TRow>(options);
}

export { normalizeDigits, resolveColumnChoices };
