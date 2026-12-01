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

const HEX_HASH = /^[0-9a-f]{40}$/i;
const B32_HASH = /^[a-z2-7]{32}$/i;

/** A bare btih hash (40 hex or 32 base32 chars, optional urn:btih: prefix), lower-cased; null otherwise. */
export function normalizeInfoHash(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim().replace(/^urn:btih:/i, "").replace(/^btih:/i, "");
  return HEX_HASH.test(v) || B32_HASH.test(v) ? v.toLowerCase() : null;
}

/**
 * What TorrServer should open for a stream: a magnet link, a .torrent URL, or a
 * hash (turned into a magnet with the stream's trackers). null when the stream
 * carries no torrent identity.
 */
export function torrentLinkFor(stream: { url?: unknown; externalUrl?: unknown; infoHash?: unknown; sources?: unknown }): string | null {
  for (const raw of [stream.url, stream.externalUrl]) {
    const v = typeof raw === "string" ? raw.trim() : "";
    if (!v) continue;
    if (/^magnet:/i.test(v)) return v;
    if (/^https?:\/\//i.test(v) && /\.torrent$/i.test(v.split(/[?#]/)[0])) return v;
    const bare = normalizeInfoHash(v);
    if (bare) return magnetFor(bare, stream.sources);
  }
  const hash = normalizeInfoHash(stream.infoHash);
  return hash ? magnetFor(hash, stream.sources) : null;
}

function magnetFor(hash: string, sources: unknown): string {
  const trackers = (Array.isArray(sources) ? sources : [])
    .filter((x): x is string => typeof x === "string")
    .map((x) => x.trim().replace(/^tracker:/i, ""))
    .filter((x) => /^(?:https?|udp|wss?):\/\//i.test(x));
  if (!trackers.length) return hash;
  return `magnet:?xt=urn:btih:${hash}${Array.from(new Set(trackers)).map((t) => `&tr=${encodeURIComponent(t)}`).join("")}`;
}

/**
 * TorrServer (MatriX) streams one file of a torrent over HTTP:
 *   GET /stream/<name>?link=<hash|magnet|torrent url>&index=<n>&play
 * `index` is TorrServer's 1-based file id; Stremio's fileIdx is 0-based.
 */
export function torrServerStreamUrl(link: unknown, fileIdx: unknown, filename?: string | null): string | null {
  if (typeof link !== "string" || !link.trim()) return null;
  const raw = link.trim();
  const hash = normalizeInfoHash(raw);
  const isLink = /^magnet:/i.test(raw) || /^https?:\/\//i.test(raw);
  if (!hash && !isLink) return null;
  const base = torrServerBase();
  if (!base) return null;
  const idx = typeof fileIdx === "number" && Number.isFinite(fileIdx) && fileIdx >= 0 ? fileIdx + 1 : 1;
  const name = encodeURIComponent((filename || "video").replace(/[\\/?#]/g, "_"));
  return `${base}/stream/${name}?link=${hash ?? encodeURIComponent(raw)}&index=${idx}&play`;
}
