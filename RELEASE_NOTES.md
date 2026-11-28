# Tabulator Manager v1.1.0

Full feature parity release across `@tabulator-manager/core`, `tabulator-manager/laravel`, the GitHub Pages Interactive Feature Explorer (`apps/demo`), and the Render Laravel 12 API (`apps/laravel-demo`).

## Highlights

- **Framework-Neutral TypeScript Core (`@tabulator-manager/core@1.1.0`)**:
  - Full `createTableManager()` lifecycle with `tm[tableId][...]` multi-table URL isolation, session state persistence, back/forward `popstate` sync, and `AbortController` stale-response cancellation.
  - Built-in header & filter-builder modal controls (`text`, `range_number`, `select`, `range_date`, `range_price`), interactive badges, RTL support, and responsive mobile card/collapse switching (`@tabulator-manager/core/style.css`).
  - Interactive RTL Jalali calendar picker (`createJalaliDatePicker`) with solar leap-year Esfand (`1403/12/30`), Persian/Arabic-Indic digit normalization, and `" تا "` range splitting.
  - 25 safe formatters with strict HTML escaping & URL scheme allowlisting, plus inline edit rollback, toggle/delete confirmations, custom popups, and recursive modal child tables.
  - Clean ESM, CJS, `.d.ts`/`.d.cts`, CSS, and unbundled IIFE (`window.TabulatorManager`) distribution compatible with both `npm` and `pnpm`.
- **Laravel Pipeline & Mutations (`tabulator-manager/laravel`)**:
  - Allowlisted `TableDefinition` supporting eager loading (`with`), `scopes`, dotted `relation` (`whereHas`), grouped OR filters, dynamic `choices`, and `editable`/`actions` policies.
  - `TableQueryPipeline` with `"0"` scalar preservation, `in`/`between`/`jalali_date_range`, LIKE wildcard escaping, deterministic `stableOrderColumn` tie-breakers, and SQLite/PostgreSQL/MySQL grammar safety.
  - Validated & authorized `MutationHandler` with `403`/`422` enforcement and clean Composer archives (`archive.exclude`).
- **Interactive Pages Demo & Render Deployment**:
  - Live 6-scenario Feature Explorer at `https://sm-me-dev.github.io/tabulator-manager/` with instant MSW mock defaults and Live Laravel toggle (`https://tabulator-manager.onrender.com`).
  - Schema-validated Render Docker Blueprint (`render.yaml`), `apps/laravel-demo/.env.example`, and production `Dockerfile` healthcheck on `0.0.0.0:$PORT`.
  - Complete feature parity audit matrix in `docs/feature-matrix.md`.

## Maintainer Deployment Notes

- **GitHub Pages**: Deploys automatically on push to `main` via `.github/workflows/pages.yml` using repository subpath `VITE_BASE_PATH`.
- **Render**: Blueprint in root `render.yaml` deploys service `tabulator-manager` from `apps/laravel-demo/Dockerfile` (no `sync: false` secrets required; `APP_KEY` uses `generateValue: true`).
- **npm & Packagist**: Automated workflows (`publish-core.yml`, `publish-laravel.yml`) verify tarballs/tests on tag push; first-time publishing requires npm Trusted Publisher (OIDC) registration for `@tabulator-manager/core` and Packagist split repo/secrets (`LARAVEL_SPLIT_REPO`, `SPLIT_TOKEN`, `PACKAGIST_TOKEN`) for `tabulator-manager/laravel`.
