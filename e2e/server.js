import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DEMO_DIST = path.join(ROOT, "apps", "demo", "dist");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".cjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function safeResolveUnder(baseDir, relPath) {
  const cleanRel = relPath.replace(/^\/+/, "");
  const resolved = path.resolve(baseDir, cleanRel);
  if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

export function createServer() {
  const requestCounts = {
    total: 0,
    byPath: {},
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || "localhost:3344"}`);
    requestCounts.total++;
    requestCounts.byPath[url.pathname] = (requestCounts.byPath[url.pathname] || 0) + 1;

    // API endpoint for server-side paginated fixture data
    if (url.pathname.startsWith("/api/articles")) {
      const page = Number(url.searchParams.get("tm[articles][page]") || 1);
      const allArticles = [
        { id: 1, title: "First Article", status: "published" },
        { id: 2, title: "Second Article", status: "draft" },
        { id: 3, title: "Third Article", status: "published" },
        { id: 4, title: "Fourth Article", status: "archived" },
        { id: 5, title: "Fifth Article", status: "published" },
      ];
      const perPage = 2;
      const start = (page - 1) * perPage;
      const data = allArticles.slice(start, start + perPage);

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          data,
          meta: {
            current_page: page,
            per_page: perPage,
            total: allArticles.length,
            last_page: Math.ceil(allArticles.length / perPage),
          },
        })
      );
      return;
    }

    if (url.pathname === "/__metrics") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(requestCounts));
      return;
    }

    if (url.pathname.startsWith("/__offline")) {
      res.writeHead(503, {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      });
      res.end(JSON.stringify({ status: "offline", message: "Backend service is sleeping (503)" }));
      return;
    }

    // Serve built Pages demo under repository subpath `/tabulator-manager/`
    if (url.pathname === "/tabulator-manager") {
      res.writeHead(301, { Location: `/tabulator-manager/${url.search}` });
      res.end();
      return;
    }

    let filePath = null;
    if (url.pathname.startsWith("/tabulator-manager/")) {
      const subPath = url.pathname.slice("/tabulator-manager/".length) || "index.html";
      filePath = safeResolveUnder(DEMO_DIST, subPath.endsWith("/") ? `${subPath}index.html` : subPath);
    } else if (url.pathname.startsWith("/fixtures/")) {
      filePath = safeResolveUnder(path.join(__dirname, "fixtures"), url.pathname.slice("/fixtures/".length));
    } else if (url.pathname.startsWith("/packages/core/dist/")) {
      filePath = safeResolveUnder(
        path.join(ROOT, "packages", "core", "dist"),
        url.pathname.slice("/packages/core/dist/".length)
      );
    } else {
      filePath = safeResolveUnder(path.join(__dirname, "fixtures"), url.pathname);
    }

    if (!filePath) {
      res.writeHead(403, { "Content-Type": "text/plain" });
      res.end("Forbidden");
      return;
    }

    fs.readFile(filePath, (err, data) => {
      if (err) {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("Not Found: " + url.pathname);
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
      res.end(data);
    });
  });

  return { server, requestCounts };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const PORT = process.env.PORT || 3344;
  const { server } = createServer();
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`E2E Fixture & Pages Subpath Server running on http://127.0.0.1:${PORT}`);
  });
}
