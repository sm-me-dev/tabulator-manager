import { defineConfig } from "tsup";
import fs from "node:fs";
import path from "node:path";

export default defineConfig([
  {
    entry: ["src/index.ts"],
    format: ["esm", "cjs"],
    dts: true,
    sourcemap: true,
    clean: true,
    minify: true,
    outExtension({ format }) {
      return {
        js: format === "esm" ? ".mjs" : ".cjs",
      };
    },
  },
  {
    entry: ["src/index.ts"],
    format: ["iife"],
    globalName: "__TabulatorManagerBundle",
    dts: false,
    sourcemap: true,
    clean: false,
    minify: true,
    outExtension() {
      return { js: ".global.js" };
    },
    footer: {
      js: "var TabulatorManager=(function(e){var C=e&&e.TabulatorManagerCompat?e.TabulatorManagerCompat:function(){};if(e){Object.assign(C,e);}if(typeof window!=='undefined'){window.TabulatorManager=C;}return C;})(typeof __TabulatorManagerBundle!=='undefined'?__TabulatorManagerBundle:undefined);",
    },
    async onSuccess() {
      fs.copyFileSync(
        path.resolve("src/styles.css"),
        path.resolve("dist/style.css")
      );
    },
  },
]);
