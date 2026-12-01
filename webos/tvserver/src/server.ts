// ARVIO TV-only server: serves the static TV build (www/) and ARVIO's own API
// route handlers on 127.0.0.1:8787, on the TV itself. No Next.js at runtime.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { NextRequest } from "./next-server";

import * as cloudAuth from "@/app/api/cloud-auth/[action]/route";
import * as sfPro from "@/app/api/fonts/sf-pro/[file]/route";
import * as geo from "@/app/api/geo/route";
import * as mdblist from "@/app/api/mdblist/[...path]/route";
import * as deezer from "@/app/api/music/deezer/route";
import * as proxy from "@/app/api/proxy/route";
import * as selfhostConfig from "@/app/api/selfhost-config/route";
import * as simkl from "@/app/api/simkl/[...path]/route";
import * as simklSession from "@/app/api/simkl/session/route";
import * as subtitle from "@/app/api/subtitle/route";
import * as tmdb from "@/app/api/tmdb/[...path]/route";
import * as trakt from "@/app/api/trakt/[...path]/route";
import * as wetrakr from "@/app/api/wetrakr/[...path]/route";
import * as wetrakrSession from "@/app/api/wetrakr/session/route";

type Mod = Record<string, unknown>;
// Order matters: fixed paths before catch-alls. param: name, catchAll.
const ROUTES: Array<{ prefix: string; mod: Mod; param?: string; catchAll?: boolean }> = [
  { prefix: "/api/simkl/session", mod: simklSession },
  { prefix: "/api/wetrakr/session", mod: wetrakrSession },
  { prefix: "/api/cloud-auth", mod: cloudAuth, param: "action" },
  { prefix: "/api/fonts/sf-pro", mod: sfPro, param: "file" },
  { prefix: "/api/geo", mod: geo },
  { prefix: "/api/mdblist", mod: mdblist, param: "path", catchAll: true },
  { prefix: "/api/music/deezer", mod: deezer },
  { prefix: "/api/proxy", mod: proxy },
  { prefix: "/api/selfhost-config", mod: selfhostConfig },
  { prefix: "/api/simkl", mod: simkl, param: "path", catchAll: true },
  { prefix: "/api/subtitle", mod: subtitle },
  { prefix: "/api/tmdb", mod: tmdb, param: "path", catchAll: true },
  { prefix: "/api/trakt", mod: trakt, param: "path", catchAll: true },
  { prefix: "/api/wetrakr", mod: wetrakr, param: "path", catchAll: true },
];

const ROOT = path.resolve(process.env.ARVIO_TV_HOME || path.join(__dirname, ".."));
const WWW = path.join(ROOT, "www");
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || "127.0.0.1";

