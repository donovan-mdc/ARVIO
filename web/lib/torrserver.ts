import { loadStored } from "./storage";
import { defaultSettings, settingsKey } from "./store/settings";
import type { AppSettings } from "./types";

let cached: { at: number; base: string } | null = null;

/** The TorrServer base URL from settings ("" when not set). Re-read at most once a second. */
export function torrServerBase(): string {
  const now = Date.now();
  if (cached && now - cached.at < 1000) return cached.base;
  let raw = (loadStored<AppSettings>(settingsKey, defaultSettings).torrServerBaseUrl ?? "").trim();
  // LG TV-only build: the on-TV server reports TorrServer's address and login.
  if (!raw && typeof window !== "undefined") raw = String((window as { __ARVIO_TV_DEFAULTS__?: { torrServerBaseUrl?: string } }).__ARVIO_TV_DEFAULTS__?.torrServerBaseUrl ?? "").trim();
  let base = raw.replace(/\/+$/, "");
  if (base && !/^https?:\/\//i.test(base)) base = `http://${base}`;
  cached = { at: now, base };
  return base;
}

/**
 * TorrServer (MatriX) streams one file of a torrent over HTTP:
 *   GET /stream/<name>?link=<infohash>&index=<n>&play
 * `index` is TorrServer's 1-based file id; Stremio's fileIdx is 0-based.
 */
export function torrServerStreamUrl(infoHash: unknown, fileIdx: unknown, filename?: string | null): string | null {
  if (typeof infoHash !== "string" || !/^[0-9a-f]{40}$/i.test(infoHash.trim())) return null;
  const base = torrServerBase();
  if (!base) return null;
  const idx = typeof fileIdx === "number" && Number.isFinite(fileIdx) && fileIdx >= 0 ? fileIdx + 1 : 1;
  const name = encodeURIComponent((filename || "video").replace(/[\\/?#]/g, "_"));
  return `${base}/stream/${name}?link=${infoHash.trim().toLowerCase()}&index=${idx}&play`;
}
