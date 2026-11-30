// Builds the installable webOS package: dist/tv.arvio.webos_<version>_all.ipk
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "../dist");
fs.mkdirSync(out, { recursive: true });
// Run the CLI script with this Node directly (node_modules/.bin shims are .cmd files on Windows).
const ares = path.join(here, "../node_modules/@webos-tools/cli/bin/ares-package.js");
execFileSync(process.execPath, [ares, "--no-minify", "-o", out, path.join(here, "src")], { stdio: "inherit" });
