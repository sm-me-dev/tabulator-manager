import { TabulatorFull as Tabulator } from "tabulator-tables";
import {
  classifyFetchError,
  createTableManager,
  type TableManagerInstance,
  type TableResponse,
  type TableState,
  type TabulatorConstructor,
} from "@tabulator-manager/core";
import type { DemoContext } from "./shared.js";

const TabCtor = Tabulator as unknown as TabulatorConstructor;

type LabMode = "normal" | "recover" | "fail422" | "fail403" | "malformed" | "slow-ok" | "empty";

export function initLifecycleErrorsScenario(ctx: DemoContext): () => void {
  const host = document.getElementById("lifecycle-errors-host");
  const diagFeed = document.getElementById("diagnostic-event-feed");
  const btnRecover = document.getElementById("btn-lab-recover");
  const btn422 = document.getElementById("btn-lab-422");
  const btn403 = document.getElementById("btn-lab-403");
  const btnMalformed = document.getElementById("btn-lab-malformed");
  const btnStaleRace = document.getElementById("btn-lab-stale-race");
  const btnEmpty = document.getElementById("btn-lab-empty");
  const btnManualRetry = document.getElementById("btn-lab-retry");

  let activeMode: LabMode = "normal";
  let extraQuery = "";

  const appendDiag = (line: string) => {
    if (!diagFeed) return;
    const item = document.createElement("div");
    item.className = "py-0.5 border-b border-[#1d222e] last:border-b-0";
    item.textContent = `[${new Date().toLocaleTimeString()}] ${line}`;
    diagFeed.prepend(item);
    while (diagFeed.children.length > 10) {
      diagFeed.lastElementChild?.remove();
    }
  };

  let labMgr: TableManagerInstance | null = null;

  if (host) {
    labMgr = createTableManager({
      element: host,
      Tabulator: TabCtor,
      tableId: "lifecycle_lab",
      syncUrl: false,
      persistSession: false,
      showToolbar: false,
      showBadges: true,
      showPagination: true,
      emptyMessage: "هیچ داده‌ای مطابق با جستجوی شما یافت نشد (Empty Placeholder).",
      columns: [
        { title: "ID", field: "id", width: 70 },
        { title: "Result Title", field: "title", formatter: "plaintext" },
        { title: "Status", field: "status", formatter: "plaintext", width: 140 },
      ],
      fetcher: async (_state: TableState, { signal, isRetry }) => {
        if (activeMode === "empty") {
          return {
            data: [],
            meta: { current_page: 1, per_page: 10, total: 0, last_page: 1 },
          };
        }
        if (activeMode === "normal") {
          return {
            data: [{ id: 1, title: "Healthy Ready Baseline", status: "ready" }],
            meta: { current_page: 1, per_page: 10, total: 1, last_page: 1 },
          };
        }

        const attemptParam = isRetry ? "&attempt=2" : "&attempt=1";
        const endpoint = ctx.transport.getEndpointUrl(
          `/api/fail-test?mode=${encodeURIComponent(activeMode)}${attemptParam}${extraQuery}`
        );
        const res = await fetch(endpoint, { signal, headers: { Accept: "application/json" } });

        let body: unknown;
        try {
          body = await res.json();
        } catch {
          throw classifyFetchError(new SyntaxError("Malformed JSON"), res.status || 200);
        }

        if (!res.ok) {
          throw classifyFetchError(new Error(`HTTP ${res.status}`), res.status, body);
        }

        return body as TableResponse;
      },
      onDiagnostic: (evt) => {
        appendDiag(`onDiagnostic(${evt.type}): ${JSON.stringify(evt.detail)}`);
      },
      onError: (err) => {
        appendDiag(`onError [${err.category} HTTP ${err.status}] retryable=${String(err.retryable)}: ${err.message}`);
      },
    });
  }

  btnRecover?.addEventListener("click", () => {
    activeMode = "recover";
    extraQuery = "";
    appendDiag("Triggered transient HTTP 500 (/api/fail-test?mode=recover&attempt=1). Click Retry next!");
    void labMgr?.refresh();
  });

  btn422?.addEventListener("click", () => {
    activeMode = "fail422";
    extraQuery = "";
    void labMgr?.refresh();
  });

  btn403?.addEventListener("click", () => {
    activeMode = "fail403";
    extraQuery = "";
    void labMgr?.refresh();
  });

  btnMalformed?.addEventListener("click", () => {
    activeMode = "malformed";
    extraQuery = "";
    void labMgr?.refresh();
  });

  btnStaleRace?.addEventListener("click", async () => {
    activeMode = "slow-ok";
    extraQuery = "&delay=450&tag=stale-slow-A";
    const slowPromise = labMgr?.refresh();
    await new Promise((r) => setTimeout(r, 25));
    extraQuery = "&delay=15&tag=fresh-fast-B";
    await labMgr?.refresh();
    await slowPromise;
    appendDiag("Stale Race finished: slower request A aborted, faster request B kept cleanly.");
  });

  btnEmpty?.addEventListener("click", () => {
    activeMode = "empty";
    extraQuery = "";
    void labMgr?.refresh();
  });

  btnManualRetry?.addEventListener("click", () => {
    void labMgr?.retry();
  });

  return () => {
    labMgr?.destroy();
  };
}
