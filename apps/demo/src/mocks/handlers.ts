import { http, HttpResponse } from "msw";
import {
  normalizeDigits,
  parseJalaliRange,
  queryLocalRows,
  readTableState,
  StandardJalaliDateAdapter,
  type FilterRule,
} from "@tabulator-manager/core";
import {
  getMockOrderItemsStore,
  getMockOrdersStore,
  getMockUsersStore,
  nextRecoverAttempt,
  ORDER_CHOICES,
  resetMockStore,
  USER_CHOICES,
  type MockOrder,
  type MockUser,
} from "./mock-data.js";

const jalaliAdapter = new StandardJalaliDateAdapter();

function validateDateFilters(filters: FilterRule[], dateFields: string[]): { valid: boolean; field?: string; message?: string } {
  for (const f of filters) {
    if (!dateFields.includes(f.field)) continue;
    const raw = normalizeDigits(f.value).trim();
    if (!raw) continue;
    const isRangeLike =
      f.operator === "jalali_date_range" ||
      f.operator === "date_range" ||
      raw.includes("تا") ||
      raw.includes(",");
    if (isRangeLike) {
      const parsed = parseJalaliRange(raw.replace(",", " تا "), jalaliAdapter);
      if (!parsed.valid) {
        return {
          valid: false,
          field: f.field,
          message: parsed.inverted
            ? `Inverted date range for field [${f.field}].`
            : `Invalid date range for field [${f.field}].`,
        };
      }
    } else if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(raw)) {
      const year = Number(raw.slice(0, 4));
      if (year < 1700 && !jalaliAdapter.toGregorian(raw)) {
        return { valid: false, field: f.field, message: `Invalid Jalali date [${raw}] for field [${f.field}].` };
      }
    }
  }
  return { valid: true };
}

function applyGroupedSearchAndRelation<T extends Record<string, unknown>>(
  rows: T[],
  filters: FilterRule[],
  handler: (row: T, f: FilterRule) => boolean | null
): { remaining: FilterRule[]; rows: T[] } {
  const remaining: FilterRule[] = [];
  let filtered = [...rows];
  for (const f of filters) {
    let handled = false;
    const result = filtered.filter((r) => {
      const verdict = handler(r, f);
      if (verdict === null) return true;
      handled = true;
      return verdict;
    });
    if (handled) {
      filtered = result;
    } else {
      remaining.push(f);
    }
  }
  return { remaining, rows: filtered };
}

export function queryMockUsers(search: string) {
  const state = readTableState("users", search);
  const dateCheck = validateDateFilters(state.filters, ["jalali_date", "created_at"]);
  if (!dateCheck.valid) {
    return {
      status: 422,
      body: {
        message: dateCheck.message,
        errors: { [dateCheck.field!]: [dateCheck.message!] },
      },
    };
  }

  // Remap "title" -> "name" alias and "jalali_date" -> "created_at" timestamp filtering for parity with Laravel
  const normalizedFilters = state.filters.map((f) => {
    if (f.field === "title") return { ...f, field: "name" };
    if (f.field === "jalali_date") return { ...f, field: "created_at" };
    return f;
  });

  const users = getMockUsersStore();
  const { remaining, rows } = applyGroupedSearchAndRelation(
    users as unknown as Array<MockUser & Record<string, unknown>>,
    normalizedFilters,
    (row, f) => {
      if (f.field === "search") {
        const needle = normalizeDigits(f.value).toLowerCase();
        if (!needle) return true;
        return (
          row.name.toLowerCase().includes(needle) ||
          row.email.toLowerCase().includes(needle) ||
          String(row.notes ?? "").toLowerCase().includes(needle)
        );
      }
      if (f.field === "notes" && (f.operator === "contains" || f.operator === "is_null" || f.operator === "is_not_null")) {
        return null;
      }
      return null;
    }
  );

  const res = queryLocalRows(rows, { ...state, filters: remaining }, { stableOrderColumn: "id" });
  return {
    status: 200,
    body: {
      data: res.data,
      meta: res.meta,
      choices: USER_CHOICES,
      allIds: rows.map((r) => r.id),
    },
  };
}

