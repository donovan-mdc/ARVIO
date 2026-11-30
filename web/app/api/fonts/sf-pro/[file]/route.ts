import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

// Serves the user's own SF Pro files for Settings > Font > SF Pro. Apple's
// licence forbids bundling them, and Next only serves public/ files that existed
// at build time, so they are read at request time from ARVIO_SF_PRO_DIR
// (default: <app>/fonts/sf-pro; the Docker TV image mounts it there).
const DIR = path.resolve(process.env.ARVIO_SF_PRO_DIR || path.join(process.cwd(), "fonts", "sf-pro"));
const TYPES: Record<string, string> = { ".otf": "font/otf", ".ttf": "font/ttf", ".woff": "font/woff", ".woff2": "font/woff2" };

async function load(file: string) {
  if (!/^SF-Pro[\w.-]*\.(otf|ttf|woff2?)$/.test(file)) return null;
  const full = path.join(DIR, file);
  if (path.dirname(full) !== DIR) return null;
  try { return { body: await readFile(full), type: TYPES[path.extname(file)] }; } catch { return null; }
}

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const found = await load((await params).file);
  if (!found) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return new NextResponse(new Uint8Array(found.body), {
    headers: { "content-type": found.type, "cache-control": "public, max-age=604800", "access-control-allow-origin": "*" }
  });
}

export async function HEAD(request: Request, context: { params: Promise<{ file: string }> }) {
  const response = await GET(request, context);
  return new NextResponse(null, { status: response.status, headers: response.headers });
}
