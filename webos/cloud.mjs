// ARVIO Cloud settings for the LG TV build. On by default; ARVIO_TV_CLOUD=0 builds the
// local-only (self-hosted) variant. The public app keys come from the repo's
// secrets.defaults.properties unless the environment sets them.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const cloudEnabled = process.env.ARVIO_TV_CLOUD !== "0";

function props() {
  const out = {};
  for (const f of ["secrets.properties", "secrets.defaults.properties"]) {
    const p = path.join(root, f);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (m && !(m[1] in out) && m[2] && !/^your-/i.test(m[2])) out[m[1]] = m[2];
    }
  }
  return out;
}

/** Env for the browser build and the on-TV server. */
export function cloudEnv() {
  if (!cloudEnabled) return { NEXT_PUBLIC_SELF_HOSTED: "true" };
  const p = props();
  const pick = (k, ...alts) => process.env[k] || alts.map((a) => process.env[a] || p[a]).find(Boolean) || p[k] || "";
  const backend = pick("NEXT_PUBLIC_NETLIFY_BACKEND_URL", "NETLIFY_BACKEND_URL") || "https://auth.arvio.tv/.netlify/functions";
  const appKey = pick("NEXT_PUBLIC_ARVIO_APP_ANON_KEY", "APP_ANON_KEY", "SUPABASE_ANON_KEY");
  return {
    NEXT_PUBLIC_SELF_HOSTED: "false",
    NEXT_PUBLIC_NETLIFY_BACKEND_URL: backend,
    NETLIFY_BACKEND_URL: backend,
    NEXT_PUBLIC_ARVIO_APP_ANON_KEY: appKey,
    APP_ANON_KEY: appKey,
    NEXT_PUBLIC_SUPABASE_URL: pick("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_URL"),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: pick("NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_ANON_KEY"),
    NEXT_PUBLIC_PAYWALL_ENABLED: "false",
  };
}
