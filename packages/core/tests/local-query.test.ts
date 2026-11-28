import { describe, it, expect } from "vitest";
import {
  classifyFetchError,
  getNestedProperty,
  matchesFilterRule,
  queryLocalRows,
  sanitizeUrl,
  SessionStore,
} from "../src/index.js";

describe("local-query, security, and SessionStore", () => {
  const sample = [
    { id: 1, name: "Alpha", score: 0, meta: { tag: "core" }, roles: [{ id: 10, name: "Admin" }], date: "1403/01/10", note: null },
    { id: 2, name: "Beta", score: 50, meta: { tag: "ui" }, roles: [{ id: 20, name: "User" }], date: "1403/04/15", note: "ok" },
    { id: 3, name: "Gamma", score: 90, meta: { tag: "core" }, roles: [{ id: 10, name: "Admin" }], date: "2024-11-05", note: "ready" },
  ];

  it("evaluates all filter operators including dotted fields, arrays, zero, null, and ranges", () => {
    expect(matchesFilterRule(sample[0], { field: "note", operator: "is_null", value: "" })).toBe(true);
    expect(matchesFilterRule(sample[1], { field: "note", operator: "is_not_null", value: "" })).toBe(true);
    expect(matchesFilterRule(sample[0], { field: "name", operator: "starts_with", value: "alp" })).toBe(true);
    expect(matchesFilterRule(sample[0], { field: "name", operator: "ends_with", value: "pha" })).toBe(true);
    expect(matchesFilterRule(sample[0], { field: "score", operator: "=", value: "0" })).toBe(true);
    expect(matchesFilterRule(sample[1], { field: "score", operator: "!=", value: "0" })).toBe(true);
    expect(matchesFilterRule(sample[1], { field: "score", operator: ">", value: "40" })).toBe(true);
    expect(matchesFilterRule(sample[1], { field: "score", operator: "<", value: "60" })).toBe(true);
    expect(matchesFilterRule(sample[1], { field: "score", operator: "between", value: "40,60" })).toBe(true);
    expect(matchesFilterRule(sample[0], { field: "roles", operator: "in", value: "10,30" })).toBe(true);
    expect(matchesFilterRule(sample[1], { field: "roles", operator: "not_in", value: "10" })).toBe(true);
    expect(matchesFilterRule(sample[2], { field: "date", operator: "jalali_date_range", value: "1403/08/01 تا 1403/09/01" })).toBe(true);
    expect(matchesFilterRule(sample[0], { field: "meta.tag", operator: "=", value: "core" })).toBe(true);
  });

  it("applies deterministic tie-breaker sort and clamps out-of-range page", () => {
    const res = queryLocalRows(sample, {
      page: 99,
      size: 2,
      sort: [{ field: "meta.tag", dir: "asc" }],
      filters: [],
    });
    expect(res.clampedPage).toBe(2);
    expect(res.meta.total).toBe(3);
    expect(res.data).toHaveLength(1);
    expect(res.data[0].id).toBe(2);
  });

  it("classifies all fetch error categories", () => {
    expect(classifyFetchError(new DOMException("aborted", "AbortError")).category).toBe("aborted");
    expect(classifyFetchError(new Error("x"), 422, { message: "Bad field" })).toMatchObject({
      category: "validation",
      message: "Bad field",
      retryable: false,
    });
    expect(classifyFetchError(new Error("x"), 403).category).toBe("authentication");
    expect(classifyFetchError(new Error("x"), 419).category).toBe("csrf");
    expect(classifyFetchError(new Error("x"), 429).category).toBe("throttled");
    expect(classifyFetchError(new Error("x"), 502).category).toBe("server");
    expect(classifyFetchError(new Error("x"), 404).category).toBe("http_error");
    expect(classifyFetchError(new SyntaxError("bad json"), 200).category).toBe("malformed_response");
    expect(classifyFetchError(new Error("Request timeout")).category).toBe("timeout");
    expect(classifyFetchError(new Error("Offline")).category).toBe("transport");
  });

  it("blocks prototype pollution and validates URL schemes with baseUrl", () => {
    expect(getNestedProperty({ a: 1 }, "__proto__")).toBeUndefined();
    expect(getNestedProperty([{ name: "x" }, { name: "y" }], "name")).toEqual(["x", "y"]);
    expect(sanitizeUrl("/docs/1", { baseUrl: "https://demo.test" })).toBe("https://demo.test/docs/1");
    expect(sanitizeUrl("https://demo.test/ok", { allowRelative: false })).toBe("https://demo.test/ok");
    expect(sanitizeUrl("/rel", { allowRelative: false })).toBeNull();
    expect(sanitizeUrl("vbscript:msgbox(1)")).toBeNull();
  });

  it("persists and clears SessionStore details safely", () => {
    const store = new SessionStore("users", "/app");
    store.saveRowAndPage(42, 3, 25);
    expect(store.getSessionPagerDetails()).toEqual({ pageNumber: 3, pageSize: 25, row: 42 });
    store.clearClickedRow();
    expect(store.getSessionPagerDetails().row).toBeNull();
    store.removeSessionPagerDetails();
    expect(store.getSessionPagerDetails().pageNumber).toBe(1);
  });
});
