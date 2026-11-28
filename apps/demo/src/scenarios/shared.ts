import {
  appendTableStateToParams,
  classifyFetchError,
  type TableResponse,
  type TableRow,
  type TableState,
} from "@tabulator-manager/core";
import type { TransportCoordinator } from "../transport/health-checker.js";

export interface DemoContext {
  transport: TransportCoordinator;
  getHistoryMode: () => "push" | "replace";
  onUrlChanged: () => void;
  notify: (type: "success" | "error" | "info" | "warning", message: string) => void;
  setUnsavedEdit: (active: boolean) => void;
  hasUnsavedEdit: () => boolean;
}

export function createApiFetcher<TRow extends TableRow = TableRow>(
  transport: TransportCoordinator,
  endpointPath: string,
  remoteTableId: string
) {
  return async (
    state: TableState,
    ctx: { signal: AbortSignal; isRetry: boolean }
  ): Promise<TableResponse<TRow>> => {
    const baseUrl = transport.getEndpointUrl(endpointPath);
    const url = new URL(baseUrl, window.location.href);
    appendTableStateToParams(url.searchParams, remoteTableId, state);

    const response = await fetch(url.toString(), {
      method: "GET",
      signal: ctx.signal,
      headers: { Accept: "application/json" },
    });

    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      const err = classifyFetchError(new SyntaxError("Invalid JSON payload"), response.status || 200);
      throw err;
    }

    if (!response.ok) {
      throw classifyFetchError(new Error(`HTTP ${response.status}`), response.status, body);
    }

    return body as TableResponse<TRow>;
  };
}

export async function apiMutate(
  transport: TransportCoordinator,
  endpointPath: string,
  method: "PATCH" | "POST" | "DELETE",
  payload?: Record<string, unknown>
): Promise<{ status: number; data: Record<string, unknown> }> {
  const url = transport.getEndpointUrl(endpointPath);
  const res = await fetch(url, {
    method,
    headers: {
      Accept: "application/json",
      ...(payload ? { "Content-Type": "application/json" } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });

  let parsed: Record<string, unknown> = {};
  try {
    parsed = (await res.json()) as Record<string, unknown>;
  } catch {
    parsed = { message: `HTTP ${res.status}` };
  }

  if (!res.ok) {
    const msg =
      typeof parsed.message === "string" && parsed.message
        ? parsed.message
        : `Request failed with HTTP ${res.status}`;
    const err = new Error(msg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return { status: res.status, data: parsed };
}
