// TV performance mode for Chromium 53 on a ~1 GB webOS set. Remote navigation
// moves focus one card at a time; animated scrolling and CSS transitions make
// every press repaint for 200-400 ms on this CPU, so the UI lags behind the
// remote. Scrolls jump straight to their target and transitions finish at
// once: the end states (layout, colors, focus ring) are unchanged.
function instant(opts) {
  if (opts && typeof opts === "object" && opts.behavior === "smooth") {
    var copy = {};
    for (var k in opts) copy[k] = opts[k];
    copy.behavior = "auto";
    return copy;
  }
  return opts;
}
function wrap(target, name) {
  var orig = target && target[name];
  if (typeof orig !== "function") return;
  target[name] = function (a, b) {
    return arguments.length === 1 ? orig.call(this, instant(a)) : orig.apply(this, arguments);
  };
}
export function installTvPerformance() {
  ["scroll", "scrollTo", "scrollBy"].forEach(function (n) { wrap(window, n); });
  [Element.prototype, HTMLElement.prototype].forEach(function (p) {
    ["scroll", "scrollTo", "scrollBy", "scrollIntoView"].forEach(function (n) {
      if (Object.prototype.hasOwnProperty.call(p, n)) wrap(p, n);
    });
  });
  var css = "*,*::before,*::after{transition-duration:0s!important;transition-delay:0s!important}" +
    "html,body,*{scroll-behavior:auto!important}";
  var style = document.createElement("style");
  style.id = "arvio-tv-perf";
  style.appendChild(document.createTextNode(css));
  (document.head || document.documentElement).appendChild(style);
}
