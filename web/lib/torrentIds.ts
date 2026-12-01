import type { StreamSource } from "./types";

// Catalog items whose id *is* a torrent: a magnet URI, a bare btih hash (40 hex or 32
// base32), "urn:btih:<hash>", or an addon prefix followed by one ("xxx:<hash>").
// They never match TMDB, so they show natively and play through TorrServer when no
// installed addon answers for them. Mirrors TorrentIds.kt on Android.
const HASH = /^([0-9a-fA-F]{40}|[A-Za-z2-7]{32})$/;
const BTIH_IN_MAGNET = /xt=urn:btih:([0-9a-z]{32,40})/i;
const PREFIXED_HASH = /^[A-Za-z0-9_.\-]{1,32}[:|/](?:urn:)?(?:btih:)?([0-9a-fA-F]{40}|[A-Za-z2-7]{32})$/;

function decodeId(id: string) {
  if (!/%3A|%3F/i.test(id)) return id;
  try { return decodeURIComponent(id); } catch { return id; }
}

export function magnetForId(rawId: unknown): string | null {
  const id = typeof rawId === "string" ? rawId.trim() : "";
  if (!id) return null;
  const decoded = decodeId(id);
  const start = decoded.toLowerCase().indexOf("magnet:?");
  if (start >= 0) {
    const magnet = decoded.slice(start);
    return BTIH_IN_MAGNET.test(magnet) ? magnet : null;
  }
  const bare = decoded.replace(/^urn:btih:/i, "").replace(/^btih:/i, "");
  if (HASH.test(bare)) return `magnet:?xt=urn:btih:${bare.toLowerCase()}`;
  const prefixed = PREFIXED_HASH.exec(decoded);
  return prefixed ? `magnet:?xt=urn:btih:${prefixed[1].toLowerCase()}` : null;
}

export function isTorrentId(rawId: unknown) {
  return magnetForId(rawId) !== null;
}

/** True when the id is nothing but the torrent itself (no addon prefix to route by). */
export function isPureTorrentId(rawId: unknown) {
  const id = typeof rawId === "string" ? rawId.trim() : "";
  if (/^magnet:/i.test(id)) return magnetForId(id) !== null;
  return HASH.test(id.replace(/^urn:btih:/i, "").replace(/^btih:/i, ""));
}

/** One playable source for a torrent id; playback hands the magnet to TorrServer. */
export function torrentIdStream(rawId: unknown, title = ""): StreamSource | null {
  const magnet = magnetForId(rawId);
  if (!magnet) return null;
  const hash = BTIH_IN_MAGNET.exec(magnet)?.[1]?.toLowerCase() ?? null;
  const label = title.trim() || "Torrent";
  return {
    source: label,
    addonName: "Torrent",
    addonId: "torrent-id",
    quality: "P2P",
    url: magnet,
    infoHash: hash && hash.length === 40 ? hash : null
  };
}
