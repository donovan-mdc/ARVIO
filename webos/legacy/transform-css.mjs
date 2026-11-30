// Makes the Next.js CSS bundle render on Chromium 53 (LG webOS TV 4.x) while
// leaving modern browsers untouched:
//   * value fallbacks are inserted as a declaration right before the modern one
//     (Chromium 53 ignores the modern one, newer engines override the fallback);
//   * rules Chromium 53 would drop (unknown selectors) are split, and a legacy
//     twin gated by html.lg-css is added;
//   * CSS grid becomes flexbox for html.lg-css, flex `gap` becomes margins for
//     html.lg-nogap; aspect-ratio, auto-fill tracks and runtime color-mix()
//     values are handed to legacy-css-runtime.js through generated data.
import fs from "node:fs";
import path from "node:path";
import postcss from "postcss";
import valueParser from "postcss-value-parser";
import { legacyValue, toPx, splitArgs, px } from "./css-values.mjs";
import { isSupportedSelector, legacySelectors, gate, splitSelectorList } from "./css-selectors.mjs";

const LOGICAL = {
  "margin-inline-start": ["margin-left"], "margin-inline-end": ["margin-right"],
  "padding-inline-start": ["padding-left"], "padding-inline-end": ["padding-right"],
  "margin-block-start": ["margin-top"], "margin-block-end": ["margin-bottom"],
  "padding-block-start": ["padding-top"], "padding-block-end": ["padding-bottom"],
  "inset-inline-start": ["left"], "inset-inline-end": ["right"],
  "inset-block-start": ["top"], "inset-block-end": ["bottom"],
  "border-inline-start": ["border-left"], "border-inline-end": ["border-right"],
  "border-block-start": ["border-top"], "border-block-end": ["border-bottom"],
  "border-inline-start-color": ["border-left-color"], "border-inline-end-color": ["border-right-color"],
  "border-inline-start-width": ["border-left-width"], "border-inline-end-width": ["border-right-width"],
  "border-start-start-radius": ["border-top-left-radius"], "border-start-end-radius": ["border-top-right-radius"],
  "border-end-start-radius": ["border-bottom-left-radius"], "border-end-end-radius": ["border-bottom-right-radius"],
  "inline-size": ["width"], "block-size": ["height"], "min-inline-size": ["min-width"], "max-inline-size": ["max-width"],
  "min-block-size": ["min-height"], "max-block-size": ["max-height"]
};
const PAIRS = {
  "margin-inline": ["margin-left", "margin-right"], "padding-inline": ["padding-left", "padding-right"],
  "margin-block": ["margin-top", "margin-bottom"], "padding-block": ["padding-top", "padding-bottom"],
  "inset-inline": ["left", "right"], "inset-block": ["top", "bottom"],
  "border-inline": ["border-left", "border-right"], "border-block": ["border-top", "border-bottom"],
  "border-inline-color": ["border-left-color", "border-right-color"], "border-inline-width": ["border-left-width", "border-right-width"],
  "border-block-color": ["border-top-color", "border-bottom-color"], "border-block-width": ["border-top-width", "border-bottom-width"]
};
const RTL_SWAP = { left: "right", right: "left", "margin-left": "margin-right", "margin-right": "margin-left", "padding-left": "padding-right", "padding-right": "padding-left", "border-left": "border-right", "border-right": "border-left", "border-left-color": "border-right-color", "border-right-color": "border-left-color", "border-left-width": "border-right-width", "border-right-width": "border-left-width", "border-top-left-radius": "border-top-right-radius", "border-top-right-radius": "border-top-left-radius", "border-bottom-left-radius": "border-bottom-right-radius", "border-bottom-right-radius": "border-bottom-left-radius" };
const PREFIX = { "user-select": "-webkit-user-select", "mask": "-webkit-mask", "mask-image": "-webkit-mask-image", "mask-size": "-webkit-mask-size", "mask-position": "-webkit-mask-position", "mask-repeat": "-webkit-mask-repeat", "mask-composite": "-webkit-mask-composite", "appearance": "-webkit-appearance", "box-decoration-break": "-webkit-box-decoration-break", "text-size-adjust": "-webkit-text-size-adjust" };

function words(value) { return valueParser(value).nodes.filter((n) => n.type !== "space"); }
function twoValues(value) {
  const parts = splitTopLevel(value);
  return [parts[0], parts[1] ?? parts[0]];
}
function splitTopLevel(value) {
  const out = [];
  for (const n of valueParser(value).nodes) if (n.type !== "space") out.push(valueParser.stringify(n));
  return out;
}

