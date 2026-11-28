export interface SessionPagerDetails {
  pageNumber: number;
  pageSize?: number;
  row: string | number | null;
}

function safeSessionStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Per-table, per-path session persistence for current page and last clicked/selected row ID.
 */
export class SessionStore {
  private readonly keyPrefix: string;
  private memoryFallback = new Map<string, string>();

  constructor(tableId: string, pathname?: string) {
    const path =
      pathname ??
      (typeof window !== "undefined" && window.location?.pathname
        ? window.location.pathname.replace(/\/+$/, "")
        : "");
    this.keyPrefix = `${path}_${tableId}`;
  }

  private getItem(suffix: string): string | null {
    const key = `${this.keyPrefix}${suffix}`;
    const storage = safeSessionStorage();
    if (storage) {
      return storage.getItem(key);
    }
    return this.memoryFallback.get(key) ?? null;
  }

  private setItem(suffix: string, value: string): void {
    const key = `${this.keyPrefix}${suffix}`;
    const storage = safeSessionStorage();
    if (storage) {
      storage.setItem(key, value);
    } else {
      this.memoryFallback.set(key, value);
    }
  }

  private removeItem(suffix: string): void {
    const key = `${this.keyPrefix}${suffix}`;
    const storage = safeSessionStorage();
    if (storage) {
      storage.removeItem(key);
    } else {
      this.memoryFallback.delete(key);
    }
  }

  savePageNumber(pageNo: number, pageSize?: number): void {
    this.setItem("_pageNumber", String(Math.max(1, Math.floor(pageNo))));
    if (pageSize !== undefined) {
      this.setItem("_pageSize", String(Math.max(1, Math.floor(pageSize))));
    }
  }

  saveRow(rowId: string | number): void {
    this.setItem("_clickedRow", String(rowId));
  }

  saveRowAndPage(rowId: string | number | null, pageNo: number, pageSize?: number): void {
    this.savePageNumber(pageNo, pageSize);
    if (rowId !== null && rowId !== undefined && String(rowId) !== "") {
      this.saveRow(rowId);
    } else {
      this.removeItem("_clickedRow");
    }
  }

  getSessionPagerDetails(): SessionPagerDetails {
    const rawPage = this.getItem("_pageNumber");
    const rawSize = this.getItem("_pageSize");
    const rawRow = this.getItem("_clickedRow");

    const parsedPage = Number(rawPage);
    const parsedSize = Number(rawSize);
    const row =
      rawRow === null || rawRow === ""
        ? null
        : /^\d+$/.test(rawRow)
          ? Number(rawRow)
          : rawRow;

    return {
      pageNumber: Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1,
      pageSize: Number.isFinite(parsedSize) && parsedSize >= 1 ? parsedSize : undefined,
      row,
    };
  }

  clearClickedRow(): void {
    this.removeItem("_clickedRow");
  }

  removeSessionPagerDetails(): void {
    this.removeItem("_pageNumber");
    this.removeItem("_pageSize");
    this.removeItem("_clickedRow");
  }
}
