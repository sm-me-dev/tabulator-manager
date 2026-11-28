import { describe, it, expect, vi, afterEach } from "vitest";
import {
  applyStateToHeaderWidgets,
  collectHeaderFilterState,
  mountHeaderFilterWidget,
  resolveColumnChoices,
  type HeaderFilterWidgetHandle,
} from "../src/index.js";

describe("header-filters & dynamic choice resolution", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("resolves static, response map, distinct, legacy, relation, boolean_list, and list_lookup choices", () => {
    expect(
      resolveColumnChoices({ field: "role", title: "Role" }, { choices: { role: [{ id: "admin", text: "Admin" }] } })
    ).toEqual([{ id: "admin", text: "Admin", className: undefined }]);

    expect(
      resolveColumnChoices(
        { field: "city", title: "City", extra_feature: { distinct: true } },
        { city_distinc: [{ city: "Tehran" }] }
      )
    ).toEqual([{ id: "Tehran", text: "Tehran" }]);

    expect(
      resolveColumnChoices(
        { field: "cat", title: "Cat", extra_feature: { distinct: false } },
        { cat_choices: [{ id: 5, title: "Books" }] }
      )
    ).toEqual([{ id: 5, text: "Books" }]);

    expect(
      resolveColumnChoices(
        { field: "tags", title: "Tags", formatter: "relation_list_number", formatterParams: { column: "name" } },
        { tags: [{ id: 2, name: "Hot" }] }
      )
    ).toEqual([{ id: 2, text: "2 : Hot" }]);

    expect(
      resolveColumnChoices(
        { field: "flags", title: "Flags", formatter: "boolean_list", formatterParams: { columns: { vip: "VIP" } } },
        {}
      )
    ).toEqual([{ id: "vip", text: "VIP" }]);

    expect(
      resolveColumnChoices(
        { field: "kind", title: "Kind", formatter: "list_lookup", formatterParams: { list: { a: { title: "A" }, default: "-" } } },
        {}
      )
    ).toEqual([{ id: "a", text: "A" }]);
  });

  it("mounts text, range_number, range_price, range_date, and multi-select header filters", () => {
    const onCommit = vi.fn();
    const onValidationError = vi.fn();
    const widgets = new Map<string, HeaderFilterWidgetHandle>();

    // 1. range_number
    const numHost = document.createElement("div");
    const numWidget = mountHeaderFilterWidget({
      column: { field: "score", title: "Score", type: "range_number" },
      hostEl: numHost,
      initialFilters: [{ field: "score", operator: "between", value: "10,90" }],
      response: {},
      rtl: false,
      onCommit,
      onValidationError,
    });
    widgets.set("score", numWidget);
    const minInp = numHost.querySelector(".tm-range-min") as HTMLInputElement;
    const maxInp = numHost.querySelector(".tm-range-max") as HTMLInputElement;
    expect(minInp.value).toBe("10");
    expect(maxInp.value).toBe("90");
    // Inverted range error
    minInp.value = "100";
    maxInp.value = "20";
    minInp.dispatchEvent(new Event("change"));
    expect(onValidationError).toHaveBeenCalled();

    // 2. range_price
    const priceHost = document.createElement("div");
    const priceWidget = mountHeaderFilterWidget({
      column: { field: "amount", title: "Amount", type: "range_price" },
      hostEl: priceHost,
      initialFilters: [{ field: "amount", operator: ">=", value: "500" }],
      response: {},
      rtl: false,
      onCommit,
      onValidationError,
    });
    widgets.set("amount", priceWidget);
    expect((priceHost.querySelector(".pri-input") as HTMLInputElement).value).toContain("500");
    (priceHost.querySelector(".pri-input") as HTMLInputElement).click();
    (priceHost.querySelector(".pri-to-input") as HTMLInputElement).value = "2000";
    (priceHost.querySelector(".pri-submit-btn") as HTMLButtonElement).click();
    expect(onCommit).toHaveBeenCalled();
    (priceHost.querySelector(".pri-clear-btn") as HTMLButtonElement).click();
    expect(priceWidget.readFilters().rules).toEqual([]);

    // 3. range_date
    const dateHost = document.createElement("div");
    const dateWidget = mountHeaderFilterWidget({
      column: { field: "created_at", title: "Date", type: "range_date" },
      hostEl: dateHost,
      initialFilters: [{ field: "created_at", operator: "=", value: "1403/01/01 تا 1403/06/30" }],
      response: {},
      rtl: true,
      onCommit,
      onValidationError,
    });
    widgets.set("created_at", dateWidget);
    expect(dateWidget.readFilters().rules[0].value).toBe("1403/01/01 تا 1403/06/30");

    // 4. select2 multi
    const selHost = document.createElement("div");
    const selWidget = mountHeaderFilterWidget({
      column: {
        field: "status",
        title: "Status",
        type: "select2",
        choices: [
          { id: "active", text: "Active" },
          { id: "pending", text: "Pending" },
        ],
      },
      hostEl: selHost,
      initialFilters: [{ field: "status", operator: "in", value: "active,pending" }],
      response: {},
      rtl: false,
      onCommit,
      onValidationError,
    });
    widgets.set("status", selWidget);
    expect(selWidget.readFilters().rules).toEqual([{ field: "status", operator: "in", value: "active,pending" }]);

    // Collect & sync
    minInp.value = "0";
    maxInp.value = "50";
    const collected = collectHeaderFilterState(widgets);
    expect(collected.errors).toEqual([]);
    expect(collected.filters.some((f) => f.field === "score" && f.value === "0")).toBe(true);

    applyStateToHeaderWidgets(widgets, { page: 1, size: 20, sort: [], filters: [] });
    expect(minInp.value).toBe("");

    // Single select, text filter, updateChoices, and invalid price inputs
    const textHost = document.createElement("div");
    const textW = mountHeaderFilterWidget({
      column: { field: "title", title: "Title", type: "text" },
      hostEl: textHost,
      initialFilters: [{ field: "title", operator: "contains", value: "hi" }],
      response: {},
      rtl: false,
      onCommit,
      onValidationError,
    });
    const tInp = textHost.querySelector("input") as HTMLInputElement;
    expect(tInp.value).toBe("hi");
    tInp.value = "hello";
    tInp.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(textW.readFilters().rules).toEqual([{ field: "title", operator: "contains", value: "hello" }]);
    textW.destroy();

    const singleSelHost = document.createElement("div");
    const singleSel = mountHeaderFilterWidget({
      column: { field: "role", title: "Role", type: "select" },
      hostEl: singleSelHost,
      initialFilters: [{ field: "role", operator: "=", value: "admin" }],
      response: { role_choices: [{ id: "admin", title: "Admin" }, { id: "user", title: "User" }] },
      rtl: false,
      onCommit,
      onValidationError,
    });
    singleSel.updateChoices?.({ choices: { role: [{ id: "admin", text: "Admin" }, { id: "ops", text: "Ops" }] } });
    const selEl = singleSelHost.querySelector("select") as HTMLSelectElement;
    selEl.value = "ops";
    selEl.dispatchEvent(new Event("change"));
    expect(singleSel.readFilters().rules).toEqual([{ field: "role", operator: "=", value: "ops" }]);
    singleSel.destroy();

    // Non-numeric range_number & inverted range_price
    minInp.value = "abc";
    minInp.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(onValidationError).toHaveBeenCalled();

    const pFrom = priceHost.querySelector(".pri-from-input") as HTMLInputElement;
    const pTo = priceHost.querySelector(".pri-to-input") as HTMLInputElement;
    pFrom.value = "500";
    pTo.value = "100";
    (priceHost.querySelector(".pri-submit-btn") as HTMLButtonElement).click();
    expect(onValidationError).toHaveBeenCalled();

    for (const w of widgets.values()) w.destroy();
  });
});
