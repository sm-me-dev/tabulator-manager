/// <reference types="vite/client" />

declare module "tabulator-tables" {
  export const TabulatorFull: new (
    element: string | HTMLElement,
    options?: Record<string, unknown>
  ) => Record<string, unknown>;
}