export function queryMockOrders(search: string) {
  const state = readTableState("orders", search);
  const dateCheck = validateDateFilters(state.filters, ["order_date", "ordered_at"]);
  if (!dateCheck.valid) {
    return {
      status: 422,
      body: {
        message: dateCheck.message,
        errors: { [dateCheck.field!]: [dateCheck.message!] },
      },
    };
  }

  const normalizedFilters = state.filters.map((f) => {
    if (f.field === "total") return { ...f, field: "amount" };
    if (f.field === "order_date") return { ...f, field: "ordered_at" };
    return f;
  });

  const orders = getMockOrdersStore();
  const { remaining, rows } = applyGroupedSearchAndRelation(
    orders as unknown as Array<MockOrder & Record<string, unknown>>,
    normalizedFilters,
    (row, f) => {
      if (f.field === "search") {
        const needle = normalizeDigits(f.value).toLowerCase();
        if (!needle) return true;
        return (
          row.order_number.toLowerCase().includes(needle) ||
          row.customer.toLowerCase().includes(needle) ||
          row.user.email.toLowerCase().includes(needle)
        );
      }
      if (f.field === "customer_role") {
        const allowed = f.value.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
        return allowed.length === 0 || allowed.includes(row.user.role.toLowerCase());
      }
      return null;
    }
  );

  const res = queryLocalRows(rows, { ...state, filters: remaining }, { stableOrderColumn: "id" });
  return {
    status: 200,
    body: {
      data: res.data,
      meta: res.meta,
      choices: ORDER_CHOICES,
      allIds: rows.map((r) => r.id),
    },
  };
}

export function queryMockOrderItems(orderId: number, search: string) {
  const items = getMockOrderItemsStore().filter((it) => it.order_id === orderId);
  const state = readTableState(`order_items_${orderId}`, search);
  const sp = new URLSearchParams(search.includes("?") ? search.slice(search.indexOf("?")) : search);
  if (!sp.has(`tm[order_items_${orderId}][size]`)) {
    state.size = 10;
  }
  const res = queryLocalRows(items as unknown as Array<Record<string, unknown>>, state, { stableOrderColumn: "id" });
  return {
    status: 200,
    body: {
      data: res.data,
      meta: res.meta,
    },
  };
}

