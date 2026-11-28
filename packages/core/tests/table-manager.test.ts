import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  createTableManager,
  readTableState,
  resolveInitialTableState,
  writeTableState,
  DEFAULT_TABLE_STATE,
  type TableColumn,
  type TableRow,
  type TabulatorConstructor,
} from "../src/index.js";

class RichMockTabulator {
  static instances: RichMockTabulator[] = [];
  events = new Map<string, Array<(...args: unknown[]) => void>>();
  rows: Array<{
    data: TableRow;
    selected: boolean;
    el: HTMLElement;
  }> = [];
  destroyed = false;
  sorters: Array<{ column: string; dir: "asc" | "desc" }> = [];
  columns: Array<Record<string, unknown>> = [];

  constructor(public element: HTMLElement, public options: Record<string, unknown>) {
    RichMockTabulator.instances.push(this);
    this.columns = (options.columns as Array<Record<string, unknown>>) ?? [];
    this.setDataSync((options.data as TableRow[]) ?? []);
    // Simulate header filters rendering into DOM
    const hfWrap = document.createElement("div");
    hfWrap.className = "tabulator-header";
    for (const col of this.columns) {
      if (typeof col.headerFilter === "function") {
        const slot = (col.headerFilter as () => HTMLElement)();
        hfWrap.appendChild(slot);
      }
    }
    this.element.appendChild(hfWrap);
    queueMicrotask(() => {
      if (!this.destroyed) {
        this.emit("tableBuilt");
      }
    });
  }

  private setDataSync(data: TableRow[]) {
    this.rows = data.map((d) => ({
      data: { ...d },
      selected: false,
      el: document.createElement("div"),
    }));
  }

  on(ev: string, cb: (...args: unknown[]) => void) {
    const arr = this.events.get(ev) ?? [];
    arr.push(cb);
    this.events.set(ev, arr);
  }

  emit(ev: string, ...args: unknown[]) {
    for (const cb of this.events.get(ev) ?? []) {
      cb(...args);
    }
  }

  setData(newData: TableRow[]) {
    this.setDataSync(newData);
  }

  getData() {
    return this.rows.map((r) => r.data);
  }

  getRows() {
    return this.rows.map((r) => ({
      getData: () => r.data,
      getIndex: () => r.data.id as string | number,
      getElement: () => r.el,
      getCell: (field: string) => ({
        getValue: () => r.data[field],
        setValue: (val: unknown) => {
          const oldVal = r.data[field];
          r.data[field] = val;
          this.emit("cellEdited", {
            getColumn: () => ({
              getField: () => field,
              getDefinition: () => this.columns.find((c) => c.field === field) ?? { field },
            }),
            getValue: () => val,
            getOldValue: () => oldVal,
            setValue: (rollback: unknown) => {
              r.data[field] = rollback;
            },
            getRow: () => ({
              getData: () => r.data,
              getIndex: () => r.data.id as string | number,
              getElement: () => r.el,
              update: (patch: Record<string, unknown>) => Object.assign(r.data, patch),
            }),
          });
        },
      }),
      isSelected: () => r.selected,
      select: () => {
        if (!r.selected) {
          r.selected = true;
          this.emit("rowSelected", {
            getData: () => r.data,
            getIndex: () => r.data.id,
          });
        }
      },
      deselect: () => {
        if (r.selected) {
          r.selected = false;
          this.emit("rowDeselected", {
            getData: () => r.data,
            getIndex: () => r.data.id,
          });
        }
      },
      update: (patch: Record<string, unknown>) => Object.assign(r.data, patch),
    }));
  }

  getColumns() {
    return this.columns.map((c) => ({
      getField: () => String(c.field ?? ""),
      getDefinition: () => c,
      hide: () => {
        c.visible = false;
      },
      show: () => {
        c.visible = true;
      },
    }));
  }

  getColumn(field: string) {
    const col = this.columns.find((c) => c.field === field);
    if (!col) return undefined;
    return {
      getField: () => field,
      getDefinition: () => col,
      hide: () => {
        col.visible = false;
      },
      show: () => {
        col.visible = true;
      },
    };
  }

