import * as esbuild from "esbuild";
import { fileURLToPath } from "node:url";
import path from "node:path";
const here = path.dirname(fileURLToPath(import.meta.url));
export async function buildPolyfills(outfile) {
  await esbuild.build({
    entryPoints: [path.join(here, "polyfills/index.js")], bundle: true, minify: true, format: "iife",
    target: ["chrome53"], outfile, legalComments: "none"
  });
}
if (import.meta.url === `file://${process.argv[1]}`) await buildPolyfills(process.argv[2]);
