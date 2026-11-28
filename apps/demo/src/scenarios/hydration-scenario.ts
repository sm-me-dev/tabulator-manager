import { TabulatorFull as Tabulator } from "tabulator-tables";
import {
  createTableManager,
  type TableColumn,
  type TableManagerInstance,
  type TabulatorConstructor,
} from "@tabulator-manager/core";
import type { DemoContext } from "./shared.js";

const TabCtor = Tabulator as unknown as TabulatorConstructor;

const HYDRATED_COLUMNS: TableColumn[] = [
  { title: "ID", field: "id", width: 70, headerSort: true },
  { title: "Service Name", field: "name", type: "text", formatter: "plaintext" },
  { title: "Region", field: "region", type: "select", formatter: "lable_status" },
  { title: "Uptime %", field: "uptime", type: "range_number", formatter: "progress" },
  { title: "Healthy", field: "healthy", formatter: "boolean_status", formatterParams: { trueLabel: "Healthy", falseLabel: "Degraded" } },
];

const SERVER_HYDRATED_SLICE = {
  data: [
    { id: 4, name: "Ledger Writer EU", region: "eu", uptime: 99, healthy: true },
    { id: 5, name: "Search Indexer AP", region: "ap", uptime: 71, healthy: true },
    { id: 6, name: "Billing Webhook Worker", region: "us", uptime: 28, healthy: false },
  ],
  meta: { current_page: 2, per_page: 3, total: 18, last_page: 6, from: 4, to: 6 },
  choices: {
    region: [
      { id: "us", text: "US-East", title: "US-East", className: "primary" },
      { id: "eu", text: "EU-Central", title: "EU-Central", className: "info" },
      { id: "ap", text: "AP-South", title: "AP-South", className: "success" },
    ],
  },
};

const FULL_LOCAL_DATASET = Array.from({ length: 12 }, (_, idx) => ({
  id: idx + 1,
  name: `Local Node #${idx + 1}`,
  region: ["us", "eu", "ap"][idx % 3],
  uptime: [99, 88, 72, 29, 95, 64][idx % 6],
  healthy: idx % 4 !== 3,
}));

export function initHydrationScenario(ctx: DemoContext): () => void {
  const host = document.getElementById("hydration-table-host");
  const modeLabel = document.getElementById("hydration-mode-status");
  const lifecycleCountEl = document.getElementById("hydration-mount-count");
  const btnServerSlice = document.getElementById("btn-hydrate-server-slice");
  const btnLocalData = document.getElementById("btn-hydrate-local");
  const btnRemount = document.getElementById("btn-hydrate-remount");
  const esmHost = document.getElementById("esm-table-host");

  let mountCount = 0;
  let currentMode: "server-hydrated" | "local" = "server-hydrated";
  let hydrationMgr: TableManagerInstance | null = null;
  let esmMgr: TableManagerInstance | null = null;

  const mountHydratedTable = (mode: "server-hydrated" | "local") => {
    currentMode = mode;
    hydrationMgr?.destroy();
    hydrationMgr = null;

    if (!host) return;
    mountCount += 1;
    if (lifecycleCountEl) lifecycleCountEl.textContent = String(mountCount);

    if (mode === "server-hydrated") {
      hydrationMgr = createTableManager({
        element: host,
        Tabulator: TabCtor,
        tableId: "hydrated_slice",
        columns: HYDRATED_COLUMNS,
        initialResponse: SERVER_HYDRATED_SLICE,
        paginationDataMode: "server-hydrated",
        syncUrl: false,
        persistSession: false,
        showToolbar: true,
        showBadges: true,
        showPagination: true,
        onError: () => ctx.notify("error", "Hydrated slice page requests remain disabled without ajaxUrl."),
      });
      if (modeLabel) {
        modeLabel.textContent = "Server-Hydrated Page 2 of 6 (3 rows preserved intact, zero AJAX requests)";
      }
    } else {
      hydrationMgr = createTableManager({
        element: host,
        Tabulator: TabCtor,
        tableId: "hydrated_local",
        columns: HYDRATED_COLUMNS,
        data: FULL_LOCAL_DATASET,
        paginationDataMode: "local",
        defaultPageSize: 4,
        pageSizeOptions: [4, 8, 12],
        syncUrl: false,
        persistSession: false,
        showToolbar: true,
        showBadges: true,
        showPagination: true,
      });
      if (modeLabel) {
        modeLabel.textContent = "Full Local Dataset (12 rows, paginated/sorted/filtered in browser, zero AJAX)";
      }
    }
  };

  mountHydratedTable("server-hydrated");

  btnServerSlice?.addEventListener("click", () => mountHydratedTable("server-hydrated"));
  btnLocalData?.addEventListener("click", () => mountHydratedTable("local"));
  btnRemount?.addEventListener("click", () => {
    mountHydratedTable(currentMode);
    ctx.notify("info", `Tore down and cleanly remounted hydration instance (#${mountCount}).`);
  });

  if (esmHost) {
    esmMgr = createTableManager({
      element: esmHost,
      Tabulator: TabCtor,
      tableId: "modern_esm_sample",
      syncUrl: false,
      persistSession: false,
      showToolbar: true,
      showBadges: true,
      showPagination: true,
      defaultPageSize: 4,
      columns: [
        { title: "#", field: "id", formatter: "auto_increment", width: 55 },
        { title: "Package", field: "pkg", type: "text", formatter: "plaintext" },
        { title: "Format", field: "format", type: "select", formatter: "plaintext" },
        { title: "Coverage %", field: "cov", type: "range_number", formatter: "progress" },
      ],
      data: [
        { id: 1, pkg: "@tabulator-manager/core", format: "ESM (.mjs)", cov: 98 },
        { id: 2, pkg: "@tabulator-manager/core", format: "CJS (.cjs)", cov: 98 },
        { id: 3, pkg: "@tabulator-manager/core", format: "IIFE (.global.js)", cov: 98 },
        { id: 4, pkg: "@tabulator-manager/core", format: "Types (.d.ts)", cov: 100 },
        { id: 5, pkg: "tabulator-manager/laravel", format: "Composer PSR-4", cov: 96 },
      ],
    });
  }

  return () => {
    hydrationMgr?.destroy();
    esmMgr?.destroy();
  };
}
