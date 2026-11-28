import { describe, it, expect, vi } from "vitest";
import {
  calculateDropdownMenuPosition,
  convertViewportPositionToContainingBlock,
  createBuiltinFormatters,
  createGridViewCollapseFormatter,
  evaluateOperationConditions,
  escapeHtml,
  sanitizeUrl,
  type FormatterRuntimeContext,
  type TabulatorCellLike,
  type TabulatorRowLike,
} from "../src/index.js";

function makeCell(
  value: unknown,
  rowData: Record<string, unknown> = {},
  field = "col",
  colDef: Record<string, unknown> = {}
): TabulatorCellLike {
  const el = document.createElement("div");
  const parent = document.createElement("div");
  const rowEl = document.createElement("div");
  parent.appendChild(rowEl);

  const row: TabulatorRowLike = {
    getData: () => ({ id: 1, ...rowData }),
    getIndex: () => (rowData.id as string | number) ?? 1,
    getElement: () => rowEl,
    getCell: () => undefined,
    isSelected: () => false,
    select: vi.fn(),
    deselect: vi.fn(),
  };

  return {
    getValue: () => value,
    setValue: vi.fn(),
    getData: () => ({ id: 1, ...rowData }),
    getElement: () => el,
    getColumn: () => ({
      getField: () => field,
      getDefinition: () => ({ field, title: field, ...colDef }),
    }),
    getRow: () => row,
  };
}

function makeCtx(overrides: Partial<FormatterRuntimeContext> = {}): FormatterRuntimeContext {
  return {
    baseUrl: "https://example.test",
    currentPage: 1,
    pageSize: 10,
    currentResponse: {
      status_choices: [
        { id: 1, title: "تایید شده", className: "success" },
        { id: 2, title: "رد شده", className: "danger" },
      ],
    },
    ...overrides,
  };
}

