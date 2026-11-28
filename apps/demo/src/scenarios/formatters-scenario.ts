import { TabulatorFull as Tabulator } from "tabulator-tables";
import {
  createTableManager,
  type TableColumn,
  type TableManagerInstance,
  type TabulatorConstructor,
} from "@tabulator-manager/core";
import type { DemoContext } from "./shared.js";

const TabCtor = Tabulator as unknown as TabulatorConstructor;

const SAFE_THUMB_SVG =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44"><rect width="44" height="44" rx="8" fill="#1d4ed8"/><text x="22" y="27" font-size="13" text-anchor="middle" fill="#fff" font-family="sans-serif">DOC</text></svg>'
  );

const SAFE_BANNER_SVG =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="110" height="36"><rect width="110" height="36" rx="6" fill="#0f172a"/><text x="55" y="22" font-size="11" text-anchor="middle" fill="#38bdf8" font-family="sans-serif">Verified Banner</text></svg>'
  );

export function initFormattersScenario(ctx: DemoContext): () => void {
  const host = document.getElementById("formatters-gallery-host");
  const xssProbe = document.getElementById("formatter-xss-probe");
  if (!host) return () => {};

  const rows = [
    {
      id: 101,
      safe_text: "<script>window.__tmXss=1</script>Safe Text",
      progress_val: 92,
      active_flag: true,
      can_view_docs: true,
      bool_a: true,
      bool_b: false,
      status_code: "approved",
      lookup_code: "gold",
      owner: { id: 1, name: "Sarah Chen", title: "Platform Lead" },
      belong_kind: "user",
      user_rel: { full_name: "Kaveh Tehrani" },
      tags: [{ title: "SLA-99" }, { title: "Audit" }],
      numbered_tags: [{ id: 10, title: "Core", className: "primary" }, { id: 20, title: "API", className: "success" }],
      provider: { display_name: "Parseh Gateway", region: "TEH" },
      website_url: "https://example.test/docs/101",
      newtab_title: "Invoice Spec",
      page_slug: "release notes 101",
      doc_id: "spec-101",
      share_id: "share-101",
      iframe_url: "https://example.test/embed/101",
      avatar_img: { url: SAFE_THUMB_SVG },
      banner_img: { url: SAFE_BANNER_SVG, alt: "Product banner" },
      iso_date: "2024-03-20 09:30:00",
      leap_date: "2025-03-20 23:15:00",
    },
    {
      id: 102,
      safe_text: "null",
      progress_val: 48,
      active_flag: false,
      can_view_docs: false,
      bool_a: false,
      bool_b: true,
      status_code: "pending",
      lookup_code: "silver",
      owner: { id: 2, name: "Elena Rad", title: "Security" },
      belong_kind: "team",
      team_rel: { team_title: "AppSec Guild" },
      tags: [{ title: "Review" }],
      numbered_tags: [{ id: 30, title: "Edge", className: "warning" }],
      provider: { display_name: "Asiatech Edge", region: "IR" },
      website_url: "javascript:alert('blocked')",
      newtab_title: "Conditional No Link",
      page_slug: "security policy",
      doc_id: "spec-102",
      share_id: "share-102",
      iframe_url: "javascript:void(0)",
      avatar_img: { product_id: 77, name: "thumb", extention: "png" },
      banner_img: null,
      iso_date: "2024-11-05 14:45:00",
      leap_date: "2025-03-21 08:00:00",
    },
    {
      id: 103,
      safe_text: "Low progress + Missing Relations",
      progress_val: 18,
      active_flag: null,
      can_view_docs: true,
      bool_a: false,
      bool_b: false,
      status_code: "unknown_status",
      lookup_code: "missing_key",
      owner: null,
      belong_kind: "none",
      tags: null,
      numbered_tags: [],
      provider: null,
      website_url: null,
      newtab_title: null,
      page_slug: "",
      doc_id: null,
      share_id: null,
      iframe_url: null,
      avatar_img: "javascript:alert(1)",
      banner_img: "data:text/html,<script>",
      iso_date: "invalid-date",
      leap_date: null,
    },
  ];

  const columns: TableColumn[] = [
    { title: "#", field: "id", formatter: "auto_increment", width: 50 },
    { title: "Plaintext (XSS-Safe)", field: "safe_text", formatter: "plaintext", minWidth: 165 },
    { title: "Progress", field: "progress_val", formatter: "progress", width: 130 },
    {
      title: "Boolean Status",
      field: "active_flag",
      formatter: "boolean_status",
      formatterParams: { trueLabel: "فعال", falseLabel: "غیرفعال" },
      width: 115,
    },
    { title: "Dynamic Choice", field: "status_code", formatter: "lable_status", width: 125 },
    {
      title: "List Lookup",
      field: "lookup_code",
      formatter: "list_lookup",
      formatterParams: {
        list: {
          gold: { title: "VIP Gold", class: "warning" },
          silver: { title: "Standard", class: "info" },
          default: { title: "Fallback Default", class: "secondary" },
        },
      },
      width: 130,
    },
    {
      title: "Relation Col",
      field: "owner",
      formatter: "relation_column",
      formatterParams: {
        column: ["name", "title"],
        appendChar: " — ",
        isLink: true,
        route: "/users/{id}",
        condition: "can_view_docs",
      },
      minWidth: 170,
    },
    {
      title: "BelongsOne",
      field: "belong_kind",
      formatter: "relation_column_blong_one",
      formatterParams: {
        coditonal_cases: [
          { value: "user", table_name: "user_rel", column: "full_name" },
          { value: "team", table_name: "team_rel", column: "team_title" },
        ],
      },
      minWidth: 135,
    },
    { title: "Relation Tags", field: "tags", formatter: "relation_list", formatterParams: { column: "title" }, minWidth: 140 },
    { title: "Numbered Tags", field: "numbered_tags", formatter: "relation_list_number", formatterParams: { column: "title" }, minWidth: 155 },
    {
      title: "Boolean Flags",
      field: "id",
      formatter: "boolean_list",
      formatterParams: { columns: { bool_a: "API", bool_b: "Audit" } },
      minWidth: 120,
    },
    {
      title: "Provider Hook",
      field: "provider",
      formatter: "provider_view",
      minWidth: 145,
    },
    { title: "Safe Link Maker", field: "website_url", formatter: "link_maker", minWidth: 150 },
    {
      title: "NewTab Link",
      field: "newtab_title",
      formatter: "newtab_link",
      formatterParams: { route: "/specs/{id}", condition: "can_view_docs" },
      minWidth: 135,
    },
    { title: "Page Slug Link", field: "page_slug", formatter: "underline_link", minWidth: 130 },
    { title: "Doc View", field: "doc_id", formatter: "product_doc_view", formatterParams: { route: "/docs/" }, minWidth: 110 },
    { title: "Doc Link", field: "doc_id", formatter: "product_doc_link", formatterParams: { route: "/doc-item/" }, minWidth: 110 },
    { title: "Share Link", field: "share_id", formatter: "document_share_link", minWidth: 125 },
    { title: "Iframe Link", field: "iframe_url", formatter: "iframe_link", minWidth: 145 },
    { title: "Avatar Img", field: "avatar_img", formatter: "image", formatterParams: { isLink: true }, width: 95 },
    { title: "Banner Img", field: "banner_img", formatter: "banner", width: 130 },
    { title: "Jalali Date", field: "iso_date", formatter: "jalali_date", minWidth: 110 },
    { title: "Jalali Datetime", field: "leap_date", formatter: "jalali_datetime", minWidth: 145 },
  ];

  const mgr: TableManagerInstance = createTableManager({
    element: host,
    Tabulator: TabCtor,
    tableId: "formatters_gallery",
    baseUrl: "https://example.test",
    syncUrl: false,
    persistSession: false,
    disableResponsiveMode: true,
    showToolbar: false,
    showBadges: false,
    showPagination: false,
    columns,
    initialResponse: {
      data: rows,
      meta: { current_page: 1, per_page: 10, total: 3, last_page: 1 },
      choices: {
        status_code: [
          { id: "approved", text: "تاییدشده", title: "تاییدشده", className: "success" },
          { id: "pending", text: "در انتظار", title: "در انتظار", className: "warning" },
        ],
      },
    },
    paginationDataMode: "server-hydrated",
    formatterHooks: {
      provider_view: (cell) => {
        const val = cell.getValue() as { display_name?: string; region?: string } | null;
        if (!val) return "---";
        return `<span class="badge bg-info">${val.display_name} (${val.region})</span>`;
      },
    },
  });

  if (xssProbe) {
    const winFlag = (window as unknown as { __tmXss?: unknown }).__tmXss;
    const unsafeHref = host.querySelector('a[href^="javascript:"]');
    xssProbe.textContent =
      winFlag === undefined && !unsafeHref
        ? "Verified: <script> escaped as text, 0 javascript: links rendered in DOM."
        : "Warning: unsafe markup detected!";
  }

  return () => {
    mgr.destroy();
    ctx.setUnsavedEdit(false);
  };
}
