// Runtime half of the legacy stylesheet (see legacy/transform-css.mjs).
// 1. Tags <html> with lg-css when the engine lacks modern CSS, so the generated
//    fallback rules (prefixed .lg-css) switch on only there.
// 2. Computes color-mix() values that depend on runtime custom properties
//    (the user's accent colour) into --lgcm-* variables.
// 3. Emulates aspect-ratio and repeat(auto-fill, minmax()) grid tracks.
import data from "./generated/css-data.js";
import { fixButtons, installButtonStyles } from "./legacy-buttons.js";

var root = document.documentElement;
var supports = window.CSS && CSS.supports ? function (p, v) { return CSS.supports(p, v); } : function () { return false; };
var legacy = !supports("display", "grid") || !supports("aspect-ratio", "1 / 1") || !supports("color", "color-mix(in srgb, red 50%, blue)");
// Flex-gap has no CSS.supports signal; measure it.
function flexGapSupported() {
  var f = document.createElement("div");
  f.style.cssText = "display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden";
  f.appendChild(document.createElement("div")); f.appendChild(document.createElement("div"));
  (document.body || root).appendChild(f);
  var ok = f.scrollHeight === 1; f.parentNode.removeChild(f); return ok;
}
export var isLegacyCss = legacy;
if (legacy) root.classList.add("lg-css");

function parseColor(value) {
  value = (value || "").trim();
  if (!value || value === "transparent") return [0, 0, 0, 0];
  var m = value.match(/^#([0-9a-f]{3,8})$/i);
  if (m) {
    var h = m[1];
    if (h.length <= 4) h = h.split("").map(function (c) { return c + c; }).join("");
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
  }
  m = value.match(/^rgba?\(([^)]+)\)$/i);
  if (m) {
    var parts = m[1].split(/[\s,\/]+/).filter(Boolean).map(function (p, i) { return p.slice(-1) === "%" ? (i < 3 ? parseFloat(p) * 2.55 : parseFloat(p) / 100) : parseFloat(p); });
    return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1];
  }
  var probe = document.createElement("i");
  probe.style.color = value;
  if (!probe.style.color) return null;
  (document.body || root).appendChild(probe);
  var computed = getComputedStyle(probe).color; probe.parentNode.removeChild(probe);
  return computed && computed !== value ? parseColor(computed) : null;
}
// color-mix(in srgb, A p%, B q%) with premultiplied alpha, as CSS Color 5 defines.
export function mix(a, pa, b, pb) {
  var A = parseColor(a), B = parseColor(b);
  if (!A || !B) return "";
  if (pa == null && pb == null) { pa = 0.5; pb = 0.5; } else if (pa == null) pa = 1 - pb; else if (pb == null) pb = 1 - pa;
  var sum = pa + pb, scale = sum > 1 ? 1 : sum; if (sum > 0) { pa /= sum; pb /= sum; }
  var alpha = (A[3] * pa + B[3] * pb);
  var out = [0, 1, 2].map(function (i) { return alpha ? Math.round((A[i] * A[3] * pa + B[i] * B[3] * pb) / alpha) : 0; });
  return "rgba(" + out.join(",") + "," + +(alpha * scale).toFixed(4) + ")";
}

function resolveVar(style, expr) {
  return expr.replace(/var\((--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\))?[^()]*))?\)/g, function (_, name, fallback) {
    var v = style.getPropertyValue(name).trim();
    return v || (fallback || "").trim();
  });
}
function applyMixes(el) {
  if (!data.mixes.length) return;
  var style = getComputedStyle(el);
  for (var i = 0; i < data.mixes.length; i++) {
    var m = data.mixes[i];
    var v = mix(resolveVar(style, m.a), m.pa, resolveVar(style, m.b), m.pb);
    if (v && el.style.getPropertyValue(m.name) !== v) el.style.setProperty(m.name, v);
  }
}
function scanMixTargets() {
  applyMixes(root);
  var els = document.querySelectorAll("[style*='--']");
  for (var i = 0; i < els.length; i++) applyMixes(els[i]);
}

