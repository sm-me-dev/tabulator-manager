import { TabulatorFull as Tabulator } from "tabulator-tables";
import {
  createTableManager,
  readTableState,
  writeTableState,
  type HistoryMode,
  type TableManagerInstance,
  type TabulatorConstructor,
} from "@tabulator-manager/core";
import { createApiFetcher, type DemoContext } from "./shared.js";

const TabCtor = Tabulator as unknown as TabulatorConstructor;

export interface MultiTableHandles {
  reloadAll: () => Promise<void>;
  applyHistoryMode: (mode: HistoryMode) => void;
  refreshInspector: () => void;
  destroy: () => void;
}

export function initMultiTableScenario(ctx: DemoContext): MultiTableHandles {
  const usersHost = document.getElementById("users-table-container");
  const ordersHost = document.getElementById("orders-table-container");
  const usersBadge = document.getElementById("users-selection-summary");
  const ordersBadge = document.getElementById("orders-selection-summary");
  const scopeToggle = document.getElementById("btn-toggle-select-scope");
  const inspectorUrl = document.getElementById("inspector-url");
  const inspectorUsers = document.getElementById("inspector-users-state");
  const inspectorOrders = document.getElementById("inspector-orders-state");

  let selectScope: "page" | "allIds" = "page";
  let historyMode: HistoryMode = ctx.getHistoryMode();
  let usersMgr: TableManagerInstance | null = null;
  let ordersMgr: TableManagerInstance | null = null;

  const refreshInspector = () => {
    const full = `${window.location.search || "?"}${window.location.hash || ""}`;
    if (inspectorUrl) inspectorUrl.textContent = full;
    if (inspectorUsers) {
      inspectorUsers.textContent = JSON.stringify(readTableState("users", window.location.search), null, 2);
    }
    if (inspectorOrders) {
      inspectorOrders.textContent = JSON.stringify(readTableState("orders", window.location.search), null, 2);
    }
    ctx.onUrlChanged();
  };

  const mountUsers = () => {
    if (!usersHost) return;
    usersMgr?.destroy();
    usersMgr = createTableManager({
      element: usersHost,
      Tabulator: TabCtor,
      tableId: "users",
      locale: "en",
      defaultPageSize: 5,
      pageSizeOptions: [5, 10, 20],
      syncUrl: true,
      historyMode,
      persistSession: true,
      saveRowBy: "id",
      enableSelection: true,
      selectAllScope: selectScope,
      showToolbar: true,
      showBadges: true,
      showPagination: true,
      fetcher: createApiFetcher(ctx.transport, "/api/users", "users"),
      columns: [
        { title: "ID", field: "id", width: 55, tmHelperId: true, headerSort: true },
        { title: "Name", field: "name", type: "text", formatter: "plaintext", headerSort: true },
        { title: "Role", field: "role", type: "select", formatter: "lable_status", headerSort: true },
        { title: "Status", field: "status", type: "select2", formatter: "lable_status", headerSort: true },
        { title: "Score", field: "score", type: "range_number", formatter: "progress", headerSort: true },
        { title: "Jalali Date", field: "jalali_date", type: "range_date", formatter: "plaintext", headerSort: true },
      ],
      onStateChange: () => {
        if (usersMgr) refreshInspector();
      },
      onSelectionChange: (ids) => {
        if (usersBadge) usersBadge.textContent = `${ids.length} selected (${selectScope} scope)`;
      },
      onError: (err) => {
        if (err.category !== "aborted") {
          ctx.notify("error", `Users table: ${err.message}`);
        }
      },
    });
  };

  const mountOrders = () => {
    if (!ordersHost) return;
    ordersMgr?.destroy();
    ordersMgr = createTableManager({
      element: ordersHost,
      Tabulator: TabCtor,
      tableId: "orders",
      locale: "en",
      defaultPageSize: 5,
      pageSizeOptions: [5, 10, 20],
      syncUrl: true,
      historyMode,
      persistSession: true,
      saveRowBy: "id",
      enableSelection: true,
      selectAllScope: selectScope,
      showToolbar: true,
      showBadges: true,
      showPagination: true,
      fetcher: createApiFetcher(ctx.transport, "/api/orders", "orders"),
      columns: [
        { title: "ID", field: "id", width: 65, tmHelperId: true, headerSort: true },
        { title: "Order #", field: "order_number", type: "text", formatter: "plaintext", headerSort: true },
        { title: "Customer", field: "customer", type: "text", formatter: "plaintext", headerSort: true },
        { title: "Tier", field: "customer_tier", type: "select", formatter: "lable_status", headerSort: true },
        { title: "Amount", field: "amount", type: "range_price", formatter: "plaintext", headerSort: true },
        { title: "Status", field: "status", type: "select", formatter: "lable_status", headerSort: true },
        { title: "Date", field: "order_date", type: "range_date", formatter: "plaintext", headerSort: true },
      ],
      onStateChange: () => {
        if (ordersMgr) refreshInspector();
      },
      onSelectionChange: (ids) => {
        if (ordersBadge) ordersBadge.textContent = `${ids.length} selected`;
      },
      onError: (err) => {
        if (err.category !== "aborted") {
          ctx.notify("error", `Orders table: ${err.message}`);
        }
      },
    });
  };

  mountUsers();
  mountOrders();
  refreshInspector();

  scopeToggle?.addEventListener("click", () => {
    selectScope = selectScope === "page" ? "allIds" : "page";
    scopeToggle.textContent = `Select-All Scope: ${selectScope}`;
    mountUsers();
    mountOrders();
    ctx.notify("info", `Switched select-all scope to "${selectScope}".`);
  });

  document.getElementById("btn-users-filter-zero")?.addEventListener("click", () => {
    void usersMgr?.setState({
      page: 1,
      filters: [{ field: "score", operator: "=", value: "0" }],
    });
  });

  document.getElementById("btn-orders-combined-filter")?.addEventListener("click", () => {
    void ordersMgr?.setState({
      page: 1,
      filters: [
        { field: "status", operator: "in", value: "completed,processing" },
        { field: "amount", operator: ">=", value: "500" },
      ],
      sort: [{ field: "amount", dir: "desc" }],
    });
  });

  document.getElementById("btn-preserve-external-params")?.addEventListener("click", () => {
    const u = new URL(window.location.href);
    u.searchParams.set("view", "compact");
    u.searchParams.set("theme", "night");
    u.hash = "#scenario-multi-table";
    window.history.replaceState({}, "", u.toString());
    if (usersMgr) writeTableState("users", usersMgr.getState(), "replace");
    refreshInspector();
    ctx.notify("success", "Added ?view=compact&theme=night#scenario-multi-table without touching table state.");
  });

  document.getElementById("btn-history-back")?.addEventListener("click", () => window.history.back());
  document.getElementById("btn-history-forward")?.addEventListener("click", () => window.history.forward());

  document.getElementById("btn-copy-url")?.addEventListener("click", () => {
    void navigator.clipboard?.writeText(window.location.href).catch(() => {});
    ctx.notify("success", "Current deep link copied to clipboard.");
  });

  document.getElementById("btn-reset-url")?.addEventListener("click", () => {
    const clean = `${window.location.pathname}#scenario-multi-table`;
    window.history.replaceState({}, "", clean);
    void usersMgr?.reset();
    void ordersMgr?.reset();
    refreshInspector();
  });

  window.addEventListener("popstate", refreshInspector);
  window.addEventListener("hashchange", refreshInspector);

  return {
    reloadAll: async () => {
      await Promise.all([usersMgr?.refresh(), ordersMgr?.refresh()]);
      refreshInspector();
    },
    applyHistoryMode: (mode: HistoryMode) => {
      historyMode = mode;
      mountUsers();
      mountOrders();
      refreshInspector();
    },
    refreshInspector,
    destroy: () => {
      window.removeEventListener("popstate", refreshInspector);
      window.removeEventListener("hashchange", refreshInspector);
      usersMgr?.destroy();
      ordersMgr?.destroy();
    },
  };
}
