import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

async function loadEsbuild() {
  for (const anchor of [
    path.join(ROOT, "package.json"),
    path.join(ROOT, "apps/demo/node_modules/vite/package.json"),
    path.join(ROOT, "packages/core/node_modules/tsup/package.json"),
  ]) {
    if (!fs.existsSync(anchor)) continue;
    for (const candidate of [anchor, fs.realpathSync(anchor)]) {
      try {
        const req = createRequire(candidate);
        return req("esbuild");
      } catch {
        // try next resolution anchor
      }
    }
  }
  const pnpmDir = path.join(ROOT, "node_modules/.pnpm");
  if (fs.existsSync(pnpmDir)) {
    const esbuildEntry = fs.readdirSync(pnpmDir).find((dir) => dir.startsWith("esbuild@"));
    if (esbuildEntry) {
      const mainPath = path.join(pnpmDir, esbuildEntry, "node_modules/esbuild/lib/main.js");
      if (fs.existsSync(mainPath)) {
        const req = createRequire(import.meta.url);
        return req(mainPath);
      }
    }
  }
  throw new Error("Unable to locate esbuild in workspace dependencies.");
}

async function findFreePort() {
  return await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
    srv.on("error", reject);
  });
}

async function bundleMswHandlers() {
  const { build } = await loadEsbuild();
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "tm-msw-parity-"));
  const outfile = path.join(outDir, "handlers.mjs");
  await build({
    entryPoints: [path.join(ROOT, "apps/demo/src/mocks/handlers.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile,
    plugins: [
      {
        name: "stub-msw",
        setup(b) {
          b.onResolve({ filter: /^msw$/ }, () => ({ path: "msw", namespace: "msw-stub" }));
          b.onLoad({ filter: /.*/, namespace: "msw-stub" }, () => ({
            contents: "export const http = new Proxy({}, { get: () => () => ({}) }); export const HttpResponse = { json: (b, i) => ({ b, i }) };",
            loader: "js",
          }));
        },
      },
    ],
  });
  return { outDir, mod: await import(pathToFileURL(outfile).href) };
}

async function waitForHealth(baseUrl, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Laravel demo server failed health check at ${baseUrl}/api/health`);
}

async function callBoth(mockMod, baseUrl, method, apiPath, bodyObj) {
  const mockRes = await mockMod.handleMockRequest(`http://mock.local${apiPath}`, method, bodyObj);
  const liveRes = await fetch(`${baseUrl}${apiPath}`, {
    method,
    headers: {
      Accept: "application/json",
      ...(bodyObj ? { "Content-Type": "application/json" } : {}),
    },
    ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
  });
  const liveBody = await liveRes.json();
  return {
    mock: { status: mockRes.status, body: mockRes.body },
    live: { status: liveRes.status, body: liveBody },
  };
}

async function main() {
  const port = await findFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const { outDir, mod: mockMod } = await bundleMswHandlers();

  const phpProc = spawn(
    "php",
    ["-S", `127.0.0.1:${port}`, "-t", "apps/laravel-demo/public", "apps/laravel-demo/public/index.php"],
    { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] }
  );

  let phpStderr = "";
  phpProc.stderr.on("data", (d) => {
    phpStderr += d.toString();
  });

  try {
    await waitForHealth(baseUrl);

    // Ensure both stores begin cleanly seeded
    const resetRes = await callBoth(mockMod, baseUrl, "POST", "/api/demo/reset");
    assert.equal(resetRes.mock.status, 200);
    assert.equal(resetRes.live.status, 200);

    const queryCases = [
      {
        name: "Users default page 1 size 10",
        path: "/api/users?tm[users][page]=1&tm[users][size]=10",
      },
      {
        name: "Users deterministic sort tie-breaker on status desc",
        path: "/api/users?tm[users][page]=2&tm[users][size]=7&tm[users][sort][0][field]=status&tm[users][sort][0][dir]=desc",
      },
      {
        name: "Users zero scalar filter score = 0",
        path: "/api/users?tm[users][filters][0][field]=score&tm[users][filters][0][operator]==&tm[users][filters][0][value]=0",
      },
      {
        name: "Users escaped LIKE characters 100%",
        path: "/api/users?tm[users][filters][0][field]=notes&tm[users][filters][0][operator]=contains&tm[users][filters][0][value]=100%25",
      },
      {
        name: "Users Jalali leap-year Esfand range (1403/12/29 to 1403/12/30 with Persian digits)",
        path:
          "/api/users?tm[users][filters][0][field]=jalali_date&tm[users][filters][0][operator]=jalali_date_range&tm[users][filters][0][value]=" +
          encodeURIComponent("۱۴۰۳/۱۲/۲۹ تا ۱۴۰۳/۱۲/۳۰"),
      },
      {
        name: "Users grouped OR search across name/email/notes",
        path: "/api/users?tm[users][filters][0][field]=search&tm[users][filters][0][operator]=contains&tm[users][filters][0][value]=Team_Alpha",
      },
      {
        name: "Orders combined in + between + sort desc + tie-breaker",
        path: "/api/orders?tm[orders][filters][0][field]=status&tm[orders][filters][0][operator]=in&tm[orders][filters][0][value]=completed,processing&tm[orders][filters][1][field]=amount&tm[orders][filters][1][operator]=between&tm[orders][filters][1][value]=200,1500&tm[orders][sort][0][field]=status&tm[orders][sort][0][dir]=asc",
      },
      {
        name: "Orders Eloquent relation filter customer_role = Admin",
        path: "/api/orders?tm[orders][filters][0][field]=customer_role&tm[orders][filters][0][operator]==&tm[orders][filters][0][value]=Admin",
      },
      {
        name: "Orders child items endpoint /api/orders/1001/items",
        path: "/api/orders/1001/items",
      },
    ];

    for (const c of queryCases) {
      const { mock, live } = await callBoth(mockMod, baseUrl, "GET", c.path);
      assert.equal(mock.status, 200, `${c.name}: mock status`);
      assert.equal(live.status, 200, `${c.name}: live status`);

      const mockIds = mock.body.data.map((r) => r.id);
      const liveIds = live.body.data.map((r) => r.id);
      assert.deepEqual(mockIds, liveIds, `${c.name}: ordered row IDs mismatch`);

      assert.equal(mock.body.meta.current_page, live.body.meta.current_page, `${c.name}: current_page`);
      assert.equal(mock.body.meta.per_page, live.body.meta.per_page, `${c.name}: per_page`);
      assert.equal(mock.body.meta.total, live.body.meta.total, `${c.name}: total`);
      assert.equal(mock.body.meta.last_page, live.body.meta.last_page, `${c.name}: last_page`);
      console.log(`PASS parity: ${c.name} (total=${live.body.meta.total}, ids=${JSON.stringify(liveIds)})`);
    }

    // Error parity: inverted Jalali range -> HTTP 422
    const inverted = await callBoth(
      mockMod,
      baseUrl,
      "GET",
      `/api/orders?tm[orders][filters][0][field]=order_date&tm[orders][filters][0][operator]=jalali_date_range&tm[orders][filters][0][value]=${encodeURIComponent("1403/09/01 تا 1403/08/01")}`
    );
    assert.equal(inverted.mock.status, 422, "inverted Jalali mock must be 422");
    assert.equal(inverted.live.status, 422, "inverted Jalali live must be 422");
    console.log("PASS parity: Inverted Jalali range returns HTTP 422 across Mock & Laravel");

    // Authorization parity: locked order #1005 -> HTTP 403
    const locked = await callBoth(mockMod, baseUrl, "PATCH", "/api/orders/1005", {
      field: "customer",
      value: "Forbidden Edit",
    });
    assert.equal(locked.mock.status, 403, "locked order mock must be 403");
    assert.equal(locked.live.status, 403, "locked order live must be 403");
    console.log("PASS parity: Locked order #1005 returns HTTP 403 across Mock & Laravel");

    // Validation parity: negative amount -> HTTP 422
    const badAmount = await callBoth(mockMod, baseUrl, "PATCH", "/api/orders/1001", {
      field: "amount",
      value: -50,
    });
    assert.equal(badAmount.mock.status, 422, "invalid amount mock must be 422");
    assert.equal(badAmount.live.status, 422, "invalid amount live must be 422");
    console.log("PASS parity: Negative amount returns HTTP 422 across Mock & Laravel");

    // Mutation persistence + readback parity
    const editOk = await callBoth(mockMod, baseUrl, "PATCH", "/api/orders/1001", {
      field: "customer",
      value: "Parity Verified Customer",
    });
    assert.equal(editOk.mock.status, 200);
    assert.equal(editOk.live.status, 200);
    const readBack = await callBoth(
      mockMod,
      baseUrl,
      "GET",
      "/api/orders?tm[orders][filters][0][field]=id&tm[orders][filters][0][operator]==&tm[orders][filters][0][value]=1001"
    );
    assert.equal(readBack.mock.body.data[0].customer, "Parity Verified Customer");
    assert.equal(readBack.live.body.data[0].customer, "Parity Verified Customer");
    console.log("PASS parity: Inline edit persisted cleanly and verified via readback");

    // Clean reset after parity mutations
    await callBoth(mockMod, baseUrl, "POST", "/api/demo/reset");
    console.log("All behavioral parity checks PASSED across MSW Mock and Live Laravel 12!");
  } finally {
    phpProc.kill("SIGTERM");
    fs.rmSync(outDir, { recursive: true, force: true });
    if (phpStderr.includes("Fatal error")) {
      console.error("PHP stderr:", phpStderr);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