function applyAspect() {
  for (var i = 0; i < data.aspect.length; i++) {
    var rule = data.aspect[i], els;
    try { els = document.querySelectorAll(rule.selector); } catch (e) { continue; }
    for (var j = 0; j < els.length; j++) {
      var el = els[j], w = el.getBoundingClientRect().width;
      if (!w) continue;
      var cs = getComputedStyle(el);
      if (cs.display === "none") continue;
      var target = Math.round(w / rule.ratio * 100) / 100 + "px";
      if (el.style.height !== target && (el.dataset.lgAspect || !el.style.height)) { el.style.height = target; el.dataset.lgAspect = "1"; }
    }
  }
}
function applyAutoGrids() {
  for (var i = 0; i < data.autoGrids.length; i++) {
    var g = data.autoGrids[i], els;
    try { els = document.querySelectorAll(g.selector); } catch (e) { continue; }
    for (var j = 0; j < els.length; j++) {
      var el = els[j], width = el.clientWidth;
      if (!width) continue;
      var cs = getComputedStyle(el), pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      var gap = g.gap, min = Math.min(g.min, width - pad);
      var cols = Math.max(1, Math.floor((width - pad + gap) / (min + gap)));
      if (g.fit) cols = Math.min(cols, el.children.length || 1);
      if (el.style.getPropertyValue("--lg-cols") !== String(cols)) el.style.setProperty("--lg-cols", String(cols));
    }
  }
}

// Grid containers converted to flexbox only get their legacy layout where
// display:grid actually wins the cascade: every display declaration also sets
// --lg-grid (1 or 0), and the mark mirrors its computed value.
var gridQuery = null, marked = [];
function applyGridMarks() {
  if (!data.grids || !data.grids.length) return;
  if (gridQuery === null) {
    var ok = [];
    for (var i = 0; i < data.grids.length; i++) { try { document.querySelector(data.grids[i]); ok.push(data.grids[i]); } catch (e) {} }
    gridQuery = ok.join(",");
  }
  if (!gridQuery) return;
  var next = [];
  var els = document.querySelectorAll(gridQuery);
  for (var j = 0; j < els.length; j++) {
    var el = els[j];
    var on = getComputedStyle(el).getPropertyValue("--lg-grid").trim() === "1";
    if (on) { next.push(el); if (!el.hasAttribute("data-lg-grid")) el.setAttribute("data-lg-grid", ""); }
    else if (el.hasAttribute("data-lg-grid")) el.removeAttribute("data-lg-grid");
  }
  for (var k = 0; k < marked.length; k++) if (next.indexOf(marked[k]) < 0 && marked[k].hasAttribute("data-lg-grid")) marked[k].removeAttribute("data-lg-grid");
  marked = next;
}

// Container query units (e.g. avatar initials at 52cqmin): sized from the parent box.
function applyCq() {
  if (!data.cq || !data.cq.length) return;
  for (var i = 0; i < data.cq.length; i++) {
    var c = data.cq[i], els;
    try { els = document.querySelectorAll(c.selector); } catch (e) { continue; }
    for (var j = 0; j < els.length; j++) {
      var p = els[j].parentElement; if (!p) continue;
      var w = p.clientWidth, h = p.clientHeight;
      var base = c.unit === "cqh" || c.unit === "cqb" ? h : c.unit === "cqmin" ? Math.min(w, h) : c.unit === "cqmax" ? Math.max(w, h) : w;
      if (!base) continue;
      var v = Math.round(base * c.factor * 100) / 100 + "px";
      var prop = c.prop.replace(/-([a-z])/g, function (_, l) { return l.toUpperCase(); });
      if (els[j].style[prop] !== v) els[j].style[prop] = v;
    }
  }
}

// Adds a gap margin inline, but never over an author margin (e.g. margin-left:auto
// that pushes an item to the end): only where the stylesheet margin is zero.
function gapMargin(el, prop, value) {
  var mark = "lgg" + prop;
  if (el.style[prop] && el.getAttribute("data-" + mark.toLowerCase())) { el.style[prop] = ""; el.removeAttribute("data-" + mark.toLowerCase()); }
  if (!value) return;
  if (el.style[prop]) return; // React-owned inline margin
  if (parseFloat(getComputedStyle(el)[prop]) !== 0) return;
  el.style[prop] = value;
  el.setAttribute("data-" + mark.toLowerCase(), "1");
}

