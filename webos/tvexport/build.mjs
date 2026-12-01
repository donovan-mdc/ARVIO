// TV-only build: static ARVIO pages (next export) + the legacy Chromium 53 transform,
// written to webos/www for the on-TV server (webos/tvserver).
//   node webos/tvexport/build.mjs
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { cloudEnv } from "../cloud.mjs";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const webos = path.resolve(here, "..");
const web = path.resolve(webos, "../web");
const www = path.join(webos, "www");
const npm = process.platform === "win32" ? path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js") : null;

function run(cmd, args, cwd, env = {}) {
  console.log(`$ ${[cmd, ...args].join(" ")}`);
  const r = spawnSync(cmd, args, { cwd, stdio: "inherit", env: { ...process.env, ...env } });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} exited ${r.status}`);
}
const npmRun = (args, cwd, env) => npm ? run(process.execPath, [npm, ...args], cwd, env) : run("npm", args, cwd, env);

// Route handlers and dev pages can't be exported; "_" folders are private in the app router.
const hidden = [["app/api", "app/_api"], ["app/dev", "app/_dev"]].map(([a, b]) => [path.join(web, a), path.join(web, b)]);
const env = {
  ARVIO_TV_EXPORT: "true", NEXT_PUBLIC_LEGACY_TV: "true", ...cloudEnv(),
  NEXT_PUBLIC_TV_ONLY: "true", NEXT_TELEMETRY_DISABLED: "1",
  NODE_OPTIONS: process.env.NODE_OPTIONS || "--max-old-space-size=6144",
};

if (!fs.existsSync(path.join(web, "node_modules", "next"))) npmRun(["ci", "--no-audit", "--no-fund"], web);
run(process.execPath, [path.join(webos, "legacy", "build.mjs"), "--prepare"], web);
fs.rmSync(path.join(web, ".next"), { recursive: true, force: true });
fs.rmSync(path.join(web, "out"), { recursive: true, force: true });
for (const [a, b] of hidden) if (fs.existsSync(a)) fs.renameSync(a, b);
try {
  npmRun(["run", "build"], web, env);
} finally {
  for (const [a, b] of hidden) if (fs.existsSync(b)) fs.renameSync(b, a);
}
run(process.execPath, [path.join(webos, "legacy", "build.mjs")], web, env);

fs.rmSync(www, { recursive: true, force: true });
fs.cpSync(path.join(web, "out"), www, { recursive: true });
// The export copied pristine chunks; replace them with the lowered ones.
fs.rmSync(path.join(www, "_next", "static"), { recursive: true, force: true });
fs.cpSync(path.join(web, ".next", "static"), path.join(www, "_next", "static"), { recursive: true, filter: (s) => !s.includes("static.pristine") });
fs.copyFileSync(path.join(web, "public", "legacy-tv", "polyfills.js"), path.join(www, "legacy-tv", "polyfills.js"));
let files = 0, bytes = 0;
(function walk(d) { for (const n of fs.readdirSync(d)) { const f = path.join(d, n); const s = fs.statSync(f); if (s.isDirectory()) walk(f); else { files++; bytes += s.size; } } })(www);
console.log(`webos/www: ${files} files, ${(bytes / 1048576).toFixed(1)} MB`);
