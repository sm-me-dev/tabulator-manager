export type BackendStatus = "waking" | "live_active" | "offline";
export type DataSource = "mock" | "live";

export interface TransportState {
  status: BackendStatus;
  dataSource: DataSource;
  renderUrl: string;
  lastChecked: Date | null;
  responseTimeMs: number | null;
  lastError: string | null;
}

export class TransportCoordinator {
  private state: TransportState;
  private listeners = new Set<(s: TransportState) => void>();
  private pollTimer: number | null = null;
  private isChecking = false;

  constructor(renderUrl?: string) {
    const urlFromQuery =
      typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("backend") : null;

    this.state = {
      status: "waking",
      dataSource: "mock",
      renderUrl: (urlFromQuery || renderUrl || "https://tabulator-manager.onrender.com").replace(/\/+$/, ""),
      lastChecked: null,
      responseTimeMs: null,
      lastError: null,
    };
  }

  getState(): TransportState {
    return { ...this.state };
  }

  subscribe(listener: (s: TransportState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  setRenderUrl(url: string): void {
    const trimmed = url.trim().replace(/\/+$/, "");
    if (!trimmed) return;
    this.state.renderUrl = trimmed;
    this.state.status = "waking";
    this.emit();
    void this.checkHealth();
  }

  setDataSource(source: DataSource): void {
    if (this.state.dataSource === source) return;
    this.state.dataSource = source;
    this.emit();
  }

  getBaseUrl(): string {
    return this.state.dataSource === "live" ? this.state.renderUrl : "";
  }

  getEndpointUrl(path: string): string {
    const cleanPath = path.startsWith("/") ? path : `/${path}`;
    if (this.state.dataSource === "live") {
      return `${this.state.renderUrl}${cleanPath}`;
    }
    const base = (import.meta.env?.BASE_URL ?? "/").replace(/\/+$/, "");
    return `${base}${cleanPath}`;
  }

  async start(): Promise<void> {
    await this.checkHealth();
  }

  async checkHealth(): Promise<boolean> {
    if (this.isChecking) return false;
    this.isChecking = true;

    const startTime = performance.now();
    const healthUrl = `${this.state.renderUrl}/api/health`;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2500);

      const response = await fetch(healthUrl, {
        method: "GET",
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      clearTimeout(timeoutId);

      const duration = Math.round(performance.now() - startTime);
      this.state.lastChecked = new Date();
      this.state.responseTimeMs = duration;

      if (response.ok) {
        this.state.status = "live_active";
        this.state.lastError = null;
        this.emit();
        this.schedulePoll(30000);
        this.isChecking = false;
        return true;
      }

      this.state.status = "offline";
      this.state.lastError = `HTTP ${response.status}`;
      this.emit();
      this.schedulePoll(10000);
      this.isChecking = false;
      return false;
    } catch (err) {
      this.state.lastChecked = new Date();
      this.state.responseTimeMs = null;
      this.state.status = "waking";
      this.state.lastError = err instanceof Error ? err.message : "Unreachable";
      this.emit();
      this.schedulePoll(10000);
      this.isChecking = false;
      return false;
    }
  }

  destroy(): void {
    if (this.pollTimer !== null) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    this.listeners.clear();
  }

  private schedulePoll(ms: number): void {
    if (this.pollTimer !== null) {
      clearTimeout(this.pollTimer);
    }
    this.pollTimer = window.setTimeout(() => {
      void this.checkHealth();
    }, ms);
  }

  private emit(): void {
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
