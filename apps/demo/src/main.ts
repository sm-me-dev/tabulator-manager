import "tabulator-tables/dist/css/tabulator_midnight.min.css";
import "@tabulator-manager/core/style.css";
import "./style.css";

import { initMocks } from "./mocks/browser.js";
import { TransportCoordinator, type TransportState } from "./transport/health-checker.js";
import type { DemoContext } from "./scenarios/shared.js";
import { initHydrationScenario } from "./scenarios/hydration-scenario.js";
import { initMultiTableScenario, type MultiTableHandles } from "./scenarios/multi-table-scenario.js";
import { initJalaliRtlScenario } from "./scenarios/jalali-rtl-scenario.js";
import { initFormattersScenario } from "./scenarios/formatters-scenario.js";
import { initOperationsScenario } from "./scenarios/operations-scenario.js";
import { initLifecycleErrorsScenario } from "./scenarios/lifecycle-errors-scenario.js";

const transport = new TransportCoordinator();
let currentHistoryMode: "push" | "replace" = "push";
let unsavedEditActive = false;

const SCENARIO_HASHES = [
  "#scenario-hydration",
  "#scenario-multi-table",
  "#scenario-jalali-rtl",
  "#scenario-formatters",
  "#scenario-operations",
  "#scenario-lifecycle-errors",
];

function showToast(type: "success" | "error" | "info" | "warning", message: string) {
  const container = document.getElementById("demo-toast-region");
  if (!container) return;
  const el = document.createElement("div");
  const colorMap: Record<typeof type, string> = {
    success: "bg-emerald-950/90 border-emerald-500/50 text-emerald-200",
    error: "bg-rose-950/90 border-rose-500/50 text-rose-200",
    warning: "bg-amber-950/90 border-amber-500/50 text-amber-200",
    info: "bg-indigo-950/90 border-indigo-500/50 text-indigo-200",
  };
  el.className = `px-3.5 py-2.5 rounded-lg border text-xs shadow-xl backdrop-blur ${colorMap[type]}`;
  el.textContent = message;
  container.appendChild(el);
  window.setTimeout(() => el.remove(), 4000);
}

function initNavigation() {
  const links = document.querySelectorAll<HTMLAnchorElement>(".scenario-nav-link");
  const highlightActive = () => {
    const activeHash = SCENARIO_HASHES.includes(window.location.hash)
      ? window.location.hash
      : "#scenario-multi-table";
    links.forEach((link) => {
      const target = link.getAttribute("href");
      if (target === activeHash) {
        link.classList.add("bg-indigo-600/20", "text-indigo-300", "border-indigo-500/40");
        link.classList.remove("text-gray-400", "border-transparent");
      } else {
        link.classList.remove("bg-indigo-600/20", "text-indigo-300", "border-indigo-500/40");
        link.classList.add("text-gray-400", "border-transparent");
      }
    });
  };
  highlightActive();
  window.addEventListener("hashchange", highlightActive);
}

