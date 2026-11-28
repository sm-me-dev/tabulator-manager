import { test, expect } from "@playwright/test";

const SUBPATH_URL = "/tabulator-manager/";

test.describe("Pages Interactive Feature Explorer (Subpath Production Build)", () => {
  test("loads clean under /tabulator-manager/ with zero local asset errors and executes all 6 scenarios", async ({ page }) => {
    const pageErrors: string[] = [];
    const failedSameOriginAssets: string[] = [];

    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (resp) => {
      const url = resp.url();
      if (url.startsWith("http://127.0.0.1:3344/") && !url.includes("/api/") && resp.status() >= 400) {
        failedSameOriginAssets.push(`${resp.status()} ${url}`);
      }
    });

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${SUBPATH_URL}?backend=http://127.0.0.1:3344/__offline#scenario-multi-table`);
    await expect(page.locator("html")).toHaveAttribute("data-demo-ready", "true");

    // 1. Server-Hydration Slice vs Local Mode + Unbundled IIFE iframe
    await expect(page.locator("#hydration-table-host")).toContainText("Ledger Writer EU");
    await expect(page.locator("#hydration-table-host")).toContainText("Billing Webhook Worker");
    await page.click("#btn-hydrate-local");
    await expect(page.locator("#hydration-table-host")).toContainText("Local Node #1");
    await page.click("#btn-hydrate-remount");
    await expect(page.locator("#hydration-mount-count")).toHaveText("3");

    const iframe = page.frameLocator("#plain-iife-iframe");
    await expect(iframe.locator("#iife-status")).toContainText("window.TabulatorManager active");
    await iframe.locator("#iife-filter-btn").click();
    await expect(iframe.locator("#plain-iife-mount")).toContainText("Kaveh Tehrani");

    // 2. Multi-Table URL State Isolation, zero filter, external params preservation, Back/Forward & reload
    await expect(page.locator("#users-table-container")).toContainText("Sarah Chen");
    await expect(page.locator("#orders-table-container")).toContainText("ORD-2026-1000");

    await page.click("#btn-users-filter-zero");
    await expect(page.locator("#users-table-container")).toContainText("1 مورد یافت شد");
    await expect(page.locator("#users-table-container")).toContainText("Sarah Chen");
    await expect(page.locator("#users-table-container")).not.toContainText("Alex Sterling");
    await expect(page.locator("#inspector-url")).toContainText("score");
    await expect(page.locator("#inspector-url")).toContainText("0");

    await page.click("#btn-orders-combined-filter");
    await expect(page.locator("#orders-table-container")).toContainText("34 مورد یافت شد");
    await expect(page.locator("#inspector-url")).toContainText("tm%5Borders%5D%5Bsort%5D");
    await expect(page.locator("#inspector-url")).toContainText("tm%5Busers%5D%5Bfilters%5D");

    // Navigate back & forward in history, verifying async popstate syncs both inspector & table
    await page.click("#btn-history-back");
    await expect(page.locator("#inspector-orders-state")).toContainText('"filters": []');
    await expect(page.locator("#orders-table-container")).toContainText("50 مورد یافت شد");
    await page.click("#btn-history-forward");
    await expect(page.locator("#inspector-orders-state")).toContainText('"field": "amount"');
    await expect(page.locator("#orders-table-container")).toContainText("34 مورد یافت شد");

    await page.click("#btn-preserve-external-params");
    await expect(page.locator("#inspector-url")).toContainText("view=compact");
    await expect(page.locator("#inspector-url")).toContainText("#scenario-multi-table");

    // Reload directly on deep link URL and verify both tables + external params restore cleanly
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-demo-ready", "true");
    await expect(page.locator("#inspector-users-state")).toContainText('"value": "0"');
    await expect(page.locator("#inspector-orders-state")).toContainText('"field": "amount"');
    await expect(page.locator("#inspector-url")).toContainText("view=compact");

    await page.click("#btn-reset-url");
    await expect(page.locator("#inspector-users-state")).toContainText('"filters": []');
    await expect(page.locator("#users-table-container")).toContainText("65 مورد یافت شد");
    await expect(page.locator("#orders-table-container")).toContainText("50 مورد یافت شد");

    // 3. RTL, Interactive Jalali Picker & Leap-Year Esfand Preset + View Mode
    await page.locator('[data-range="۱۴۰۳/۱۲/۲۹ تا ۱۴۰۳/۱۲/۳۰"]').click();
    await expect(page.locator("#debug-gregorian")).toContainText("2025-03-19 → 2025-03-20");
    await expect(page.locator("#jalali-table-container")).toContainText("1 مورد یافت شد");
    await expect(page.locator("#jalali-table-container")).toContainText("Elena Rad");

    await page.locator('[data-range="۱۴۰۳/۰۹/۰۱ تا ۱۴۰۳/۰۸/۰۱"]').click();
    await expect(page.locator("#jalali-validation-error")).toBeVisible();

    await page.click("#btn-jalali-view-mode");
    await expect(page.locator("#jalali-table-container .collapse-row").first()).toBeVisible();
    await page.click("#btn-jalali-view-mode");
    await expect(page.locator("#jalali-table-container .tabulator-row").first()).toBeVisible();

    // 4. Formatter Gallery & XSS Safety
    await expect(page.locator("#formatter-xss-probe")).toContainText("Verified");
    await expect(page.locator("#formatters-gallery-host")).toContainText("<script>window.__tmXss=1</script>Safe Text");
    await expect(page.locator("#formatters-gallery-host")).toContainText("Parseh Gateway (TEH)");
    expect(await page.evaluate(() => (window as unknown as { __tmXss?: unknown }).__tmXss)).toBeUndefined();

    // 5. Operational Workflows: recursive inline table, toggle, locked #1005 403 error, reset
    const opsFirstRow = page.locator("#operations-table-container .tabulator-row").first();
    await opsFirstRow.scrollIntoViewIfNeeded();
    const itemsBtn = opsFirstRow.locator("button:has-text('Items')");
    await expect(itemsBtn).toBeVisible();
    await itemsBtn.click();
    await expect(page.locator(".tbl-mgr-recursive-inline-table")).toContainText("SKU-1001-1");
    await page.locator(".tm-modal-close").click();

    await opsFirstRow.locator("button.tm-op-toggle").click();
    await expect(page.locator("#operations-last-event")).toContainText("Toggled urgent flag for order #1001");

    // Delete cancel keeps order #1001 intact
    const dropdownBtn = opsFirstRow.locator(".tm-dropdown-toggle");
    if (await dropdownBtn.isVisible()) {
      await dropdownBtn.click();
      await page.locator(".tm-dropdown-menu .tm-op-delete").click();
      await page.locator(".tm-confirm-cancel").click();
      await expect(page.locator("#operations-table-container")).toContainText("ORD-2026-1000");
    }

    await page.click("#btn-reset-demo-data");
    await expect(page.locator("#operations-last-event")).toContainText("Reset dataset back to 65 users");

    // 6. Lifecycle Failure/Retry + Stale Race + Empty Placeholder + Unreachable Live Transport
    await page.click("#btn-lab-recover");
    await expect(page.locator("#lifecycle-errors-host")).toContainText("Simulated transient server error");
    await page.click("#btn-lab-retry");
    await expect(page.locator("#lifecycle-errors-host")).toContainText("Recovered on attempt #2");

    await page.click("#btn-lab-stale-race");
    await expect(page.locator("#lifecycle-errors-host")).toContainText("fresh-fast-B");

    await page.click("#btn-lab-empty");
    await expect(page.locator("#lifecycle-errors-host")).toContainText("هیچ داده‌ای");

    // Switch explicitly to Live with unreachable URL (must NOT silently fall back to mock)
    await page.click("#btn-source-live");
    await expect(page.locator("#transport-badge")).toContainText("Live selected");

    expect(pageErrors).toEqual([]);
    expect(failedSameOriginAssets).toEqual([]);
  });

  test("works on mobile viewport (390x844) without layout crashes", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${SUBPATH_URL}?backend=http://127.0.0.1:3344/__offline`);
    await expect(page.locator("html")).toHaveAttribute("data-demo-ready", "true");
    await expect(page.locator("#users-table-container")).toBeVisible();
    await expect(page.locator("#jalali-table-container .collapse-row").first()).toBeVisible();

    expect(pageErrors).toEqual([]);
  });
});