  setSort(sorters: Array<{ column: string; dir: "asc" | "desc" }>) {
    this.sorters = sorters;
  }

  clearSort() {
    this.sorters = [];
  }

  deselectRow() {
    this.rows.forEach((r) => {
      r.selected = false;
    });
  }

  destroy() {
    this.destroyed = true;
    this.events.clear();
  }
}

const mockTabulator = RichMockTabulator as unknown as TabulatorConstructor;

const COLUMNS: TableColumn[] = [
  { field: "id", title: "ID", headerSort: true },
  { field: "name", title: "Name", type: "text", headerSort: true, editor: "input" },
  { field: "score", title: "Score", type: "range_number", headerSort: true },
  {
    field: "status",
    title: "Status",
    type: "select",
    choices: [
      { id: "active", text: "Active" },
      { id: "inactive", text: "Inactive" },
    ],
  },
  { field: "jalali_date", title: "Date", type: "range_date" },
];

const ROWS: TableRow[] = [
  { id: 1, name: "Alice", score: 0, status: "active", jalali_date: "1403/01/15" },
  { id: 2, name: "Bob", score: 50, status: "inactive", jalali_date: "1403/03/20" },
  { id: 3, name: "Charlie", score: 90, status: "active", jalali_date: "1403/06/10" },
  { id: 4, name: "Dara", score: 75, status: "active", jalali_date: "1403/12/30" },
];

