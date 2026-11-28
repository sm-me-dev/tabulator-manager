import { TabulatorFull as Tabulator } from "tabulator-tables";
import {
  createTableManager,
  type TableManagerInstance,
  type TabulatorConstructor,
} from "@tabulator-manager/core";
import { apiMutate, createApiFetcher, type DemoContext } from "./shared.js";

const TabCtor = Tabulator as unknown as TabulatorConstructor;

export function initOperationsScenario(ctx: DemoContext): { reload: () => Promise<void>; destroy: () => void } {
  const host = document.getElementById("operations-table-container");
  const lastEventEl = document.getElementById("operations-last-event");
  const resetBtn = document.getElementById("btn-reset-demo-data");
  const refreshBtn = document.getElementById("btn-refresh-ops-table");

  const logOp = (msg: string) => {
    if (lastEventEl) lastEventEl.textContent = msg;
  };

  let opsMgr: TableManagerInstance | null = null;

  if (host) {
    opsMgr = createTableManager({
      element: host,
      Tabulator: TabCtor,
      tableId: "ops_orders",
      baseUrl: ctx.transport.getBaseUrl() || "https://example.test",
      defaultPageSize: 5,
      pageSizeOptions: [5, 10, 20],
      syncUrl: false,
      persistSession: false,
      showToolbar: true,
      showBadges: true,
      showPagination: true,
      fetcher: createApiFetcher(ctx.transport, "/api/orders", "orders"),
      columns: [
        { title: "ID", field: "id", width: 65, tmHelperId: true, headerSort: true },
        { title: "Order #", field: "order_number", type: "text", formatter: "plaintext", headerSort: true },
        { title: "Customer (Editable)", field: "customer", type: "text", editor: "input", formatter: "plaintext", headerSort: true },
        { title: "Amount (Editable)", field: "amount", type: "range_price", editor: "number", formatter: "plaintext", headerSort: true },
        { title: "Status", field: "status", type: "select", formatter: "lable_status", headerSort: true },
        {
          title: "Urgent",
          field: "is_urgent",
          formatter: "boolean_status",
          formatterParams: { trueLabel: "فوری", falseLabel: "عادی" },
          width: 95,
        },
        {
          title: "Operations",
          field: "operations",
          headerSort: false,
          width: 310,
          formatter: "operations",
          formatterParams: {
            items: [
              {
                type: "toggleStatus",
                item: "is_urgent",
                values: [true, false],
                title: ["Urgent✓", "Normal"],
                class: ["warning", "secondary"],
                confirmation: false,
              },
              {
                type: "recursiveInlineTable",
                title: "Items",
                class: "info",
                route: "/api/orders/{id}/items",
              },
              {
                type: "confirmation_call_route",
                title: "Advance",
                class: "success",
                route: "/api/orders/{id}/action?action=advance_status",
                confirmation_message: "تغییر وضعیت این سفارش ثبت شود؟",
                conditional_column: ["locked"],
                conditional_value: [false],
                conditional_type: "equal",
              },
              {
                type: "show_custom_popup",
                title: "Approve Popup",
                message_title: "تایید سفارش",
                class: "primary",
                isInDropDown: true,
                conditional_column: ["status"],
                conditional_value: ["cancelled"],
                conditional_type: "not_equal",
              },
              {
                type: "copy_to_clipboard_link",
                title: "Copy URL",
                route: "/orders/{id}",
                isInDropDown: true,
              },
              {
                type: "delete",
                title: "Delete",
                confirmation_message: "آیا از حذف این سفارش اطمینان دارید؟",
                isInDropDown: true,
              },
            ],
          },
        },
      ],
      onCellEdit: async ({ rowId, field, newValue }) => {
        ctx.setUnsavedEdit(true);
        try {
          const res = await apiMutate(ctx.transport, `/api/orders/${rowId}`, "PATCH", { field, value: newValue });
          logOp(`PATCH /api/orders/${rowId} (${field}=${String(newValue)}) succeeded.`);
          return (res.data.data as Record<string, unknown>) ?? { [field]: newValue };
        } finally {
          ctx.setUnsavedEdit(false);
        }
      },
      onToggle: async ({ rowId }) => {
        const res = await apiMutate(ctx.transport, `/api/orders/${rowId}/toggle`, "POST", { action: "toggle_urgent" });
        logOp(`Toggled urgent flag for order #${rowId}.`);
        return (res.data.data as Record<string, unknown>) ?? {};
      },
      onAction: async ({ rowId }) => {
        const res = await apiMutate(ctx.transport, `/api/orders/${rowId}/action`, "POST", { action: "advance_status" });
        logOp(`Executed advance_status on order #${rowId} (status -> ${String((res.data.data as Record<string, unknown>)?.status)}).`);
      },
      onCustomPopup: ({ row, rowId, modalBody, close }) => {
        const wrapper = document.createElement("div");
        wrapper.className = "space-y-3 text-xs";
        wrapper.innerHTML = `<p>Approve order <strong>${String(row.order_number ?? rowId)}</strong> for customer <em>${String(row.customer ?? "")}</em>?</p>`;
        const noteInput = document.createElement("input");
        noteInput.type = "text";
        noteInput.placeholder = "Optional approval note...";
        noteInput.className = "tm-input w-full";
        const approveBtn = document.createElement("button");
        approveBtn.type = "button";
        approveBtn.className = "tm-btn tm-btn-success";
        approveBtn.textContent = "Confirm Approval";
        approveBtn.addEventListener("click", async () => {
          try {
            await apiMutate(ctx.transport, `/api/orders/${rowId}/action`, "POST", {
              action: "approve_popup",
              note: noteInput.value,
            });
            close();
            await opsMgr?.refresh();
            logOp(`Approved order #${rowId} via custom popup.`);
            ctx.notify("success", `Order #${rowId} approved and refreshed.`);
          } catch (err) {
            ctx.notify("error", err instanceof Error ? err.message : "Approval failed");
          }
        });
        wrapper.append(noteInput, approveBtn);
        modalBody.appendChild(wrapper);
      },
      onRecursiveTable: ({ parentId }) => ({
        tableId: `order_items_${parentId}`,
        defaultPageSize: 5,
        showToolbar: true,
        showBadges: true,
        showPagination: true,
        fetcher: createApiFetcher(ctx.transport, `/api/orders/${parentId}/items`, `order_items_${parentId}`),
        columns: [
          { title: "SKU", field: "sku", type: "text", formatter: "plaintext", headerSort: true },
          { title: "Product", field: "product_name", type: "text", formatter: "plaintext", headerSort: true },
          { title: "Qty", field: "qty", type: "range_number", formatter: "plaintext", headerSort: true },
          { title: "Unit Price", field: "unit_price", type: "range_price", formatter: "plaintext", headerSort: true },
          { title: "Line Total", field: "line_total", type: "range_price", formatter: "plaintext", headerSort: true },
          { title: "Fulfilled", field: "fulfilled", formatter: "boolean_status", formatterParams: { trueLabel: "بله", falseLabel: "خیر" } },
        ],
      }),
      onDelete: async ({ rowId }) => {
        await apiMutate(ctx.transport, `/api/orders/${rowId}`, "DELETE");
        logOp(`Deleted order #${rowId} via DELETE /api/orders/${rowId}.`);
      },
      onNotify: ({ type, message }) => ctx.notify(type, message),
      onError: (err) => {
        if (err.category !== "aborted") {
          ctx.notify("error", err.message);
        }
      },
    });
  }

  refreshBtn?.addEventListener("click", () => {
    void opsMgr?.refresh().then(() => logOp("Refreshed operational orders from active transport."));
  });

  resetBtn?.addEventListener("click", () => {
    void apiMutate(ctx.transport, "/api/demo/reset", "POST")
      .then(async () => {
        await opsMgr?.reset();
        logOp("Reset dataset back to 65 users & 50 orders.");
        ctx.notify("success", "Demo dataset restored to initial seed.");
      })
      .catch((err) => ctx.notify("error", err instanceof Error ? err.message : "Reset failed"));
  });

  return {
    reload: async () => {
      await opsMgr?.refresh();
    },
    destroy: () => {
      opsMgr?.destroy();
    },
  };
}
