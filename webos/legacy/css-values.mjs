// Value-level rewrites: produce a Chromium 53-valid fallback for a CSS value,
// or null when the value is already valid there. Viewport units are resolved
// against the webOS TV app viewport (1920x1080 CSS px).
import valueParser from "postcss-value-parser";

export const VIEWPORT = { width: 1920, height: 1080, rem: 16 };

const MODERN_FN = /\b(clamp|min|max|color-mix|env)\(|\b\d*\.?\d+(dvh|svh|lvh|dvw|svw|lvw|dvb|dvi)\b|#[0-9a-f]{8}\b|#[0-9a-f]{4}\b|\b(rgba?|hsla?)\([^)]*\//i;

/** Lengths we can turn into px at build time. Returns null when unknown (%, em, var...). */
export function toPx(node) {
  if (!node) return null;
  if (node.type === "word") {
    const unit = valueParser.unit(node.value);
    if (!unit) return null;
    const n = Number(unit.number);
    switch (unit.unit.toLowerCase()) {
      case "": return n === 0 ? 0 : null;
      case "px": return n;
      case "rem": return n * VIEWPORT.rem;
      case "vw": case "dvw": case "svw": case "lvw": return (n * VIEWPORT.width) / 100;
      case "vh": case "dvh": case "svh": case "lvh": return (n * VIEWPORT.height) / 100;
      case "vmin": return (n * Math.min(VIEWPORT.width, VIEWPORT.height)) / 100;
      case "vmax": return (n * Math.max(VIEWPORT.width, VIEWPORT.height)) / 100;
      default: return null;
    }
  }
  if (node.type === "function") {
    const name = node.value.toLowerCase();
    if (name === "calc" || name === "") return evalCalc(node.nodes);
    if (name === "clamp" || name === "min" || name === "max") {
      const args = splitArgs(node.nodes).map((arg) => evalCalc(arg));
      if (args.some((v) => v == null)) return null;
      if (name === "min") return Math.min(...args);
      if (name === "max") return Math.max(...args);
      return Math.max(args[0], Math.min(args[1], args[2]));
    }
    if (name === "env") return envFallbackPx(node);
  }
  return null;
}

function envFallbackPx(node) {
  const args = splitArgs(node.nodes);
  if (args.length > 1) return evalCalc(args[1]);
  return 0; // safe-area insets are zero on a TV
}

export function splitArgs(nodes) {
  const args = [[]];
  for (const n of nodes) {
    if (n.type === "div" && n.value === ",") args.push([]);
    else args[args.length - 1].push(n);
  }
  return args.map((a) => a.filter((n) => n.type !== "space" || a.length === 1));
}

/** Evaluates a calc() token list into px, or null. */
function evalCalc(nodes) {
  const tokens = [];
  for (const n of nodes) {
    if (n.type === "space" || n.type === "comment") continue;
    if (n.type === "word" && /^[-+*/]$/.test(n.value)) { tokens.push(n.value); continue; }
    if (n.type === "div" && n.value === "/") { tokens.push("/"); continue; }
    if (n.type === "function" && n.value === "") { const v = evalCalc(n.nodes); if (v == null) return null; tokens.push(v); continue; }
    if (n.type === "word" && /^-?\d*\.?\d+$/.test(n.value)) { tokens.push({ scalar: Number(n.value) }); continue; }
    const px = toPx(n);
    if (px == null) return null;
    tokens.push(px);
  }
  // * and / first, then + and -
  const val = (t) => (typeof t === "number" ? t : t && t.scalar != null ? t.scalar : null);
  const pass1 = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === "*" || t === "/") {
      const a = pass1.pop(), b = tokens[++i];
      const av = val(a), bv = val(b);
      if (av == null || bv == null) return null;
      const r = t === "*" ? av * bv : av / bv;
      pass1.push(typeof a === "number" || typeof b === "number" ? r : { scalar: r });
    } else pass1.push(t);
  }
  let acc = val(pass1[0]);
  if (acc == null) return null;
  for (let i = 1; i < pass1.length; i += 2) {
    const v = val(pass1[i + 1]);
    if (v == null) return null;
    acc = pass1[i] === "+" ? acc + v : pass1[i] === "-" ? acc - v : NaN;
  }
  return Number.isFinite(acc) ? acc : null;
}

const round = (n) => Math.round(n * 100) / 100;
export const px = (n) => (n === 0 ? "0" : `${round(n)}px`);