// flex-wrap rows with gap: margin-left between items on a line, margin-top
// for every line after the first, measured from the real wrapping.
function applyWrapGaps() {
  if (!data.wrapGaps || !data.wrapGaps.length || !root.classList.contains("lg-nogap")) return;
  for (var i = 0; i < data.wrapGaps.length; i++) {
    var g = data.wrapGaps[i], els;
    try { els = document.querySelectorAll(g.selector); } catch (e) { continue; }
    for (var j = 0; j < els.length; j++) {
      var el = els[j];
      var cs = getComputedStyle(el);
      if (!/flex/.test(cs.display) || !/wrap/.test(cs.flexWrap) || /column/.test(cs.flexDirection)) continue;
      var kids = [], all = el.children;
      if (all.length > 300) continue;
      for (var k = 0; k < all.length; k++) {
        var kcs = getComputedStyle(all[k]);
        if (kcs.display !== "none" && !/absolute|fixed/.test(kcs.position)) kids.push(all[k]);
      }
      for (var pass = 0; pass < 2; pass++) {
        // A new line starts where an item does not sit to the right of the
        // previous one (align-items can offset tops on the same line).
        var prevRight = null, first = true;
        for (var n = 0; n < kids.length; n++) {
          var kid = kids[n];
          var left = kid.offsetLeft - (parseFloat(kid.style.marginLeft) || 0);
          var newLine = prevRight === null || left < prevRight - 1;
          if (newLine && prevRight !== null) first = false;
          var ml = newLine ? "" : g.col + "px", mt = first ? "" : g.row + "px";
          gapMargin(kid, "marginLeft", ml);
          gapMargin(kid, "marginTop", mt);
          prevRight = kid.offsetLeft + kid.offsetWidth;
        }
      }
    }
  }
}

// flex gap also separates an element from a bare text node next to it (a
// label and its badge). CSS cannot select text nodes, so margins go inline;
// the gap comes from the column-gap fallback the legacy stylesheet adds.
var textGapQuery = null;
function hasText(node) { return node && node.nodeType === 3 && /\S/.test(node.nodeValue); }
function applyTextGaps() {
  if (!data.textGaps || !data.textGaps.length || !root.classList.contains("lg-nogap")) return;
  if (textGapQuery === null) {
    var ok = [];
    for (var i = 0; i < data.textGaps.length; i++) { try { document.querySelector(data.textGaps[i]); ok.push(data.textGaps[i]); } catch (e) {} }
    textGapQuery = ok.join(",");
  }
  if (!textGapQuery) return;
  var els = document.querySelectorAll(textGapQuery);
  for (var j = 0; j < els.length; j++) {
    var el = els[j];
    if (el.tagName === "BUTTON") continue; // legacy-buttons.js handles these
    var hasTextChild = false;
    for (var n = el.firstChild; n; n = n.nextSibling) if (hasText(n)) { hasTextChild = true; break; }
    if (!hasTextChild) continue;
    var ecs = getComputedStyle(el);
    var vertical = /column/.test(ecs.flexDirection);
    var gap = vertical ? parseFloat(ecs.getPropertyValue("--lg-row-gap")) || 0 : parseFloat(ecs.columnGap) || 0;
    if (!gap) continue;
    var before = vertical ? "marginTop" : "marginLeft", after = vertical ? "marginBottom" : "marginRight";
    for (var c = el.firstElementChild; c; c = c.nextElementSibling) {
      gapMargin(c, before, hasText(c.previousSibling) ? gap + "px" : "");
      gapMargin(c, after, hasText(c.nextSibling) ? gap + "px" : "");
    }
  }
}

