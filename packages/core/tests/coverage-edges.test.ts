import { describe, it, expect, vi, afterEach } from "vitest";
import {
  attachJalaliDatePicker,
  calculateDropdownMenuPosition,
  classifyFetchError,
  convertViewportPositionToContainingBlock,
  copyTextToClipboard,
  createBuiltinFormatters,
  createGridViewCollapseFormatter,
  createModalShell,
  createTableManager,
  evaluateOperationConditions,
  formatJalaliDate,
  formatJalaliDatetime,
  getNestedProperty,
  matchesFilterRule,
  mountHeaderFilterWidget,
  mountTable,
  queryLocalRows,
  resolveColumnChoices,
  sanitizeUrl,
  SessionStore,
  StandardJalaliDateAdapter,
  TabulatorManagerCompat,
  type TableColumn,
  type TabulatorCellLike,
  type TabulatorConstructor,
} from "../src/index.js";

function cell(
  val: unknown,
  rowData: Record<string, unknown> = {},
  field = "col",
  colDef: Record<string, unknown> = {}
): TabulatorCellLike {
  const el = document.createElement("div");
  const rowEl = document.createElement("div");
  return {
    getValue: () => val,
    setValue: vi.fn(),
    getData: () => ({ id: 1, ...rowData }),
    getElement: () => el,
    getColumn: () => ({
      getField: () => field,
      getDefinition: () => ({ field, title: field, ...colDef }),
    }),
    getRow: () => ({
      getData: () => ({ id: 1, ...rowData }),
      getIndex: () => (rowData.id as string | number) ?? 1,
      getElement: () => rowEl,
      getCell: () => undefined,
      isSelected: () => false,
      select: vi.fn(),
      deselect: vi.fn(),
    }),
  };
}

class EdgeMockTabulator {
  events = new Map<string, Array<(...args: unknown[]) => void>>();
  rows: Array<Record<string, unknown>> = [];
  constructor(public el: HTMLElement, public options: Record<string, unknown>) {
    this.rows = (options.data as Array<Record<string, unknown>>) ?? [];
    queueMicrotask(() => this.emit("tableBuilt"));
  }
  on(ev: string, cb: (...args: unknown[]) => void) {
    const arr = this.events.get(ev) ?? [];
    arr.push(cb);
    this.events.set(ev, arr);
  }
  emit(ev: string, ...args: unknown[]) {
    for (const cb of this.events.get(ev) ?? []) cb(...args);
  }
  setData(d: Array<Record<string, unknown>>) {
    this.rows = d;
  }
  getData() {
    return this.rows;
  }
  getRows() {
    return this.rows.map((r) => ({
      getData: () => r,
      getIndex: () => r.id as string | number,
      getElement: () => document.createElement("div"),
      getCell: () => undefined,
      isSelected: () => false,
      select: () => this.emit("rowSelected", { getData: () => r, getIndex: () => r.id }),
      deselect: () => this.emit("rowDeselected", { getData: () => r, getIndex: () => r.id }),
    }));
  }
  destroy() {
    this.events.clear();
  }
}

