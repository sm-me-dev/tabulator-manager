export type SortDirection = "asc" | "desc";

export type FilterOperator =
  | "="
  | "!="
  | ">"
  | ">="
  | "<"
  | "<="
  | "contains"
  | "starts_with"
  | "ends_with"
  | "in"
  | "not_in"
  | "between"
  | "date_range"
  | "jalali_date_range"
  | "is_null"
  | "is_not_null";

export interface SortRule {
  field: string;
  dir: SortDirection;
}

export interface FilterRule {
  field: string;
  operator: FilterOperator;
  value: string;
}

export interface TableState {
  page: number;
  size: number;
  sort: SortRule[];
  filters: FilterRule[];
}

export const DEFAULT_TABLE_STATE: TableState = {
  page: 1,
  size: 20,
  sort: [],
  filters: [],
};

export type FilterWidgetType =
  | "text"
  | "select"
  | "select2"
  | "range_number"
  | "range_date"
  | "range_price"
  | "filter_button";

export interface FilterChoice {
  id: string | number | boolean;
  text: string;
  title?: string;
  className?: string;
  selected?: boolean;
}

export interface ConditionalRule {
  conditional_column?: string[];
  conditional_value?: Array<string | number | boolean>;
  conditional_type?: "equal" | "not_equal";
}

export interface OperationItem {
  type:
    | "button"
    | "toggleStatus"
    | "toggleStatusElse"
    | "delete"
    | "recursiveInlineTable"
    | "copy_to_clipboard_link"
    | "confirmation_call_route"
    | "toggle_modal"
    | "confirmation_call_form"
    | "show_custom_popup";
  title?: string | [string, string];
  class?: string | [string, string];
  route?: string;
  route_param?: string;
  route_combintion_param?: [string, string];
  item?: string;
  values?: [unknown, unknown];
  value?: unknown;
  value_back?: unknown;
  confirmation?: boolean;
  confirmation_message?: string;
  column?: string;
  id?: string;
  attribute?: "select" | "table" | string;
  options?: string;
  message_title?: string;
  form_params?: Record<string, { type: string; source?: string; join?: string; multiple?: string; label?: string }>;
  conditional_column?: string[];
  conditional_value?: Array<string | number | boolean>;
  conditional_type?: "equal" | "not_equal";
  multiple_conditional_type?: ConditionalRule[];
}

export interface TableColumn extends Record<string, unknown> {
  field: string;
  title: string;
  type?: FilterWidgetType;
  filterOperator?: FilterOperator;
  headerSort?: boolean;
  headerFilter?: boolean | ((...args: unknown[]) => unknown);
  visible?: boolean;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  resizable?: boolean;
  responsive?: number;
  formatter?: string | ((cell: TabulatorCellLike, params?: Record<string, unknown>) => unknown);
  formatterParams?: Record<string, unknown>;
  editor?: string | boolean;
  editorParams?: Record<string, unknown>;
  choices?: FilterChoice[];
  tmHelperId?: boolean;
  extra_feature?: Record<string, unknown>;
}

export interface TableRow extends Record<string, unknown> {}

export interface PaginationMeta {
  current_page: number;
  per_page: number;
  total: number;
  last_page: number;
  from?: number;
  to?: number;
}

export interface TableResponse<TRow extends TableRow = TableRow> {
  data: TRow[];
  meta: PaginationMeta;
  columns?: TableColumn[];
  choices?: Record<string, FilterChoice[]>;
  allIds?: Array<string | number>;
  [key: string]: unknown;
}

export interface TabulatorCellLike {
  getValue(): unknown;
  setValue(value: unknown, mutate?: boolean): void;
  getData(): TableRow;
  getElement(): HTMLElement;
  getColumn(): TabulatorColumnLike;
  getRow(): TabulatorRowLike;
  getTable?(): TabulatorLike;
}

export interface TabulatorRowLike {
  getData(): TableRow;
  getIndex(): string | number;
  getElement(): HTMLElement;
  getCell(field: string): TabulatorCellLike | undefined;
  isSelected(): boolean;
  select(): void;
  deselect(): void;
  update?(data: Partial<TableRow>): Promise<void> | void;
  delete?(): Promise<void> | void;
}

export interface TabulatorColumnLike {
  getField(): string;
  getDefinition(): Record<string, unknown>;
  getElement?(): HTMLElement;
  setWidth?(width: number): void;
  hide?(): void;
  show?(): void;
}

export interface TabulatorLike {
  element?: HTMLElement;
  destroy(): void;
  setData?(data?: unknown): Promise<void> | void;
  getData?(): TableRow[];
  getRows?(): TabulatorRowLike[];
  getRow?(index: string | number): TabulatorRowLike | undefined;
  getColumns?(): TabulatorColumnLike[];
  getColumn?(field: string): TabulatorColumnLike | undefined;
  getSelectedRows?(): TabulatorRowLike[];
  getSelectedData?(): TableRow[];
  selectRow?(rows?: unknown): void;
  deselectRow?(rows?: unknown): void;
  on?(event: string, callback: (...args: unknown[]) => void): void;
  off?(event: string, callback?: (...args: unknown[]) => void): void;
  redraw?(force?: boolean): void;
  setSort?(sorters: Array<{ column: string; dir: SortDirection }>): void;
  clearSort?(): void;
}

/**
 * Tabulator constructor. Accepts a CSS selector string or an HTMLElement,
 * matching Tabulator's native behaviour so selector strings do not throw.
 */
export type TabulatorConstructor = new (
  element: string | HTMLElement,
  options: Record<string, unknown>
) => TabulatorLike;

