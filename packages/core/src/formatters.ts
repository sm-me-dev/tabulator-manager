import { formatJalaliDate, formatJalaliDatetime } from "./jalali.js";
import { escapeHtml, getNestedProperty, sanitizeUrl } from "./security.js";
import type {
  ConditionalRule,
  FormatterRuntimeContext,
  OperationItem,
  TableRow,
  TabulatorCellLike,
  TabulatorColumnLike,
  TabulatorLike,
  TabulatorRowLike,
} from "./types.js";

const ALLOWED_BADGE_CLASSES = new Set([
  "primary",
  "secondary",
  "success",
  "danger",
  "warning",
  "info",
  "dark",
  "light",
]);

function safeBadgeClass(value: unknown, fallback = "primary"): string {
  const s = typeof value === "string" ? value.trim() : "";
  return ALLOWED_BADGE_CLASSES.has(s) ? s : fallback;
}

function normalizeText(value: unknown): string {
  if (value === null || value === undefined || value === "null") return "";
  return String(value);
}

function interpolateRoute(
  template: string,
  rowData: TableRow,
  baseUrl: string,
  paramKey?: string,
  comboKeys?: [string, string]
): string | null {
  let paramValue: unknown;
  if (Array.isArray(comboKeys) && comboKeys.length === 2) {
    paramValue = `${rowData[comboKeys[0]] ?? ""}_${rowData[comboKeys[1]] ?? ""}`;
  } else if (paramKey) {
    paramValue = getNestedProperty(rowData, paramKey) ?? rowData[paramKey];
  } else {
    paramValue = rowData.id;
  }

  const encodedParam = encodeURIComponent(String(paramValue ?? ""));
  let resolved = template.includes("{id}")
    ? template.replace("{id}", encodedParam)
    : paramKey
      ? template.includes(`{${paramKey}}`)
        ? template.replace(`{${paramKey}}`, encodedParam)
        : `${template}${encodedParam}`
      : template;

  if (baseUrl && resolved.startsWith("/")) {
    const cleanBase = baseUrl.replace(/\/+$/, "");
    resolved = `${cleanBase}${resolved}`;
  }
  return sanitizeUrl(resolved, { baseUrl });
}

export function evaluateOperationConditions(
  item: OperationItem,
  rowData: TableRow
): boolean {
  const checkRule = (
    columns: string[] | undefined,
    values: Array<string | number | boolean> | undefined,
    condType: "equal" | "not_equal" = "equal"
  ): boolean => {
    if (!columns || !columns.length || !values) return true;
    for (let i = 0; i < columns.length; i++) {
      let colVal = rowData[columns[i]];
      if (colVal && typeof colVal === "object" && "id" in colVal) {
        colVal = (colVal as Record<string, unknown>).id;
      }
      if (condType === "equal") {
        if (String(colVal) !== String(values[i])) return false;
      } else if (condType === "not_equal") {
        const matchList = values.map((v) => String(v));
        if (values.length === columns.length) {
          if (String(colVal) === String(values[i])) return false;
        } else if (matchList.includes(String(colVal))) {
          return false;
        }
      }
    }
    return true;
  };

  if (Array.isArray(item.multiple_conditional_type) && item.multiple_conditional_type.length > 0) {
    return item.multiple_conditional_type.every((rule: ConditionalRule) =>
      checkRule(rule.conditional_column, rule.conditional_value, rule.conditional_type ?? "equal")
    );
  }

  if (Array.isArray(item.conditional_column) && item.conditional_column.length > 0) {
    return checkRule(
      item.conditional_column,
      item.conditional_value,
      item.conditional_type ?? "equal"
    );
  }

  return true;
}

