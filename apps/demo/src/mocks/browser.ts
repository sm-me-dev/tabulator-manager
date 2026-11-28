import { setupWorker } from "msw/browser";
import { handleMockRequest, handlers } from "./handlers.js";

export const worker = setupWorker(...handlers);

function isSameOriginApi(urlStr: string): boolean {
  try {
    const resolved = new URL(urlStr, window.location.href);
    return (
      resolved.origin === window.location.origin &&
      resolved.pathname.includes("/api/") &&
      !resolved.pathname.startsWith("/__offline")
    );
  } catch {
    return false;
  }
}

function installFetchInterceptorFallback(): void {
  const originalFetch = window.fetch;
  window.fetch = async function (input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (isSameOriginApi(urlStr)) {
      const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
      let bodyObj: Record<string, unknown> | undefined;
      if (init?.body && typeof init.body === "string") {
        try {
          bodyObj = JSON.parse(init.body) as Record<string, unknown>;
        } catch {
          bodyObj = undefined;
        }
      }
      const res = await handleMockRequest(urlStr, method, bodyObj);
      if (res.rawText !== undefined) {
        return new Response(res.rawText, { status: res.status, headers: { "Content-Type": "application/json" } });
      }
      return new Response(JSON.stringify(res.body), {
        status: res.status,
        headers: { "Content-Type": "application/json" },
      });
    }
    return originalFetch(input, init);
  };
}

export async function initMocks(): Promise<void> {
  try {
    if ("serviceWorker" in navigator) {
      // Prevent MSW's Firefox reload loop when a previous registration exists without an active controller
      if (!navigator.serviceWorker.controller) {
        const existingRegs = await navigator.serviceWorker.getRegistrations();
        if (existingRegs.length > 0) {
          await Promise.all(existingRegs.map((reg) => reg.unregister().catch(() => false)));
        }
      }
      await worker.start({
        onUnhandledRequest: "bypass",
        serviceWorker: {
          url: `${import.meta.env.BASE_URL}mockServiceWorker.js`,
        },
      });
      return;
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn("[demo] MSW Service Worker unavailable; enabling fetch interceptor:", err);
  }

  installFetchInterceptorFallback();
}
