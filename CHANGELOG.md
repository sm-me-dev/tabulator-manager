# Changelog

All notable changes to the **Tabulator Manager** monorepo are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.2] - 2026-11-28

### Fixed

- Built `@tabulator-manager/core` (`pnpm --filter @tabulator-manager/core build`) prior to running `pnpm run test:parity` in `.github/workflows/ci.yml` so fresh CI runners resolve `dist/index.mjs`.

## [1.1.1] - 2026-11-28

### Changed

- Changed `.github/workflows/publish-core.yml` from automatic tag push triggers to manual `workflow_dispatch` execution (`dry_run` supported).
- Normalized `VITE_BASE_PATH` / `BASE_PATH` trailing slashes in `apps/demo/vite.config.ts` and `.github/workflows/pages.yml` (`actions/configure-pages` outputs `/tabulator-manager` without a trailing slash).
- Updated `scripts/verify-behavioral-parity.mjs` (`loadEsbuild`) to follow `fs.realpathSync` and pnpm `.pnpm` store layout when resolving `esbuild` in CI.
- Updated `docs/feature-matrix.md` and `RELEASE_NOTES.md` to reflect manual npm publishing.

## [1.1.0] - 2026-11-28

### Added

- **`@tabulator-manager/core` full feature parity**:
  - Framework-neutral `createTableManager()` lifecycle controller with URL > Session > Initial state precedence, `tm[tableId][...]` multi-table isolation, `popstate` navigation sync, and `AbortController` stale-response cancellation.
  - Complete header & modal filter suite (`text`, `range_number`, `select` with dynamic choices, `range_date`, `range_price`), interactive filter/sort badges, and `"0"` scalar preservation.
  - Pure TypeScript RTL Jalali date-range picker (`createJalaliDatePicker`) supporting solar leap-year Esfand (`1403/12/30`), `" تا "` range splitting, and Persian/Arabic-Indic digit normalization.
  - 25 safe formatters with strict HTML escaping and URL scheme validation (`plaintext`, `progress`, relation/lookup formatters, `auto_increment`, links/images/docs, `jalali_date`/`jalali_datetime`, and conditional `operations`).
  - Inline cell editing with server validation rollback, toggle/delete confirmation workflows, custom popup & `onCustomPopup` extension hooks, recursive child tables, and responsive RTL card/collapse layout (`dist/style.css`).
  - Standalone IIFE bundle (`dist/index.global.js`) exposing both `window.TabulatorManager` compat constructor and static module exports.
- **`tabulator-manager/laravel` pipeline & mutation support**:
  - Expanded `TableDefinition` (`with` eager loading, `scopes`, `choices`, `editable`, `actions`, `columnMeta`, dotted `relation`, grouped OR `relations`).
  - `TableQueryPipeline` support for `whereHas`, grouped OR search, `in` / `between` / `jalali_date_range`, LIKE wildcard escaping, deterministic `stableOrderColumn` tie-breakers, and cross-driver SQLite/PostgreSQL/MySQL grammar safety.
  - Added `MutationHandler` for validated/authorized PATCH edits, toggles, actions, and deletes plus `InvalidFilterException` (`422`) and `JalaliDate`.
- **`apps/demo` Interactive Feature Explorer**:
  - 6-scenario explorer under GitHub Pages subpath (`/tabulator-manager/`): Hydration/No-AJAX/IIFE/ESM, Multi-Table URL State & Inspector, RTL/Jalali Picker & Cards, Formatter & XSS Gallery, Operations/Edits/Nested Child Tables, and Failure/Retry/Stale-Race Lab.
  - Unbundled IIFE iframe showcase (`plain-demo.html`), MSW-backed default mock transport, and live Laravel API toggle (`https://tabulator-manager.onrender.com`).
- **Render Blueprint & Verification**:
  - Root and app Render Docker Blueprints (`render.yaml`, `apps/laravel-demo/render.yaml`), `apps/laravel-demo/.env.example`, and production `Dockerfile` healthcheck/port setup.
  - Checked-in parity matrix (`docs/feature-matrix.md`), `scripts/verify-behavioral-parity.mjs` (13 MSW-vs-Laravel checks), `scripts/verify-packages.mjs` (npm/pnpm tarball & fresh Laravel 12 verification), and Playwright E2E coverage across Chromium, Firefox, and WebKit.

### Changed

- Removed `"workspace:*"` specifiers in favor of root `"workspaces"` and semver `"^1.1.0"` so both `npm` and `pnpm` install and link `@tabulator-manager/core` cleanly.
- Added Composer `archive.exclude` rules in `packages/laravel/composer.json` so release archives exclude `vendor/`, `composer.lock`, and cache files.
- Repaired `.github/workflows/{ci,pages,publish-core,publish-laravel,release}.yml` for subpath Pages verification, npm Trusted Publishing (OIDC), PHP 8.2–8.4 / Laravel 11–12 matrix, and deterministic Release notes.

### Security

- Prevented XSS injection across all cell formatters via DOM text nodes and escaped attribute values.
- Blocked `javascript:` / `data:` URLs in link/image formatters.
- Prevented unallowlisted columns, filter operators, editable fields, SQL identifiers, and action endpoints in `packages/laravel`.

## [1.0.0] - 2026-11-24

### Added

- Initial monorepo foundation for `@tabulator-manager/core`, `tabulator-manager/laravel`, `apps/demo`, and `apps/laravel-demo`.
- Namespaced `tm[tableId][...]` URL state contract (`UrlStateAdapter`, `RequestParser`) and CI scaffolding.