export function calculateDropdownMenuPosition(params: {
  toggleRect: { left: number; right: number; top: number; bottom: number };
  menuRect: { width: number; height: number };
  viewportWidth: number;
  viewportHeight: number;
  isRtl: boolean;
  gap?: number;
  viewportPadding?: number;
}): { left: number; top: number } {
  const gap = params.gap ?? 8;
  const padding = params.viewportPadding ?? 8;
  const preferredLeft = params.isRtl
    ? params.toggleRect.left
    : params.toggleRect.right - params.menuRect.width;
  const maxLeft = Math.max(padding, params.viewportWidth - params.menuRect.width - padding);
  const left = Math.min(Math.max(preferredLeft, padding), maxLeft);

  const topBelow = params.toggleRect.bottom + gap;
  const topAbove = params.toggleRect.top - params.menuRect.height - gap;
  const fitsBelow = topBelow + params.menuRect.height <= params.viewportHeight - padding;
  const fitsAbove = topAbove >= padding;
  let preferredTop = topBelow;

  if (!fitsBelow && fitsAbove) {
    preferredTop = topAbove;
  } else if (!fitsBelow && !fitsAbove) {
    const spaceBelow = params.viewportHeight - params.toggleRect.bottom;
    const spaceAbove = params.toggleRect.top;
    preferredTop = spaceAbove > spaceBelow ? topAbove : topBelow;
  }

  const maxTop = Math.max(padding, params.viewportHeight - params.menuRect.height - padding);
  const top = Math.min(Math.max(preferredTop, padding), maxTop);
  return { left, top };
}

export function convertViewportPositionToContainingBlock(params: {
  position: { left: number; top: number };
  containingBlockRect?: { left: number; top: number } | null;
  containingBlockClientLeft?: number;
  containingBlockClientTop?: number;
}): { left: number; top: number } {
  if (!params.containingBlockRect) return params.position;
  return {
    left:
      params.position.left -
      params.containingBlockRect.left -
      (params.containingBlockClientLeft ?? 0),
    top:
      params.position.top -
      params.containingBlockRect.top -
      (params.containingBlockClientTop ?? 0),
  };
}

/**
 * Create the complete suite of built-in Tabulator formatters backed by safe
 * HTML escaping, strict URL scheme validation, and null/malformed guards.
 */
