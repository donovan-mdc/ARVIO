// Fetches a self-contained Node.js 22 runtime for the TV: Alpine 3.21 armv7 (musl)
// packages, pinned by SHA-256, unpacked to tvserver/dist/runtime. webOS 4.x has
// glibc 2.24, too old for official Node 18+ builds; musl brings its own loader.
//   node tvserver/runtime.mjs
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "dist", "runtime");
const MIRROR = "https://dl-cdn.alpinelinux.org/alpine/v3.21/main/armv7/";
const PKGS = [
  ["ada-libs-2.9.2-r1", "e57434e135072e239e49c3750ef9cf9ad4b7062495a43acca0bc5c14cc12fdd8"],
  ["brotli-libs-1.1.1-r0", "b4d2af9e33629395f4e8efe332b34f950ad96cea15dc45bf8e53247ee08d12db"],
  ["c-ares-1.34.9-r0", "29fa67f1b2ea27a0094d597306b1034c5cb24be7cc8236149a0133302a25a8a8"],
  ["ca-certificates-bundle-20261020-r0", "a2e2c8fc9c6ca72d97418b06dbfa2bf06a51f9a0af7319767bb478d777e9ab5b"],
  ["icu-data-en-74.2-r1", "3388e8aee1917cab46c6dffe76eb612c745decdd16dcba55e7dc0c4736120b9a"],
  ["icu-libs-74.2-r1", "e4e4336d6ce7e503ace2c46504bbba630986368822fb7a92b2542b56608324e6"],
  ["libcrypto3-3.3.7-r2", "88f4a7e3fefa7393b141d3644dd2c06c3401aadfd8e3c4b09b111a1a557d8519"],
  ["libgcc-14.2.0-r4", "a447d262e5a63792e06e66162404c1db9cb12b7ca60eb9d4324cc4309521f67d"],
  ["libssl3-3.3.7-r2", "058df6b80f01546a504f414483b7365fecbf927add6b8eaefa986c1b5bb32f58"],
  ["libstdc++-14.2.0-r4", "941d87e68bff0e08cfd7325e2fcb230db98df832be744bbc7b470043c7cbb270"],
  ["musl-1.2.5-r12", "3b2ff8a712447dd12eb067708ced90712aedd194ed05069c43884a4360e4b75f"],
  ["nghttp2-libs-1.69.0-r0", "f56746ef7c7adf27e3c2b1ce897518089ccfe326c520e2ab4923484ceed018b2"],
  ["nodejs-22.23.5-r0", "2ffa1b7459ec83d1675c0814432a26d03b320acf4b8b276b6e61438ad66416c5"],
  ["simdjson-3.10.1-r0", "a80ccfc40d1eb1c6a712455b8b77753bc7f2e9d62393568b2cf1a08c68dfc9d0"],
  ["simdutf-5.6.3-r0", "861128c49ea877f40922ddd15f86e87a39502bbc300b3f572dd8dc5803d85d3e"],
  ["sqlite-libs-3.48.0-r4", "5d21187ffb814022c40590cb615b1983073b2bfc03bf2d24ae1c3ca26efe6957"],
  ["zlib-1.4-r0", "96e07788380679cc78b24e39cf1128e5ce566cbc0e07cf1ad53e567d91326d70"],
  ["zstd-libs-1.6.0-r1", "6cd09eaab17d3dc8236c0b4c8e84d0f7defceec2d6591aabc6bf96f9a29339a4"],
];
// Only what node needs at runtime.
const KEEP = /^(lib\/|usr\/bin\/node$|usr\/lib\/[^/]+\.so[.\d]*$|usr\/share\/icu\/|etc\/ssl\/cert\.pem$|etc\/ssl\/certs\/ca-certificates\.crt$)/;

function untar(buf, dest) {
  let o = 0, longName = null, n = 0;
  while (o + 512 <= buf.length) {
    const h = buf.subarray(o, o + 512);
    if (h.every((b) => b === 0)) { o += 512; continue; }
    const str = (a, b) => h.subarray(a, b).toString("utf8").replace(/\0.*$/s, "");
    let name = str(0, 100); const prefix = str(345, 500);
    if (prefix) name = `${prefix}/${name}`;
    const size = parseInt(str(124, 136).trim() || "0", 8);
    const type = String.fromCharCode(h[156] || 48);
    const mode = parseInt(str(100, 108).trim() || "644", 8);
    const link = str(157, 257);
    const data = buf.subarray(o + 512, o + 512 + size);
    o += 512 + Math.ceil(size / 512) * 512;
    if (type === "L") { longName = data.toString("utf8").replace(/\0.*$/s, ""); continue; }
    if (type === "x" || type === "g") continue;
    if (longName) { name = longName; longName = null; }
    name = name.replace(/^\.\//, "");
    if (!KEEP.test(name) || name.includes("..")) continue;
    const f = path.join(dest, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    if (type === "5") fs.mkdirSync(f, { recursive: true });
    else if (type === "2") { fs.rmSync(f, { force: true }); fs.writeFileSync(f + ".symlink", link); n++; }
    else if (type === "0" || type === "\0") { fs.writeFileSync(f, data); fs.chmodSync(f, mode & 0o777); n++; }
  }
  return n;
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const [name, sha] of PKGS) {
  const res = await fetch(`${MIRROR}${name}.apk`);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const got = crypto.createHash("sha256").update(buf).digest("hex");
  if (got !== sha) throw new Error(`${name}: SHA-256 mismatch (${got})`);
  const n = untar(zlib.gunzipSync(buf), out);
  console.log(`${name}: ${n} entries`);
}
// Symlinks become plain copies (SFTP + FAT-safe): resolve each *.symlink marker.
const markers = [];
(function walk(d) { for (const e of fs.readdirSync(d)) { const f = path.join(d, e); if (fs.statSync(f).isDirectory()) walk(f); else if (f.endsWith(".symlink")) markers.push(f); } })(out);
const targets = new Set();
for (let pass = 0; pass < 4 && markers.length; pass++) {
  for (let i = markers.length - 1; i >= 0; i--) {
    const m = markers[i], target = path.resolve(path.dirname(m), fs.readFileSync(m, "utf8").replace(/^\/+/, path.relative(path.dirname(m), out) + "/"));
    if (fs.existsSync(target) && !target.endsWith(".symlink")) { targets.add(target); fs.copyFileSync(target, m.slice(0, -8)); fs.chmodSync(m.slice(0, -8), 0o755); fs.rmSync(m); markers.splice(i, 1); }
  }
}
// The loader only asks for sonames: drop the versioned originals under usr/lib.
for (const t of targets) if (t.startsWith(path.join(out, "usr", "lib") + path.sep) && !targets.has(t + ".symlink")) fs.rmSync(t, { force: true });
for (const m of markers) { console.log(`dropping dangling link ${path.relative(out, m)}`); fs.rmSync(m); }
let bytes = 0; (function walk(d) { for (const e of fs.readdirSync(d)) { const f = path.join(d, e); const s = fs.statSync(f); if (s.isDirectory()) walk(f); else bytes += s.size; } })(out);
console.log(`runtime: ${(bytes / 1048576).toFixed(1)} MB in ${out}`);