// Two-dimensional grids (e.g. the Live TV guide: groups spanning two rows
// beside the channel detail and the guide) cannot be expressed with flexbox:
// size the tracks like CSS grid and position the items absolutely.
function trackSizes(tracks, size, gap) {
  var fixed = 0, fr = 0, out = [];
  for (var i = 0; i < tracks.length; i++) {
    var t = tracks[i];
    if (t.k === "px") fixed += t.v; else if (t.k === "pct") fixed += size * t.v / 100; else if (t.k === "fr") fr += t.v;
  }
  var free = Math.max(0, size - fixed - gap * (tracks.length - 1));
  for (var j = 0; j < tracks.length; j++) {
    var u = tracks[j];
    var v = u.k === "px" ? u.v : u.k === "pct" ? size * u.v / 100 : u.k === "fr" ? (fr ? free * u.v / fr : 0) : 0;
    if (u.m != null && v < u.m) v = u.m;
    out.push(v);
  }
  return out;
}
function mediaOk(m) { if (!m) return true; try { return window.matchMedia(m).matches; } catch (e) { return false; } }
function applyGrids2d() {
  if (!data.grids2d || !data.grids2d.length) return;
  for (var i = 0; i < data.grids2d.length; i++) {
    var g = data.grids2d[i], els;
    if (!mediaOk(g.media)) continue;
    try { els = document.querySelectorAll(g.selector); } catch (e) { continue; }
    for (var j = 0; j < els.length; j++) {
      var el = els[j];
      if (!el.hasAttribute("data-lg-grid")) continue;
      // the last matching definition in source order wins (modifier classes come later)
      var def = g;
      for (var d = i + 1; d < data.grids2d.length; d++) { try { if (mediaOk(data.grids2d[d].media) && el.matches(data.grids2d[d].selector)) def = data.grids2d[d]; } catch (e) {} }
      if (def !== g) continue;
      var cs = getComputedStyle(el);
      if (cs.position === "static") el.style.position = "relative";
      var W = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      var H = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      var cw = trackSizes(def.cols, W, def.colGap), rh = trackSizes(def.rows, H, def.rowGap);
      var colStart = function (n) { var x = parseFloat(cs.paddingLeft); for (var k = 0; k < n - 1; k++) x += cw[k] + def.colGap; return x; };
      var rowStart = function (n) { var y = parseFloat(cs.paddingTop); for (var k = 0; k < n - 1; k++) y += rh[k] + def.rowGap; return y; };
      var used = {}, autoCell = 0;
      var kids = el.children;
      for (var c = 0; c < kids.length; c++) {
        var kid = kids[c];
        if (getComputedStyle(kid).display === "none") continue;
        var pc = null, pr = null;
        for (var p = 0; p < data.placements.length; p++) {
          var pl = data.placements[p];
          try { if (mediaOk(pl.media) && kid.matches(pl.selector)) { if (pl.col) pc = pl.col; if (pl.row) pr = pl.row; } } catch (e) {}
        }
        var c1, c2, r1, r2;
        if (pc || pr) {
          c1 = pc ? pc.start : 1; c2 = pc ? (pc.end === -1 ? cw.length + 1 : pc.end) : c1 + 1;
          r1 = pr ? pr.start : 1; r2 = pr ? (pr.end === -1 ? rh.length + 1 : pr.end) : r1 + 1;
        } else {
          while (used[autoCell]) autoCell++;
          c1 = autoCell % cw.length + 1; r1 = Math.floor(autoCell / cw.length) + 1; c2 = c1 + 1; r2 = r1 + 1;
        }
        for (var rr = r1; rr < r2; rr++) for (var cc = c1; cc < c2; cc++) used[(rr - 1) * cw.length + cc - 1] = true;
        var left = colStart(c1), top = rowStart(r1);
        var width = colStart(c2) - left - def.colGap, height = rowStart(r2) - top - def.rowGap;
        var st = kid.style;
        st.position = "absolute"; st.left = left + "px"; st.top = top + "px";
        st.width = Math.max(0, width) + "px"; st.height = Math.max(0, height) + "px"; st.margin = "0";
        st.maxWidth = "none"; st.maxHeight = "none"; st.minWidth = "0"; st.flex = "none";
        kid.setAttribute("data-lg-placed", "1");
      }
    }
  }
}

var scheduled = false;
function run() {
  scheduled = false;
  try { scanMixTargets(); applyGridMarks(); fixButtons(); applyAutoGrids(); applyAspect(); applyCq(); applyWrapGaps(); applyTextGaps(); applyGrids2d(); } catch (e) { /* never break the app */ }
}
function schedule() { if (!scheduled) { scheduled = true; (window.requestAnimationFrame || setTimeout)(run); } }
// Layout-defining fixes run in the observer's microtask, before the browser
// lays out or React's focus effects scroll anything into view.
function runLayout() { try { applyGridMarks(); fixButtons(); } catch (e) {} }
if (legacy) {
  var start = function () {
    if (!flexGapSupported()) root.classList.add("lg-nogap");
    installButtonStyles();
    run();
    new MutationObserver(function () { runLayout(); schedule(); }).observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class"] });
    window.addEventListener("resize", schedule);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
}
