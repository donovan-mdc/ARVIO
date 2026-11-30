// Down-compiles every client chunk Next.js emitted (.next/static/**/*.js) to the
// syntax Chromium 53 (webOS TV 4.x) understands. Runtime APIs are handled by
// polyfills.js; this step only rewrites syntax.
//   1. Babel rewrites regex features esbuild cannot lower (\p{..}, named groups, /s, /v)
//   2. esbuild lowers everything else (async/await, ?. ??, object spread, class
//      fields, optional catch binding, trailing commas, **=, etc.)
//   3. acorn re-parses the result as ES2016 to prove nothing newer slipped through.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import * as esbuild from "esbuild";
import * as acorn from "acorn";
import { transformAsync } from "@babel/core";

const require = createRequire(import.meta.url);
export const TARGET = ["chrome53"];
const REGEX_PLUGINS = [
  "@babel/plugin-transform-unicode-sets-regex",
  "@babel/plugin-transform-unicode-property-regex",
  "@babel/plugin-transform-named-capturing-groups-regex",
  "@babel/plugin-transform-dotall-regex"
].map((name) => require.resolve(name)).concat(require.resolve("./babel-regexp-strings.cjs"));
const MODERN_REGEX = /\\[pP]\{|\(\?<[A-Za-z_$]|\/[dgimuy]*[sv][dgimuy]*\b|RegExp\(/;

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith(".js")) out.push(full);
  }
  return out;
}

export async function lowerSource(code, file) {
  if (MODERN_REGEX.test(code)) {
    const result = await transformAsync(code, {
      filename: file, babelrc: false, configFile: false, compact: true, comments: false,
      sourceType: "unambiguous", plugins: REGEX_PLUGINS, parserOpts: { allowReturnOutsideFunction: true }
    });
    code = result.code;
  }
  const out = await esbuild.transform(code, {
    loader: "js", target: TARGET, minify: process.env.LEGACY_DEBUG !== "1", legalComments: "none", charset: "utf8",
    // Scripts share one global scope: an IIFE keeps esbuild's lowering helpers
    // (__async, __spreadValues, ... minified to short names) out of it.
    format: "iife",
    supported: { "dynamic-import": true } // webpack handles chunk loading itself
  });
  acorn.parse(out.code, { ecmaVersion: 2016, sourceType: "script" });
  return out.code;
}

export async function transformJs(staticDir) {
  const files = walk(staticDir);
  let changed = 0;
  const failures = [];
  await Promise.all(files.map(async (file) => {
    const source = fs.readFileSync(file, "utf8");
    try {
      acorn.parse(source, { ecmaVersion: 2016, sourceType: "script" });
      // Already legacy syntax, but regex literals still need checking.
      if (!MODERN_REGEX.test(source)) return;
    } catch { /* needs lowering */ }
    try {
      fs.writeFileSync(file, await lowerSource(source, file));
      changed++;
    } catch (error) {
      failures.push(`${path.relative(staticDir, file)}: ${error.message.split("\n")[0]}`);
    }
  }));
  return { files: files.length, changed, failures };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2];
  const result = await transformJs(dir);
  console.log(`JS: ${result.changed}/${result.files} chunks lowered to Chromium 53 syntax`);
  if (result.failures.length) { console.error(result.failures.join("\n")); process.exit(1); }
}
