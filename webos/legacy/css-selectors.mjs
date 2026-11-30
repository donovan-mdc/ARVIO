// Selector-level rewrites for Chromium 53.
// Chromium drops a whole rule when ANY selector in its list is unknown, so a
// rule like `.a, .b:focus-visible {}` loses `.a` too. We split such lists and
// add a legacy twin, gated by html.lg-css, with the unsupported parts replaced.
import selectorParser from "postcss-selector-parser";

const UNSUPPORTED = /:(focus-visible|focus-within|is|where|has|any-link|dir|user-invalid|user-valid|modal|popover-open|open|closed|state|host|defined|autofill)\b|::(placeholder|marker|file-selector-button|part|slotted|cue|highlight|target-text|spelling-error|grammar-error)\b/;
// :not() with a selector list or a complex selector is also post-53.
function hasComplexNot(sel) {
  let complex = false;
  sel.walkPseudos((p) => {
    if (p.value !== ":not") return;
    if (p.nodes.length > 1) complex = true;
    for (const inner of p.nodes) {
      if (inner.nodes.some((n) => n.type === "combinator") || inner.nodes.filter((n) => n.type !== "comment").length > 1) complex = true;
    }
  });
  return complex;
}

export function isSupportedSelector(text) {
  if (UNSUPPORTED.test(text)) return false;
  let ok = true;
  selectorParser((root) => { root.each((sel) => { if (hasComplexNot(sel)) ok = false; }); }).processSync(text);
  return ok;
}

/** Cartesian expansion of :is()/:where()/:-webkit-any() and list :not(). */
function expand(text) {
  let results = [text];
  for (let guard = 0; guard < 8; guard++) {
    let changed = false;
    const next = [];
    for (const item of results) {
      let replaced = null;
      selectorParser((root) => {
        root.walkPseudos((p) => {
          if (replaced) return;
          if (p.value === ":is" || p.value === ":where" || p.value === ":matches" || p.value === ":-webkit-any") {
            const options = p.nodes.map((n) => n.toString().trim());
            const before = p.toString();
            const whole = root.toString();
            const idx = whole.indexOf(before);
            if (idx < 0) return;
            replaced = options.map((o) => whole.slice(0, idx) + o + whole.slice(idx + before.length));
          }
        });
      }).processSync(item);
      if (replaced) { next.push(...replaced); changed = true; } else next.push(item);
    }
    results = next;
    if (!changed) break;
  }
  return results.map((text) => {
    let out = text;
    selectorParser((root) => {
      root.walkPseudos((p) => {
        if (p.value === ":not" && p.nodes.length > 1) {
          const parts = p.nodes.map((n) => `:not(${n.toString().trim()})`).join("");
          p.replaceWith(selectorParser.string({ value: parts }));
        }
      });
      out = root.toString();
    }).processSync(text);
    return out;
  });
}

/** Rewrites one selector for Chromium 53, or returns [] when it cannot be expressed. */
export function legacySelectors(text) {
  const out = [];
  for (let sel of expand(text)) {
    sel = sel
      .replace(/:focus-visible\b/g, ":focus")
      .replace(/:focus-within\b/g, ".lg-focus-within")
      .replace(/::placeholder\b/g, "::-webkit-input-placeholder")
      .replace(/:placeholder-shown\b/g, ":placeholder-shown")
      .replace(/::file-selector-button\b/g, "::-webkit-file-upload-button");
    if (/:any-link\b/.test(sel)) { out.push(sel.replace(/:any-link\b/g, ":link"), sel.replace(/:any-link\b/g, ":visited")); continue; }
    if (!isSupportedSelector(sel)) continue; // :has(), ::marker, complex :not(): no legacy equivalent
    out.push(sel);
  }
  return out;
}

/** Prefixes a selector with the html.lg-css gate (or another html class). */
// Classes ARVIO puts on <html> itself (device class script, tvNav).
const HTML_CLASSES = /^(\.(is-tv|is-xbox|no-hover|kbd-nav|lg-[\w-]+))+(?=$|[\s>+~:\[])/;

export function gate(sel, cls = "lg-css") {
  const trimmed = sel.trim();
  const own = trimmed.match(HTML_CLASSES);
  if (own) return `html.${cls}${trimmed}`;
  const m = trimmed.match(/^(html|:root)((?:[.#[:][^\s>+~]*)?)(.*)$/s);
  if (m) return `${m[1]}${m[2]}.${cls}${m[3]}`;
  return `html.${cls} ${trimmed}`;
}

export function splitSelectorList(text) {
  const list = [];
  selectorParser((root) => { root.each((sel) => list.push(sel.toString().trim())); }).processSync(text);
  return list;
}