function initTransportBar(
  onReloadAll: () => Promise<void>,
  onHistoryModeChange: (mode: "push" | "replace") => void
) {
  const badge = document.getElementById("transport-badge")!;
  const badgeDot = document.getElementById("badge-dot")!;
  const badgeText = document.getElementById("badge-text")!;
  const btnMock = document.getElementById("btn-source-mock")!;
  const btnLive = document.getElementById("btn-source-live")!;
  const btnReprobe = document.getElementById("btn-reprobe")!;
  const backendInput = document.getElementById("backend-url-input") as HTMLInputElement | null;
  const applyBackendBtn = document.getElementById("btn-apply-backend-url");
  const historyToggle = document.getElementById("toggle-history-mode");
  const historyLabel = document.getElementById("current-history-mode");

  if (backendInput) {
    backendInput.value = transport.getState().renderUrl;
  }

  transport.subscribe((state: TransportState) => {
    if (state.dataSource === "live" && state.status === "live_active") {
      badgeDot.className = "w-2 h-2 rounded-full bg-emerald-400";
      badgeText.textContent = `Live Laravel API (${state.responseTimeMs ?? "<50"}ms)`;
      badge.className =
        "inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium bg-emerald-950/50 border border-emerald-500/40 text-emerald-300";
    } else if (state.dataSource === "live") {
      badgeDot.className = "w-2 h-2 rounded-full bg-rose-400";
      badgeText.textContent = "Live selected — backend unreachable (no silent mock fallback)";
      badge.className =
        "inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium bg-rose-950/50 border border-rose-500/40 text-rose-300";
    } else if (state.status === "live_active") {
      badgeDot.className = "w-2 h-2 rounded-full bg-emerald-400";
      badgeText.textContent = `MSW Mock active • Live API ready (${state.responseTimeMs ?? "<50"}ms)`;
      badge.className =
        "inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium bg-indigo-950/50 border border-indigo-500/40 text-indigo-200";
    } else {
      badgeDot.className = "w-2 h-2 rounded-full bg-amber-400 animate-pulse";
      badgeText.textContent = "MSW Mock active (Live Render unreachable/waking)";
      badge.className =
        "inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium bg-amber-950/40 border border-amber-500/40 text-amber-200";
    }

    if (state.dataSource === "mock") {
      btnMock.className = "px-2.5 py-1 text-xs font-medium rounded-md bg-indigo-600 text-white shadow-sm";
      btnLive.className = "px-2.5 py-1 text-xs font-medium rounded-md text-gray-400 hover:text-gray-200";
    } else {
      btnLive.className = "px-2.5 py-1 text-xs font-medium rounded-md bg-emerald-600 text-white shadow-sm";
      btnMock.className = "px-2.5 py-1 text-xs font-medium rounded-md text-gray-400 hover:text-gray-200";
    }
  });

  const switchTransport = (target: "mock" | "live") => {
    if (unsavedEditActive) {
      showToast("warning", "Finish or cancel your active inline edit before switching transports.");
      return;
    }
    transport.setDataSource(target);
    void onReloadAll();
    showToast(
      "info",
      target === "live"
        ? "Switched to Live Laravel transport (preserving current table query state)."
        : "Switched to MSW Mock transport (preserving current table query state)."
    );
  };

  btnMock.addEventListener("click", () => switchTransport("mock"));
  btnLive.addEventListener("click", () => switchTransport("live"));

  btnReprobe.addEventListener("click", () => {
    badgeText.textContent = "Probing backend health...";
    void transport.checkHealth();
  });

  applyBackendBtn?.addEventListener("click", () => {
    if (backendInput?.value) {
      transport.setRenderUrl(backendInput.value);
      showToast("info", `Updated live backend endpoint to ${backendInput.value.trim()}`);
    }
  });

  historyToggle?.addEventListener("click", () => {
    currentHistoryMode = currentHistoryMode === "replace" ? "push" : "replace";
    if (historyLabel) {
      historyLabel.textContent = currentHistoryMode === "push" ? "pushState" : "replaceState";
    }
    onHistoryModeChange(currentHistoryMode);
  });
}

async function bootstrap() {
  await initMocks();
  void transport.start();

  let multiHandles: MultiTableHandles | null = null;

  const ctx: DemoContext = {
    transport,
    getHistoryMode: () => currentHistoryMode,
    onUrlChanged: () => {},
    notify: showToast,
    setUnsavedEdit: (active) => {
      unsavedEditActive = active;
    },
    hasUnsavedEdit: () => unsavedEditActive,
  };

  initHydrationScenario(ctx);
  multiHandles = initMultiTableScenario(ctx);
  const jalaliHandles = initJalaliRtlScenario(ctx);
  initFormattersScenario(ctx);
  const opsHandles = initOperationsScenario(ctx);
  initLifecycleErrorsScenario(ctx);

  initNavigation();
  initTransportBar(
    async () => {
      await Promise.all([
        multiHandles?.reloadAll(),
        jalaliHandles.reload(),
        opsHandles.reload(),
      ]);
    },
    (mode) => {
      multiHandles?.applyHistoryMode(mode);
    }
  );

  document.documentElement.dataset.demoReady = "true";
}

void bootstrap();