export function createBuiltinFormatters(
  getContext: (cell?: TabulatorCellLike) => FormatterRuntimeContext
): Record<string, (cell: TabulatorCellLike, params?: Record<string, unknown>) => unknown> {
  const plaintext = (cell: TabulatorCellLike): unknown => {
    const colDef = cell.getColumn().getDefinition();
    const raw = cell.getValue();
    const text = normalizeText(raw);
    if (colDef.editor) {
      const wrap = document.createElement("div");
      wrap.className = "list-editor-view";
      const icon = document.createElement("span");
      icon.className = "editor-indicator";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = "✎";
      const span = document.createElement("span");
      span.className = "editor-content";
      span.textContent = text;
      wrap.append(icon, span);
      return wrap;
    }
    return escapeHtml(text);
  };

  const progress = (cell: TabulatorCellLike, params: Record<string, unknown> = {}): string => {
    const min = Number(params.min ?? 0);
    const max = Number(params.max ?? 100);
    const val = Number(cell.getValue());
    const span = max - min || 100;
    const rawPct = Number.isFinite(val) ? Math.ceil(((val - min) * 100) / span) : 0;
    const pct = Math.max(0, Math.min(100, rawPct));
    const barColor = pct < 34 ? "bg-danger" : pct > 66 ? "bg-success" : "bg-warning";
    const legendColor = pct > 66 ? "text-white" : "";
    return `<div class="progress tabulator-progress"><div class="progress-bar tabulator-progress-bar ${barColor}" role="progressbar" style="width: ${pct}%;" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"></div><span class="tabulator-progress-legend ${legendColor}">${pct}%</span></div>`;
  };

  const relationColumn = (cell: TabulatorCellLike, params: Record<string, unknown> = {}): string => {
    const raw = cell.getValue();
    const relation = Array.isArray(raw) ? raw[0] : raw;
    if (!relation || typeof relation !== "object") return "---";
    const relObj = relation as Record<string, unknown>;
    const rowData = cell.getData();

    let label = "";
    if (Array.isArray(params.column)) {
      const sep = typeof params.appendChar === "string" ? params.appendChar : " ";
      const parts = Array.from(
        new Set(params.column.map((k) => normalizeText(relObj[String(k)])).filter(Boolean))
      );
      label = parts.join(sep);
    } else if (typeof params.column === "string") {
      label = normalizeText(relObj[params.column]);
    }
    if (!label) label = "---";

    const hasCondition = typeof params.condition === "string" && params.condition in rowData;
    const makeLink = !hasCondition || Boolean(rowData[String(params.condition)]);
    if (params.isLink && makeLink && typeof params.route === "string") {
      const ctx = getContext(cell);
      const paramName = typeof params.route_param === "string" ? params.route_param : "id";
      const safeHref = interpolateRoute(params.route, relObj, ctx.baseUrl, paramName);
      if (safeHref) {
        return `<a target="_blank" rel="noopener noreferrer" href="${escapeHtml(safeHref)}">${escapeHtml(label)}</a>`;
      }
    }

    return escapeHtml(label);
  };

  const relationColumnBelongOne = (
    cell: TabulatorCellLike,
    params: Record<string, unknown> = {}
  ): string => {
    const cur = cell.getValue();
    const cases = params.coditonal_cases as
      | Array<{ value: unknown; table_name: string; column: string }>
      | undefined;
    if (Array.isArray(cases)) {
      const rowData = cell.getRow().getData();
      for (const c of cases) {
        if (String(cur) === String(c.value)) {
          const target = rowData[c.table_name];
          if (target && typeof target === "object") {
            return escapeHtml((target as Record<string, unknown>)[c.column] ?? "---");
          }
        }
      }
      return "---";
    }
    if (cur && typeof cur === "object" && typeof params.column === "string") {
      const val = (cur as Record<string, unknown>)[params.column];
      return val !== null && val !== undefined ? escapeHtml(val) : "---";
    }
    return "---";
  };

  const renderSafeLink = (href: unknown, label: unknown, baseUrl = ""): string => {
    const text = normalizeText(label);
    if (!text) return "---";
    const safeHref = sanitizeUrl(href, { baseUrl });
    if (!safeHref) return escapeHtml(text);
    return `<a target="_blank" rel="noopener noreferrer" href="${escapeHtml(safeHref)}">${escapeHtml(text)}</a>`;
  };

  const linkMaker = (cell: TabulatorCellLike): string => {
    const val = cell.getValue();
    return renderSafeLink(val, val);
  };

  const productDocView = (cell: TabulatorCellLike, params: unknown = ""): string => {
    const val = normalizeText(cell.getValue());
    if (!val) return "---";
    const prefix = typeof params === "string" ? params : String((params as Record<string, unknown>)?.route ?? "");
    return renderSafeLink(`${prefix}${encodeURIComponent(val)}`, val, getContext(cell).baseUrl);
  };

  const productDocLink = (cell: TabulatorCellLike, params: unknown = ""): string => {
    const rowData = cell.getRow().getData();
    const val = normalizeText(cell.getValue());
    if (!val) return "---";
    const prefix = typeof params === "string" ? params : String((params as Record<string, unknown>)?.route ?? "");
    return renderSafeLink(`${prefix}${encodeURIComponent(String(rowData.id ?? ""))}`, val, getContext(cell).baseUrl);
  };

  const providerView = (cell: TabulatorCellLike, params: Record<string, unknown> = {}): unknown => {
    const ctx = getContext(cell);
    if (ctx.hooks?.provider_view) {
      return ctx.hooks.provider_view(cell, params, ctx);
    }
    const raw = cell.getValue();
    if (raw && typeof raw === "object") {
      const obj = raw as Record<string, unknown>;
      return escapeHtml(obj.display_name ?? obj.name ?? obj.username ?? "---");
    }
    return escapeHtml(normalizeText(raw) || "---");
  };

  const booleanList = (cell: TabulatorCellLike, params: Record<string, unknown> = {}): string => {
    const data = cell.getData();
    const cols = (params.columns as Record<string, string>) ?? {};
    const badges: string[] = [];
    for (const [col, label] of Object.entries(cols)) {
      if (data[col]) {
        badges.push(`<span class="badge bg-success">${escapeHtml(label)}</span>`);
      }
    }
    return badges.length ? `<div class="tm-badge-group">${badges.join(" ")}</div>` : "---";
  };

  const relationList = (cell: TabulatorCellLike, params: Record<string, unknown> = {}): string => {
    const raw = cell.getValue();
    if (raw === null || raw === undefined) return "---";
    const items = Array.isArray(raw) ? raw : [raw];
    const col = String(params.column ?? "title");
    const badges = items
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item) => `<span class="badge bg-success">${escapeHtml(item[col] ?? "")}</span>`);
    return badges.length ? `<div class="tm-badge-group">${badges.join(" ")}</div>` : "---";
  };

  const relationListNumber = (cell: TabulatorCellLike, params: Record<string, unknown> = {}): string => {
    const raw = cell.getValue();
    if (!Array.isArray(raw) || raw.length === 0) return "---";
    const col = String(params.column ?? "title");
    const badges = raw
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item) => {
        const cls = safeBadgeClass(item.className, "success");
        return `<span class="badge bg-${cls}">${escapeHtml(item.id ?? "")} : ${escapeHtml(item[col] ?? "")}</span>`;
      });
    return badges.length ? `<div class="tm-badge-group">${badges.join(" ")}</div>` : "---";
  };

  const labelStatus = (cell: TabulatorCellLike, params: Record<string, unknown> = {}): string => {
    const field = String(params.field ?? cell.getColumn().getField());
    const rowData = cell.getRow().getData();
    let val: unknown = rowData[field] ?? cell.getValue();
    if (val && typeof val === "object" && "id" in val) {
      val = (val as Record<string, unknown>).id;
    }
    const ctx = getContext(cell);
    const choices = (ctx.currentResponse[`${field}_choices`] ??
      (ctx.currentResponse.choices as Record<string, unknown> | undefined)?.[field]) as
      | Array<{ id: unknown; title?: string; text?: string; className?: string }>
      | undefined;
    const match = Array.isArray(choices)
      ? choices.find((c) => String(c.id) === String(val))
      : undefined;
    if (!match) return "---";
    const cls = safeBadgeClass(match.className, "success");
    return `<span class="badge bg-${cls}">${escapeHtml(match.title ?? match.text ?? "")}</span>`;
  };

  const booleanStatus = (cell: TabulatorCellLike, params: Record<string, unknown> = {}): string => {
    const field = String(params.field ?? cell.getColumn().getField());
    const rowData = cell.getRow().getData();
    const val = field in rowData ? rowData[field] : cell.getValue();
    if (val === null || val === undefined) return "---";
    const truthy = val === true || val === 1 || val === "1" || val === "true";
    const cls = truthy ? "success" : "danger";
    const label = truthy ? params.trueLabel ?? "بله" : params.falseLabel ?? "خیر";
    return `<span class="badge bg-${cls}">${escapeHtml(label)}</span>`;
  };

  const listLookup = (cell: TabulatorCellLike, params: Record<string, unknown> = {}): string => {
    const list = (params.list as Record<string, unknown>) ?? {};
    const val = cell.getValue();
    const key = val === null || val === undefined ? "" : String(val);
    const entry = Object.prototype.hasOwnProperty.call(list, key)
      ? list[key]
      : list.default ?? "---";
    let label: unknown = entry;
    let badgeClass = "primary";
    if (entry && typeof entry === "object" && "title" in entry) {
      const obj = entry as { title?: unknown; class?: unknown };
      badgeClass = safeBadgeClass(obj.class, "primary");
      label = obj.title ?? "---";
    }
    return `<span class="badge bg-${badgeClass}">${escapeHtml(label)}</span>`;
  };

  const newtabLink = (cell: TabulatorCellLike, params: Record<string, unknown> = {}): string => {
    const rowData = cell.getData();
    const label = normalizeText(cell.getValue());
    if (!label) return "---";
    const paramVal = getNestedProperty(rowData, String(params.route_param ?? "id"));
    const cond = typeof params.condition === "string" && params.condition in rowData
      ? Boolean(rowData[params.condition])
      : true;
    if (paramVal !== undefined && paramVal !== null && cond && typeof params.route === "string") {
      const safeHref = interpolateRoute(
        params.route,
        rowData,
        getContext(cell).baseUrl,
        String(params.route_param ?? "id")
      );
      if (safeHref) {
        return `<a target="_blank" rel="noopener noreferrer" href="${escapeHtml(safeHref)}">${escapeHtml(label)}</a>`;
      }
    }
    return escapeHtml(label);
  };

  const renderSafeImage = (
    rawSrc: unknown,
    alt: string,
    isLink = false,
    baseUrl = ""
  ): string => {
    const safeSrc = sanitizeUrl(rawSrc, { baseUrl });
    if (!safeSrc) return "---";
    const img = `<img class="tm-thumb" src="${escapeHtml(safeSrc)}" alt="${escapeHtml(alt)}" width="48" height="48" loading="lazy" />`;
    if (isLink) {
      return `<a target="_blank" rel="noopener noreferrer" href="${escapeHtml(safeSrc)}">${img}</a>`;
    }
    return img;
  };

  const banner = (cell: TabulatorCellLike): string => {
    const val = cell.getValue();
    const baseUrl = getContext(cell).baseUrl;
    if (!val || typeof val !== "object") {
      return typeof val === "string" ? renderSafeImage(val, "banner", false, baseUrl) : "---";
    }
    const obj = val as Record<string, unknown>;
    if (typeof obj.url === "string") {
      return renderSafeImage(obj.url, String(obj.alt ?? "banner"), false, baseUrl);
    }
    if (obj.product_id && obj.name && obj.extention) {
      const base = baseUrl.replace(/\/+$/, "");
      const path = `${base}/storage/products/${encodeURIComponent(String(obj.product_id))}/thumbnail/${encodeURIComponent(String(obj.name))}.${encodeURIComponent(String(obj.extention))}`;
      return renderSafeImage(path, String(obj.name), false, baseUrl);
    }
    return "---";
  };

  const image = (cell: TabulatorCellLike, params: Record<string, unknown> = {}): string => {
    const val = cell.getValue();
    if (!val) return "---";
    const ctx = getContext(cell);
    let src: unknown = val;
    if (typeof val === "object" && "url" in (val as Record<string, unknown>)) {
      src = (val as Record<string, unknown>).url;
    } else if (typeof val === "string" && params.source === "absoloute" && ctx.baseUrl && val.startsWith("/")) {
      src = `${ctx.baseUrl.replace(/\/+$/, "")}${val}`;
    }
    return renderSafeImage(src, String(params.alt ?? "image"), Boolean(params.isLink), ctx.baseUrl);
  };

  const pageSlugLink = (cell: TabulatorCellLike): string => {
    const text = normalizeText(cell.getValue());
    if (!text) return "---";
    const baseUrl = getContext(cell).baseUrl;
    const slug = encodeURIComponent(text.replace(/ /g, "_"));
    const base = baseUrl.replace(/\/+$/, "");
    return renderSafeLink(`${base}/pages/${slug}`, text, baseUrl);
  };

  const iframeLink = (cell: TabulatorCellLike): string => {
    const val = normalizeText(cell.getValue());
    if (!val) return "---";
    return renderSafeLink(val, val);
  };

  const documentShareLink = (cell: TabulatorCellLike): string => {
    const val = normalizeText(cell.getValue());
    if (!val) return "---";
    const baseUrl = getContext(cell).baseUrl;
    const base = baseUrl.replace(/\/+$/, "");
    return renderSafeLink(`${base}/${encodeURIComponent(val)}/products-share`, val, baseUrl);
  };

  const autoIncrement = (cell: TabulatorCellLike): string => {
    const ctx = getContext(cell);
    const row = cell.getRow();
    const el = row.getElement?.();
    let rowIdx = 0;
    if (el?.parentElement) {
      const siblings = Array.from(el.parentElement.children);
      const pos = siblings.indexOf(el);
      if (pos >= 0) rowIdx = pos;
    }
    const offset = Math.max(0, (ctx.currentPage - 1) * ctx.pageSize);
    return String(offset + rowIdx + 1);
  };

  const jalaliDate = (cell: TabulatorCellLike, params: Record<string, unknown> = {}): string => {
    return escapeHtml(
      formatJalaliDate(cell.getValue(), {
        format: typeof params.date_format === "string" ? params.date_format : "YYYY/MM/DD",
        timeZone: typeof params.timeZone === "string" ? params.timeZone : "Asia/Tehran",
        fallback: "---",
      })
    );
  };

  const jalaliDatetime = (cell: TabulatorCellLike, params: Record<string, unknown> = {}): string => {
    return escapeHtml(
      formatJalaliDatetime(cell.getValue(), {
        format: typeof params.date_format === "string" ? params.date_format : "HH:mm - YYYY/MM/DD",
        timeZone: typeof params.timeZone === "string" ? params.timeZone : "Asia/Tehran",
        fallback: "---",
      })
    );
  };

  const operations = (cell: TabulatorCellLike, params: Record<string, unknown> = {}): HTMLElement => {
    const ctx = getContext(cell);
    const rowData = cell.getRow().getData();
    const rowId = (rowData.id ?? cell.getRow().getIndex?.() ?? "") as string | number;
    const itemsMap = (params.items ?? {}) as Record<string, OperationItem>;
    const isDropdown = params.view === "dropdown";

    const root = document.createElement("div");
    root.className = isDropdown ? "tm-ops-dropdown dropdown" : "tm-ops-inline";

    let targetContainer: HTMLElement = root;
    if (isDropdown) {
      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "tm-btn tm-btn-icon toggle_dropdown";
      toggleBtn.setAttribute("aria-haspopup", "menu");
      toggleBtn.setAttribute("aria-expanded", "false");
      toggleBtn.setAttribute("aria-label", "عملیات");
      toggleBtn.textContent = "⋮";

      const menu = document.createElement("div");
      menu.className = "tm-dropdown-menu dropdown-menu-right";
      menu.setAttribute("role", "menu");

      root.append(toggleBtn, menu);
      targetContainer = menu;
    }

    const clsExtra = isDropdown ? "dropdown-item" : "";

    for (const [opKey, item] of Object.entries(itemsMap)) {
      if (!item || !evaluateOperationConditions(item, rowData)) continue;

      if (item.type === "button") {
        if (item.route) {
          const href = interpolateRoute(
            item.route,
            rowData,
            ctx.baseUrl,
            item.route_param,
            item.route_combintion_param
          );
          if (href) {
            const a = document.createElement("a");
            a.className = `tm-btn tm-btn-${safeBadgeClass(item.class, "primary")} ${clsExtra}`.trim();
            a.target = "_blank";
            a.rel = "noopener noreferrer";
            a.href = href;
            a.textContent = String(item.title ?? "");
            targetContainer.appendChild(a);
            continue;
          }
        }
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `tm-btn tm-btn-${safeBadgeClass(item.class, "primary")} ${clsExtra}`.trim();
        btn.textContent = String(item.title ?? "");
        btn.addEventListener("click", (event) => {
          event.stopPropagation();
          ctx.onAction?.({ kind: "button", item, row: rowData, rowId, event, element: btn });
        });
        targetContainer.appendChild(btn);
      } else if (item.type === "toggleStatus" || item.type === "toggleStatusElse") {
        const col = String(item.item ?? "status");
        const curVal = rowData[col];
        const isFirst =
          item.type === "toggleStatus"
            ? String(curVal) === String(item.values?.[0])
            : String(curVal) === String(item.value);
        const label = Array.isArray(item.title) ? (isFirst ? item.title[0] : item.title[1]) : String(item.title ?? "Toggle");
        const color = Array.isArray(item.class) ? (isFirst ? item.class[0] : item.class[1]) : item.class;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `tm-btn tm-btn-${safeBadgeClass(color, "info")} tm-op-toggle ${clsExtra}`.trim();
        btn.dataset.operationKey = opKey;
        btn.textContent = label;
        btn.addEventListener("click", (event) => {
          event.stopPropagation();
          ctx.onAction?.({ kind: item.type, item, row: rowData, rowId, event, element: btn });
        });
        targetContainer.appendChild(btn);
      } else if (item.type === "delete") {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `tm-btn tm-btn-danger tm-op-delete ${clsExtra}`.trim();
        btn.dataset.operationKey = opKey;
        btn.textContent = typeof item.title === "string" ? item.title : "حذف";
        btn.addEventListener("click", (event) => {
          event.stopPropagation();
          ctx.onAction?.({ kind: "delete", item, row: rowData, rowId, event, element: btn });
        });
        targetContainer.appendChild(btn);
      } else if (item.type === "recursiveInlineTable") {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `tm-btn tm-btn-${safeBadgeClass(item.class, "primary")} recursiveInlineTable ${clsExtra}`.trim();
        btn.textContent = String(item.title ?? "جزئیات");
        btn.addEventListener("click", (event) => {
          event.stopPropagation();
          ctx.onAction?.({ kind: "recursiveInlineTable", item, row: rowData, rowId, event, element: btn });
        });
        targetContainer.appendChild(btn);
      } else if (item.type === "copy_to_clipboard_link") {
        const colVal = normalizeText(rowData[item.column ?? "id"]).replace(/ /g, "_");
        const routeTemplate = item.route ?? "{id}";
        const clip = routeTemplate.includes("{id}")
          ? `${ctx.baseUrl.replace(/\/+$/, "")}${routeTemplate.replace("{id}", colVal)}`
          : `${ctx.baseUrl.replace(/\/+$/, "")}${routeTemplate}${colVal}`;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `tm-btn tm-btn-primary copyToClipboardLink ${clsExtra}`.trim();
        btn.textContent = typeof item.title === "string" ? item.title : "کپی";
        btn.addEventListener("click", (event) => {
          event.stopPropagation();
          ctx.onCopy?.(clip);
        });
        targetContainer.appendChild(btn);
      } else if (
        item.type === "confirmation_call_route" ||
        item.type === "confirmation_call_form" ||
        item.type === "toggle_modal" ||
        item.type === "show_custom_popup"
      ) {
        if (item.type === "confirmation_call_form") {
          const partners = rowData.partners;
          if (Array.isArray(partners) && partners.length === 0) continue;
        }
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `tm-btn tm-btn-${safeBadgeClass(item.class, "secondary")} ${clsExtra}`.trim();
        btn.dataset.operationKey = opKey;
        btn.textContent = String(item.message_title ?? item.title ?? "عملیات");
        btn.addEventListener("click", (event) => {
          event.stopPropagation();
          ctx.onAction?.({ kind: item.type, item, row: rowData, rowId, event, element: btn });
        });
        targetContainer.appendChild(btn);
      }
    }

    return root;
  };

  return {
    plaintext,
    progress,
    relation_column: relationColumn,
    relation_column_blong_one: relationColumnBelongOne,
    link_maker: linkMaker,
    product_doc_view: productDocView,
    provider_view: providerView,
    product_doc_link: productDocLink,
    boolean_list: booleanList,
    relation_list: relationList,
    relation_list_number: relationListNumber,
    lable_status: labelStatus,
    boolean_status: booleanStatus,
    list_lookup: listLookup,
    newtab_link: newtabLink,
    banner,
    image,
    underline_link: pageSlugLink,
    link: pageSlugLink,
    iframe_link: iframeLink,
    document_share_link: documentShareLink,
    auto_increment: autoIncrement,
    jalali_date: jalaliDate,
    jalali_datetime: jalaliDatetime,
    operations,
  };
}