export function createTransformer() {
  const data = { mixes: [], aspect: [], autoGrids: [], grids: [], cq: [], wrapGaps: [], textGaps: [], grids2d: [], placements: [] };
  const textGapSelectors = new Set();
  const gridSelectors = new Set();
  const mixIndex = new Map();
  const ctx = {
    registerMix(mix) {
      const key = JSON.stringify(mix);
      if (!mixIndex.has(key)) {
        const name = `--lgcm-${mixIndex.size}`;
        mixIndex.set(key, name);
        data.mixes.push({ name, ...mix });
      }
      return mixIndex.get(key);
    }
  };
  const stats = { fallbacks: 0, splitRules: 0, legacyRules: 0, grids: 0, gaps: 0, aspect: 0 };

  function insertFallback(decl, prop, value) {
    decl.cloneBefore({ prop, value, important: decl.important });
    stats.fallbacks++;
  }

  /** Declarations: value fallbacks, logical/shorthand/prefix fallbacks. */
  function declarations(rule) {
    rule.walkDecls((decl) => {
      if (decl.prop.startsWith("--")) {
        // Custom properties accept anything, so Chromium 53 would keep the modern
        // value and break every var() user. Override it for html.lg-css only.
        const v = legacyValue(decl.value, ctx);
        if (v != null) {
          if (/html\.lg-|\.lg-css/.test(rule.selector)) decl.value = v;
          else customOverride(rule, decl.prop, v);
          stats.fallbacks++;
        }
        return;
      }
      const prop = decl.prop.toLowerCase();
      let value = decl.value;
      const legacy = legacyValue(value, ctx);
      if (legacy != null) value = legacy;
      if (prop === "inset") {
        const parts = splitTopLevel(value);
        const [t, r = t, b = t, l = r] = parts;
        [["top", t], ["right", r], ["bottom", b], ["left", l]].forEach(([p, v]) => insertFallback(decl, p, v));
        return;
      }
      if (LOGICAL[prop]) { insertFallback(decl, LOGICAL[prop][0], value); rtlTwin(rule, LOGICAL[prop][0], value); return; }
      if (PAIRS[prop]) {
        const [a, b] = twoValues(value);
        insertFallback(decl, PAIRS[prop][0], a); insertFallback(decl, PAIRS[prop][1], b);
        if (a !== b) { rtlTwin(rule, PAIRS[prop][0], a); rtlTwin(rule, PAIRS[prop][1], b); }
        return;
      }
      if (prop === "place-items" || prop === "place-content" || prop === "place-self") {
        const [a, b] = twoValues(value);
        const kind = prop.slice(6);
        insertFallback(decl, `align-${kind}`, a); insertFallback(decl, `justify-${kind}`, b);
        return;
      }
      if (prop === "font-weight" && /^\d+$/.test(value.trim()) && Number(value) % 100) {
        // Chromium 53 only knows 100..900 steps; pick the face the static fonts resolve to anyway.
        const w = Number(value);
        insertFallback(decl, "font-weight", String(w < 400 ? Math.max(100, Math.floor(w / 100) * 100) : Math.min(900, Math.ceil(w / 100) * 100)));
        return;
      }
      if (/\d(cqw|cqh|cqi|cqb|cqmin|cqmax)\b/.test(value)) {
        const m = value.match(/^\s*(-?[\d.]+)(cqw|cqh|cqi|cqb|cqmin|cqmax)\s*$/);
        if (m) for (const sel of splitSelectorList(rule.selector).flatMap((x) => (isSupportedSelector(x) ? [x] : legacySelectors(x)))) {
          data.cq.push({ selector: sel, prop, factor: Number(m[1]) / 100, unit: m[2] });
        }
        return;
      }
      if (prop === "display" && !/html\.lg-/.test(rule.selector)) {
        const grid = /^(inline-)?grid$/.test(value.trim());
        decl.cloneBefore({ prop: "--lg-grid", value: grid ? "1" : "0", important: false });
        if (grid) {
          // Inline legacy fallback (flex-direction/-wrap are inert on real grids),
          // so the first paint is already close before the runtime marks the element.
          const flow = (rule.nodes.find((n) => n.type === "decl" && n.prop === "grid-auto-flow")?.value || "");
          const tpl = rule.nodes.find((n) => n.type === "decl" && n.prop === "grid-template-columns")?.value || "";
          const multi = /column/.test(flow) || (tpl && !/^\s*(none|1fr|minmax\(0,\s*1fr\)|auto|100%)\s*(!important)?$/.test(tpl));
          insertFallback(decl, "display", value.trim() === "grid" ? "flex" : "inline-flex");
          insertFallback(decl, "flex-direction", multi ? "row" : "column");
          insertFallback(decl, "flex-wrap", /column/.test(flow) ? "nowrap" : multi ? "wrap" : "nowrap");
        }
        return;
      }
      if ((prop === "outline" || prop === "outline-color") && /:focus/.test(rule.selector) && !/html\.lg-/.test(rule.selector)
        && !/^(none|0|0px|transparent|inherit|initial|unset)\b/.test(value.trim()) && !/\b(none|transparent)\b/.test(value)) {
        // Chromium 53 draws outlines square; modern engines follow border-radius.
        // Legacy twin: a box-shadow ring with the TV outline geometry (4px, 4px offset).
        const color = prop === "outline-color" ? value : (splitTopLevel(value).find((t) => !/^(\d|solid|dashed|dotted|double|auto|thin|medium|thick)/.test(t)) || "currentColor");
        const shadow = rule.nodes.find((n) => n.type === "decl" && n.prop === "box-shadow")?.value;
        const ring = `0 0 0 4px #000,0 0 0 8px ${legacyValue(color, ctx) ?? color}`;
        const imp = decl.important ? " !important" : "";
        legacyRule(rule, "", { "outline-color": "transparent" + imp, "box-shadow": (shadow && !/none/.test(shadow) ? `${ring},${legacyValue(shadow, ctx) ?? shadow}` : ring) + imp });
        if (legacy != null) insertFallback(decl, decl.prop, legacy);
        return;
      }
      if (prop === "scrollbar-width" && !/html\.lg-/.test(rule.selector)) {
        const v = value.replace(/!important/, "").trim();
        if (v === "none") legacyRule(rule, "::-webkit-scrollbar", { display: "none", width: "0", height: "0" });
        else if (v === "thin") { legacyRule(rule, "::-webkit-scrollbar", { width: "8px", height: "8px" }); legacyRule(rule, "::-webkit-scrollbar-thumb", { background: "rgba(255,255,255,0.22)", "border-radius": "8px" }); }
        return;
      }
      if (/^scroll-(padding|margin)/.test(prop) && !/html\.lg-/.test(rule.selector)) {
        const v = (legacyValue(value, ctx) ?? value).replace(/!important/, "").trim();
        const [a, b] = twoValues(v);
        const map = {
          "scroll-padding-inline": [["--lg-spi", a]], "scroll-padding-left": [["--lg-spi", a]], "scroll-padding-right": [["--lg-spi", a]],
          "scroll-padding-block": [["--lg-spb-start", a], ["--lg-spb-end", b]], "scroll-padding-top": [["--lg-spb-start", a]], "scroll-padding-bottom": [["--lg-spb-end", a]],
          "scroll-margin-inline": [["--lg-smi", a]], "scroll-margin-block": [["--lg-smb", a]]
        }[prop];
        if (map) map.forEach(([p2, v2]) => decl.cloneBefore({ prop: p2, value: v2, important: false }));
        return;
      }
      if ((prop === "gap" || prop === "grid-gap") && !/html\.lg-/.test(rule.selector)) {
        // Chromium 53 parses column-gap (multi-column only): it carries the gap to legacy-buttons.js.
        insertFallback(decl, "column-gap", twoValues(value)[1]);
        decl.cloneBefore({ prop: "--lg-row-gap", value: legacyValue(twoValues(value)[0], ctx) ?? twoValues(value)[0], important: false });
        return;
      }
      if (PREFIX[prop]) { insertFallback(decl, PREFIX[prop], value); }
      if (prop === "overflow" || prop === "overflow-x" || prop === "overflow-y") {
        if (/\bclip\b/.test(value)) { insertFallback(decl, prop, value.replace(/\bclip\b/g, "hidden")); return; }
      }
      if (prop === "position" && value === "sticky") { insertFallback(decl, prop, "-webkit-sticky"); return; }
      if (prop === "aspect-ratio") { registerAspect(rule, value); return; }
      if (legacy != null) {
        if (/var\(/.test(decl.value)) {
          // A declaration with var() is accepted at parse time and only fails when
          // computed, so Chromium 53 would keep the modern one and lose the property.
          // Keep the legacy value here; the modern one moves to an @supports twin
          // placed right after this rule (same selector, same cascade position).
          supportsTwin(rule, featureTest(decl.value), decl.prop, decl.value, decl.important);
          decl.value = legacy;
          stats.fallbacks++;
        } else insertFallback(decl, decl.prop, legacy);
      }
    });
  }

  function featureTest(value) {
    const tests = [];
    if (/\bclamp\(/.test(value)) tests.push("(width: clamp(1px, 1px, 1px))");
    else if (/\b(min|max)\(/.test(value)) tests.push("(width: min(1px, 1px))");
    if (/color-mix\(/.test(value)) tests.push("(color: color-mix(in srgb, red 50%, blue))");
    if (/\d(dvh|svh|lvh|dvw|svw|lvw)\b/.test(value)) tests.push("(height: 1dvh)");
    if (/\benv\(/.test(value)) tests.push("(top: env(safe-area-inset-top, 0px))");
    if (/#[0-9a-f]{8}\b|#[0-9a-f]{4}\b|\brgba?\([^)]*\//i.test(value)) tests.push("(color: rgb(0 0 0 / 50%))");
    return tests.length ? tests.join(" and ") : "(width: clamp(1px, 1px, 1px))";
  }
  const supportsRules = new Map();
  function supportsTwin(rule, cond, prop, value, important) {
    let byCond = supportsRules.get(rule);
    if (!byCond) { byCond = new Map(); supportsRules.set(rule, byCond); }
    let at = byCond.get(cond);
    if (!at) {
      at = postcss.atRule({ name: "supports", params: cond });
      at.append(postcss.rule({ selector: rule.selector }));
      byCond.set(cond, at);
      pendingAfter.push([rule, at]);
    }
    at.first.append({ prop, value, important });
  }

  const customRules = new WeakMap();
  function customOverride(rule, prop, value) {
    let twin = customRules.get(rule);
    if (!twin) {
      const sels = splitSelectorList(rule.selector).flatMap((s) => (isSupportedSelector(s) ? [s] : legacySelectors(s)));
      if (!sels.length) return;
      twin = postcss.rule({ selector: sels.map((s) => gate(s)).join(",") });
      pendingAfter.push([rule, twin]);
      customRules.set(rule, twin);
    }
    twin.append({ prop, value });
  }

  const rtlRules = new WeakMap();
  function rtlTwin(rule, physical, value) {
    const swapped = RTL_SWAP[physical];
    if (!swapped || rule.parent?.type === "atrule" && /keyframes/.test(rule.parent.name)) return;
    let twin = rtlRules.get(rule);
    if (!twin) {
      const sels = splitSelectorList(rule.selector).filter(isSupportedSelector);
      if (!sels.length) return;
      twin = postcss.rule({ selector: sels.map((s) => gate(s, "lg-css[dir=rtl]")).join(",") });
      pendingAfter.push([rule, twin]);
      rtlRules.set(rule, twin);
    }
    twin.append({ prop: swapped, value }, { prop: physical, value: "auto" });
  }

  function registerAspect(rule, value) {
    const parts = value.replace(/\bauto\b/, "").split("/").map((s) => parseFloat(s));
    const ratio = parts.length === 2 ? parts[0] / parts[1] : parts[0];
    if (!ratio || !Number.isFinite(ratio)) return;
    for (const s of splitSelectorList(rule.selector)) {
      const sel = legacySelectors(s)[0];
      if (sel && !/::?(before|after)|:hover|:focus|:active/.test(sel)) { data.aspect.push({ selector: sel, ratio: Math.round(ratio * 10000) / 10000 }); stats.aspect++; }
    }
  }

  // ---- layout ----------------------------------------------------------
  const pendingAfter = [];
  function decl(rule, prop) {
    let found = null;
    rule.each((n) => { if (n.type === "decl" && n.prop === prop) found = n; });
    return found;
  }
  function gapValues(rule, info) {
    const g = decl(rule, "gap") || decl(rule, "grid-gap");
    let [row, col] = g ? twoValues(g.value) : [null, null];
    const rg = decl(rule, "row-gap") || decl(rule, "grid-row-gap");
    const cg = decl(rule, "column-gap") || decl(rule, "grid-column-gap");
    if (rg) row = rg.value; if (cg) col = cg.value;
    const norm = (v) => (v == null ? null : legacyValue(v, ctx) ?? v);
    return { row: norm(row) ?? info.row ?? null, col: norm(col) ?? info.col ?? null };
  }
  const isZero = (v) => v == null || /^0(px|rem|em|%)?$/.test(v.trim());

  /** Track list -> [{kind:'px'|'fr'|'auto'|'pct', value, min}] or {auto: {min, fit}} */
  function parseTracks(value) {
    const nodes = valueParser(legacyValueOr(value)).nodes.filter((n) => n.type !== "space");
    const tracks = [];
    for (const n of nodes) {
      if (n.type === "function" && n.value === "repeat") {
        const [countArg, ...rest] = splitArgs(n.nodes);
        const count = valueParser.stringify(countArg).trim();
        const inner = rest.map((r) => valueParser.stringify(r)).join(",");
        if (/^auto-(fill|fit)$/.test(count)) {
          const t = parseTracks(inner).tracks[0];
          return { auto: { min: t?.min ?? t?.value ?? 200, fit: count === "auto-fit" } };
        }
        const inner_ = parseTracks(inner).tracks;
        for (let i = 0; i < Number(count); i++) tracks.push(...inner_);
        continue;
      }
      tracks.push(track(n));
    }
    return { tracks };
  }
  function legacyValueOr(v) { return legacyValue(v, ctx) ?? v; }
  function track(n) {
    if (n.type === "function" && n.value === "minmax") {
      const [a, b] = splitArgs(n.nodes);
      const max = track(b[0] ?? { type: "word", value: "auto" });
      const minPx = toPx(a[0]) ?? (/%$/.test(valueParser.stringify(a)) ? null : 0);
      return { ...max, min: minPx };
    }
    if (n.type === "function" && n.value === "fit-content") return { kind: "auto" };
    const text = valueParser.stringify(n).trim();
    if (/fr$/.test(text)) return { kind: "fr", value: parseFloat(text) };
    if (/%$/.test(text)) return { kind: "pct", value: parseFloat(text) };
    if (/^(auto|min-content|max-content)$/.test(text)) return { kind: "auto" };
    const p = toPx(n);
    if (p != null) return { kind: "px", value: p };
    return { kind: "auto" };
  }

  // mode "grid": the rule targets a converted grid container (gated by the
  // [data-lg-grid] mark legacy-css-runtime.js sets only where grid really wins
  // the cascade); "item": a direct child of one; otherwise ungated.
  function legacyRule(rule, selectorSuffix, decls, cls = "lg-css", mode = "") {
    const sels = splitSelectorList(rule.selector).flatMap((s) => (isSupportedSelector(s) ? [s] : legacySelectors(s)));
    if (!sels.length) return;
    if (mode === "grid") sels.forEach((s) => { if (!/::/.test(s)) gridSelectors.add(s.replace(/:(hover|focus|active)\b[^ >+~]*$/, "")); });
    const shape = (s) => mode === "grid" ? s + "[data-lg-grid]" + selectorSuffix : mode === "item" ? "[data-lg-grid] > " + s + selectorSuffix : s + selectorSuffix;
    const r = postcss.rule({ selector: sels.filter((s) => !/::/.test(s) || !mode).map((s) => gate(shape(s), cls)).join(",") });
    if (!r.selector) return;
    for (const [prop, value] of Object.entries(decls)) if (value != null) r.append({ prop, value: String(value) });
    pendingAfter.push([rule, r]);
    stats.legacyRules++;
  }

  function lastCompound(sel) {
    const parts = sel.trim().split(/\s*[\s>+~]\s*/);
    return parts[parts.length - 1].replace(/:(hover|focus|focus-visible|focus-within|active)\b.*$/, "");
  }
  function infoFor(siblingsInfo, rule) {
    const ctx = contextOf(rule);
    const lists = splitSelectorList(rule.selector);
    const last = lastCompound(lists[0] || "");
    const get = (c, sel) => siblingsInfo.get(`${c}|${sel}`) || {};
    // `.a.with-x` inherits what is known about `.a`
    const bases = [];
    for (let b = last; /[.[:][^.[:]+$/.test(b) && b.replace(/[.[:][^.[:]+$/, ""); ) { b = b.replace(/[.[:][^.[:]+$/, ""); bases.unshift(b); }
    const merged = {};
    for (const b of bases) Object.assign(merged, get("", b), get(ctx, b));
    // base context first, then this @media context; exact selector beats its last compound
    return { ...merged, ...get("", last), ...get(ctx, last), ...get("", rule.selector), ...get(ctx, rule.selector) };
  }

  // Each selector of a list may have different facts (`.a, .b {display:flex}`
  // where only .a wraps), so layout is decided per selector.
  function layout(rule, siblingsInfo) {
    const list = splitSelectorList(rule.selector);
    if (list.length < 2) return layoutOne(rule, siblingsInfo);
    const original = rule.selector;
    try { for (const sel of list) { rule.selector = sel; layoutOne(rule, siblingsInfo); } } finally { rule.selector = original; }
  }

  function layoutOne(rule, siblingsInfo) {
    const display = decl(rule, "display");
    const info = infoFor(siblingsInfo, rule);
    const displayValue = display?.value.trim() ?? info.display;
    const declares = (p) => Boolean(decl(rule, p));
    // A template with no known display (it may come from another class on the
    // element) is still treated as grid: the [data-lg-grid] gate keeps the
    // legacy rules off elements where grid does not win the cascade.
    const isGrid = /^(inline-)?grid$/.test(displayValue || "")
      || (!displayValue && (declares("grid-template-columns") || declares("grid-template-rows") || declares("grid-auto-flow")));
    const { row, col } = gapValues(rule, info);
    const gridTouch = display || declares("grid-template-columns") || declares("grid-auto-columns") || declares("grid-auto-flow")
      || declares("gap") || declares("grid-gap") || declares("row-gap") || declares("column-gap");
    if (isGrid && gridTouch) {
      if (display) stats.grids++;
      const pick = (p) => decl(rule, p)?.value.replace(/!important/, "").trim() ?? info[p];
      const flow = pick("grid-auto-flow") || "";
      const template = pick("grid-template-columns");
      const autoColumns = pick("grid-auto-columns");
      const inline = /^inline/.test(displayValue);
      const placeItems = splitPlace(pick("place-items"));
      const justifyItems = pick("justify-items") ?? placeItems[1];
      const alignItems = pick("align-items") ?? placeItems[0];
      const placeContent = splitPlace(pick("place-content"));
      const alignContent = pick("align-content") ?? placeContent[0];
      const justifyContent = pick("justify-content") ?? placeContent[1];
      const map = (v) => (v === "start" ? "flex-start" : v === "end" ? "flex-end" : v);
      const parsed = template && !/subgrid|masonry|none/.test(template) ? parseTracks(template) : null;

      // grid-auto-flow: column -> one horizontal row (rails, chip strips).
      if (/column/.test(flow) && !(parsed && parsed.tracks && parsed.tracks.length > 1)) {
        const width = autoColumns ? legacyValueOr(autoColumns) : null;
        if (display) legacyRule(rule, "", { display: inline ? "inline-flex" : "flex", "flex-direction": "row", "flex-wrap": "nowrap",
          "align-items": map(alignItems && alignItems !== "normal" ? alignItems : "stretch"), "justify-content": map(justifyContent && justifyContent !== "normal" ? justifyContent : "flex-start") }, "lg-css", "grid");
        if (width && !/^(auto|min-content|max-content)$/.test(width)) legacyRule(rule, " > *", { flex: `0 0 ${width}`, width, "max-width": width }, "lg-css", "grid");
        else if (display) legacyRule(rule, " > *", { flex: "0 0 auto" }, "lg-css", "grid");
        if (!isZero(col)) legacyRule(rule, " > * + *", { "margin-left": col }, "lg-css", "grid");
        else if (declares("gap") || declares("column-gap") || declares("grid-gap")) legacyRule(rule, " > * + *", { "margin-left": "0" }, "lg-css", "grid");
        return;
      }
      if (!parsed || (parsed.tracks && parsed.tracks.length <= 1)) {
        // One column: a vertical flex box.
        if (display) {
          legacyRule(rule, "", {
            display: inline ? "inline-flex" : "flex", "flex-direction": "column", "flex-wrap": "nowrap",
            "align-items": map(["center", "start", "end", "flex-start", "flex-end"].includes(justifyItems) ? justifyItems : "stretch"),
            "justify-content": map(alignContent && alignContent !== "normal" ? alignContent : alignItems === "center" ? "center" : alignItems === "end" ? "end" : "flex-start")
          }, "lg-css", "grid");
          legacyRule(rule, " > *", { "flex-shrink": 0 }, "lg-css", "grid");
        }
        if (!isZero(row)) {
          legacyRule(rule, " > * + *", { "margin-top": row }, "lg-css", "grid");
          for (const sel of splitSelectorList(rule.selector).flatMap((x) => (isSupportedSelector(x) ? [x] : legacySelectors(x)))) {
            if (!/::/.test(sel)) textGapSelectors.add(sel.replace(/:(hover|focus|active)\b[^ >+~]*$/, ""));
          }
        }
        // Row sizing: grid rows share a container's spare height (fr rows, or
        // all auto rows under align-content: normal); flex-grow does the same.
        const rowsTpl = pick("grid-template-rows");
        const stretchContent = !alignContent || /^(normal|stretch)$/.test(alignContent);
        if (rowsTpl && !/none|subgrid/.test(rowsTpl)) {
          const rows = parseTracks(rowsTpl).tracks || [];
          const hasFr = rows.some((t) => t.kind === "fr");
          rows.forEach((t, i) => {
            const d = t.kind === "fr" ? { "flex-grow": t.value, "flex-basis": "0px", "min-height": t.min != null ? px(t.min) : "auto" }
              : t.kind === "px" ? { "flex-grow": 0, "flex-basis": px(t.value), height: px(t.value) }
              : { "flex-grow": hasFr || !stretchContent ? 0 : 1 };
            legacyRule(rule, ` > :nth-child(${i + 1})`, d, "lg-css", "grid");
          });
        } else if ((display || declares("align-content") || declares("place-content") || declares("align-items") || declares("place-items"))) {
          // Items only fill a grown track when they stretch (align-items normal/stretch).
          const itemsStretch = !alignItems || /^(normal|stretch)$/.test(alignItems);
          legacyRule(rule, " > *", { "flex-grow": stretchContent && itemsStretch ? 1 : 0 }, "lg-css", "grid");
          if (!display && (declares("align-content") || declares("place-content"))) {
            legacyRule(rule, "", { "justify-content": map(alignContent && alignContent !== "normal" ? alignContent : "flex-start") }, "lg-css", "grid");
          }
        }
        return;
      }
      const base = { display: inline ? "inline-flex" : "flex", "flex-direction": "row", "flex-wrap": "wrap",
        "align-items": map(alignItems && alignItems !== "normal" && alignItems !== "stretch" ? alignItems : "stretch"),
        "align-content": "flex-start", "justify-content": map(justifyContent && justifyContent !== "normal" ? justifyContent : "flex-start") };
      const gap = isZero(col) ? "0px" : col;
      if (parsed.auto) {
        const gapPx = toPx(valueParser(gap).nodes[0]) ?? 16;
        legacyRule(rule, "", { ...(display ? base : {}), "margin-right": `-${gap}`, ...(isZero(row) ? {} : { "margin-bottom": `-${row}` }) }, "lg-css", "grid");
        legacyRule(rule, " > *", { flex: `0 0 calc(100% / var(--lg-cols, 1) - ${gap})`, "max-width": `calc(100% / var(--lg-cols, 1) - ${gap})`, "margin-right": gap, ...(isZero(row) ? {} : { "margin-bottom": row }), "min-width": 0 }, "lg-css", "grid");
        for (const sel of splitSelectorList(rule.selector).flatMap((s) => (isSupportedSelector(s) ? [s] : legacySelectors(s)))) {
          data.autoGrids.push({ selector: sel, min: parsed.auto.min ?? 200, gap: gapPx, fit: parsed.auto.fit });
        }
        return;
      }
      const tracks = parsed.tracks;
      const n = tracks.length;
      // Two-dimensional grids (explicit rows too, items spanning rows) are laid
      // out by legacy-css-runtime.js with absolute positions.
      const rowsT = pick("grid-template-rows");
      if (rowsT && !/none|subgrid/.test(rowsT)) {
        const rowTracks = parseTracks(rowsT).tracks || [];
        if (rowTracks.length > 1) {
          const enc = (t) => ({ k: t.kind, v: t.value ?? 0, m: t.min ?? null });
          const toNum = (v) => (isZero(v) ? 0 : toPx(valueParser(v).nodes[0]) ?? 0);
          for (const sel of splitSelectorList(rule.selector).flatMap((x) => (isSupportedSelector(x) ? [x] : legacySelectors(x)))) {
            if (!/::/.test(sel)) data.grids2d.push({ selector: sel, media: mediaOf(rule), cols: tracks.map(enc), rows: rowTracks.map(enc), colGap: toNum(col), rowGap: toNum(row) });
          }
        }
      }
      const hasAuto = tracks.some((t) => t.kind === "auto");
      if (display || declares("grid-template-columns")) legacyRule(rule, "", { ...base, "flex-wrap": hasAuto ? "nowrap" : "wrap" }, "lg-css", "grid");
      const fixed = tracks.filter((t) => t.kind === "px").reduce((a, t) => a + t.value, 0);
      const pct = tracks.filter((t) => t.kind === "pct").reduce((a, t) => a + t.value, 0);
      const fr = tracks.filter((t) => t.kind === "fr").reduce((a, t) => a + t.value, 0);
      const free = `(100% - ${px(fixed)} - ${pct}% - ${n - 1} * ${gap})`;
      tracks.forEach((t, i) => {
        const sel = ` > :nth-child(${n}n+${i + 1})`;
        let d;
        if (t.kind === "px") d = { flex: `0 0 ${px(t.value)}`, width: px(t.value), "max-width": px(t.value) };
        else if (t.kind === "pct") d = { flex: `0 0 ${t.value}%`, "max-width": `${t.value}%` };
        else if (t.kind === "fr") d = hasAuto
          ? { flex: `${t.value} 1 0px`, "min-width": px(t.min ?? 0) }
          : { flex: `0 0 calc(${free} * ${+(t.value / fr).toFixed(5)})`, "max-width": `calc(${free} * ${+(t.value / fr).toFixed(5)})`, "min-width": t.min != null ? px(t.min) : null };
        else d = { flex: "0 1 auto", "min-width": 0 };
        d["margin-right"] = i < n - 1 && !isZero(col) ? col : "0";
        legacyRule(rule, sel, d, "lg-css", "grid");
      });
      if (!hasAuto) legacyRule(rule, ` > :nth-child(n+${n + 1})`, { "margin-top": isZero(row) ? "0" : row }, "lg-css", "grid");
      return;
    }
    // Flex containers with gap: margins on html.lg-nogap engines.
    const isFlex = /^(inline-)?flex$/.test(displayValue || "");
    if (isFlex && (!isZero(row) || !isZero(col)) && (display || decl(rule, "gap") || decl(rule, "row-gap") || decl(rule, "column-gap"))) {
      stats.gaps++;
      const dir = decl(rule, "flex-direction")?.value ?? decl(rule, "flex-flow")?.value ?? info.direction ?? "row";
      const wrap = decl(rule, "flex-wrap")?.value ?? (decl(rule, "flex-flow")?.value || "").match(/wrap/)?.[0] ?? info.wrap ?? "nowrap";
      const column = /column/.test(dir), reverse = /reverse/.test(dir);
      if (/^wrap/.test(wrap) && !column) {
        // Wrapping rows: legacy-css-runtime.js places the gaps line by line
        // (negative-margin tricks would shift borders and backgrounds).
        const toNum = (v) => (isZero(v) ? 0 : toPx(valueParser(v).nodes[0]));
        const r = toNum(row), c = toNum(col);
        if (r != null && c != null) for (const sel of splitSelectorList(rule.selector).flatMap((x) => (isSupportedSelector(x) ? [x] : legacySelectors(x)))) {
          if (!/::/.test(sel)) data.wrapGaps.push({ selector: sel, row: r, col: c });
        }
        if (c) for (const sel of splitSelectorList(rule.selector).flatMap((x) => (isSupportedSelector(x) ? [x] : legacySelectors(x)))) {
          if (!/::/.test(sel)) textGapSelectors.add(sel.replace(/:(hover|focus|active)\b[^ >+~]*$/, ""));
        }

      } else {
        const g = column ? row : col;
        if (!isZero(g)) legacyRule(rule, " > * + *", { [column ? (reverse ? "margin-bottom" : "margin-top") : (reverse ? "margin-right" : "margin-left")]: g }, "lg-nogap");
        if (!column && !isZero(g)) for (const sel of splitSelectorList(rule.selector).flatMap((x) => (isSupportedSelector(x) ? [x] : legacySelectors(x)))) {
          if (!/::/.test(sel)) textGapSelectors.add(sel.replace(/:(hover|focus|active)\b[^ >+~]*$/, ""));
        }
      }
    }
  }
  function splitPlace(v) { if (!v) return [undefined, undefined]; const [a, b] = twoValues(v); return [a, b]; }

  /** Grid item placement that maps onto flex (full-width items). */
  function placement(rule) {
    const col = decl(rule, "grid-column")?.value?.replace(/\s/g, "");
    const area = decl(rule, "grid-area")?.value?.replace(/\s/g, "");
    const rowP = decl(rule, "grid-row")?.value?.replace(/\s/g, "");
    const line = (v) => { if (!v) return null; const [a, b] = v.split("/"); const s1 = /^\d+$/.test(a) ? +a : null; const span = /^span(\d+)$/.exec(b || "") ; return s1 == null ? null : { start: s1, end: b == null ? s1 + 1 : span ? s1 + +span[1] : b === "-1" ? -1 : /^\d+$/.test(b) ? +b : s1 + 1 }; };
    const pc = line(col), pr = line(rowP);
    if (pc || pr) for (const sel of splitSelectorList(rule.selector).flatMap((x) => (isSupportedSelector(x) ? [x] : legacySelectors(x)))) {
      if (!/::/.test(sel)) data.placements.push({ selector: sel, media: mediaOf(rule), col: pc, row: pr });
    }
    if (col === "1/-1" || /^span\s*\d+\/?-1$/.test(col || "")) legacyRule(rule, "", { flex: "0 0 100%", "max-width": "100%", "margin-right": "0" }, "lg-css", "item");
    if (area === "1/1" || area === "1/1/-1/-1") legacyRule(rule, "", { position: "absolute", top: 0, left: 0, width: "100%", height: "100%" }, "lg-css", "item");
    // justify-self inside a converted grid: shrink the item and push it with auto margins.
    // :not(#lg) lifts specificity above the generated :nth-child track rules.
    const js = decl(rule, "justify-self")?.value ?? splitPlace(decl(rule, "place-self")?.value)[1];
    if (js && /^(end|flex-end|right|center|start|flex-start|left)$/.test(js)) {
      const end = /end|right/.test(js), center = js === "center";
      legacyRule(rule, ":not(#lg)", { flex: "0 0 auto", width: "auto", "margin-left": end || center ? "auto" : null, "margin-right": center ? "auto" : end ? "0" : "auto" }, "lg-css", "item");
    }
  }

  function selectors(rule) {
    const list = splitSelectorList(rule.selector);
    const bad = list.filter((s) => !isSupportedSelector(s));
    if (!bad.length) return;
    const good = list.filter((s) => isSupportedSelector(s));
    const legacy = [...new Set(bad.flatMap(legacySelectors))].map((s) => gate(s));
    if (good.length) { rule.cloneBefore({ selector: good.join(",") }); stats.splitRules++; }
    if (good.length || true) rule.selector = bad.join(",");
    if (legacy.length) { const twin = rule.clone({ selector: legacy.join(",") }); pendingAfter.push([rule, twin]); stats.legacyRules++; }
  }

  // Layout facts per selector, gathered from every stylesheet first: a rule in
  // one chunk (`.screen.x {align-content}`) often refines one in another.
  const info = new Map();
  function collect(root) {
    root.walkRules((rule) => {
      const key = `${contextOf(rule)}|${rule.selector}`;
      const entry = info.get(key) || {};
      rule.each((n) => {
        if (n.type !== "decl") return;
        if (n.prop === "display") entry.display = n.value;
        if (n.prop === "grid-template-columns") { entry.columns = n.value; entry["grid-template-columns"] = n.value; }
        if (["grid-template-rows", "grid-auto-flow", "grid-auto-columns", "place-items", "justify-items", "align-items", "align-content", "justify-content", "place-content"].includes(n.prop)) entry[n.prop] = n.value.replace(/!important/, "").trim();
        if (n.prop === "flex-direction") entry.direction = n.value;
        if (n.prop === "flex-wrap") entry.wrap = n.value;
        if (n.prop === "gap" || n.prop === "grid-gap") { const [r, c] = twoValues(n.value); entry.row = r; entry.col = c; }
      });
      info.set(key, entry);
    });
  }

  function transform(css) {
    const root = typeof css === "string" ? postcss.parse(css) : css;
    if (typeof css === "string") collect(root);
    root.walkRules((rule) => {
      if (rule.parent?.type === "atrule" && /keyframes$/.test(rule.parent.name)) return;
      layout(rule, info);
      placement(rule);
    });
    root.walkRules((rule) => {
      if (rule.parent?.type === "atrule" && /keyframes$/.test(rule.parent.name)) return;
      if (/^html\.lg-/.test(rule.selector)) return;
      declarations(rule);
    });
    // Generated rules go right after their source rule (same @media context).
    for (const [after, rule] of pendingAfter.splice(0).reverse()) after.after(rule);
    root.walkRules((rule) => {
      if (rule.parent?.type === "atrule" && /keyframes$/.test(rule.parent.name)) return;
      if (/html\.lg-|\.lg-css/.test(rule.selector)) { declarations(rule); }
      selectors(rule);
    });
    for (const [after, rule] of pendingAfter.splice(0).reverse()) after.after(rule);
    // @container has no Chromium 53 equivalent; apply its rules as they would at TV width
    root.walkAtRules("container", (at) => { at.remove(); });
    return root.toString();
  }

  return { transform, collect, data, stats, finish() { data.grids = [...gridSelectors]; data.textGaps = [...textGapSelectors]; return data; } };
}

function mediaOf(rule) {
  const parts = [];
  for (let p = rule.parent; p && p.type === "atrule"; p = p.parent) if (p.name === "media") parts.unshift(p.params);
  return parts.length ? parts.join(" and ") : null;
}

function contextOf(rule) {
  const parts = [];
  for (let p = rule.parent; p && p.type === "atrule"; p = p.parent) parts.unshift(`@${p.name} ${p.params}`);
  return parts.join(" ");
}

function walkCss(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkCss(p, out); else if (e.name.endsWith(".css")) out.push(p);
  }
  return out;
}

export function transformCssDir(dir, extraFiles = []) {
  const t = createTransformer();
  const files = [...walkCss(dir), ...extraFiles];
  const roots = files.map((file) => postcss.parse(fs.readFileSync(file, "utf8")));
  roots.forEach((r) => t.collect(r));
  files.forEach((file, i) => fs.writeFileSync(file, t.transform(roots[i])));
  t.finish();
  return t;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const t = transformCssDir(process.argv[2]);
  fs.writeFileSync(process.argv[3], `export default ${JSON.stringify(t.data)};\n`);
  console.log("CSS:", t.stats, "mixes", t.data.mixes.length, "aspect", t.data.aspect.length, "autoGrids", t.data.autoGrids.length);
}
