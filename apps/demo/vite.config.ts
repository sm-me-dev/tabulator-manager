import { defineConfig } from "vite";

// Support explicit VITE_BASE_PATH / BASE_PATH or derive GitHub Project Pages subpath from GITHUB_REPOSITORY.
const rawBase =
  process.env.VITE_BASE_PATH ||
  process.env.BASE_PATH ||
  (process.env.GITHUB_REPOSITORY ? `/${process.env.GITHUB_REPOSITORY.split("/")[1]}/` : "/");
const base = rawBase.endsWith("/") ? rawBase : `${rawBase}/`;

export default defineConfig({
  base,
  publicDir: "public",
  build: {
    outDir: "dist",
    sourcemap: true,
    chunkSizeWarningLimit: 1000,
  },
});