export function createGridViewCollapseFormatter(params: {
  getTabulator: () => TabulatorLike | null;
  hasSelection: () => boolean;
  onRowSelectToggle: (row: TabulatorRowLike, checked: boolean) => void;
  onCardEditOpen: (row: TabulatorRowLike, field: string, title: string, currentVal: string) => void;
}) {
  return (data: Array<{ field: string; title: string; value: unknown }>): HTMLElement | string => {
    const tabulator = params.getTabulator();
    if (!tabulator || !Array.isArray(data) || data.length === 0) return "";

    const rows = tabulator.getRows?.() ?? [];
    const cols = tabulator.getColumns?.() ?? [];
    const helperTitle = cols.find((c) => Boolean(c.getDefinition().tmHelperId))?.getDefinition().title;
    const idItems = data.filter((item) => item.field === "id");
    const idItem =
      (helperTitle !== undefined && idItems.find((item) => item.title === helperTitle)) ||
      [...idItems].reverse().find((item) => rows.some((r) => String(r.getIndex()) === String(item.value))) ||
      idItems[0];
    const rowId = idItem?.value;
    const tabulatorRow = rows.find((r) => String(r.getIndex()) === String(rowId));

    const card = document.createElement("div");
    card.className = "collapse-row";

    if (tabulatorRow && params.hasSelection()) {
      const selRow = document.createElement("div");
      selRow.className = "collapse-field-row collapse-select-row";
      const label = document.createElement("label");
      label.className = "collapse-row-select-label";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.className = "collapse-row-selection";
      cb.checked = tabulatorRow.isSelected();
      cb.addEventListener("change", () => params.onRowSelectToggle(tabulatorRow, cb.checked));
      const span = document.createElement("span");
      span.textContent = "انتخاب";
      label.append(cb, span);
      selRow.appendChild(label);
      card.appendChild(selRow);
    }

    const hasHelperId = cols.some((c: TabulatorColumnLike) => Boolean(c.getDefinition().tmHelperId));
    const operationTitles = cols
      .filter((c) => c.getDefinition().formatter === "operations")
      .map((c) => String(c.getDefinition().title ?? ""));

    for (const item of data) {
      if (item.field === "id" && hasHelperId && !operationTitles.includes(item.title)) {
        continue;
      }
      const tabCol = tabulator.getColumn?.(item.field);
      const colDef = tabCol?.getDefinition() ?? {};

      const fieldRow = document.createElement("div");
      fieldRow.className = "collapse-field-row";
      fieldRow.dataset.field = item.field;

      const titleEl = document.createElement("div");
      titleEl.className = "collapse-field-row-title";
      titleEl.textContent = item.title || item.field;

      const valueEl = document.createElement("div");
      valueEl.className = "collapse-field-row-value";
      if (item.value instanceof Node) {
        valueEl.appendChild(item.value);
      } else if (typeof item.value === "string") {
        valueEl.innerHTML = item.value;
      } else if (item.value !== null && item.value !== undefined) {
        valueEl.textContent = String(item.value);
      }

      fieldRow.append(titleEl, valueEl);

      if (tabulatorRow && colDef.editor) {
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "tm-btn collapse-edit-btn";
        editBtn.setAttribute("aria-label", `ویرایش ${item.title || item.field}`);
        editBtn.textContent = "✎";
        editBtn.addEventListener("click", () => {
          params.onCardEditOpen(
            tabulatorRow,
            item.field,
            String(item.title || item.field),
            valueEl.textContent ?? ""
          );
        });
        fieldRow.appendChild(editBtn);
      }

      card.appendChild(fieldRow);
    }

    return card;
  };
}
