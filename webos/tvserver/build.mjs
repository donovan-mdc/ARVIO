// Bundles the TV-only server (src/server.ts + ARVIO's web/app/api handlers) into
// tvserver/dist/server.cjs for the bundled Node 22 runtime on the TV.
//   node tvserver/build.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, "../../web");
const dist = path.join(here, "dist");
fs.mkdirSync(dist, { recursive: true });

await build({
  entryPoints: [path.join(here, "src/server.ts")],
  outfile: path.join(dist, "server.cjs"),
  bundle: true, platform: "node", target: "node22", format: "cjs",
  tsconfig: path.join(web, "tsconfig.json"),
  nodePaths: [path.join(web, "node_modules")],
  alias: { "next/server": path.join(here, "src/next-server.ts"), sharp: path.join(here, "src/sharp-lite.ts") },
  define: { "process.env.NEXT_PUBLIC_SELF_HOSTED": '"true"', "process.env.NEXT_PUBLIC_TV_ONLY": '"true"' },
  legalComments: "none", minify: true, logLevel: "info",
});

// Server settings: the same .env.local the TV build used (TMDB key, client ids).
const envSrc = [path.join(web, ".env.local"), path.join(web, ".env.selfhost.example")].find((f) => fs.existsSync(f));
let env = envSrc ? fs.readFileSync(envSrc, "utf8") : "";
env = env.split(/\r?\n/).filter((l) => !/^(NEXT_PUBLIC_LEGACY_TV|NEXT_PUBLIC_SELF_HOSTED|ALLOW_PRIVATE_PROXY|PORT|HOST)=/.test(l)).join("\n");
fs.writeFileSync(path.join(dist, "server.env"), `${env}\nALLOW_PRIVATE_PROXY=true\n`);
fs.copyFileSync(path.join(here, "start.sh"), path.join(dist, "start.sh"));
console.log("tvserver/dist: server.cjs, server.env, start.sh");
