// Chromium 53 cannot make <button> a real flex/grid container: Blink wraps the
// button's children in an anonymous block and the flex layout applies to that
// block only. So `button { display:flex; gap; align-items }` (used across
// ARVIO) collapses: percentages resolve against a shrink-wrapped box and
// children stack. This shim reads each flex button's intended layout and
// re-expresses it with what the anonymous block CAN do (inline formatting for
// rows, stacked blocks for columns), via data attributes React leaves alone.
var STYLE = [
  // The button stays a Blink button box (its internal flexbox positions the
  // anonymous content block), but is no longer display:flex, so its children
  // are not blockified and can sit side by side as inline boxes.
  "html.lg-css button[data-lgb]{-webkit-flex-wrap:nowrap!important;flex-wrap:nowrap!important}",
  // Columns: the content block spans the width (img width:100% works), vertical position via justify-content.
  "html.lg-css button[data-lgb^=k],html.lg-css button[data-lgb^=j]{-webkit-flex-direction:column!important;flex-direction:column!important;-webkit-align-items:stretch!important;align-items:stretch!important}",
  // Rows: the content block is centred like flex content: vertical via align-items, horizontal via justify-content.
  "html.lg-css button[data-lgb^=r],html.lg-css button[data-lgb^=q],html.lg-css button[data-lgb^=m],html.lg-css button[data-lgb^=n]{-webkit-flex-direction:row!important;flex-direction:row!important}",
  "html.lg-css button[data-lgb^=r][data-lgb$=s],html.lg-css button[data-lgb^=q][data-lgb$=s],html.lg-css button[data-lgb^=m][data-lgb$=s],html.lg-css button[data-lgb^=n][data-lgb$=s]{-webkit-align-items:flex-start!important;align-items:flex-start!important}",
  "html.lg-css button[data-lgb^=r][data-lgb$=c],html.lg-css button[data-lgb^=q][data-lgb$=c],html.lg-css button[data-lgb^=m][data-lgb$=c],html.lg-css button[data-lgb^=n][data-lgb$=c]{-webkit-align-items:center!important;align-items:center!important}",
  "html.lg-css button[data-lgb^=r][data-lgb$=e],html.lg-css button[data-lgb^=q][data-lgb$=e],html.lg-css button[data-lgb^=m][data-lgb$=e],html.lg-css button[data-lgb^=n][data-lgb$=e]{-webkit-align-items:flex-end!important;align-items:flex-end!important}",
  "html.lg-css button[data-lgb^=r][data-lgb*=L],html.lg-css button[data-lgb^=q][data-lgb*=L],html.lg-css button[data-lgb^=m][data-lgb*=L],html.lg-css button[data-lgb^=n][data-lgb*=L]{-webkit-justify-content:flex-start!important;justify-content:flex-start!important}",
  "html.lg-css button[data-lgb^=r][data-lgb*=C],html.lg-css button[data-lgb^=q][data-lgb*=C],html.lg-css button[data-lgb^=m][data-lgb*=C],html.lg-css button[data-lgb^=n][data-lgb*=C]{-webkit-justify-content:center!important;justify-content:center!important}",
  "html.lg-css button[data-lgb^=r][data-lgb*=R],html.lg-css button[data-lgb^=q][data-lgb*=R],html.lg-css button[data-lgb^=m][data-lgb*=R],html.lg-css button[data-lgb^=n][data-lgb*=R]{-webkit-justify-content:flex-end!important;justify-content:flex-end!important}",
  "html.lg-css button[data-lgb^=r],html.lg-css button[data-lgb^=k],html.lg-css button[data-lgb^=m]{display:block!important}",
  "html.lg-css button[data-lgb^=q],html.lg-css button[data-lgb^=j],html.lg-css button[data-lgb^=n]{display:inline-block!important}",
  "html.lg-css button[data-lgb^=r],html.lg-css button[data-lgb^=q]{white-space:nowrap}",
  "html.lg-css button[data-lgb^=r]>[data-lgi=b],html.lg-css button[data-lgb^=q]>[data-lgi=b]{display:inline-block;vertical-align:middle;white-space:normal}",
  "html.lg-css button[data-lgb^=r]>[data-lgi=f],html.lg-css button[data-lgb^=q]>[data-lgi=f]{display:-webkit-inline-flex;display:inline-flex;vertical-align:middle}",
  "html.lg-css button[data-lgb^=r]>[data-lgi=i],html.lg-css button[data-lgb^=q]>[data-lgi=i]{vertical-align:middle}",
  "html.lg-css button[data-lgb]>[data-lgi=s]{display:block}",
  // TV apps (and ARVIO on Android TV) show no scrollbars.
  "html.lg-css.is-tv ::-webkit-scrollbar{width:0!important;height:0!important;display:none}",
  "html.lg-css button[data-lgb^=k][data-lgb$=s],html.lg-css button[data-lgb^=j][data-lgb$=s]{-webkit-justify-content:flex-start!important;justify-content:flex-start!important}",
  "html.lg-css button[data-lgb^=k][data-lgb$=c],html.lg-css button[data-lgb^=j][data-lgb$=c]{-webkit-justify-content:center!important;justify-content:center!important}",
  "html.lg-css button[data-lgb^=k][data-lgb$=e],html.lg-css button[data-lgb^=j][data-lgb$=e]{-webkit-justify-content:flex-end!important;justify-content:flex-end!important}",
  "html.lg-css button[data-lgb*=L]{text-align:left}",
  "html.lg-css button[data-lgb*=C]{text-align:center}",
  "html.lg-css button[data-lgb*=R]{text-align:right}",
  "html.lg-css button[data-lgb^=k][data-lgb*=C]>[data-lgi],html.lg-css button[data-lgb^=j][data-lgb*=C]>[data-lgi],html.lg-css button[data-lgb^=m][data-lgb*=C]>[data-lgi],html.lg-css button[data-lgb^=n][data-lgb*=C]>[data-lgi]{margin-left:auto;margin-right:auto}",
  "html.lg-css button[data-lgb^=k][data-lgb*=R]>[data-lgi],html.lg-css button[data-lgb^=j][data-lgb*=R]>[data-lgi]{margin-left:auto}"
].join("\n");