describe("TabulatorManagerController", () => {
  beforeEach(() => {
    RichMockTabulator.instances = [];
    document.body.innerHTML = "";
    sessionStorage.clear();
    window.history.replaceState({}, "", "http://localhost/");
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("mounts initial server-paginated slice with 0 network requests and no client re-pagination", () => {
    const el = document.createElement("div");
    el.id = "ssr-table";
    document.body.appendChild(el);
    const fetcher = vi.fn();

    const mgr = createTableManager({
      element: "#ssr-table",
      Tabulator: mockTabulator,
      tableId: "ssr_tbl",
      columns: COLUMNS,
      initialResponse: {
        data: ROWS.slice(0, 2),
        meta: { current_page: 1, per_page: 2, total: 10, last_page: 5 },
      },
      paginationDataMode: "server-hydrated",
      fetcher,
    });

    expect(fetcher).not.toHaveBeenCalled();
    expect(mgr.getData()).toHaveLength(2);
    expect(mgr.getMeta().last_page).toBe(5);
    mgr.destroy();
  });

  it("handles local combined filters, zero vs empty, Jalali ranges, badges & page clamping", async () => {
    const el = document.createElement("div");
    document.body.appendChild(el);

    const mgr = createTableManager({
      element: el,
      Tabulator: mockTabulator,
      tableId: "users",
      columns: COLUMNS,
      data: ROWS,
      defaultPageSize: 2,
      enableSelection: true,
    });

    expect(mgr.getData()).toHaveLength(2);

    // Filter score >= 0 and <= 0 (tests zero vs empty!)
    await mgr.setState({
      page: 2,
      filters: [
        { field: "score", operator: ">=", value: "0" },
        { field: "score", operator: "<=", value: "0" },
      ],
    });
    expect(mgr.getData().map((r) => r.id)).toEqual([1]);
    expect(mgr.getState().page).toBe(1);
    expect(el.querySelectorAll(".current-filter-badge")).toHaveLength(1);

    // Dismiss filter badge restores all 4 rows
    (el.querySelector(".current-filter-badge-dismiss") as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 0));
    expect(mgr.getMeta().total).toBe(4);

    // Jalali range with Persian digits (3 matching rows across 2 pages of size 2)
    await mgr.setState({
      filters: [{ field: "jalali_date", operator: "=", value: "۱۴۰۳/۰۳/۰۱ تا ۱۴۰۳/۱۲/۳۰" }],
    });
    expect(mgr.getMeta().total).toBe(3);
    expect(mgr.getData().map((r) => r.id)).toEqual([2, 3]);
    await mgr.setState({ page: 2 });
    expect(mgr.getData().map((r) => r.id)).toEqual([4]);

    // Clear all filters
    await mgr.clearAllFilters();
    expect(mgr.getMeta().total).toBe(4);
    mgr.destroy();
  });

  it("handles operations: toggle with confirm/cancel, delete with confirm/cancel, custom popup, and isolated child table", async () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    writeTableState("sibling", { ...DEFAULT_TABLE_STATE, page: 7 });

    const onToggle = vi.fn(async ({ nextValue }) => ({ status: nextValue }));
    const onDelete = vi.fn(async ({ rowId }) => {
      // simulate delete
      void rowId;
    });
    const onAction = vi.fn(async () => {});
    const onCustomPopup = vi.fn(({ modalBody }) => {
      modalBody.textContent = "Custom detail body";
    });

    const colsWithOps: TableColumn[] = [
      ...COLUMNS,
      {
        field: "ops",
        title: "Ops",
        formatter: "operations",
        formatterParams: {
          items: {
            tog: {
              type: "toggleStatus",
              item: "status",
              values: ["active", "inactive"],
              title: ["Deactivate", "Activate"],
              class: ["warning", "success"],
              confirmation: true,
            },
            del: { type: "delete", title: "Delete Row" },
            pop: { type: "show_custom_popup", attribute: "select", message_title: "Change", options: "a/A,b/B", route: "/x/{id}" },
            det: { type: "show_custom_popup", attribute: "table", message_title: "Details" },
            child: { type: "recursiveInlineTable", title: "Items", route: "/api/items/{id}", class: "info" },
          },
        },
      },
    ];

    const mgr = createTableManager({
      element: el,
      Tabulator: mockTabulator,
      tableId: "orders_ops",
      columns: colsWithOps,
      data: ROWS,
      defaultPageSize: 2,
      enableSelection: true,
      selectAllScope: "allIds",
      onToggle,
      onDelete,
      onAction,
      onCustomPopup,
      onRecursiveTable: () => ({
        columns: [{ field: "id", title: "Item ID" }, { field: "sku", title: "SKU" }],
        data: [{ id: 101, sku: "SKU-1" }],
      }),
    });

    await new Promise((r) => setTimeout(r, 0));
    const ctrl = mgr as unknown as {
      handleOperationAction: (a: unknown) => Promise<void>;
    };

    // 1. Toggle cancel then confirm
    const togPromiseCancel = ctrl.handleOperationAction({
      kind: "toggleStatus",
      item: (colsWithOps[5].formatterParams as { items: Record<string, unknown> }).items.tog,
      row: ROWS[0],
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    (document.querySelector(".tm-confirm-cancel") as HTMLButtonElement).click();
    await togPromiseCancel;
    expect(onToggle).not.toHaveBeenCalled();

    const togPromiseConfirm = ctrl.handleOperationAction({
      kind: "toggleStatus",
      item: (colsWithOps[5].formatterParams as { items: Record<string, unknown> }).items.tog,
      row: ROWS[0],
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    (document.querySelector(".tbl-mgr-confirm-btn") as HTMLButtonElement).click();
    await togPromiseConfirm;
    expect(onToggle).toHaveBeenCalledTimes(1);

    // 2. Delete cancel then confirm
    const delCancel = ctrl.handleOperationAction({
      kind: "delete",
      item: (colsWithOps[5].formatterParams as { items: Record<string, unknown> }).items.del,
      row: ROWS[0],
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    (document.querySelector(".tm-confirm-cancel") as HTMLButtonElement).click();
    await delCancel;
    expect(onDelete).not.toHaveBeenCalled();

    const delConfirm = ctrl.handleOperationAction({
      kind: "delete",
      item: (colsWithOps[5].formatterParams as { items: Record<string, unknown> }).items.del,
      row: ROWS[0],
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    (document.querySelector(".tbl-mgr-confirm-btn") as HTMLButtonElement).click();
    await delConfirm;
    expect(onDelete).toHaveBeenCalledWith({ row: ROWS[0], rowId: 1 });

    // 3. Custom popup (select + custom hook)
    await ctrl.handleOperationAction({
      kind: "show_custom_popup",
      item: (colsWithOps[5].formatterParams as { items: Record<string, unknown> }).items.pop,
      row: ROWS[0],
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    (document.querySelector(".tm-modal-footer .tm-btn-primary") as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 0));
    expect(onAction).toHaveBeenCalled();

    await ctrl.handleOperationAction({
      kind: "show_custom_popup",
      item: (colsWithOps[5].formatterParams as { items: Record<string, unknown> }).items.det,
      row: ROWS[0],
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    expect(onCustomPopup).toHaveBeenCalled();
    (document.querySelector(".tm-modal-close") as HTMLButtonElement).click();

    // 4. Child recursive table open & close without affecting sibling URL state
    await ctrl.handleOperationAction({
      kind: "recursiveInlineTable",
      item: (colsWithOps[5].formatterParams as { items: Record<string, unknown> }).items.child,
      row: ROWS[0],
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    expect(document.querySelector(".tbl-mgr-recursive-inline-table")).not.toBeNull();
    (document.querySelector(".tm-modal-close") as HTMLButtonElement).click();
    expect(readTableState("sibling").page).toBe(7);

    // 5. Column visibility, selection, pagination, reset
    mgr.setColumnVisibility("score", false);
    (el.querySelector(".collapse-select-all") as HTMLInputElement).checked = true;
    (el.querySelector(".collapse-select-all") as HTMLInputElement).dispatchEvent(new Event("change"));
    expect(mgr.getSelectedItems().length).toBeGreaterThan(0);
    mgr.unselectAll();
    expect(mgr.getSelectedItems()).toEqual([]);

    await mgr.reset();
    expect(mgr.getState().page).toBe(1);
    mgr.destroy();
  });

  it("handles stale responses, error classification, and manual retry recovery", async () => {
    const el = document.createElement("div");
    document.body.appendChild(el);

    let callCount = 0;
    const deferreds: Array<(res: unknown) => void> = [];
    const fetcher = vi.fn(
      () =>
        new Promise<{ data: TableRow[]; meta: { current_page: number; per_page: number; total: number; last_page: number } }>(
          (resolve, reject) => {
            callCount++;
            if (callCount === 1) {
              // Slow first response
              deferreds.push(() =>
                resolve({
                  data: [{ id: 99, name: "Stale" }],
                  meta: { current_page: 1, per_page: 10, total: 1, last_page: 1 },
                })
              );
            } else if (callCount === 2) {
              // Fast failing second request (500)
              reject(Object.assign(new Error("Server Boom"), { errInfo: { status: 500, category: "server", message: "خطای سرور", retryable: true } }));
            } else {
              // Third retry succeeds
              resolve({
                data: [{ id: 1, name: "Recovered" }],
                meta: { current_page: 1, per_page: 10, total: 1, last_page: 1 },
              });
            }
          }
        )
    );

    const mgr = createTableManager({
      element: el,
      Tabulator: mockTabulator,
      tableId: "remote_tbl",
      columns: COLUMNS,
      fetcher,
    });

    // Rapid state change triggers call #2 which fails with 500
    await mgr.setState({ page: 2 });
    // Now resolve the stale first response — must NOT overwrite error or rows!
    deferreds[0]?.(undefined);
    await new Promise((r) => setTimeout(r, 0));

    expect(el.querySelector(".tbl-mgr-tbl-error")?.textContent).toContain("خطای سرور");
    expect(mgr.getData()).toEqual([]);

    // Retry clears error and loads Recovered row
    (el.querySelector(".tbl-mgr-error-action") as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 0));
    expect(el.querySelector(".tbl-mgr-tbl-error")?.getAttribute("style")).toContain("none");
    expect(mgr.getData().map((r) => r.name)).toEqual(["Recovered"]);
    mgr.destroy();
  });

  it("enforces URL > Session > Initial precedence and restores clicked row", async () => {
    const store = resolveInitialTableState({
      tableId: "users",
      search: "?tm[users][page]=3",
      sessionState: { page: 2, size: 10 },
      initialState: { page: 1, size: 20 },
    });
    expect(store.page).toBe(3);

    const fromSession = resolveInitialTableState({
      tableId: "users",
      search: "",
      sessionState: { page: 2, size: 15 },
      initialState: { page: 1, size: 20 },
    });
    expect(fromSession.page).toBe(2);
    expect(fromSession.size).toBe(15);

    sessionStorage.setItem("_sess_tbl_pageNumber", "2");
    sessionStorage.setItem("_sess_tbl_clickedRow", "3");
    const el = document.createElement("div");
    document.body.appendChild(el);
    const mgr = createTableManager({
      element: el,
      Tabulator: mockTabulator,
      tableId: "sess_tbl",
      columns: COLUMNS,
      data: ROWS,
      defaultPageSize: 2,
      enableSelection: true,
      persistSession: true,
    });

    await new Promise((r) => setTimeout(r, 10));
    expect(mgr.getState().page).toBe(2);
    expect(mgr.getSelectedItems()).toContain(3);
    mgr.destroy();
  });

  it("supports inline edit rollback, view mode switch, child table isolation & clean destroy", async () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    writeTableState("orders", { ...DEFAULT_TABLE_STATE, page: 4 });

    const onCellEdit = vi.fn().mockRejectedValueOnce(new Error("Invalid name"));
    const mgr = createTableManager({
      element: el,
      Tabulator: mockTabulator,
      tableId: "parent_tbl",
      columns: COLUMNS,
      data: ROWS,
      onCellEdit,
    });

    await new Promise((r) => setTimeout(r, 0));
    const row = RichMockTabulator.instances[0].getRows()[0];
    row.getCell("name")?.setValue("Broken");
    await new Promise((r) => setTimeout(r, 0));
    // Rolled back to Alice
    expect(row.getData().name).toBe("Alice");

    // View mode switch
    mgr.setViewMode("collapse");
    expect(mgr.getViewMode()).toBe("collapse");

    // Open Filter Modal and apply
    mgr.openFilterModal();
    const modal = document.querySelector(".tm-modal-backdrop") as HTMLElement;
    expect(modal).not.toBeNull();
    const fieldSelect = modal.querySelector('select[name="tabulatorSearchBySelect"]') as HTMLSelectElement;
    fieldSelect.value = "name";
    (modal.querySelector(".add-filter-field") as HTMLButtonElement).click();
    const textInp = modal.querySelector(".filter-field-container input") as HTMLInputElement;
    textInp.value = "Bob";
    (modal.querySelector(".search-btn") as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 0));
    expect(mgr.getData().map((r) => r.name)).toEqual(["Bob"]);

    // Sibling URL state completely untouched
    expect(readTableState("orders").page).toBe(4);

    mgr.destroy();
    expect(el.innerHTML).toBe("");
  });

  it("handles remote fetch GET, sort badges, popstate back/forward, pagination controls, dropdowns, resize & PATCH cell edit", async () => {
    const el = document.createElement("div");
    document.body.appendChild(el);

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "PATCH") {
        return new Response(JSON.stringify({ data: { id: 1, name: "Edited" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("page%5D=99") || url.includes("page]=99")) {
        return new Response(
          JSON.stringify({
            data: [{ id: 1, name: "Alice", score: 10 }],
            meta: { current_page: 99, per_page: 2, total: 2, last_page: 1 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          data: [
            { id: 1, name: "Alice", score: 10 },
            { id: 2, name: "Bob", score: 20 },
          ],
          meta: { current_page: 1, per_page: 2, total: 4, last_page: 2 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const mgr = createTableManager({
        element: el,
        Tabulator: mockTabulator,
        tableId: "api_tbl",
        columns: [
          { field: "id", title: "ID", headerSort: true },
          {
            field: "name",
            title: "Name",
            editor: "input",
            editorParams: { update_route: "/api/users/{id}" },
            headerSort: true,
          },
          { field: "score", title: "Score", headerSort: true },
          {
            field: "ops",
            title: "Ops",
            formatter: "operations",
            formatterParams: {
              view: "dropdown",
              items: {
                routeAct: { type: "confirmation_call_route", title: "Approve", route: "/approve/{id}", class: "success" },
                formAct: { type: "confirmation_call_form", title: "Form", route: "/form/{id}", class: "info", form_params: { reason: { type: "text", label: "Reason" } } },
              },
            },
          },
        ],
        ajaxUrl: "/api/users",
        defaultPageSize: 2,
        rtl: true,
        onAction: vi.fn(async () => {}),
      });

      await new Promise((r) => setTimeout(r, 15));
      expect(mgr.getData()).toHaveLength(2);

      // Sort via Tabulator event -> updates URL and sort badge
      RichMockTabulator.instances[0].emit("dataSorting", [{ field: "score", dir: "desc" }]);
      await new Promise((r) => setTimeout(r, 15));
      expect(mgr.getState().sort).toEqual([{ field: "score", dir: "desc" }]);
      expect(el.querySelector(".current-sort-badge")).not.toBeNull();

      // Dismiss sort badge
      (el.querySelector(".current-sort-badge-dismiss") as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 15));
      expect(mgr.getState().sort).toEqual([]);

      // Pagination button & page size select
      const page2Btn = el.querySelector('.tm-page-btn[data-page="2"]') as HTMLButtonElement;
      page2Btn?.click();
      await new Promise((r) => setTimeout(r, 15));
      expect(mgr.getState().page).toBe(2);

      // Clamped page 99 -> server returns last_page 1 -> clamps to 1
      await mgr.setState({ page: 99 });
      expect(mgr.getState().page).toBe(1);

      const sizeSel = el.querySelector(".tm-page-size-select") as HTMLSelectElement;
      sizeSel.value = "10";
      sizeSel.dispatchEvent(new Event("change"));
      await new Promise((r) => setTimeout(r, 15));
      expect(mgr.getState().size).toBe(10);

      // Inline PATCH edit
      RichMockTabulator.instances[0].getRows()[0].getCell("name")?.setValue("Edited");
      await new Promise((r) => setTimeout(r, 15));
      expect(fetchMock.mock.calls.some((c) => c[1]?.method === "PATCH")).toBe(true);

      // Route & Form confirmation actions
      const ctrl = mgr as unknown as {
        handleOperationAction: (a: unknown) => Promise<void>;
        openCardEditorModal: (row: unknown, field: string, title: string, cur: string) => void;
      };
      const opItems = (mgr.tabulator?.getColumn?.("ops")?.getDefinition().formatterParams as { items: Record<string, unknown> }).items;
      const routeP = ctrl.handleOperationAction({
        kind: "confirmation_call_route",
        item: opItems.routeAct,
        row: { id: 1, name: "Alice" },
        rowId: 1,
        event: new Event("click"),
        element: document.createElement("button"),
      });
      (document.querySelector(".tbl-mgr-confirm-btn") as HTMLButtonElement).click();
      await routeP;

      const formP = ctrl.handleOperationAction({
        kind: "confirmation_call_form",
        item: opItems.formAct,
        row: { id: 1, name: "Alice" },
        rowId: 1,
        event: new Event("click"),
        element: document.createElement("button"),
      });
      (document.querySelector('.tm-modal-body input[name="reason"]') as HTMLInputElement).value = "ok";
      (document.querySelector(".tbl-mgr-confirm-btn") as HTMLButtonElement).click();
      await formP;

      // Card editor modal
      ctrl.openCardEditorModal(RichMockTabulator.instances[0].getRows()[0], "name", "Name", "Edited");
      (document.querySelector(".tm-modal-body textarea") as HTMLTextAreaElement).value = "ModalEdited";
      (document.querySelector(".tm-modal-footer .confirm-btn") as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 15));

      // Popstate simulation
      writeTableState("api_tbl", { page: 1, size: 5, sort: [{ field: "name", dir: "asc" }], filters: [] });
      window.dispatchEvent(new PopStateEvent("popstate"));
      await new Promise((r) => setTimeout(r, 15));
      expect(mgr.getState().size).toBe(5);

      // Breakpoint crossing resize
      Object.defineProperty(window, "innerWidth", { value: 500, configurable: true });
      window.dispatchEvent(new Event("resize"));
      await new Promise((r) => setTimeout(r, 200));
      expect(mgr.getViewMode()).toBe("collapse");
      Object.defineProperty(window, "innerWidth", { value: 1280, configurable: true });

      mgr.destroy();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
