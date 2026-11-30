// Stand-in for sharp (no native decoder on the TV): identifies the image type and
// dimensions from the file header, enough for safeProxy's checks.
function dims(b: Buffer): { format?: string; width?: number; height?: number; compression?: string } {
  if (b.length > 24 && b[0] === 0x89 && b.toString("ascii", 1, 4) === "PNG") return { format: "png", width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length > 10 && b.toString("ascii", 0, 3) === "GIF") return { format: "gif", width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  if (b.length > 30 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
    const kind = b.toString("ascii", 12, 16);
    if (kind === "VP8X") return { format: "webp", width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    if (kind === "VP8L") { const v = b.readUInt32LE(21); return { format: "webp", width: 1 + (v & 0x3fff), height: 1 + ((v >> 14) & 0x3fff) }; }
    return { format: "webp", width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let o = 2;
    while (o + 9 < b.length) {
      if (b[o] !== 0xff) { o++; continue; }
      const m = b[o + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { format: "jpeg", height: b.readUInt16BE(o + 5), width: b.readUInt16BE(o + 7) };
      o += 2 + b.readUInt16BE(o + 2);
    }
    return { format: "jpeg", width: 1, height: 1 };
  }
  if (b.length > 12 && b.toString("ascii", 4, 8) === "ftyp" && /avif|avis/.test(b.toString("ascii", 8, 12))) return { format: "heif", compression: "av1", width: 1, height: 1 };
  const head = b.subarray(0, 512).toString("utf8").trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(head)) return { format: "svg", width: 1, height: 1 };
  return {};
}
export default function sharp(bytes: Buffer) {
  return { metadata: async () => dims(Buffer.from(bytes)) };
}