describe("security & builtin formatters", () => {
  it("escapes HTML and rejects unsafe URL schemes", () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"
    );
    expect(sanitizeUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeUrl("  data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(sanitizeUrl("//evil.example/a")).toBeNull();
    expect(sanitizeUrl("https://example.test/docs?a=1")).toBe("https://example.test/docs?a=1");
    expect(sanitizeUrl("/users/10")).toBe("/users/10");
  });

  it("renders plaintext safely and handles null/editable cells", () => {
    const fmts = createBuiltinFormatters(() => makeCtx());
    expect(fmts.plaintext(makeCell("<b>XSS</b>"))).toBe("&lt;b&gt;XSS&lt;/b&gt;");
    expect(fmts.plaintext(makeCell("null"))).toBe("");
    const editable = fmts.plaintext(makeCell("<img src=x>", {}, "name", { editor: "input" })) as HTMLElement;
    expect(editable).toBeInstanceOf(HTMLElement);
    expect(editable.querySelector(".editor-content")?.textContent).toBe("<img src=x>");
    expect(editable.querySelector("img")).toBeNull();
  });

  it("renders progress with clamped color thresholds", () => {
    const fmts = createBuiltinFormatters(() => makeCtx());
    expect(String(fmts.progress(makeCell(15), {}))).toContain("bg-danger");
    expect(String(fmts.progress(makeCell(50), {}))).toContain("bg-warning");
    expect(String(fmts.progress(makeCell(140), {}))).toContain("width: 100%");
    expect(String(fmts.progress(makeCell(null), {}))).toContain("0%");
  });

  it("renders relation_column and relation_column_blong_one safely", () => {
    const fmts = createBuiltinFormatters(() => makeCtx());
    const relHtml = String(
      fmts.relation_column(
        makeCell({ id: 9, first: "Ali", last: "Rad" }, { can_link: true }),
        {
          column: ["first", "last"],
          appendChar: " ",
          isLink: true,
          condition: "can_link",
          route: "/users/{id}",
          route_param: "id",
        }
      )
    );
    expect(relHtml).toContain('href="https://example.test/users/9"');
    expect(relHtml).toContain("Ali Rad");
    expect(fmts.relation_column(makeCell(null), { column: "name" })).toBe("---");

    expect(
      fmts.relation_column_blong_one(
        makeCell(2, { user_rel: { title: "VIP" } }),
        {
          coditonal_cases: [{ value: 2, table_name: "user_rel", column: "title" }],
        }
      )
    ).toBe("VIP");
    expect(fmts.relation_column_blong_one(makeCell(null), { column: "title" })).toBe("---");
  });

  it("renders list, status, lookup, and boolean formatters", () => {
    const fmts = createBuiltinFormatters(() => makeCtx());
    expect(String(fmts.boolean_list(makeCell(null, { is_vip: true, is_new: false }), { columns: { is_vip: "VIP", is_new: "New" } }))).toContain("VIP");
    expect(String(fmts.relation_list(makeCell([{ name: "<Admin>" }]), { column: "name" }))).toContain("&lt;Admin&gt;");
    expect(String(fmts.relation_list_number(makeCell([{ id: 3, title: "Tag", className: "info" }]), { column: "title" }))).toContain("3 : Tag");
    expect(String(fmts.lable_status(makeCell(1, { status: 1 }), { field: "status" }))).toContain("تایید شده");
    expect(fmts.lable_status(makeCell(99, { status: 99 }), { field: "status" })).toBe("---");
    expect(String(fmts.boolean_status(makeCell(true, { active: true }), { field: "active", trueLabel: "فعال", falseLabel: "غیرفعال" }))).toContain("فعال");
    expect(fmts.boolean_status(makeCell(null, { active: null }), { field: "active" })).toBe("---");
    expect(String(fmts.list_lookup(makeCell("ok"), { list: { ok: { title: "OK", class: "success" }, default: "N/A" } }))).toContain("bg-success");
  });

  it("renders links and images safely while blocking javascript: XSS", () => {
    const fmts = createBuiltinFormatters(() => makeCtx());
    expect(String(fmts.link_maker(makeCell("https://ok.test")))).toContain('href="https://ok.test/"');
    expect(String(fmts.link_maker(makeCell("javascript:alert(1)")))).not.toContain("<a");
    expect(String(fmts.iframe_link(makeCell("javascript:alert(1)")))).not.toContain("<a");
    expect(String(fmts.newtab_link(makeCell("View", { user: { slug: "alice" }, allow: true }), { route: "/u/", route_param: "user.slug", condition: "allow" }))).toContain('href="https://example.test/u/alice"');
    expect(String(fmts.underline_link(makeCell("hello world")))).toContain("/pages/hello_world");
    expect(String(fmts.document_share_link(makeCell("doc1")))).toContain("/doc1/products-share");
    expect(String(fmts.product_doc_view(makeCell("12"), "/docs/"))).toContain("/docs/12");
    expect(String(fmts.product_doc_link(makeCell("Doc", { id: 5 }), "/items/"))).toContain("/items/5");
    expect(fmts.banner(makeCell(null))).toBe("---");
    expect(String(fmts.banner(makeCell({ product_id: 7, name: "pic", extention: "jpg" })))).toContain("/storage/products/7/thumbnail/pic.jpg");
    expect(String(fmts.image(makeCell("/img/a.png"), { source: "absoloute", isLink: true }))).toContain("<img");
    expect(fmts.image(makeCell("javascript:alert(1)"))).toBe("---");
  });

  it("supports provider_view hook, deterministic auto_increment, and Jalali formatters", () => {
    const fmts = createBuiltinFormatters(() =>
      makeCtx({
        currentPage: 2,
        pageSize: 10,
        hooks: { provider_view: (c) => `hook:${String(c.getValue())}` },
      })
    );
    expect(fmts.provider_view(makeCell("ali"))).toBe("hook:ali");

    const cell = makeCell(null);
    expect(fmts.auto_increment(cell)).toBe("11");
    expect(fmts.auto_increment(cell)).toBe("11");

    expect(fmts.jalali_date(makeCell("2024-03-20"))).toBe("1403/01/01");
    expect(fmts.jalali_datetime(makeCell("2024-03-20T08:30:00Z"), { timeZone: "UTC" })).toBe("08:30 - 1403/01/01");
    expect(fmts.jalali_date(makeCell("invalid"))).toBe("---");
  });

  it("evaluates operation conditions and renders dropdown/inline operations", () => {
    const onAction = vi.fn();
    const onCopy = vi.fn();
    const fmts = createBuiltinFormatters(() => makeCtx({ onAction, onCopy }));

    expect(
      evaluateOperationConditions(
        { type: "button", conditional_column: ["status"], conditional_value: ["active"], conditional_type: "equal" },
        { status: "active" }
      )
    ).toBe(true);
    expect(
      evaluateOperationConditions(
        { type: "button", multiple_conditional_type: [{ conditional_column: ["status"], conditional_value: ["deleted"], conditional_type: "not_equal" }] },
        { status: "active" }
      )
    ).toBe(true);

    const cell = makeCell(1, { id: 1, status: "active", slug: "item 1" });
    const node = fmts.operations(cell, {
      view: "dropdown",
      items: {
        a: { type: "toggleStatus", item: "status", values: ["active", "inactive"], title: ["Disable", "Enable"], class: ["warning", "success"] },
        a2: { type: "toggleStatusElse", item: "status", value: "active", value_back: "archived", title: ["Archive", "Restore"], class: ["info", "secondary"] },
        b: { type: "copy_to_clipboard_link", column: "slug", route: "/p/{id}" },
        c: { type: "delete", title: "Delete" },
        d: { type: "button", title: "Visit", route: "/view/{id}", class: "primary" },
        e: { type: "button", title: "Ping", class: "secondary" },
        f: { type: "recursiveInlineTable", title: "Items", route: "/items/{id}", class: "info" },
        g: { type: "confirmation_call_route", title: "Approve", route: "/approve/{id}", class: "success" },
        h: { type: "confirmation_call_form", title: "Assign", route: "/assign/{id}", class: "warning", form_params: { note: { type: "text" } } },
        i: { type: "toggle_modal", id: "my-modal", title: "Modal", class: "dark" },
        j: { type: "show_custom_popup", attribute: "select", message_title: "Pick", options: "1/One", route: "/pick/{id}", class: "primary" },
      },
    }) as HTMLElement;

    expect(node.querySelector(".toggle_dropdown")).not.toBeNull();
    const btns = node.querySelectorAll("button");
    expect(btns.length).toBeGreaterThanOrEqual(8);
    (node.querySelector(".copyToClipboardLink") as HTMLButtonElement).click();
    expect(onCopy).toHaveBeenCalledWith("https://example.test/p/item_1");
    (node.querySelector(".tm-op-delete") as HTMLButtonElement).click();
    (node.querySelector(".recursiveInlineTable") as HTMLButtonElement).click();
    expect(onAction).toHaveBeenCalledTimes(2);
  });

  it("calculates RTL/LTR dropdown position and collapse card view", () => {
    const posLtr = calculateDropdownMenuPosition({
      toggleRect: { left: 20, right: 60, top: 750, bottom: 780 },
      menuRect: { width: 160, height: 150 },
      viewportWidth: 800,
      viewportHeight: 800,
      isRtl: false,
    });
    expect(posLtr.top).toBeLessThan(750);
    expect(posLtr.left).toBeGreaterThanOrEqual(8);

    const posRtl = calculateDropdownMenuPosition({
      toggleRect: { left: 20, right: 60, top: 20, bottom: 50 },
      menuRect: { width: 160, height: 100 },
      viewportWidth: 800,
      viewportHeight: 800,
      isRtl: true,
    });
    expect(posRtl.left).toBe(20);

    expect(
      convertViewportPositionToContainingBlock({
        position: { left: 100, top: 100 },
        containingBlockRect: { left: 20, top: 10 },
        containingBlockClientLeft: 1,
        containingBlockClientTop: 1,
      })
    ).toEqual({ left: 79, top: 89 });

    const onRowSelectToggle = vi.fn();
    const onCardEditOpen = vi.fn();
    const fakeRow: TabulatorRowLike = {
      getData: () => ({ id: 5, name: "Ali" }),
      getIndex: () => 5,
      getElement: () => document.createElement("div"),
      getCell: () => undefined,
      isSelected: () => true,
      select: vi.fn(),
      deselect: vi.fn(),
    };
    const collapseFmt = createGridViewCollapseFormatter({
      getTabulator: () => ({
        destroy: vi.fn(),
        getRows: () => [fakeRow],
        getColumns: () => [
          { getField: () => "id", getDefinition: () => ({ field: "id", tmHelperId: true, title: "ID" }) },
          { getField: () => "name", getDefinition: () => ({ field: "name", title: "Name", editor: "input" }) },
        ],
        getColumn: (f: string) => ({
          getField: () => f,
          getDefinition: () => (f === "name" ? { field: "name", title: "Name", editor: "input" } : { field: f }),
        }),
      }),
      hasSelection: () => true,
      onRowSelectToggle,
      onCardEditOpen,
    });
    const card = collapseFmt([
      { field: "id", title: "ID", value: 5 },
      { field: "name", title: "Name", value: "Ali" },
    ]) as HTMLElement;
    expect(card.querySelector(".collapse-row-selection")).not.toBeNull();
    (card.querySelector(".collapse-edit-btn") as HTMLButtonElement).click();
    expect(onCardEditOpen).toHaveBeenCalledWith(fakeRow, "name", "Name", "Ali");
  });
});
