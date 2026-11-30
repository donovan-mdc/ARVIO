// scrollIntoView({ block, inline, behavior }) for Chromium 53, which only knows
// the boolean form. ARVIO's remote navigation relies on block/inline
// "nearest" and "center" plus scroll-padding on rails; scroll-padding is read
// from --lg-sp* custom properties the legacy stylesheet emits next to it.
function px(cs, name, parentCs) {
  var v = cs.getPropertyValue(name).trim();
  if (!v || (parentCs && parentCs.getPropertyValue(name).trim() === v)) return 0; // inherited, not its own
  var n = parseFloat(v);
  if (/%$/.test(v)) return 0;
  if (/vw$/.test(v)) return n * window.innerWidth / 100;
  if (/vh$/.test(v)) return n * window.innerHeight / 100;
  if (/rem$/.test(v)) return n * parseFloat(getComputedStyle(document.documentElement).fontSize);
  return isNaN(n) ? 0 : n;
}
function delta(mode, start, end, fStart, fEnd) {
  var size = end - start, fSize = fEnd - fStart;
  if (mode === "start") return start - fStart;
  if (mode === "end") return end - fEnd;
  if (mode === "center") return (start + size / 2) - (fStart + fSize / 2);
  // nearest
  if (start >= fStart && end <= fEnd) return 0;
  if ((start < fStart && size <= fSize) || (end > fEnd && size > fSize)) return start - fStart;
  return end - fEnd;
}
function animate(apply, from, to, smooth) {
  if (!smooth || Math.abs(to - from) < 2) { apply(to); return; }
  var t0 = null, dur = Math.min(450, 120 + Math.abs(to - from) * 0.3);
  function step(t) {
    if (t0 === null) t0 = t;
    var k = Math.min(1, (t - t0) / dur), e = 0.5 * (1 - Math.cos(Math.PI * k));
    apply(from + (to - from) * e);
    if (k < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}
function scrollIntoViewOptions(arg) {
  var opts = arg && typeof arg === "object" ? arg : { block: arg === false ? "end" : "start", inline: "nearest" };
  var block = opts.block || "start", inline = opts.inline || "nearest", smooth = opts.behavior === "smooth";
  var r = this.getBoundingClientRect();
  var top = r.top, bottom = r.bottom, left = r.left, right = r.right;
  var selfCs = getComputedStyle(this);
  var smi = px(selfCs, "--lg-smi"), smb = px(selfCs, "--lg-smb");
  top -= smb; bottom += smb; left -= smi; right += smi;
  var root = document.scrollingElement || document.documentElement;
  for (var node = this.parentElement; node; node = node.parentElement) {
    var isRoot = node === root || node === document.body || node === document.documentElement;
    var cs = getComputedStyle(node), parentCs = node.parentElement ? getComputedStyle(node.parentElement) : null;
    if (isRoot) {
      var dyR = delta(block, top, bottom, 0, window.innerHeight);
      var dxR = delta(inline, left, right, 0, window.innerWidth);
      var sy = window.pageYOffset, sx = window.pageXOffset;
      var maxY = Math.max(0, root.scrollHeight - window.innerHeight), maxX = Math.max(0, root.scrollWidth - window.innerWidth);
      var ty = Math.max(0, Math.min(maxY, sy + dyR)), tx = Math.max(0, Math.min(maxX, sx + dxR));
      if (ty !== sy || tx !== sx) animate(function (v) { window.scrollTo(tx, v); }, sy, ty, smooth);
      break;
    }
    var canY = /(auto|scroll|overlay)/.test(cs.overflowY) && node.scrollHeight > node.clientHeight;
    var canX = /(auto|scroll|overlay)/.test(cs.overflowX) && node.scrollWidth > node.clientWidth;
    if (!canY && !canX) continue;
    var b = node.getBoundingClientRect();
    var fTop = b.top + node.clientTop + px(cs, "--lg-spb-start", parentCs), fBottom = b.top + node.clientTop + node.clientHeight - px(cs, "--lg-spb-end", parentCs);
    var spi = px(cs, "--lg-spi", parentCs);
    var fLeft = b.left + node.clientLeft + spi, fRight = b.left + node.clientLeft + node.clientWidth - spi;
    if (canY) {
      var oy = node.scrollTop, ny = Math.max(0, Math.min(node.scrollHeight - node.clientHeight, oy + delta(block, top, bottom, fTop, fBottom)));
      top -= ny - oy; bottom -= ny - oy;
      (function (n) { animate(function (v) { n.scrollTop = v; }, oy, ny, smooth); })(node);
    }
    if (canX) {
      var ox = node.scrollLeft, nx = Math.max(0, Math.min(node.scrollWidth - node.clientWidth, ox + delta(inline, left, right, fLeft, fRight)));
      left -= nx - ox; right -= nx - ox;
      (function (n) { animate(function (v) { n.scrollLeft = v; }, ox, nx, smooth); })(node);
    }
  }
}
var supportsOptions = false;
try { document.createElement("div").scrollIntoView({ get block() { supportsOptions = true; return "nearest"; } }); } catch (e) {}
export function installScrollIntoView() {
  if (supportsOptions) return;
  // smoothscroll-polyfill patches HTMLElement.prototype, which shadows Element.prototype.
  Element.prototype.scrollIntoView = scrollIntoViewOptions;
  if (window.HTMLElement) HTMLElement.prototype.scrollIntoView = scrollIntoViewOptions;
}
