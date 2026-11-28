import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const demoDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(demoDir, "../..");
const vendorDir = path.join(demoDir, "public", "vendor");

fs.mkdirSync(vendorDir, { recursive: true });

function copyFirstExisting(candidates, destName) {
  for (const src of candidates) {
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(vendorDir, destName));
      return;
    }
  }
  throw new Error(`Missing required vendor asset for ${destName}. Tried:\n${candidates.join("\n")}`);
}

copyFirstExisting(
  [
    path.join(repoRoot, "packages/core/dist/index.global.js"),
    path.join(demoDir, "node_modules/@tabulator-manager/core/dist/index.global.js"),
  ],
  "tabulator-manager.global.js"
);

copyFirstExisting(
  [
    path.join(repoRoot, "packages/core/dist/style.css"),
    path.join(demoDir, "node_modules/@tabulator-manager/core/dist/style.css"),
  ],
  "tabulator-manager.css"
);

copyFirstExisting(
  [
    path.join(demoDir, "node_modules/tabulator-tables/dist/js/tabulator.min.js"),
    path.join(repoRoot, "node_modules/tabulator-tables/dist/js/tabulator.min.js"),
  ],
  "tabulator.min.js"
);

copyFirstExisting(
  [
    path.join(demoDir, "node_modules/tabulator-tables/dist/css/tabulator_midnight.min.css"),
    path.join(repoRoot, "node_modules/tabulator-tables/dist/css/tabulator_midnight.min.css"),
  ],
  "tabulator_midnight.min.css"
);