/** Best legacy stand-in for clamp()/min()/max() whose arguments are not all static. */
function pickArgument(name, args) {
  const text = args.map((a) => valueParser.stringify(a).trim());
  const statics = args.map((a) => evalCalc(a));
  if (name === "clamp") {
    // Preferred value, kept inside the static bounds when they are known.
    if (statics[1] != null) return px(Math.max(statics[0] ?? -Infinity, Math.min(statics[1], statics[2] ?? Infinity)));
    return wrapCalc(text[1]);
  }
  // min(100%, 240px) style: on a 1920px TV the fixed length is the binding one.
  const fixed = statics.findIndex((v) => v != null);
  if (fixed >= 0) {
    const fixedValues = statics.filter((v) => v != null);
    return px(name === "min" ? Math.min(...fixedValues) : Math.max(...fixedValues));
  }
  return wrapCalc(text[0]);
}
function wrapCalc(text) {
  return /^[\w.%-]+$/.test(text) || /^(calc|var)\(/.test(text) ? text : `calc(${text})`;
}

// ---- colours --------------------------------------------------------------
const NAMED = { transparent: [0, 0, 0, 0], black: [0, 0, 0, 1], white: [255, 255, 255, 1], red: [255, 0, 0, 1],
  // ARVIO text is --text (#ededed) almost everywhere; good enough for a build-time mix.
  currentcolor: [237, 237, 237, 1] };
export function parseColor(text) {
  text = text.trim().toLowerCase();
  if (text in NAMED) return NAMED[text];
  let m = text.match(/^#([0-9a-f]{3,8})$/);
  if (m) {
    let h = m[1];
    if (h.length <= 4) h = [...h].map((c) => c + c).join("");
    if (h.length !== 6 && h.length !== 8) return null;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
  }
  m = text.match(/^rgba?\(([^)]*)\)$/);
  if (m) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const ch = parts.slice(0, 3).map((p) => (p.endsWith("%") ? (parseFloat(p) * 255) / 100 : parseFloat(p)));
    const a = parts[3] == null ? 1 : parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    return [...ch, a].every(Number.isFinite) ? [...ch, a] : null;
  }
  return null;
}
export const rgba = (c) => `rgba(${c.slice(0, 3).map((v) => Math.round(v)).join(",")},${round(c[3]) === 1 ? 1 : Number(c[3].toFixed(4))})`;
export function mixColors(A, pa, B, pb) {
  if (pa == null && pb == null) { pa = 0.5; pb = 0.5; } else if (pa == null) pa = 1 - pb; else if (pb == null) pb = 1 - pa;
  const sum = pa + pb, scale = sum > 1 ? 1 : sum;
  if (sum > 0) { pa /= sum; pb /= sum; }
  const alpha = A[3] * pa + B[3] * pb;
  const ch = [0, 1, 2].map((i) => (alpha ? (A[i] * A[3] * pa + B[i] * B[3] * pb) / alpha : 0));
  return [...ch, alpha * scale];
}

/** Parses color-mix(in <space>, A [p%], B [q%]). */
export function parseColorMix(node) {
  const args = splitArgs(node.nodes);
  if (args.length !== 3) return null;
  const part = (arg) => {
    const words = arg.filter((n) => n.type !== "space");
    let pct = null;
    const last = words[words.length - 1];
    if (last && last.type === "word" && /%$/.test(last.value)) { pct = parseFloat(last.value) / 100; words.pop(); }
    else if (words[0] && words[0].type === "word" && /%$/.test(words[0].value)) { pct = parseFloat(words[0].value) / 100; words.shift(); }
    return { color: words.map((w) => valueParser.stringify(w)).join(" "), pct };
  };
  const a = part(args[1]), b = part(args[2]);
  return { a: a.color, pa: a.pct, b: b.color, pb: b.pct };
}

/**
 * Returns a Chromium 53-valid version of `value`, or null if it is already valid.
 * `ctx.registerMix(mix)` returns a custom-property name for mixes needing runtime values.
 */
export function legacyValue(value, ctx) {
  if (!MODERN_FN.test(value)) return null;
  let changed = false;
  const parsed = valueParser(value);
  const visit = (nodes) => {
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (node.type === "word") {
        const unit = valueParser.unit(node.value);
        if (unit && /^(dvh|svh|lvh)$/i.test(unit.unit)) { node.value = `${unit.number}vh`; changed = true; }
        else if (unit && /^(dvw|svw|lvw)$/i.test(unit.unit)) { node.value = `${unit.number}vw`; changed = true; }
        else if (/^#([0-9a-f]{8}|[0-9a-f]{4})$/i.test(node.value)) { node.value = rgba(parseColor(node.value)); changed = true; }
        continue;
      }
      if (node.type !== "function") continue;
      const name = node.value.toLowerCase();
      if (name === "env") {
        const args = splitArgs(node.nodes);
        replace(nodes, i, args.length > 1 ? valueParser.stringify(args[1]).trim() : "0px"); changed = true; i--; continue;
      }
      if (name === "clamp" || name === "min" || name === "max") {
        const v = toPx(node);
        replace(nodes, i, v != null ? px(v) : pickArgument(name, splitArgs(node.nodes)));
        changed = true; i--; continue;
      }
      if (name === "color-mix") {
        const mix = parseColorMix(node);
        if (!mix) continue;
        const A = parseColor(mix.a), B = parseColor(mix.b);
        let out;
        if (A && B) out = rgba(mixColors(A, mix.pa, B, mix.pb));
        else if (ctx && ctx.registerMix) out = `var(${ctx.registerMix(mix)})`;
        else continue;
        replace(nodes, i, out); changed = true; continue;
      }
      if (/^(rgb|rgba|hsl|hsla)$/.test(name)) {
        const text = valueParser.stringify(node);
        if (name.startsWith("rgb") && (text.includes("/") || !text.includes(","))) {
          const c = parseColor(text);
          if (c) { replace(nodes, i, rgba(c)); changed = true; }
          continue;
        }
        if (name === "rgb" && splitArgs(node.nodes).length === 4) { node.value = "rgba"; changed = true; }
        continue;
      }
      visit(node.nodes);
    }
  };
  visit(parsed.nodes);
  if (!changed) return null;
  const out = parsed.toString();
  return out === value ? null : out;
}

function replace(nodes, i, text) {
  const fresh = valueParser(text).nodes;
  nodes.splice(i, 1, ...fresh);
}