describe("edge coverage across formatters, local-query, ui-helpers, security, sessions, and table-manager", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("handles ui-helpers clipboard fallback, modal backdrop click & Escape close", async () => {
    const originalExec = document.execCommand;
    document.execCommand = vi.fn(() => true);
    expect(await copyTextToClipboard("hello")).toBe(true);
    document.execCommand = vi.fn(() => {
      throw new Error("blocked");
    });
    expect(await copyTextToClipboard("hello")).toBe(false);
    document.execCommand = originalExec;

    const onClose = vi.fn();
    const m1 = createModalShell({ title: "Esc Test", rtl: true, onClose });
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    m1.close(); // idempotent

    const onClose2 = vi.fn();
    const m2 = createModalShell({ title: "Backdrop", onClose: onClose2 });
    m2.overlay.click();
    expect(onClose2).toHaveBeenCalledTimes(1);
  });

  it("covers security, SessionStore memory fallback, and mountTable optional fields", () => {
    expect(sanitizeUrl(123)).toBeNull();
    expect(sanitizeUrl("https://ok.test\nbad")).toBeNull();
    expect(sanitizeUrl("http://[invalid")).toBeNull();
    expect(sanitizeUrl("javascript:alert(1)", { baseUrl: "https://ok.test" })).toBeNull();
    expect(sanitizeUrl("/a", { baseUrl: "ftp://bad" })).toBeNull();
    expect(sanitizeUrl("./local")).toBe("./local");
    expect(sanitizeUrl("../parent")).toBe("../parent");
    expect(sanitizeUrl("foo:bar")).toBeNull();

    expect(getNestedProperty(null, "a")).toBeUndefined();
    expect(getNestedProperty({ a: 1 }, "")).toBeUndefined();
    expect(getNestedProperty({ a: { b: 2 } }, "a.c")).toBeUndefined();
    expect(getNestedProperty("str", "a")).toBeUndefined();

    // Memory fallback when window.sessionStorage throws
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    const memStore = new SessionStore("tbl", "/path");
    memStore.saveRowAndPage("abc", 4, 30);
    expect(memStore.getSessionPagerDetails()).toEqual({ pageNumber: 4, pageSize: 30, row: "abc" });
    memStore.saveRowAndPage(null, 2);
    expect(memStore.getSessionPagerDetails().row).toBeNull();
    memStore.removeSessionPagerDetails();
    expect(memStore.getSessionPagerDetails().pageNumber).toBe(1);

    const host = document.createElement("div");
    document.body.appendChild(host);
    const t = mountTable({ element: host, Tabulator: EdgeMockTabulator as unknown as TabulatorConstructor });
    expect(t).toBeDefined();
  });

  it("covers all formatter edge branches, conditions, dropdown positioning, and collapse cards", () => {
    const onAction = vi.fn();
    const fmts = createBuiltinFormatters(() => ({
      baseUrl: "https://ex.test/",
      currentPage: 1,
      pageSize: 10,
      currentResponse: {
        choices: { st: [{ id: 5, text: "Custom", className: "info" }] },
      },
      onAction,
    }));

    expect(fmts.provider_view(cell({ name: "Named" }))).toBe("Named");
    expect(fmts.provider_view(cell({ username: "u1" }))).toBe("u1");
    expect(fmts.provider_view(cell("Plain"))).toBe("Plain");
    expect(fmts.provider_view(cell(null))).toBe("---");

    expect(fmts.relation_column(cell({ name: "" }), { column: "name" })).toBe("---");
    expect(fmts.relation_column(cell({ name: "A", id: 9 }, { cond: false }), { column: "name", isLink: true, condition: "cond", route: "/x/{id}" })).toBe("A");
    expect(fmts.relation_column(cell({ name: "B", id: 9 }), { column: "name", isLink: true, route: "/x/", route_param: "id" })).toContain("/x/9");
    expect(fmts.relation_column(cell({ name: "C", slug: "s1" }), { column: "name", isLink: true, route: "/x/{slug}", route_param: "slug" })).toContain("/x/s1");

    expect(fmts.relation_column_blong_one(cell(1, { t: { n: "ok" } }), { coditonal_cases: [{ value: 2, table_name: "t", column: "n" }] })).toBe("---");
    expect(fmts.relation_column_blong_one(cell({ x: null }), { column: "x" })).toBe("---");

    expect(fmts.boolean_list(cell(null, { a: false }), { columns: { a: "A" } })).toBe("---");
    expect(fmts.relation_list(cell(null), { column: "name" })).toBe("---");
    expect(fmts.relation_list(cell({ name: "Solo" }), { column: "name" })).toContain("Solo");
    expect(fmts.relation_list(cell([]), { column: "name" })).toBe("---");
    expect(fmts.relation_list_number(cell([]), { column: "name" })).toBe("---");
    expect(String(fmts.lable_status(cell({ id: 5 }, { st: { id: 5 } }), { field: "st" }))).toContain("Custom");
    expect(fmts.boolean_status(cell(false, { active: false }), { field: "active" })).toContain("خیر");

    expect(fmts.banner(cell({ url: "/img/b.png" }))).toContain("https://ex.test/img/b.png");
    expect(fmts.banner(cell({}))).toBe("---");
    expect(fmts.banner(cell("/img/raw.png"))).toContain("https://ex.test/img/raw.png");
    expect(fmts.image(cell(null))).toBe("---");
    expect(fmts.image(cell({ url: "https://ex.test/i.png" }))).toContain("https://ex.test/i.png");
    expect(fmts.link(cell("my page"))).toContain("/pages/my_page");
    expect(fmts.link(cell(""))).toBe("---");
    expect(fmts.iframe_link(cell(""))).toBe("---");
    expect(fmts.iframe_link(cell("https://ex.test/embed"))).toContain("<a");
    expect(fmts.document_share_link(cell(""))).toBe("---");
    expect(fmts.product_doc_view(cell(""))).toBe("---");
    expect(fmts.product_doc_view(cell("7"), { route: "/d/" })).toContain("/d/7");
    expect(fmts.product_doc_link(cell(""))).toBe("---");
    expect(fmts.product_doc_link(cell("Doc", { id: 3 }), { route: "/p/" })).toContain("/p/3");
    expect(fmts.newtab_link(cell("Go", { allow: false }), { condition: "allow", route: "/r/" })).toBe("Go");
    expect(fmts.link_maker(cell(null))).toBe("---");
    expect(fmts.list_lookup(cell("missing"), { list: { default: "Fallback" } })).toContain("Fallback");
    expect(fmts.list_lookup(cell("k"), { list: { k: "Simple" } })).toContain("Simple");
    expect(fmts.progress(cell("bad"), { min: 10, max: 10 })).toContain("0%");

    // evaluateOperationConditions edge cases
    expect(evaluateOperationConditions({ type: "button", conditional_column: ["s"], conditional_value: ["a"], conditional_type: "equal" }, { s: { id: "a" } })).toBe(true);
    expect(evaluateOperationConditions({ type: "button", conditional_column: ["s"], conditional_value: ["a"], conditional_type: "equal" }, { s: "b" })).toBe(false);
    expect(evaluateOperationConditions({ type: "button", conditional_column: ["s"], conditional_value: ["a"], conditional_type: "not_equal" }, { s: "a" })).toBe(false);
    expect(evaluateOperationConditions({ type: "button", conditional_column: ["s"], conditional_value: ["x", "y"], conditional_type: "not_equal" }, { s: "y" })).toBe(false);
    expect(evaluateOperationConditions({ type: "button", conditional_column: ["s"], conditional_value: ["x", "y"], conditional_type: "not_equal" }, { s: "z" })).toBe(true);

    const opEl = fmts.operations(cell(1, { id: 1, partners: [], a: "1", b: "2" }), {
      items: {
        linkCombo: { type: "button", title: "Combo", route: "/c/{id}", route_combintion_param: ["a", "b"] },
        skipForm: { type: "confirmation_call_form", title: "Skip", route: "/f/{id}" },
        togElse: { type: "toggleStatusElse", item: "a", value: "2", value_back: "1", title: ["On", "Off"], class: ["success", "danger"] },
        mod: { type: "toggle_modal", id: "ext-m", title: "Ext" },
        pop: { type: "show_custom_popup", attribute: "table", message_title: "Show" },
        act: { type: "confirmation_call_route", title: "Act", route: "/act/{id}" },
      },
    }) as HTMLElement;
    expect(opEl.querySelector("a")?.getAttribute("href")).toContain("/c/1_2");
    opEl.querySelectorAll("button").forEach((b) => b.click());
    expect(onAction).toHaveBeenCalled();

    // Dropdown edge clamp when neither below nor above fits
    const tightAbove = calculateDropdownMenuPosition({
      toggleRect: { left: 10, right: 50, top: 300, bottom: 320 },
      menuRect: { width: 200, height: 400 },
      viewportWidth: 500,
      viewportHeight: 500,
      isRtl: false,
    });
    expect(tightAbove.top).toBeGreaterThanOrEqual(8);
    expect(convertViewportPositionToContainingBlock({ position: { left: 5, top: 6 } })).toEqual({ left: 5, top: 6 });

    // Collapse formatter edge branches
    const nodeVal = document.createElement("span");
    nodeVal.textContent = "DOM";
    const collapseFn = createGridViewCollapseFormatter({
      getTabulator: () => ({
        destroy: vi.fn(),
        getRows: () => [],
        getColumns: () => [],
      }),
      hasSelection: () => false,
      onRowSelectToggle: vi.fn(),
      onCardEditOpen: vi.fn(),
    });
    const card = collapseFn([
      { field: "id", title: "ID", value: 1 },
      { field: "dom", title: "DOM", value: nodeVal },
      { field: "num", title: "Num", value: 42 },
    ]) as HTMLElement;
    expect(card.textContent).toContain("DOM");
    expect(card.textContent).toContain("42");
    expect(collapseFn([])).toBe("");
  });

  it("covers local-query operators and sorting edge cases", () => {
    const rows = [
      { id: 1, label: "b", score: "invalid", ref: { id: 5, name: "X" }, tags: [{ id: 1 }], date: "1403/02/01", empty: "" },
      { id: 2, label: "a", score: 10, ref: null, tags: [], date: "bad", empty: "full" },
      { id: 3, label: "c", score: 20, ref: { id: 6 }, tags: [{ id: 2 }], date: "1403/03/01", empty: null },
    ];
    expect(matchesFilterRule(rows[0], { field: "ref", operator: "=", value: "5" })).toBe(true);
    expect(matchesFilterRule(rows[0], { field: "ref", operator: "!=", value: "9" })).toBe(true);
    expect(matchesFilterRule(rows[0], { field: "tags", operator: "in", value: "1" })).toBe(true);
    expect(matchesFilterRule(rows[0], { field: "tags", operator: "in", value: "" })).toBe(true);
    expect(matchesFilterRule(rows[0], { field: "label", operator: ">", value: "a" })).toBe(true);
    expect(matchesFilterRule(rows[1], { field: "label", operator: "<", value: "b" })).toBe(true);
    expect(matchesFilterRule(rows[1], { field: "label", operator: "<=", value: "a" })).toBe(true);
    expect(matchesFilterRule(rows[0], { field: "label", operator: "between", value: "a,c" })).toBe(true);
    expect(matchesFilterRule(rows[1], { field: "date", operator: "date_range", value: "1403/01/01 تا 1403/05/01" })).toBe(false);
    expect(matchesFilterRule(rows[0], { field: "date", operator: "date_range", value: "1403/05/01 تا 1403/01/01" })).toBe(false);
    expect(matchesFilterRule(rows[0], { field: "empty", operator: "is_null", value: "" })).toBe(true);
    expect(matchesFilterRule(rows[1], { field: "empty", operator: "is_not_null", value: "" })).toBe(true);
    expect(matchesFilterRule(rows[0], { field: "score", operator: "=", value: "5" })).toBe(false);

    const sorted = queryLocalRows(rows, {
      page: 1,
      size: 10,
      sort: [{ field: "ref", dir: "asc" }],
      filters: [{ field: "empty", operator: "=", value: "" }],
    });
    expect(sorted.data[0].id).toBe(2);
  });

  it("covers table-manager HTTP errors, toggleStatusElse, toggle_modal, filter modal errors, and delete via route", async () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const extModal = document.createElement("div");
    extModal.id = "ext-modal";
    document.body.appendChild(extModal);
    const extListener = vi.fn();
    extModal.addEventListener("tm:open-modal", extListener);

    let mode: "500" | "422" | "badjson" | "net" | "ok" = "500";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "DELETE") {
          return new Response(JSON.stringify({ deleted: true }), { status: 200 });
        }
        if (mode === "500") return new Response(JSON.stringify({ message: "fail" }), { status: 500 });
        if (mode === "422") return new Response(JSON.stringify({ message: "validation failed" }), { status: 422 });
        if (mode === "badjson") return new Response("not json", { status: 200 });
        if (mode === "net") throw new Error("Network down");
        return new Response(
          JSON.stringify({
            data: [{ id: 1, name: "Alpha", status: "active" }],
            meta: { current_page: 1, per_page: 10, total: 1, last_page: 1 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      })
    );

    const cols: TableColumn[] = [
      { field: "id", title: "ID" },
      { field: "name", title: "Name", type: "text" },
      { field: "score", title: "Score", type: "range_number" },
    ];

    let tabInst: EdgeMockTabulator | null = null;
    const MockCtor = function (target: HTMLElement, opts: Record<string, unknown>) {
      tabInst = new EdgeMockTabulator(target, opts);
      return tabInst;
    } as unknown as TabulatorConstructor;

    const onNotify = vi.fn();
    const mgr = createTableManager({
      element: el,
      Tabulator: MockCtor,
      tableId: "err_tbl",
      columns: cols,
      ajaxUrl: "/api/items",
      enableSelection: true,
      onNotify,
    });

    await new Promise((r) => setTimeout(r, 15));
    expect(el.querySelector(".tbl-mgr-tbl-error")?.textContent).toContain("500");

    mode = "422";
    await mgr.retry();
    expect(el.querySelector(".tbl-mgr-tbl-error")?.textContent).toContain("validation failed");

    mode = "badjson";
    await mgr.retry();
    expect(el.querySelector(".tbl-mgr-tbl-error")?.textContent).toContain("JSON");

    mode = "net";
    await mgr.retry();
    expect(el.querySelector(".tbl-mgr-tbl-error")?.textContent).toContain("Network down");

    mode = "ok";
    await mgr.retry();
    expect(mgr.getData()).toHaveLength(1);

    // Selection events, select-all page scope & unselect
    tabInst!.emit("rowSelected", { getData: () => ({ id: 1, name: "Alpha" }), getIndex: () => 1 });
    expect(mgr.getSelectedItems()).toEqual([1]);
    tabInst!.emit("rowDeselected", { getData: () => ({ id: 1, name: "Alpha" }), getIndex: () => 1 });
    expect(mgr.getSelectedItems()).toEqual([]);

    const collapseSelAll = el.querySelector(".collapse-select-all") as HTMLInputElement;
    collapseSelAll.checked = true;
    collapseSelAll.dispatchEvent(new Event("change"));
    expect(mgr.getSelectedItems()).toEqual([1]);
    collapseSelAll.checked = false;
    collapseSelAll.dispatchEvent(new Event("change"));
    expect(mgr.getSelectedItems()).toEqual([]);

    // Toolbar buttons: view mode toggle & filter modal validation/remove/cancel
    (el.querySelector(".tm-view-mode-btn") as HTMLButtonElement).click();
    expect(mgr.getViewMode()).toBe("collapse");

    mgr.openFilterModal();
    (document.querySelector(".add-filter-field") as HTMLButtonElement).click(); // empty pick error
    expect(onNotify).toHaveBeenCalled();

    const sel = document.querySelector('select[name="tabulatorSearchBySelect"]') as HTMLSelectElement;
    sel.value = "score";
    (document.querySelector(".add-filter-field") as HTMLButtonElement).click();
    (document.querySelector(".add-filter-field") as HTMLButtonElement).click(); // duplicate ignored
    (document.querySelector(".tm-modal-body .tm-range-min") as HTMLInputElement).value = "100";
    (document.querySelector(".tm-modal-body .tm-range-max") as HTMLInputElement).value = "10";
    (document.querySelector(".search-btn") as HTMLButtonElement).click(); // inverted error
    (document.querySelector(".remove-filter-field") as HTMLButtonElement).click();
    (document.querySelector(".tm-modal-footer .tm-btn:not(.clear-filters-btn):not(.search-btn)") as HTMLButtonElement).click();

    // toggleStatusElse, toggle_modal, delete via route
    const ctrl = mgr as unknown as {
      handleOperationAction: (a: unknown) => Promise<void>;
    };
    await ctrl.handleOperationAction({
      kind: "toggle_modal",
      item: { type: "toggle_modal", id: "ext-modal" },
      row: { id: 1 },
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    expect(extListener).toHaveBeenCalled();

    await ctrl.handleOperationAction({
      kind: "toggleStatusElse",
      item: { type: "toggleStatusElse", item: "status", value: "active", value_back: "paused", confirmation: false },
      row: { id: 1, status: "active" },
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });

    const delP = ctrl.handleOperationAction({
      kind: "delete",
      item: { type: "delete", route: "/api/items/{id}" },
      row: { id: 1 },
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    (document.querySelector(".tbl-mgr-confirm-btn") as HTMLButtonElement).click();
    await delP;

    // Dropdown menu toggle & outside click
    const ddWrap = document.createElement("div");
    ddWrap.className = "tm-ops-dropdown";
    const ddBtn = document.createElement("button");
    ddBtn.className = "toggle_dropdown";
    const ddMenu = document.createElement("div");
    ddMenu.className = "tm-dropdown-menu";
    ddWrap.append(ddBtn, ddMenu);
    el.querySelector(".tbl-mgr-container")?.appendChild(ddWrap);
    tabInst!.emit("cellClick", { target: ddBtn }, { getData: () => ({ id: 1 }) });
    expect(ddMenu.dataset.tmOpen).toBe("true");
    tabInst!.emit("cellClick", { target: ddBtn }, { getData: () => ({ id: 1 }) });
    expect(ddMenu.dataset.tmOpen).toBe("false");

    mgr.destroy();
    mgr.destroy(); // idempotent
  });

  it("covers additional header-filters, jalali-picker, compat, and table-manager error/cancel branches", async () => {
    // 1. Header filter choice & validation branches
    expect(resolveColumnChoices({ field: "tags", title: "Tags" }, { choices: { tags: ["a", "b"] as unknown as [] } })).toEqual([
      { id: "a", text: "a" },
      { id: "b", text: "b" },
    ]);
    expect(
      resolveColumnChoices({ field: "rel", title: "Rel", formatter: "relation_list", formatterParams: { column: "name" } }, { rel: [{ id: 1, name: "R1" }] })
    ).toEqual([{ id: 1, text: "R1" }]);
    expect(
      resolveColumnChoices({ field: "flag", title: "Flag", formatterParams: { isBoolean: true } }, {})
    ).toHaveLength(2);

    const onCommit = vi.fn();
    const onValidationError = vi.fn();
    const pHost = document.createElement("div");
    const pWidget = mountHeaderFilterWidget({
      column: { field: "price", title: "Price", type: "range_price" },
      hostEl: pHost,
      initialFilters: [{ field: "price", operator: "<=", value: "900" }],
      response: {},
      rtl: false,
      onCommit,
      onValidationError,
    });
    expect((pHost.querySelector(".pri-input") as HTMLInputElement).value).toContain("900");
    (pHost.querySelector(".pri-from-input") as HTMLInputElement).value = "bad";
    (pHost.querySelector(".pri-submit-btn") as HTMLButtonElement).click();
    (pHost.querySelector(".pri-from-input") as HTMLInputElement).value = "";
    (pHost.querySelector(".pri-to-input") as HTMLInputElement).value = "bad";
    (pHost.querySelector(".pri-submit-btn") as HTMLButtonElement).click();
    expect(onValidationError).toHaveBeenCalledTimes(2);
    document.body.click(); // outside click closes popover
    pWidget.destroy();

    const tHost = document.createElement("div");
    const tWidget = mountHeaderFilterWidget({
      column: { field: "q", title: "Q", type: "text" },
      hostEl: tHost,
      initialFilters: [],
      response: {},
      rtl: false,
      onCommit,
      onValidationError,
    });
    const tInp = tHost.querySelector("input") as HTMLInputElement;
    tInp.value = "abc";
    tInp.dispatchEvent(new Event("input"));
    await new Promise((r) => setTimeout(r, 270));
    expect(onCommit).toHaveBeenCalled();
    tWidget.destroy();

    const dHost = document.createElement("div");
    const dWidget = mountHeaderFilterWidget({
      column: { field: "d", title: "D", type: "range_date" },
      hostEl: dHost,
      initialFilters: [{ field: "d", operator: "=", value: " تا 1403/06/30" }],
      response: {},
      rtl: false,
      onCommit,
      onValidationError,
    });
    expect(dWidget.readFilters().rules[0].value).toBe(" تا 1403/06/30");
    (dHost.querySelector("input") as HTMLInputElement).value = "1403/09/01 تا 1403/01/01";
    (dHost.querySelector("input") as HTMLInputElement).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(onValidationError).toHaveBeenCalled();
    dWidget.destroy();

    // 2. Jalali picker single-mode click, month wrap, resize, Escape
    const pkInp = document.createElement("input");
    document.body.appendChild(pkInp);
    const pk = attachJalaliDatePicker(pkInp, { mode: "single", altInput: true, initialValue: "1403/01/05" });
    expect(pk.altInputEl?.value).toContain("فروردین");
    pk.open();
    window.dispatchEvent(new Event("resize"));
    (document.querySelector(".tm-jalali-prev") as HTMLButtonElement).click(); // wraps month 1 -> 12
    (document.querySelector(".tm-jalali-next") as HTMLButtonElement).click(); // wraps month 12 -> 1
    (document.querySelector(".tm-jalali-day") as HTMLButtonElement).click();
    pk.setValue("", false);
    expect(pk.altInputEl?.value).toBe("");
    pk.destroy();

    const pk2Inp = document.createElement("input");
    document.body.appendChild(pk2Inp);
    const pk2 = attachJalaliDatePicker(pk2Inp, { mode: "single", altInput: false });
    pk2.open();
    pk2Inp.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    pk2.destroy();

    // 3. Mobile auto viewMode, PATCH fail rollback, onToggle/onDelete/onAction rejections, cancel modals, default custom popup
    Object.defineProperty(window, "innerWidth", { value: 480, configurable: true });
    const el = document.createElement("div");
    el.id = "mob-tbl";
    document.body.appendChild(el);
    const onNotify = vi.fn();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "PATCH") {
          return new Response(JSON.stringify({ message: "PATCH rejected" }), { status: 422 });
        }
        return new Response(JSON.stringify({ data: [], meta: { current_page: 1, per_page: 10, total: 0, last_page: 1 } }), {
          status: 200,
        });
      })
    );

    let tabInst: EdgeMockTabulator | null = null;
    const MockCtor = function (target: HTMLElement, opts: Record<string, unknown>) {
      tabInst = new EdgeMockTabulator(target, opts);
      return tabInst;
    } as unknown as TabulatorConstructor;

    const mgr = createTableManager({
      element: el,
      Tabulator: MockCtor,
      tableId: "mob_tbl",
      columns: [
        { field: "id", title: "ID" },
        { field: "name", title: "Name", editor: "input", editorParams: { update_route: "/api/u/{id}" } },
      ],
      initialResponse: {
        data: [{ id: 1, name: "A", status: "active" }],
        meta: { current_page: 1, per_page: 10, total: 2, last_page: 1 },
        allIds: [1, 2],
      },
      selectAllScope: "allIds",
      enableSelection: true,
      onToggle: vi.fn().mockRejectedValue(new Error("Toggle fail")),
      onDelete: vi.fn().mockRejectedValue(new Error("Delete fail")),
      onAction: vi.fn().mockRejectedValue(new Error("Action fail")),
      onNotify,
    });
    expect(mgr.getViewMode()).toBe("collapse");

    // Trigger PATCH fail rollback via cellEdited event directly
    tabInst!.emit("cellEdited", {
      getColumn: () => ({ getField: () => "name", getDefinition: () => ({ field: "name", editorParams: { update_route: "/api/u/{id}" } }) }),
      getValue: () => "NewVal",
      getOldValue: () => "A",
      setValue: vi.fn(),
      getRow: () => ({ getData: () => ({ id: 1, name: "NewVal" }), getIndex: () => 1 }),
    });
    await new Promise((r) => setTimeout(r, 15));
    expect(onNotify).toHaveBeenCalledWith({ type: "error", message: "PATCH rejected" });

    const ctrl = mgr as unknown as { handleOperationAction: (a: unknown) => Promise<void> };
    // Default custom popup (no hook -> <pre>)
    await ctrl.handleOperationAction({
      kind: "show_custom_popup",
      item: { type: "show_custom_popup", attribute: "table", message_title: "Raw" },
      row: { id: 1, name: "A" },
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    expect(document.querySelector(".tm-modal-body pre")?.textContent).toContain('"name": "A"');
    (document.querySelector(".tm-modal-footer .tm-btn") as HTMLButtonElement).click();

    // onToggle failure
    await ctrl.handleOperationAction({
      kind: "toggleStatus",
      item: { type: "toggleStatus", item: "status", values: ["active", "inactive"], confirmation: false },
      row: { id: 1, status: "active" },
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    expect(onNotify).toHaveBeenCalledWith({ type: "error", message: "Toggle fail" });

    // onDelete failure
    const delP = ctrl.handleOperationAction({
      kind: "delete",
      item: { type: "delete" },
      row: { id: 1 },
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    (document.querySelector(".tbl-mgr-confirm-btn") as HTMLButtonElement).click();
    await delP;
    expect(onNotify).toHaveBeenCalledWith({ type: "error", message: "Delete fail" });

    // confirmation_call_form cancel via close button
    const formP = ctrl.handleOperationAction({
      kind: "confirmation_call_form",
      item: { type: "confirmation_call_form", route: "/r/{id}", form_params: { k: { type: "text" } } },
      row: { id: 1 },
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    (document.querySelector(".tm-modal-close") as HTMLButtonElement).click();
    await formP;

    // Compat with all optional flags
    const compatHost = document.createElement("div");
    compatHost.id = "compat-full";
    document.body.appendChild(compatHost);
    const compat = new TabulatorManagerCompat("#compat-full", "", {
      Tabulator: MockCtor,
      tableId: "compat_tbl",
      columns: [{ field: "id", title: "ID" }],
      data: [{ id: 1 }],
      baseUrl: "https://ex.test",
      syncUrl: false,
      persistSession: false,
      saveRowBy: "id",
      disableResponsiveMode: true,
      rtl: true,
      enableSelection: true,
      showToolbar: true,
      showBadges: true,
      showPagination: true,
    });
    compat.destroy();

    mgr.destroy();
    Object.defineProperty(window, "innerWidth", { value: 1280, configurable: true });
  });

  it("covers header-filter commit callbacks, forceCollapseAllColumns, and action error rejections", async () => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const onNotify = vi.fn();

    class CollapseMockTabulator extends EdgeMockTabulator {
      modules = {
        responsiveLayout: {
          hiddenColumns: [] as unknown[],
          generateCollapsedContent: vi.fn(),
        },
      };
      getColumns() {
        return (this.options.columns as Array<Record<string, unknown>>).map((c) => ({
          getField: () => String(c.field ?? ""),
          getDefinition: () => c,
          _column: { hide: vi.fn() },
        }));
      }
      constructor(target: HTMLElement, opts: Record<string, unknown>) {
        super(target, opts);
        for (const col of (opts.columns as Array<Record<string, unknown>>) ?? []) {
          if (typeof col.headerFilter === "function") {
            target.appendChild((col.headerFilter as () => HTMLElement)());
          }
        }
      }
    }

    const mgr = createTableManager({
      element: el,
      Tabulator: CollapseMockTabulator as unknown as TabulatorConstructor,
      tableId: "hf_commit_tbl",
      viewMode: "collapse",
      columns: [
        { field: "id", title: "ID" },
        { field: "name", title: "Name", type: "text" },
        { field: "score", title: "Score", type: "range_number" },
        { field: "amount", title: "Amount", type: "range_price" },
        { field: "created", title: "Date", type: "range_date" },
        { field: "role", title: "Role", type: "select2", choices: [{ id: "a", text: "A" }, { id: "b", text: "B" }] },
      ],
      data: [{ id: 1, name: "Ali", score: 10, amount: 100, created: "1403/01/01", role: "a" }],
      onAction: vi.fn().mockRejectedValue(new Error("Route failed")),
      onNotify,
    });

    await new Promise((r) => setTimeout(r, 15));

    // Trigger header filter widgets directly inside table-manager
    const minNum = el.querySelector(".tm-range-min") as HTMLInputElement;
    minNum.value = "5";
    minNum.dispatchEvent(new Event("change"));
    const maxNum = el.querySelector(".tm-range-max") as HTMLInputElement;
    minNum.value = "50";
    maxNum.value = "10";
    maxNum.dispatchEvent(new Event("change")); // validation error in table-manager

    // Multi-select applyState & change
    const multiSel = el.querySelector('.tm-hf-slot[data-field="role"] select') as HTMLSelectElement;
    multiSel.options[0].selected = true;
    multiSel.dispatchEvent(new Event("change"));

    // Date range change inside table-manager
    const dateInp = el.querySelector('.tm-hf-slot[data-field="created"] input') as HTMLInputElement;
    dateInp.value = "1403/01/01 تا 1403/06/30";
    dateInp.dispatchEvent(new Event("change"));

    // Action rejection branches
    const ctrl = mgr as unknown as { handleOperationAction: (a: unknown) => Promise<void> };
    const routeP = ctrl.handleOperationAction({
      kind: "confirmation_call_route",
      item: { type: "confirmation_call_route", title: "Run", route: "/run/{id}" },
      row: { id: 1 },
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    (document.querySelector(".tbl-mgr-confirm-btn") as HTMLButtonElement).click();
    await routeP;
    expect(onNotify).toHaveBeenCalledWith({ type: "error", message: "Route failed" });

    const formP = ctrl.handleOperationAction({
      kind: "confirmation_call_form",
      item: { type: "confirmation_call_form", title: "Form", route: "/f/{id}", form_params: { k: { type: "text" } } },
      row: { id: 1 },
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    (document.querySelector(".tbl-mgr-confirm-btn") as HTMLButtonElement).click();
    await formP;
    expect(onNotify).toHaveBeenCalledWith({ type: "error", message: "Route failed" });

    await ctrl.handleOperationAction({
      kind: "show_custom_popup",
      item: { type: "show_custom_popup", attribute: "select", options: "1/One", route: "/p/{id}" },
      row: { id: 1 },
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    (document.querySelector(".tm-modal-footer .tm-btn-primary") as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 15));
    expect(onNotify).toHaveBeenCalledWith({ type: "error", message: "Route failed" });
    (document.querySelector(".tm-modal-close") as HTMLButtonElement)?.click();

    mgr.destroy();
  });

  it("covers validation throws, server-hydrated data mode, copy/action callbacks, and non-fetching state sync", async () => {
    expect(() =>
      createTableManager({
        element: "#missing-el",
        Tabulator: EdgeMockTabulator as unknown as TabulatorConstructor,
      })
    ).toThrow(TypeError);

    const host = document.createElement("div");
    host.id = "no-tab-host";
    document.body.appendChild(host);
    delete (window as unknown as { Tabulator?: unknown }).Tabulator;
    expect(() => createTableManager({ element: host })).toThrow(TypeError);

    const mgr = createTableManager({
      element: host,
      Tabulator: EdgeMockTabulator as unknown as TabulatorConstructor,
      columns: [
        { field: "id", title: "ID" },
        { field: "name", title: "Name" },
        {
          field: "ops",
          title: "Ops",
          formatter: "operations",
          formatterParams: {
            items: {
              clip: { type: "copy_to_clipboard_link", column: "name", route: "/u/{id}" },
              btn: { type: "button", title: "Ping" },
            },
          },
        },
      ],
      data: [{ id: 1, name: "Ali" }],
      paginationDataMode: "server-hydrated",
      viewMode: "table",
      showBadges: false,
      showPagination: false,
      syncUrl: true,
    });

    mgr.setColumnVisibility("name", true);
    await mgr.setState({ page: 1, size: 15 }, { fetch: false, historyMode: "push" });
    expect(mgr.getState().size).toBe(15);

    const ctx = (mgr as unknown as { buildFormatterContext: () => { onCopy: (t: string) => void; onAction: (a: unknown) => void } }).buildFormatterContext();
    ctx.onCopy("hello");
    ctx.onAction({
      kind: "button",
      item: { type: "button", route: "/skip/{id}" },
      row: { id: 1 },
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    await new Promise((r) => setTimeout(r, 10));

    mgr.destroy();
  });

  it("covers remaining jalali, local-query, resize-lock, local toggle/delete & confirmation cancel branches", async () => {
    const adapter = new StandardJalaliDateAdapter();
    expect(adapter.toGregorian("0900/01/01")).toBeNull();
    expect(adapter.toGregorian("2100/01/01")).toBeNull();
    expect(adapter.splitRange("1403/01/01تا1403/02/01")).toEqual(["1403/01/01", "1403/02/01"]);
    expect(adapter.splitRange("1403/01/01تا1403/02/01تا1403/03/01")).toEqual([null, null]);
    expect(formatJalaliDate("1402/12/30")).toBe("---");
    expect(formatJalaliDatetime("2024-03-20T10:15:00Z", { timeZone: "Invalid/Zone" })).toBe("---");

    expect(
      matchesFilterRule({ id: 1, tags: [{ name: "TagA" }, "raw"] }, { field: "tags", operator: "contains", value: "TagA" })
    ).toBe(true);
    expect(matchesFilterRule({ id: 1, val: undefined }, { field: "val", operator: "is_null", value: "" })).toBe(true);
    expect(matchesFilterRule({ id: 1, val: 5 }, { field: "val", operator: ">=", value: "5" })).toBe(true);
    expect(matchesFilterRule({ id: 1, val: "z" }, { field: "val", operator: "!=", value: "x" })).toBe(true);
    expect(matchesFilterRule({ id: 1, val: { id: 2 } }, { field: "val", operator: "not_in", value: "1,3" })).toBe(true);

    // Local toggleStatus / toggleStatusElse / delete without callbacks + Escape confirm cancel + resize skipped during modal
    const host = document.createElement("div");
    document.body.appendChild(host);
    const mgr = createTableManager({
      element: host,
      Tabulator: EdgeMockTabulator as unknown as TabulatorConstructor,
      tableId: "local_ops_tbl",
      columns: [
        { field: "id", title: "ID" },
        { field: "status", title: "Status" },
      ],
      data: [
        { id: 1, status: "inactive" },
        { id: 2, status: "active" },
      ],
    });
    const ctrl = mgr as unknown as { handleOperationAction: (a: unknown) => Promise<void> };

    await ctrl.handleOperationAction({
      kind: "toggleStatus",
      item: { type: "toggleStatus", item: "status", values: ["active", "inactive"], confirmation: false },
      row: { id: 1, status: "inactive" },
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    expect(mgr.getData()[0].status).toBe("active");

    await ctrl.handleOperationAction({
      kind: "toggleStatusElse",
      item: { type: "toggleStatusElse", item: "status", value: "archived", value_back: "active", confirmation: false },
      row: { id: 1, status: "active" },
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    expect(mgr.getData()[0].status).toBe("archived");

    // Confirmation Escape cancel + resize blocked while modal open
    const escP = ctrl.handleOperationAction({
      kind: "delete",
      item: { type: "delete" },
      row: { id: 1 },
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    Object.defineProperty(window, "innerWidth", { value: 500, configurable: true });
    window.dispatchEvent(new Event("resize"));
    await new Promise((r) => setTimeout(r, 170));
    expect(mgr.getViewMode()).toBe("table"); // skipped while modal open
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await escP;
    expect(mgr.getData()).toHaveLength(2);

    // Local delete confirm
    const delP = ctrl.handleOperationAction({
      kind: "delete",
      item: { type: "delete" },
      row: { id: 2 },
      rowId: 2,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    (document.querySelector(".tbl-mgr-confirm-btn") as HTMLButtonElement).click();
    await delP;
    expect(mgr.getData()).toHaveLength(1);

    Object.defineProperty(window, "innerWidth", { value: 1280, configurable: true });
    mgr.destroy();
  });

  it("covers remaining table-manager text/price header commits, 401/419/429 errors, card edit cancel, and delete route error", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const onNotify = vi.fn();
    let status = 401;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "DELETE") {
          return new Response(JSON.stringify({ message: "del fail" }), { status: 500 });
        }
        return new Response(JSON.stringify({ message: "err" }), { status });
      })
    );

    class AllHFTestTabulator extends EdgeMockTabulator {
      constructor(target: HTMLElement, opts: Record<string, unknown>) {
        super(target, opts);
        for (const col of (opts.columns as Array<Record<string, unknown>>) ?? []) {
          if (typeof col.headerFilter === "function") {
            target.appendChild((col.headerFilter as () => HTMLElement)());
          }
        }
      }
    }

    const mgr = createTableManager({
      element: host,
      Tabulator: AllHFTestTabulator as unknown as TabulatorConstructor,
      tableId: "all_hf",
      columns: [
        { field: "id", title: "ID" },
        { field: "name", title: "Name", type: "text", editor: "input" },
        { field: "price", title: "Price", type: "range_price" },
      ],
      ajaxUrl: "/api/x",
      onNotify,
    });

    await new Promise((r) => setTimeout(r, 15));
    expect(host.querySelector(".tbl-mgr-tbl-error")?.textContent).toContain("مجاز");

    status = 419;
    await mgr.retry();
    expect(host.querySelector(".tbl-mgr-tbl-error")?.textContent).toContain("امنیتی");

    status = 429;
    await mgr.retry();
    expect(host.querySelector(".tbl-mgr-tbl-error")?.textContent).toContain("بیش از حد");

    // Text and price header filters commit inside table-manager
    const textInp = host.querySelector('.tm-hf-slot[data-field="name"] input') as HTMLInputElement;
    textInp.value = "Ali";
    textInp.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));

    (host.querySelector('.tm-hf-slot[data-field="price"] .pri-input') as HTMLInputElement).click();
    (host.querySelector('.tm-hf-slot[data-field="price"] .pri-from-input') as HTMLInputElement).value = "100";
    (host.querySelector('.tm-hf-slot[data-field="price"] .pri-to-input') as HTMLInputElement).value = "500";
    (host.querySelector('.tm-hf-slot[data-field="price"] .pri-submit-btn') as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 15));

    // Card editor cancel button & delete route error
    const ctrl = mgr as unknown as {
      openCardEditorModal: (row: unknown, field: string, title: string, cur: string) => void;
      handleOperationAction: (a: unknown) => Promise<void>;
    };
    ctrl.openCardEditorModal({ getCell: () => undefined }, "name", "Name", "Ali");
    (document.querySelector(".tm-modal-footer .tm-btn:not(.confirm-btn)") as HTMLButtonElement).click();

    const delFailP = ctrl.handleOperationAction({
      kind: "delete",
      item: { type: "delete", route: "/api/x/{id}" },
      row: { id: 1 },
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    (document.querySelector(".tbl-mgr-confirm-btn") as HTMLButtonElement).click();
    await delFailP;
    expect(onNotify).toHaveBeenCalledWith({ type: "error", message: "HTTP 500" });

    mgr.destroy();
  });

  it("covers extendModule error, https ajaxUrl, void onToggle/onCellEdit, collapse callbacks & desktop resize", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    class ThrowingExtendTabulator extends EdgeMockTabulator {
      static extendModule() {
        throw new Error("no module");
      }
    }

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({ data: [{ id: 1, name: "Ali", status: "active" }], meta: { current_page: 1, per_page: 10, total: 1, last_page: 1 } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
    );

    const onCellEdit = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValueOnce({ name: "Saved" });
    const onToggle = vi.fn().mockResolvedValueOnce(undefined);
    let capturedOpts: Record<string, unknown> = {};
    const CapturingCtor = function (t: HTMLElement, o: Record<string, unknown>) {
      capturedOpts = o;
      return new ThrowingExtendTabulator(t, o);
    } as unknown as TabulatorConstructor;
    (CapturingCtor as unknown as { extendModule: () => void }).extendModule = ThrowingExtendTabulator.extendModule;

    Object.defineProperty(window, "innerWidth", { value: 1280, configurable: true });
    const mgr = createTableManager({
      element: host,
      Tabulator: CapturingCtor,
      tableId: "https_tbl",
      columns: [
        { field: "id", title: "ID" },
        { field: "name", title: "Name", editor: "input" },
      ],
      ajaxUrl: "https://api.example.test/users",
      enableSelection: true,
      onCellEdit,
      onToggle,
    });

    await new Promise((r) => setTimeout(r, 15));

    // Exercise collapseFormatter callback from options
    const collapseFmt = capturedOpts.responsiveLayoutCollapseFormatter as (d: Array<{ field: string; title: string; value: unknown }>) => HTMLElement;
    const card = collapseFmt([
      { field: "id", title: "ID", value: 1 },
      { field: "name", title: "Name", value: "Ali" },
    ]);
    const cb = card.querySelector(".collapse-row-selection") as HTMLInputElement;
    if (cb) {
      cb.checked = true;
      cb.dispatchEvent(new Event("change"));
      cb.checked = false;
      cb.dispatchEvent(new Event("change"));
    }
    (card.querySelector(".collapse-edit-btn") as HTMLButtonElement | null)?.click();
    (document.querySelector(".tm-modal-close") as HTMLButtonElement | null)?.click();

    // Cell edits returning void and returning object
    const tabInst = mgr.tabulator as unknown as EdgeMockTabulator;
    const fakeCellEvt = {
      getColumn: () => ({ getField: () => "name", getDefinition: () => ({ field: "name" }) }),
      getValue: () => "X",
      getOldValue: () => "Ali",
      setValue: vi.fn(),
      getRow: () => ({ getData: () => ({ id: 1, name: "X" }), getIndex: () => 1, update: vi.fn() }),
    };
    tabInst.emit("cellEdited", fakeCellEvt);
    await new Promise((r) => setTimeout(r, 10));
    tabInst.emit("cellEdited", fakeCellEvt);
    await new Promise((r) => setTimeout(r, 10));

    // Toggle returning void + confirm cancel on confirmation_call_route
    const ctrl = mgr as unknown as { handleOperationAction: (a: unknown) => Promise<void> };
    await ctrl.handleOperationAction({
      kind: "toggleStatus",
      item: { type: "toggleStatus", item: "status", values: ["active", "inactive"], confirmation: false },
      row: { id: 1, status: "active" },
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    const cancelRoute = ctrl.handleOperationAction({
      kind: "confirmation_call_route",
      item: { type: "confirmation_call_route", route: "/x/{id}" },
      row: { id: 1 },
      rowId: 1,
      event: new Event("click"),
      element: document.createElement("button"),
    });
    (document.querySelector(".tm-confirm-cancel") as HTMLButtonElement).click();
    await cancelRoute;

    // Resize to mobile and back to desktop
    Object.defineProperty(window, "innerWidth", { value: 500, configurable: true });
    window.dispatchEvent(new Event("resize"));
    await new Promise((r) => setTimeout(r, 170));
    expect(mgr.getViewMode()).toBe("collapse");
    Object.defineProperty(window, "innerWidth", { value: 1280, configurable: true });
    window.dispatchEvent(new Event("resize"));
    await new Promise((r) => setTimeout(r, 170));
    expect(mgr.getViewMode()).toBe("table");

    mgr.destroy();
  });

  it("covers additional formatter, header-filter, jalali-picker, and table-manager branch paths", async () => {
    // Formatters branches: relation_column fallback & dynamic_choices fallback & boolean_status null & newtab_link without route_param
    const formatters = createBuiltinFormatters(() => ({
      currentResponse: {},
      baseUrl: "https://app.test",
      selectedRowId: null,
      getRowIndex: () => 0,
    }));
    expect(formatters.lable_status(cell(5, { status: 5 }, "status"))).toBe("---");
    expect(
      formatters.lable_status(cell(2, { status: { id: 2 } }, "status"))
    ).toBe("---");
    expect(formatters.boolean_status(cell(null, { active: null }, "active"))).toBe("---");
    expect(formatters.list_lookup(cell(99), { list: {} })).toContain("---");
    expect(
      formatters.newtab_link(cell("View Item", { id: 12, allowed: false }), {
        route: "/items/{id}",
        condition: "allowed",
      })
    ).toBe("View Item");
    expect(
      formatters.newtab_link(cell("Open Doc", { slug: "a" }), {
        route: "/docs/",
        route_param: "slug",
      })
    ).toContain("https://app.test/docs/a");

    // Operations container branches: copy_to_clipboard_link without {id} and button without {id}
    const actionsEl = formatters.operations(
      cell(null, { id: 7, status: "active" }),
      {
        items: [
          { type: "button", title: "Static", route: "/plain-link" },
          { type: "copy_to_clipboard_link", title: "Copy Code", route: "/ref/", column: "id" },
          { type: "toggleStatus", title: ["Off", "On"], class: ["warning", "success"], item: "status", values: ["active", "idle"] },
          { type: "recursiveInlineTable", title: "Kids" },
        ],
      }
    ) as HTMLElement;
    expect(actionsEl.querySelector("a[href='https://app.test/plain-link']")).not.toBeNull();
    actionsEl.querySelectorAll("button").forEach((b) => b.click());

    // Header filters: unknown type empty choices, invalid upper numeric bound, single lower/upper bounds, range_date inverted/invalid
    expect(resolveColumnChoices({ title: "Misc", field: "misc", type: "text" }, {})).toEqual([]);

    const numHost = document.createElement("div");
    const numErrors: string[] = [];
    const numHandle = mountHeaderFilterWidget({
      column: { title: "Price", field: "price", type: "range_number" },
      hostEl: numHost,
      initialFilters: [{ field: "price", operator: "between", value: "10, 50" }],
      response: {},
      rtl: false,
      onCommit: () => {},
      onValidationError: (msg) => numErrors.push(msg),
    });
    const maxInput = numHost.querySelector<HTMLInputElement>(".tm-range-max")!;
    maxInput.value = "abc";
    expect(numHandle.readFilters().error).toContain("نامعتبر");
    maxInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(numErrors.length).toBe(1);
    numHandle.applyState([{ field: "price", operator: ">=", value: "15" }]);
    expect(numHandle.readFilters().rules).toEqual([{ field: "price", operator: ">=", value: "15" }]);
    numHandle.destroy();

    const dateHost = document.createElement("div");
    const dateErrors: string[] = [];
    const dateHandle = mountHeaderFilterWidget({
      column: { title: "Created", field: "created", type: "range_date" },
      hostEl: dateHost,
      initialFilters: [],
      response: {},
      rtl: true,
      onCommit: () => {},
      onValidationError: (msg) => dateErrors.push(msg),
    });
    const dateInput = dateHost.querySelector<HTMLInputElement>("input")!;
    dateInput.value = "1403/06/01 تا 1403/01/01";
    dateInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(dateErrors.length).toBeGreaterThanOrEqual(1);
    dateInput.value = "1403/01/01 تا ";
    expect(dateHandle.readFilters().rules[0]?.value).toBe("1403/01/01 تا ");
    dateHandle.destroy();

    // Jalali picker: altInput + open/toggle/month 12->next/yearInput edit + Escape/outside click
    const pInput = document.createElement("input");
    pInput.value = "1403/12/01";
    document.body.appendChild(pInput);
    const onInvalid = vi.fn();
    const picker = attachJalaliDatePicker(pInput, {
      mode: "single",
      altInput: true,
      placeholder: "تاریخ",
      onInvalid,
    });
    const altEl = pInput.nextElementSibling as HTMLInputElement;
    altEl.click();
    const nextBtn = document.querySelector<HTMLButtonElement>(".tm-jalali-next");
    nextBtn?.click(); // month 12 -> month 1 next year
    const prevBtn = document.querySelector<HTMLButtonElement>(".tm-jalali-prev");
    prevBtn?.click(); // month 1 -> month 12 prev year
    const yearInput = document.querySelector<HTMLInputElement>(".tm-jalali-year");
    if (yearInput) {
      yearInput.value = "1404";
      yearInput.dispatchEvent(new Event("change"));
      yearInput.value = "9999";
      yearInput.dispatchEvent(new Event("change"));
    }
    altEl.click(); // close via toggle
    altEl.click(); // open again
    picker.setValue("1403/13/99", true);
    expect(onInvalid).toHaveBeenCalled();
    pInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    document.body.click();
    picker.destroy();
    pInput.remove();

    // local-query extra branches
    expect(matchesFilterRule({ created: "2024-03-20" }, { field: "created", operator: "between", value: "2024-03-01 تا 2024-03-31" })).toBe(true);
    expect(matchesFilterRule({ tags: ["a", "b"] }, { field: "tags", operator: "in", value: "b" })).toBe(true);
    expect(matchesFilterRule({ score: 5 }, { field: "score", operator: "unknown_op" as never, value: "5" })).toBe(true);
    expect(queryLocalRows([{ id: 1 }, { id: 2 }], { page: 1, size: 10, filters: [], sort: [{ field: "id", dir: "desc" }] }).data.map((r) => r.id)).toEqual([2, 1]);
    expect(classifyFetchError(null, 422).category).toBe("validation");
    expect(classifyFetchError(null, 500, { message: "Upstream 500" }).message).toBe("Upstream 500");
    expect(classifyFetchError(null, 404, { message: "Missing resource" }).message).toBe("Missing resource");

    // TableManager branches: syncUrl: false + persistSession: false + Prev/Next page buttons
    const container = document.createElement("div");
    document.body.appendChild(container);
    const localRows = Array.from({ length: 12 }, (_, idx) => ({ id: idx + 1, name: `Row ${idx + 1}` }));
    const mgr = createTableManager({
      tableId: "nopersist_tbl",
      element: container,
      Tabulator: EdgeMockTabulator as unknown as TabulatorConstructor,
      columns: [{ title: "Name", field: "name" }],
      data: localRows,
      defaultPageSize: 5,
      syncUrl: false,
      persistSession: false,
    });
    await new Promise((r) => setTimeout(r, 10));
    await mgr.setState({ page: 2 });
    const prevPageBtn = container.querySelector<HTMLButtonElement>(".tm-page-btn");
    prevPageBtn?.click();
    await new Promise((r) => setTimeout(r, 10));
    await mgr.setState({ sort: [{ field: "name", dir: "asc" }] }, { fetch: false });
    mgr.destroy();

    // Deferred async tableBuilt queue branch + dataLoader guard (real Tabulator initialization timing)
    const origLoadSpy = vi.fn().mockResolvedValue(undefined);
    class AsyncBuiltMockTabulator {
      events = new Map<string, Array<(...args: unknown[]) => void>>();
      initialized = false;
      rowManager: { renderer: unknown } = { renderer: null };
      dataLoader = { load: origLoadSpy };
      setData = vi.fn().mockResolvedValue(undefined);
      setSort = vi.fn();
      clearSort = vi.fn();
      getSorters = vi.fn().mockReturnValue([]);
      on(ev: string, cb: (...args: unknown[]) => void) {
        const arr = this.events.get(ev) ?? [];
        arr.push(cb);
        this.events.set(ev, arr);
      }
      emit(ev: string, ...args: unknown[]) {
        for (const cb of this.events.get(ev) ?? []) cb(...args);
      }
      destroy() {}
    }
    let asyncTab: AsyncBuiltMockTabulator | null = null;
    const AsyncCtor = function () {
      asyncTab = new AsyncBuiltMockTabulator();
      return asyncTab;
    } as unknown as TabulatorConstructor;

    const mgr2 = createTableManager({
      tableId: "async_built_tbl",
      element: container,
      Tabulator: AsyncCtor,
      columns: [{ title: "Name", field: "name" }],
      data: localRows,
      defaultPageSize: 5,
      syncUrl: false,
      persistSession: false,
    });
    await asyncTab!.dataLoader.load(null);
    await asyncTab!.dataLoader.load([{ id: 1 }]);
    expect(origLoadSpy).toHaveBeenCalledTimes(1);
    await mgr2.setState({ page: 2 });
    expect(asyncTab!.setData).not.toHaveBeenCalled();
    asyncTab!.initialized = true;
    asyncTab!.rowManager.renderer = {};
    asyncTab!.emit("tableBuilt");
    await new Promise((r) => setTimeout(r, 15));
    expect(asyncTab!.setData).toHaveBeenCalledTimes(1);
    expect(asyncTab!.clearSort).not.toHaveBeenCalled();
    asyncTab!.getSorters.mockReturnValue([{ field: "name", dir: "asc" }]);
    await mgr2.setState({ sort: [] });
    expect(asyncTab!.clearSort).toHaveBeenCalled();
    mgr2.destroy();
    container.remove();
  });
});
