# @tabulator-manager/core

## 1.1.2

### Patch Changes

- Synchronize monorepo patch release after CI build-order fix for `verify-behavioral-parity`.

## 1.1.1

### Patch Changes

- Switch npm publish workflow (`publish-core.yml`) to manual `workflow_dispatch` triggers and verify CI subpath/parity resolution.

## 1.1.0

### Minor Changes

- Implement full feature parity in `@tabulator-manager/core`:
  - Complete framework-neutral `createTableManager` lifecycle controller, URL/session state persistence (`tm[tableId][...]`), back/forward `popstate` sync, and `AbortController` stale-response cancellation.
  - Split ESM/CJS/DTS, standalone CSS (`@tabulator-manager/core/style.css`), and unbundled IIFE bundle (`window.TabulatorManager` constructor + static API).
  - Interactive RTL Jalali calendar picker with leap-year Esfand (`1403/12/30`), Persian/Arabic-Indic digit normalization, and date-range parsing.
  - All 25 legacy-compatible formatters with strict HTML escaping and URL scheme allowlisting, mobile card/collapse switching, header/modal filters (`text`, `range_number`, `select`, `range_date`, `range_price`), filter/sort badges, inline edits, toggles, deletes, custom popups, and recursive child tables.