// server.env next to the server: KEY=VALUE lines (TMDB key, client ids...).
function loadEnv(file: string) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    // An empty value (a blank line in .env.local) must not block a later, real one.
    const value = m ? m[2].replace(/^(['"])(.*)\1$/, "$2") : "";
    if (m && value && !process.env[m[1]]) process.env[m[1]] = value;
  }
}
loadEnv(path.join(ROOT, "server.env"));
process.env.ALLOW_PRIVATE_PROXY ??= "true";

// TorrServer for webOS keeps its Basic Auth login in accs.db ({"user":"pass"}).
const TORR_DIRS = ["/media/developer/torrserver", "/home/root/torrserver", "/media/internal/.torrserver", "/tmp/torrserver"];
function torrServerDefault(): string {
  for (const d of TORR_DIRS) {
    try {
      const accs = JSON.parse(fs.readFileSync(path.join(d, "accs.db"), "utf8")) as Record<string, string>;
      const [user, pass] = Object.entries(accs)[0] ?? [];
      if (user) return `http://${encodeURIComponent(user)}:${encodeURIComponent(String(pass ?? ""))}@127.0.0.1:8090`;
    } catch { /* next */ }
  }
  return "http://127.0.0.1:8090";
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".txt": "text/plain; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".ico": "image/x-icon",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf", ".webmanifest": "application/manifest+json",
  ".map": "application/json", ".mp3": "audio/mpeg", ".xml": "application/xml",
};

function serveStatic(pathname: string, res: http.ServerResponse, head: boolean) {
  let rel: string;
  try { rel = decodeURIComponent(pathname); } catch { rel = pathname; }
  const candidates = [rel, path.posix.join(rel, "index.html"), `${rel.replace(/\/$/, "")}.html`];
  for (const c of candidates) {
    const f = path.join(WWW, path.normalize(c));
    if (!f.startsWith(WWW)) break;
    let st: fs.Stats;
    try { st = fs.statSync(f); } catch { continue; }
    if (!st.isFile()) continue;
    const ext = path.extname(f).toLowerCase();
    const immutable = rel.startsWith("/_next/static/");
    res.writeHead(200, {
      "content-type": TYPES[ext] ?? "application/octet-stream", "content-length": st.size,
      "cache-control": immutable ? "public, max-age=31536000, immutable" : ext === ".html" || rel === "/version.json" ? "no-store" : "public, max-age=3600",
    });
    if (head) res.end(); else fs.createReadStream(f).pipe(res);
    return;
  }
  const nf = path.join(WWW, "404.html");
  res.writeHead(404, { "content-type": "text/html; charset=utf-8" });
  if (head || !fs.existsSync(nf)) res.end(); else fs.createReadStream(nf).pipe(res);
}

async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
  if (url.pathname === "/api/tv-defaults.js") {
    res.writeHead(200, { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-store" });
    res.end(`window.__ARVIO_TV_DEFAULTS__ = ${JSON.stringify({ torrServerBaseUrl: torrServerDefault() }).replace(/</g, "\\u003c")};\n`);
    return true;
  }
  const route = ROUTES.find((r) => url.pathname === r.prefix || url.pathname.startsWith(`${r.prefix}/`));
  if (!route) return false;
  const rest = url.pathname.slice(route.prefix.length).replace(/^\//, "");
  if (!route.param && rest) return false;
  const params: Record<string, string | string[]> = {};
  if (route.param) params[route.param] = route.catchAll ? rest.split("/").filter(Boolean).map(decodeURIComponent) : decodeURIComponent(rest);
  const method = (req.method || "GET").toUpperCase();
  const handler = (route.mod[method] ?? (method === "HEAD" ? route.mod.GET : undefined)) as ((r: NextRequest, c: unknown) => Promise<Response> | Response) | undefined;
  if (typeof handler !== "function") { res.writeHead(405, { allow: Object.keys(route.mod).filter((k) => /^[A-Z]+$/.test(k)).join(", ") }); res.end(); return true; }

  const abort = new AbortController();
  res.on("close", () => { if (!res.writableFinished) abort.abort(); });
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
  const hasBody = method !== "GET" && method !== "HEAD";
  const body = hasBody ? await new Promise<Buffer>((resolve, reject) => { const chunks: Buffer[] = []; req.on("data", (c) => chunks.push(c)); req.on("end", () => resolve(Buffer.concat(chunks))); req.on("error", reject); }) : undefined;
  const request = new NextRequest(url.toString(), { method, headers, body: body && body.length ? body : undefined, signal: abort.signal });
  let response: Response;
  try {
    response = await handler(request, { params: Promise.resolve(params) });
  } catch (error) {
    console.error(`[api] ${method} ${url.pathname}:`, error);
    res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Internal error" }));
    return true;
  }
  const out: Record<string, string | string[]> = {};
  response.headers.forEach((v, k) => { if (k !== "set-cookie") out[k] = v; });
  const cookies = (response.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? [];
  if (cookies.length) out["set-cookie"] = cookies;
  res.writeHead(response.status, out);
  if (!response.body || method === "HEAD") { res.end(); return true; }
  Readable.fromWeb(response.body as import("node:stream/web").ReadableStream).on("error", () => res.destroy()).pipe(res);
  return true;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || `${HOST}:${PORT}`}`);
  try {
    if (url.pathname.startsWith("/api/") && await handleApi(req, res, url)) return;
    if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); res.end(); return; }
    serveStatic(url.pathname, res, req.method === "HEAD");
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});
server.listen(PORT, HOST, () => console.log(`ARVIO TV server on http://${HOST}:${PORT} (www: ${WWW})`));