export async function handleMockRequest(urlStr: string, method = "GET", bodyObj?: Record<string, unknown>): Promise<{ status: number; body: unknown; rawText?: string }> {
  const url = new URL(urlStr, typeof window !== "undefined" ? window.location.href : "http://localhost");
  const path = url.pathname;
  const upperMethod = method.toUpperCase();

  if (path.endsWith("/api/health")) {
    return {
      status: 200,
      body: {
        status: "ok",
        service: "tabulator-manager-msw-mock",
        timestamp: new Date().toISOString(),
        database: "msw-in-memory",
        seeded: { users: getMockUsersStore().length, orders: getMockOrdersStore().length },
      },
    };
  }

  if (path.endsWith("/api/demo/reset") && upperMethod === "POST") {
    return { status: 200, body: { status: "reset", ...resetMockStore() } };
  }

  if (path.endsWith("/api/fail-test")) {
    const mode = url.searchParams.get("mode") || "fail500";
    const delayMs = Math.min(2000, Math.max(0, Number(url.searchParams.get("delay") || 0)));
    if (delayMs > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
    if (mode === "malformed") {
      return { status: 200, body: null, rawText: "{not-valid-json" };
    }
    if (mode === "recover") {
      const attemptParam = Number(url.searchParams.get("attempt") || 0);
      const attempt = nextRecoverAttempt(attemptParam);
      if (attempt >= 2) {
        return {
          status: 200,
          body: {
            status: "recovered",
            attempt,
            data: [{ id: 1, title: `Recovered on attempt #${attempt}`, status: "ok" }],
            meta: { current_page: 1, per_page: 10, total: 1, last_page: 1 },
          },
        };
      }
      return { status: 500, body: { message: "Simulated transient server error (attempt #1). Click Retry to recover." } };
    }
    if (mode === "slow-ok") {
      return {
        status: 200,
        body: {
          tag: url.searchParams.get("tag") || "ok",
          data: [{ id: 1, title: `Resolved tag: ${url.searchParams.get("tag") || "ok"}`, status: "ok" }],
          meta: { current_page: 1, per_page: 10, total: 1, last_page: 1 },
        },
      };
    }
    if (mode === "fail422") {
      return { status: 422, body: { message: "Validation error simulated from mock.", errors: { score: ["مقدار بازه نامعتبر است."] } } };
    }
    if (mode === "fail403") {
      return { status: 403, body: { message: "Unauthorized demo action." } };
    }
    return { status: 500, body: { message: "Simulated server error (500)." } };
  }

  // Users CRUD
  const userToggleMatch = path.match(/\/api\/users\/(\d+)\/toggle$/);
  if (userToggleMatch && upperMethod === "POST") {
    const id = Number(userToggleMatch[1]);
    const user = getMockUsersStore().find((u) => u.id === id);
    if (!user) return { status: 404, body: { message: "User not found." } };
    const action = String(bodyObj?.action ?? "toggle_status");
    if (action === "toggle_verified") {
      user.is_verified = !user.is_verified;
    } else {
      user.status = user.status === "active" ? "inactive" : "active";
    }
    return { status: 200, body: { data: user } };
  }

  const userMatch = path.match(/\/api\/users\/(\d+)$/);
  if (userMatch) {
    const id = Number(userMatch[1]);
    const idx = getMockUsersStore().findIndex((u) => u.id === id);
    if (idx < 0) return { status: 404, body: { message: "User not found." } };
    const user = getMockUsersStore()[idx];

    if (upperMethod === "PATCH") {
      const field = String(bodyObj?.field ?? "");
      const value = bodyObj?.value;
      if (!["name", "score", "role", "status"].includes(field)) {
        return { status: 422, body: { message: `Field [${field}] is not configured as editable.` } };
      }
      if (field === "score") {
        const num = Number(normalizeDigits(String(value ?? "")));
        if (!Number.isInteger(num) || num < 0 || num > 100) {
          return { status: 422, body: { message: "The score must be between 0 and 100.", errors: { score: ["Out of range"] } } };
        }
        user.score = num;
      } else if (field === "name") {
        const str = String(value ?? "").trim();
        if (str.length < 2) return { status: 422, body: { message: "The name must be at least 2 characters." } };
        user.name = str;
      } else if (field === "status") {
        if (!["active", "inactive", "pending"].includes(String(value))) {
          return { status: 422, body: { message: "Invalid status value." } };
        }
        user.status = value as MockUser["status"];
      } else if (field === "role") {
        user.role = String(value);
      }
      return { status: 200, body: { data: user } };
    }

    if (upperMethod === "DELETE") {
      if (id === 5) return { status: 403, body: { message: "Protected demo user #5 cannot be deleted." } };
      getMockUsersStore().splice(idx, 1);
      return { status: 200, body: { deleted: true, id } };
    }
  }

  if (path.endsWith("/api/users") && upperMethod === "GET") {
    return queryMockUsers(url.search);
  }

  // Orders child items & CRUD
  const orderItemsMatch = path.match(/\/api\/orders\/(\d+)\/items$/);
  if (orderItemsMatch && upperMethod === "GET") {
    const id = Number(orderItemsMatch[1]);
    if (!getMockOrdersStore().some((o) => o.id === id)) {
      return { status: 404, body: { message: "Order not found." } };
    }
    return queryMockOrderItems(id, url.search);
  }

  const orderToggleMatch = path.match(/\/api\/orders\/(\d+)\/toggle$/);
  if (orderToggleMatch && upperMethod === "POST") {
    const id = Number(orderToggleMatch[1]);
    const order = getMockOrdersStore().find((o) => o.id === id);
    if (!order) return { status: 404, body: { message: "Order not found." } };
    if (order.locked) return { status: 403, body: { message: "Not authorized to execute action on locked order #1005." } };
    order.is_urgent = !order.is_urgent;
    return { status: 200, body: { data: order } };
  }

  const orderActionMatch = path.match(/\/api\/orders\/(\d+)\/action$/);
  if (orderActionMatch && upperMethod === "POST") {
    const id = Number(orderActionMatch[1]);
    const order = getMockOrdersStore().find((o) => o.id === id);
    if (!order) return { status: 404, body: { message: "Order not found." } };
    if (order.locked) return { status: 403, body: { message: "Not authorized to execute action on locked order #1005." } };
    const action = String(bodyObj?.action ?? "");
    if (action === "advance_status") {
      order.status = order.status === "processing" ? "completed" : order.status === "completed" ? "cancelled" : "processing";
      order.completion = order.status === "completed" ? 100 : order.status === "processing" ? 55 : 0;
      return { status: 200, body: { data: order } };
    }
    if (action === "approve_popup") {
      order.status = "completed";
      order.completion = 100;
      return { status: 200, body: { data: order } };
    }
    return { status: 422, body: { message: `Action [${action}] is not allowlisted.` } };
  }

  const orderMatch = path.match(/\/api\/orders\/(\d+)$/);
  if (orderMatch) {
    const id = Number(orderMatch[1]);
    const idx = getMockOrdersStore().findIndex((o) => o.id === id);
    if (idx < 0) return { status: 404, body: { message: "Order not found." } };
    const order = getMockOrdersStore()[idx];

    if (upperMethod === "PATCH") {
      if (order.locked) {
        return { status: 403, body: { message: `Not authorized to edit field [${String(bodyObj?.field ?? "")}] on locked order #${id}.` } };
      }
      const field = String(bodyObj?.field ?? "");
      const value = bodyObj?.value;
      if (!["customer", "amount", "status"].includes(field)) {
        return { status: 422, body: { message: `Field [${field}] is not configured as editable.` } };
      }
      if (field === "amount") {
        const num = Number(normalizeDigits(String(value ?? "")));
        if (!Number.isInteger(num) || num < 0 || num > 1000000) {
          return { status: 422, body: { message: "Amount must be a valid integer between 0 and 1,000,000." } };
        }
        order.amount = num;
      } else if (field === "customer") {
        const str = String(value ?? "").trim();
        if (str.length < 2) return { status: 422, body: { message: "Customer name must be at least 2 characters." } };
        order.customer = str;
      } else if (field === "status") {
        if (!["completed", "processing", "cancelled"].includes(String(value))) {
          return { status: 422, body: { message: "Invalid order status." } };
        }
        order.status = value as MockOrder["status"];
      }
      return { status: 200, body: { data: order } };
    }

    if (upperMethod === "DELETE") {
      if (order.locked) return { status: 403, body: { message: "Not authorized to delete locked order #1005." } };
      getMockOrdersStore().splice(idx, 1);
      return { status: 200, body: { deleted: true, id } };
    }
  }

  if (path.endsWith("/api/orders") && upperMethod === "GET") {
    return queryMockOrders(url.search);
  }

  return { status: 404, body: { message: `Unhandled mock endpoint: ${upperMethod} ${path}` } };
}

function isRemoteBackendRequest(urlStr: string): boolean {
  if (urlStr.includes("/__offline")) return true;
  return /^https?:\/\//i.test(urlStr) && !urlStr.startsWith(typeof window !== "undefined" ? window.location.origin : "http://localhost");
}

function toMswResponder(method: string) {
  return async ({ request }: { request: Request }) => {
    if (isRemoteBackendRequest(request.url)) {
      return;
    }
    let parsedBody: Record<string, unknown> | undefined;
    if (method !== "GET" && method !== "DELETE") {
      try {
        parsedBody = (await request.json()) as Record<string, unknown>;
      } catch {
        parsedBody = undefined;
      }
    }
    const res = await handleMockRequest(request.url, method, parsedBody);
    if (res.rawText !== undefined) {
      return new HttpResponse(res.rawText, { status: res.status, headers: { "Content-Type": "application/json" } });
    }
    return HttpResponse.json(res.body as Record<string, unknown>, { status: res.status });
  };
}

export const handlers = [
  http.get("*/api/health", toMswResponder("GET")),
  http.get("*/api/users", toMswResponder("GET")),
  http.patch("*/api/users/:id", toMswResponder("PATCH")),
  http.post("*/api/users/:id/toggle", toMswResponder("POST")),
  http.delete("*/api/users/:id", toMswResponder("DELETE")),
  http.get("*/api/orders", toMswResponder("GET")),
  http.get("*/api/orders/:id/items", toMswResponder("GET")),
  http.patch("*/api/orders/:id", toMswResponder("PATCH")),
  http.post("*/api/orders/:id/toggle", toMswResponder("POST")),
  http.post("*/api/orders/:id/action", toMswResponder("POST")),
  http.delete("*/api/orders/:id", toMswResponder("DELETE")),
  http.get("*/api/fail-test", toMswResponder("GET")),
  http.post("*/api/demo/reset", toMswResponder("POST")),
];
