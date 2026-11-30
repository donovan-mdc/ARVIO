// Post-processes a finished `next build` (web/.next) into the webOS TV 4.x legacy
// build. Run after `npm run build` in web/ with NEXT_PUBLIC_LEGACY_TV=true.
//   node webos/legacy/build.mjs [path/to/web] --prepare   (before next build)
//   node webos/legacy/build.mjs [path/to/web]             (after next build)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { transformJs } from "./transform-js.mjs";
import { transformCssDir } from "./transform-css.mjs";
import { buildPolyfills } from "./build-polyfills.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const web = path.resolve(args.find((a) => !a.startsWith("--")) || path.join(here, "../../web"));
// Next.js only serves public/ files that exist when `next build` runs, so
// `--prepare` (before the build) reserves the polyfill path.
if (args.includes("--prepare")) {
  const file = path.join(web, "public/legacy-tv/polyfills.js");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!fs.existsSync(file)) fs.writeFileSync(file, "/* replaced by webos/legacy/build.mjs */\n");
  console.log("Prepared", file);
  process.exit(0);
}
const distDir = path.join(web, process.env.ARVIO_BUILD_DIR || ".next");
// Keep the pristine client output so the transform can be re-run after edits.
const pristine = path.join(distDir, "static.pristine");
const buildId = fs.readFileSync(path.join(distDir, "BUILD_ID"), "utf8").trim();
const pristineId = path.join(pristine, ".build-id");
if (fs.existsSync(pristine) && (!fs.existsSync(pristineId) || fs.readFileSync(pristineId, "utf8") !== buildId)) fs.rmSync(pristine, { recursive: true, force: true });
if (!fs.existsSync(pristine)) { fs.cpSync(path.join(distDir, "static"), pristine, { recursive: true }); fs.writeFileSync(pristineId, buildId); }
else { fs.rmSync(path.join(distDir, "static"), { recursive: true, force: true }); fs.cpSync(pristine, path.join(distDir, "static"), { recursive: true }); }

const css = transformCssDir(path.join(distDir, "static"));
// Hand-tuned rules for layouts the automatic grid->flex fallback cannot express.
const overrides = path.join(here, "overrides.css");
if (fs.existsSync(overrides)) {
  const cssFiles = fs.readdirSync(path.join(distDir, "static/css")).filter((f) => f.endsWith(".css"));
  // Appended to every sheet so it wins regardless of which chunk loads last.
  const extra = css.transform(fs.readFileSync(overrides, "utf8"));
  for (const f of cssFiles) fs.appendFileSync(path.join(distDir, "static/css", f), "\n" + extra);
}
css.finish();
fs.mkdirSync(path.join(here, "polyfills/generated"), { recursive: true });
fs.writeFileSync(path.join(here, "polyfills/generated/css-data.js"), `export default ${JSON.stringify(css.data)};\n`);
console.log("CSS:", JSON.stringify(css.stats));
const js = await transformJs(path.join(distDir, "static"));
console.log(`JS: ${js.changed}/${js.files} chunks lowered`);
if (js.failures.length) { console.error(js.failures.join("\n")); process.exit(1); }
const out = path.join(web, "public/legacy-tv/polyfills.js");
fs.mkdirSync(path.dirname(out), { recursive: true });
await buildPolyfills(out);
console.log("Polyfills:", out, fs.statSync(out).size, "bytes");
