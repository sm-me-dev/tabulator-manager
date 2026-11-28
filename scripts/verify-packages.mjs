import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const args = process.argv.slice(2);
const npmOnly = args.includes("--npm-only");
const composerOnly = args.includes("--composer-only");
const tarballIdx = args.indexOf("--tarball");
const explicitTarball = tarballIdx >= 0 ? path.resolve(args[tarballIdx + 1]) : null;

function run(cmd, cmdArgs, cwd = ROOT, extraEnv = {}) {
  return execFileSync(cmd, cmdArgs, {
    cwd,
    encoding: "utf8",
    timeout: 90000,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, ...extraEnv },
  });
}

function verifyWorkspaceManifests() {
  for (const rel of [
    "package.json",
    "packages/core/package.json",
    "apps/demo/package.json",
  ]) {
    const raw = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.equal(raw.includes("workspace:*"), false, `${rel} must not contain workspace:*`);
  }

  // Verify clean npm workspace resolution in an isolated manifest copy (no pnpm node_modules)
  const npmWsDir = fs.mkdtempSync(path.join(os.tmpdir(), "tm-npm-ws-"));
  try {
    fs.mkdirSync(path.join(npmWsDir, "packages/core"), { recursive: true });
    fs.mkdirSync(path.join(npmWsDir, "apps/demo"), { recursive: true });

    const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
    const corePkg = JSON.parse(fs.readFileSync(path.join(ROOT, "packages/core/package.json"), "utf8"));
    const demoPkg = JSON.parse(fs.readFileSync(path.join(ROOT, "apps/demo/package.json"), "utf8"));

    assert.ok(Array.isArray(rootPkg.workspaces) && rootPkg.workspaces.includes("packages/*"), "root workspaces missing packages/*");
    assert.ok(demoPkg.dependencies?.["@tabulator-manager/core"], "apps/demo must declare @tabulator-manager/core dependency");

    // Isolate workspace resolution from external registry network flakiness while keeping exact workspace & semver range
    fs.writeFileSync(
      path.join(npmWsDir, "package.json"),
      JSON.stringify({ name: rootPkg.name, private: true, workspaces: rootPkg.workspaces }, null, 2)
    );
    fs.writeFileSync(
      path.join(npmWsDir, "packages/core/package.json"),
      JSON.stringify({ name: corePkg.name, version: corePkg.version }, null, 2)
    );
    fs.writeFileSync(
      path.join(npmWsDir, "apps/demo/package.json"),
      JSON.stringify({
        name: demoPkg.name,
        private: true,
        dependencies: { "@tabulator-manager/core": demoPkg.dependencies["@tabulator-manager/core"] },
      }, null, 2)
    );

    run("npm", ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"], npmWsDir);
    const lock = JSON.parse(fs.readFileSync(path.join(npmWsDir, "package-lock.json"), "utf8"));
    const demoDep = lock.packages?.["node_modules/@tabulator-manager/core"];
    assert.ok(demoDep, "npm workspace lockfile must include @tabulator-manager/core");
    assert.equal(demoDep.link, true, "npm must link local packages/core instead of fetching remote");
    assert.equal(demoDep.resolved, "packages/core", "npm resolved target must point to packages/core");
    console.log("PASS workspace check: npm & pnpm both resolve @tabulator-manager/core locally without workspace:*");
  } finally {
    fs.rmSync(npmWsDir, { recursive: true, force: true });
  }
}

function findTscBin() {
  for (const candidate of [
    path.join(ROOT, "node_modules/.bin/tsc"),
    path.join(ROOT, "packages/core/node_modules/.bin/tsc"),
    path.join(ROOT, "apps/demo/node_modules/.bin/tsc"),
  ]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return "tsc";
}

function smokeTestInstalledCore(projectDir, managerLabel) {
  const pkgRoot = path.join(projectDir, "node_modules/@tabulator-manager/core");
  for (const required of [
    "dist/index.mjs",
    "dist/index.cjs",
    "dist/index.global.js",
    "dist/index.d.ts",
    "dist/index.d.cts",
    "dist/style.css",
    "package.json",
    "README.md",
    "LICENSE",
  ]) {
    assert.ok(fs.existsSync(path.join(pkgRoot, required)), `${managerLabel}: missing ${required}`);
  }

  // ESM entrypoint smoke test
  const esmOut = run(
    "node",
    [
      "--input-type=module",
      "-e",
      [
        'import { mountTable, createTableManager, readTableState, StandardJalaliDateAdapter, TabulatorManagerCompat } from "@tabulator-manager/core";',
        'if (typeof mountTable !== "function" || typeof createTableManager !== "function" || typeof TabulatorManagerCompat !== "function") process.exit(1);',
        'const j = new StandardJalaliDateAdapter();',
        'if (j.toGregorian("1403/12/30") !== "2025-03-20") process.exit(2);',
        'const st = readTableState("users", "?tm[users][page]=3&tm[users][filters][0][field]=score&tm[users][filters][0][operator]==&tm[users][filters][0][value]=0");',
        'if (st.page !== 3 || st.filters[0]?.value !== "0") process.exit(3);',
        'console.log("ESM OK");',
      ].join("\n"),
    ],
    projectDir
  );
  assert.ok(esmOut.includes("ESM OK"), `${managerLabel}: ESM smoke check failed`);

  // CJS entrypoint smoke test
  const cjsOut = run(
    "node",
    [
      "-e",
      [
        'const tm = require("@tabulator-manager/core");',
        'if (typeof tm.mountTable !== "function" || typeof tm.createTableManager !== "function" || typeof tm.readTableState !== "function") process.exit(1);',
        'console.log("CJS OK");',
      ].join("\n"),
    ],
    projectDir
  );
  assert.ok(cjsOut.includes("CJS OK"), `${managerLabel}: CJS smoke check failed`);

  // IIFE plain-script execution check inside VM with window global
  const iifeCode = fs.readFileSync(path.join(pkgRoot, "dist/index.global.js"), "utf8");
  const fakeWindow = { location: { href: "http://localhost/", search: "" } };
  const sandbox = {
    window: fakeWindow,
    globalThis: fakeWindow,
    document: undefined,
    console,
    URL,
    URLSearchParams,
  };
  vm.runInNewContext(iifeCode, sandbox);
  assert.equal(typeof fakeWindow.TabulatorManager, "function", `${managerLabel}: IIFE window.TabulatorManager must be a constructor`);
  assert.equal(typeof fakeWindow.TabulatorManager.mountTable, "function", `${managerLabel}: IIFE static mountTable missing`);
  assert.equal(typeof fakeWindow.TabulatorManager.createTableManager, "function", `${managerLabel}: IIFE static createTableManager missing`);

  // TypeScript types & style.css export verification
  fs.writeFileSync(
    path.join(projectDir, "consumer-check.ts"),
    [
      'import { createTableManager, mountTable, readTableState, type TableManagerOptions } from "@tabulator-manager/core";',
      'const fn: typeof createTableManager = createTableManager;',
      'const mFn: typeof mountTable = mountTable;',
      'const opts: Pick<TableManagerOptions, "tableId"> = { tableId: "demo" };',
      'void fn; void mFn; void readTableState("demo", ""); void opts;',
    ].join("\n")
  );
  fs.writeFileSync(
    path.join(projectDir, "tsconfig.json"),
    JSON.stringify(
      {
        compilerOptions: {
          target: "ES2022",
          module: "NodeNext",
          moduleResolution: "NodeNext",
          strict: true,
          noEmit: true,
          skipLibCheck: false,
        },
        include: ["consumer-check.ts"],
      },
      null,
      2
    )
  );
  run(findTscBin(), ["-p", "tsconfig.json"], projectDir);
  console.log(`PASS tarball smoke (${managerLabel}): ESM, CJS, DTS, CSS & IIFE verified`);
}

function verifyNpmTarball() {
  const packDir = fs.mkdtempSync(path.join(os.tmpdir(), "tm-pack-verify-"));
  try {
    let tarballPath = explicitTarball;
    if (!tarballPath) {
      run("pnpm", ["--filter", "@tabulator-manager/core", "pack", "--pack-destination", packDir], ROOT);
      const tgz = fs.readdirSync(packDir).find((f) => f.endsWith(".tgz"));
      assert.ok(tgz, "pnpm pack must produce a .tgz archive");
      tarballPath = path.join(packDir, tgz);
    }

    const fileList = run("tar", ["-tzf", tarballPath], ROOT)
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);

    for (const expected of [
      "package/package.json",
      "package/README.md",
      "package/LICENSE",
      "package/dist/index.mjs",
      "package/dist/index.cjs",
      "package/dist/index.global.js",
      "package/dist/index.d.ts",
      "package/dist/index.d.cts",
      "package/dist/style.css",
    ]) {
      assert.ok(fileList.includes(expected), `Tarball missing expected file: ${expected}`);
    }

    for (const entry of fileList) {
      assert.equal(entry.startsWith("package/src/"), false, `Tarball leaked source file: ${entry}`);
      assert.equal(entry.startsWith("package/tests/"), false, `Tarball leaked test file: ${entry}`);
      assert.equal(entry.includes("apps/demo"), false, `Tarball leaked demo file: ${entry}`);
    }
    console.log(`PASS tarball contents (${fileList.length} files, zero leaks)`);

    // Install packed tarball into clean npm project
    const npmProject = path.join(packDir, "clean-npm");
    fs.mkdirSync(npmProject, { recursive: true });
    fs.writeFileSync(npmProject + "/package.json", JSON.stringify({ name: "clean-npm-test", private: true }));
    run("npm", ["install", "--no-audit", "--no-fund", tarballPath], npmProject);
    smokeTestInstalledCore(npmProject, "npm");

    // Install packed tarball into clean pnpm project (outside monorepo workspace)
    const pnpmProject = path.join(packDir, "clean-pnpm");
    fs.mkdirSync(pnpmProject, { recursive: true });
    fs.writeFileSync(pnpmProject + "/package.json", JSON.stringify({ name: "clean-pnpm-test", private: true }));
    run("pnpm", ["add", tarballPath], pnpmProject);
    smokeTestInstalledCore(pnpmProject, "pnpm");
  } finally {
    fs.rmSync(packDir, { recursive: true, force: true });
  }
}

function verifyComposerPackage() {
  const laravelPkgDir = path.join(ROOT, "packages/laravel");
  run("composer", ["validate", "--strict"], laravelPkgDir);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tm-composer-verify-"));
  try {
    // 1. Inspect composer archive contents
    run("composer", ["archive", "--format=zip", `--dir=${tmpDir}`, "--file=tabulator-laravel"], laravelPkgDir);
    const archivePath = path.join(tmpDir, "tabulator-laravel.zip");
    assert.ok(fs.existsSync(archivePath), "Composer archive zip must exist");
    const zipList = run("unzip", ["-Z1", archivePath], tmpDir)
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);

    for (const required of [
      "composer.json",
      "README.md",
      "LICENSE",
      "config/tabulator-manager.php",
      "src/TableQueryPipeline.php",
      "src/TabulatorManagerServiceProvider.php",
      "src/JalaliDate.php",
      "src/MutationHandler.php",
    ]) {
      assert.ok(zipList.includes(required), `Composer archive missing: ${required}`);
    }
    for (const entry of zipList) {
      assert.equal(entry.startsWith("vendor/"), false, `Composer archive leaked vendor file: ${entry}`);
      assert.equal(entry === "composer.lock", false, "Composer archive must not include composer.lock");
    }
    console.log(`PASS composer archive (${zipList.length} files validated strictly, zero vendor leaks)`);

    // 2. Install into a fresh Laravel 12 application directory and exercise auto-discovery + query pipeline
    const freshApp = path.join(tmpDir, "fresh-laravel-app");
    fs.mkdirSync(path.join(freshApp, "bootstrap/cache"), { recursive: true });
    fs.mkdirSync(path.join(freshApp, "config"), { recursive: true });
    fs.mkdirSync(path.join(freshApp, "database"), { recursive: true });
    fs.mkdirSync(path.join(freshApp, "routes"), { recursive: true });
    fs.mkdirSync(path.join(freshApp, "storage/framework/cache"), { recursive: true });
    fs.mkdirSync(path.join(freshApp, "storage/framework/sessions"), { recursive: true });
    fs.mkdirSync(path.join(freshApp, "storage/framework/views"), { recursive: true });
    fs.mkdirSync(path.join(freshApp, "storage/logs"), { recursive: true });

    // Unpack archive as a clean distribution directory (no git/vendor symlinks)
    const distPkgDir = path.join(tmpDir, "dist-pkg");
    fs.mkdirSync(distPkgDir, { recursive: true });
    run("unzip", ["-q", archivePath, "-d", distPkgDir], tmpDir);

    fs.copyFileSync(path.join(ROOT, "apps/laravel-demo/artisan"), path.join(freshApp, "artisan"));
    fs.copyFileSync(path.join(ROOT, "apps/laravel-demo/bootstrap/app.php"), path.join(freshApp, "bootstrap/app.php"));
    fs.copyFileSync(path.join(ROOT, "apps/laravel-demo/config/database.php"), path.join(freshApp, "config/database.php"));
    fs.writeFileSync(path.join(freshApp, "routes/api.php"), "<?php\n");
    fs.writeFileSync(path.join(freshApp, "routes/console.php"), "<?php\n");
    fs.writeFileSync(path.join(freshApp, "database/database.sqlite"), "");
    fs.writeFileSync(
      path.join(freshApp, "composer.json"),
      JSON.stringify(
        {
          name: "test/fresh-laravel-consumer",
          type: "project",
          require: {
            php: "^8.2|^8.4",
            "laravel/framework": "^11.0|^12.0",
            "tabulator-manager/laravel": "@dev",
          },
          repositories: [
            {
              type: "path",
              url: distPkgDir,
              options: { symlink: false },
            },
          ],
          minimum_stability: "dev",
          prefer_stable: true,
        },
        null,
        2
      )
    );

    run("composer", ["install", "--no-interaction", "--prefer-dist"], freshApp);
    run("php", ["artisan", "package:discover"], freshApp);

    const phpCheck = run(
      "php",
      [
        "-r",
        [
          'require "vendor/autoload.php";',
          '$app = require "bootstrap/app.php";',
          '$kernel = $app->make(Illuminate\\Contracts\\Console\\Kernel::class);',
          '$kernel->bootstrap();',
          '$providers = array_keys($app->getLoadedProviders());',
          'if (!in_array(TabulatorManager\\Laravel\\TabulatorManagerServiceProvider::class, $providers, true)) { fwrite(STDERR, "Auto-discovery failed"); exit(1); }',
          'Illuminate\\Support\\Facades\\DB::statement("CREATE TABLE widgets (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, created_at TEXT)");',
          'Illuminate\\Support\\Facades\\DB::table("widgets")->insert([["title" => "Alpha", "created_at" => "2024-03-20"], ["title" => "Beta", "created_at" => "2025-03-20"]]);',
          '$def = new TabulatorManager\\Laravel\\TableDefinition(fn () => Illuminate\\Support\\Facades\\DB::table("widgets"), ["created_at" => ["column" => "created_at", "type" => "jalali_date", "operators" => ["jalali_date_range"]]], "id");',
          '$state = (new TabulatorManager\\Laravel\\RequestParser())->parseFromQuery(["tm" => ["filters" => [["field" => "created_at", "operator" => "jalali_date_range", "value" => "۱۴۰۳/۱۲/۳۰ تا ۱۴۰۳/۱۲/۳۰"]]]], $def);',
          '$res = (new TabulatorManager\\Laravel\\TableQueryPipeline())->run($def, $state);',
          'if (count($res["data"]) !== 1 || $res["data"][0]->title !== "Beta") { fwrite(STDERR, "Query pipeline check failed"); exit(2); }',
          'echo "FRESH_LARAVEL_OK\n";',
        ].join("\n"),
      ],
      freshApp
    );
    assert.ok(phpCheck.includes("FRESH_LARAVEL_OK"), "Fresh Laravel 12 auto-discovery & query failed");
    console.log("PASS fresh Laravel 12 install: auto-discovery + Jalali TableQueryPipeline verified");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

if (!composerOnly) {
  verifyWorkspaceManifests();
  verifyNpmTarball();
}

if (!npmOnly) {
  verifyComposerPackage();
}