export interface MountOptions {
  element: string | HTMLElement;
  Tabulator: TabulatorConstructor;
  columns?: TableColumn[];
  data?: TableRow[];
  options?: Record<string, unknown>;
}

export type PaginationDataMode = "local" | "remote" | "server-hydrated";
export type ViewMode = "auto" | "table" | "collapse";
export type SelectAllScope = "page" | "allIds";
export type HistoryMode = "push" | "replace";

export interface TableErrorInfo {
  status: number;
  category:
    | "validation"
    | "authentication"
    | "csrf"
    | "throttled"
    | "timeout"
    | "aborted"
    | "malformed_response"
    | "transport"
    | "server"
    | "http_error"
    | "unknown";
  message: string;
  retryable: boolean;
  details?: unknown;
}

export interface NotificationPayload {
  type: "success" | "error" | "info" | "warning";
  message: string;
}

export interface CellEditContext {
  row: TableRow;
  rowId: string | number;
  field: string;
  oldValue: unknown;
  newValue: unknown;
  column: TableColumn;
}

export interface ToggleActionContext {
  row: TableRow;
  rowId: string | number;
  column: string;
  nextValue: unknown;
  previousValue: unknown;
  item: OperationItem;
}

export interface RouteActionContext {
  row: TableRow;
  rowId: string | number;
  route: string;
  item: OperationItem;
  formData?: Record<string, unknown>;
}

export interface CustomPopupContext {
  row: TableRow;
  rowId: string | number;
  item: OperationItem;
  modalBody: HTMLElement;
  close: () => void;
}

export interface RecursiveTableContext {
  parentRow: TableRow;
  parentId: string | number;
  route: string;
  title: string;
}

export type FormatterHook = (
  cell: TabulatorCellLike,
  formatterParams: Record<string, unknown>,
  context: FormatterRuntimeContext
) => unknown;

export interface FormatterRuntimeContext {
  baseUrl: string;
  currentPage: number;
  pageSize: number;
  currentResponse: Record<string, unknown>;
  hooks?: Record<string, FormatterHook>;
  onAction?: (action: {
    kind: string;
    item?: OperationItem;
    row: TableRow;
    rowId: string | number;
    event: Event;
    element: HTMLElement;
  }) => void;
  onCopy?: (text: string) => void;
}

export type TableFetcher = (
  state: TableState,
  context: {
    tableId: string;
    url: string;
    signal: AbortSignal;
    isRetry: boolean;
  }
) => Promise<TableResponse>;

export interface TableManagerOptions<TRow extends TableRow = TableRow> {
  element: string | HTMLElement;
  Tabulator?: TabulatorConstructor;
  tableId?: string;
  columns?: TableColumn[];
  data?: TRow[];
  initialResponse?: TableResponse<TRow>;
  ajaxUrl?: string;
  baseUrl?: string;
  paginationDataMode?: PaginationDataMode;
  pageSizeOptions?: number[];
  defaultPageSize?: number;
  maxPageSize?: number;
  syncUrl?: boolean;
  historyMode?: HistoryMode;
  persistSession?: boolean;
  saveRowBy?: string;
  selectAllScope?: SelectAllScope;
  enableSelection?: boolean;
  viewMode?: ViewMode;
  disableResponsiveMode?: boolean;
  rtl?: boolean;
  locale?: "en" | "fa";
  showToolbar?: boolean;
  showBadges?: boolean;
  showPagination?: boolean;
  emptyMessage?: string;
  tabulatorOptions?: Record<string, unknown>;
  fetcher?: TableFetcher;
  onCellEdit?: (context: CellEditContext) => Promise<Partial<TableRow> | void> | Partial<TableRow> | void;
  onToggle?: (context: ToggleActionContext) => Promise<Partial<TableRow> | void> | Partial<TableRow> | void;
  onDelete?: (context: { row: TableRow; rowId: string | number }) => Promise<void> | void;
  onAction?: (context: RouteActionContext) => Promise<void> | void;
  onCustomPopup?: (context: CustomPopupContext) => void | Promise<void>;
  onRecursiveTable?: (
    context: RecursiveTableContext
  ) => Partial<TableManagerOptions> | Promise<Partial<TableManagerOptions>>;
  onNotify?: (payload: NotificationPayload) => void;
  onError?: (error: TableErrorInfo) => void;
  onDiagnostic?: (event: { type: string; detail: unknown }) => void;
  onStateChange?: (state: TableState) => void;
  onSelectionChange?: (selectedIds: Array<string | number>, selectedRows: TRow[]) => void;
  onDataLoaded?: (response: TableResponse<TRow>) => void;
  formatterHooks?: Record<string, FormatterHook>;
}

export interface TableManagerInstance<TRow extends TableRow = TableRow> {
  readonly tableId: string;
  readonly tabulator: TabulatorLike | null;
  getState(): TableState;
  setState(partial: Partial<TableState>, options?: { fetch?: boolean; historyMode?: HistoryMode }): Promise<void>;
  refresh(): Promise<void>;
  reset(): Promise<void>;
  retry(): Promise<void>;
  setViewMode(mode: "table" | "collapse"): void;
  getViewMode(): "table" | "collapse";
  setColumnVisibility(field: string, visible: boolean): void;
  openFilterModal(): void;
  clearAllFilters(): Promise<void>;
  getSelectedItems(): Array<string | number>;
  getSelectedData(): TRow[];
  unselectAll(): void;
  getData(): TRow[];
  getMeta(): PaginationMeta;
  destroy(): void;
}
