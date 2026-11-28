import type { PaginationMeta } from "./types.js";

export interface ModalShellHandle {
  overlay: HTMLDivElement;
  dialog: HTMLDivElement;
  titleEl: HTMLHeadingElement;
  bodyEl: HTMLDivElement;
  footerEl: HTMLDivElement;
  close(): void;
}

export function createModalShell(params: {
  title: string;
  size?: "md" | "xl";
  rtl?: boolean;
  onClose?: () => void;
}): ModalShellHandle {
  const overlay = document.createElement("div");
  overlay.className = "tm-modal-backdrop";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  if (params.rtl) overlay.dir = "rtl";

  const dialog = document.createElement("div");
  dialog.className = `tm-modal-dialog ${params.size === "xl" ? "is-xl" : ""}`.trim();

  const header = document.createElement("div");
  header.className = "tm-modal-header";

  const titleEl = document.createElement("h3");
  titleEl.className = "tm-modal-title";
  titleEl.textContent = params.title;

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "tm-btn tm-btn-icon tm-modal-close";
  closeBtn.setAttribute("aria-label", "بستن");
  closeBtn.textContent = "×";

  header.append(titleEl, closeBtn);

  const bodyEl = document.createElement("div");
  bodyEl.className = "tm-modal-body";

  const footerEl = document.createElement("div");
  footerEl.className = "tm-modal-footer";

  dialog.append(header, bodyEl, footerEl);
  overlay.appendChild(dialog);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener("keydown", onKeydown);
    overlay.remove();
    params.onClose?.();
  };

  const onKeydown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    }
  };

  closeBtn.addEventListener("click", close);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  document.addEventListener("keydown", onKeydown);
  document.body.appendChild(overlay);

  return { overlay, dialog, titleEl, bodyEl, footerEl, close };
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand?.("copy") ?? false;
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export function renderPaginationBar(params: {
  container: HTMLElement;
  meta: PaginationMeta;
  pageSizeOptions: number[];
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}): void {
  const { container, meta, pageSizeOptions, onPageChange, onPageSizeChange } = params;
  container.innerHTML = "";

  const currentPage = Math.max(1, meta.current_page);
  const lastPage = Math.max(1, meta.last_page);
  const perPage = Math.max(1, meta.per_page);
  const total = Math.max(0, meta.total);

  const buttons = document.createElement("div");
  buttons.className = "tm-page-buttons";

  const addPageBtn = (
    label: string,
    targetPage: number,
    options: { active?: boolean; disabled?: boolean; ariaLabel?: string } = {}
  ) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `tm-page-btn ${options.active ? "is-active" : ""}`.trim();
    btn.textContent = label;
    btn.disabled = Boolean(options.disabled);
    if (options.active) btn.setAttribute("aria-current", "page");
    if (options.ariaLabel) btn.setAttribute("aria-label", options.ariaLabel);
    btn.dataset.page = String(targetPage);
    if (!options.disabled) {
      btn.addEventListener("click", () => onPageChange(targetPage));
    }
    buttons.appendChild(btn);
  };

  addPageBtn("‹", Math.max(1, currentPage - 1), {
    disabled: currentPage <= 1,
    ariaLabel: "صفحه قبلی",
  });

  const pagesToShow = new Set<number>([1, lastPage, currentPage - 1, currentPage, currentPage + 1]);
  const sortedPages = Array.from(pagesToShow)
    .filter((p) => p >= 1 && p <= lastPage)
    .sort((a, b) => a - b);

  let prevRendered = 0;
  for (const p of sortedPages) {
    if (p - prevRendered > 1) {
      const ellipsis = document.createElement("span");
      ellipsis.className = "tm-page-ellipsis";
      ellipsis.textContent = "…";
      buttons.appendChild(ellipsis);
    }
    addPageBtn(String(p), p, { active: p === currentPage });
    prevRendered = p;
  }

  addPageBtn("›", Math.min(lastPage, currentPage + 1), {
    disabled: currentPage >= lastPage,
    ariaLabel: "صفحه بعدی",
  });

  const metaWrap = document.createElement("div");
  metaWrap.className = "tm-page-meta";

  const from = meta.from ?? (total === 0 ? 0 : (currentPage - 1) * perPage + 1);
  const to = meta.to ?? (total === 0 ? 0 : Math.min(total, currentPage * perPage));
  const summary = document.createElement("span");
  summary.className = "tm-page-summary";
  summary.textContent = total === 0 ? "0 مورد" : `${from}–${to} از ${total}`;

  const sizeSelect = document.createElement("select");
  sizeSelect.className = "tm-select tm-page-size-select";
  sizeSelect.style.width = "auto";
  sizeSelect.setAttribute("aria-label", "تعداد در صفحه");
  const sizes = Array.from(new Set([...pageSizeOptions, perPage])).sort((a, b) => a - b);
  for (const s of sizes) {
    const opt = document.createElement("option");
    opt.value = String(s);
    opt.textContent = `${s} / صفحه`;
    if (s === perPage) opt.selected = true;
    sizeSelect.appendChild(opt);
  }
  sizeSelect.addEventListener("change", () => {
    onPageSizeChange(Number(sizeSelect.value));
  });

  metaWrap.append(summary, sizeSelect);
  container.append(buttons, metaWrap);
}