function axis(v) { return /center/.test(v) ? "C" : /end|right/.test(v) ? "R" : /between|around|evenly/.test(v) ? "C" : "L"; }
function vert(v) { return /center/.test(v) ? "c" : /end/.test(v) ? "e" : "s"; }

function originalLayout(btn) {
  var had = btn.getAttribute("data-lgb");
  if (had !== null) btn.removeAttribute("data-lgb");
  var cs = getComputedStyle(btn);
  var display = cs.display, dir = cs.flexDirection || cs.webkitFlexDirection;
  var justify = cs.justifyContent || cs.webkitJustifyContent, align = cs.alignItems || cs.webkitAlignItems;
  if (had !== null) btn.setAttribute("data-lgb", had);
  if (!/flex/.test(display)) return null;
  var inline = /inline/.test(display);
  if (/column/.test(dir)) {
    var v = vert(justify);
    // Blink centres a button's content block only along a row: vertically
    // centred columns use row mode with their children stacked inside.
    if (v !== "s") return (inline ? "n" : "m") + axis(align) + v;
    return (inline ? "j" : "k") + axis(align) + v;
  }
  return (inline ? "q" : "r") + axis(justify) + vert(align === "stretch" || align === "normal" ? "center" : align);
}

function hasText(node) { return node && node.nodeType === 3 && /\S/.test(node.nodeValue); }

function markChildren(btn, layout) {
  var kids = btn.children;
  var textInside = false;
  for (var n = btn.firstChild; n; n = n.nextSibling) if (hasText(n)) { textInside = true; break; }
  // A lone element (icon button) stays a block: the content box is then exactly
  // its size and the button's own centering applies, with no line-box offset.
  var lone = kids.length === 1 && !textInside;
  var row = /^[rq]/.test(layout);
  var stack = /^[mn]/.test(layout);
  var gap = row ? parseFloat(getComputedStyle(btn).columnGap) || 0 : 0;
  for (var i = 0; i < kids.length; i++) {
    var kid = kids[i];
    var had = kid.getAttribute("data-lgi");
    if (had !== null) kid.removeAttribute("data-lgi");
    var cs = getComputedStyle(kid), d = cs.display;
    var mark = d === "none" || /absolute|fixed/.test(cs.position) ? null
      : lone ? (/flex/.test(d) ? null : "s") : stack ? (/flex/.test(d) ? null : "s") : /flex/.test(d) ? "f" : "b"; // flex items are blockified: inline-block is the closest inline form
    if (mark) kid.setAttribute("data-lgi", mark);
    // flex gap also separates elements from bare text nodes (an icon and its label)
    if (row && gap) {
      var before = hasText(kid.previousSibling), after = hasText(kid.nextSibling);
      var ml = before ? gap + "px" : "", mr = after ? gap + "px" : "";
      if (before || kid.getAttribute("data-lgml")) { kid.style.marginLeft = ml; if (ml) kid.setAttribute("data-lgml", "1"); else kid.removeAttribute("data-lgml"); }
      if (after || kid.getAttribute("data-lgmr")) { kid.style.marginRight = mr; if (mr) kid.setAttribute("data-lgmr", "1"); else kid.removeAttribute("data-lgmr"); }
    }
  }
}

// flex-grow inside a row button: give the growing child the space left over.
function growChildren(btn) {
  var kids = btn.children, grow = null, used = 0;
  for (var i = 0; i < kids.length; i++) {
    var k = kids[i];
    if (!k.hasAttribute("data-lgi")) continue;
    var cs = getComputedStyle(k);
    var outer = parseFloat(cs.marginLeft) + parseFloat(cs.marginRight);
    if (parseFloat(cs.flexGrow) > 0 && !grow) { grow = k; used += outer; continue; }
    used += k.getBoundingClientRect().width + outer; // svg has no offsetWidth
  }
  if (!grow) return;
  var bs = getComputedStyle(btn);
  var room = btn.clientWidth - parseFloat(bs.paddingLeft) - parseFloat(bs.paddingRight) - used - 1;
  var w = Math.max(0, Math.floor(room)) + "px";
  if (grow.style.width !== w) { grow.style.width = w; grow.setAttribute("data-lgw", "1"); }
}

export function fixButtons(root) {
  var buttons = (root || document).getElementsByTagName("button");
  for (var i = 0; i < buttons.length; i++) {
    var btn = buttons[i];
    var layout = originalLayout(btn);
    if (!layout) { if (btn.hasAttribute("data-lgb")) btn.removeAttribute("data-lgb"); continue; }
    if (btn.getAttribute("data-lgb") !== layout) btn.setAttribute("data-lgb", layout);
    markChildren(btn, layout);
    if (/^[rq]/.test(layout)) growChildren(btn);
  }
}

export function installButtonStyles() {
  var style = document.createElement("style");
  style.id = "lg-buttons";
  style.textContent = STYLE;
  (document.head || document.documentElement).appendChild(style);
}
