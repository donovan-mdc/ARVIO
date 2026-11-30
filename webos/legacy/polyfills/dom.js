// DOM APIs added after Chromium 53 that ARVIO or its dependencies call.
(function () {
  function toNode(args) {
    if (args.length === 1) return typeof args[0] === "string" ? document.createTextNode(args[0]) : args[0];
    var frag = document.createDocumentFragment();
    for (var i = 0; i < args.length; i++) frag.appendChild(typeof args[i] === "string" ? document.createTextNode(args[i]) : args[i]);
    return frag;
  }
  function define(proto, name, fn) { if (proto && !proto[name]) Object.defineProperty(proto, name, { configurable: true, writable: true, value: fn }); }
  [Element.prototype, Document.prototype, DocumentFragment.prototype].forEach(function (p) {
    define(p, "append", function () { this.appendChild(toNode(arguments)); });
    define(p, "prepend", function () { this.insertBefore(toNode(arguments), this.firstChild); });
    define(p, "replaceChildren", function () { while (this.lastChild) this.removeChild(this.lastChild); if (arguments.length) this.appendChild(toNode(arguments)); });
  });
  [Element.prototype, CharacterData.prototype, DocumentType.prototype].forEach(function (p) {
    define(p, "remove", function () { if (this.parentNode) this.parentNode.removeChild(this); });
    define(p, "before", function () { if (this.parentNode) this.parentNode.insertBefore(toNode(arguments), this); });
    define(p, "after", function () { if (this.parentNode) this.parentNode.insertBefore(toNode(arguments), this.nextSibling); });
    define(p, "replaceWith", function () { if (this.parentNode) this.parentNode.replaceChild(toNode(arguments), this); });
  });
  define(Element.prototype, "toggleAttribute", function (name, force) {
    var has = this.hasAttribute(name);
    if (force === undefined ? has : !force) { this.removeAttribute(name); return false; }
    if (!has) this.setAttribute(name, "");
    return true;
  });
  define(Element.prototype, "getAttributeNames", function () {
    var out = []; for (var i = 0; i < this.attributes.length; i++) out.push(this.attributes[i].name); return out;
  });
  if (!("isConnected" in Node.prototype)) {
    Object.defineProperty(Node.prototype, "isConnected", { configurable: true, get: function () { return document.documentElement.contains(this) || document.contains(this); } });
  }
  if (window.DOMTokenList) define(DOMTokenList.prototype, "replace", function (a, b) {
    if (!this.contains(a)) return false; this.remove(a); this.add(b); return true;
  });
  // MediaQueryList gained EventTarget methods in Chromium 45 on some builds only.
  if (window.matchMedia) {
    var mql = window.matchMedia("all");
    var proto = Object.getPrototypeOf(mql);
    if (typeof proto.addEventListener !== "function") {
      proto.addEventListener = function (type, fn) { if (type === "change") this.addListener(fn); };
      proto.removeEventListener = function (type, fn) { if (type === "change") this.removeListener(fn); };
    }
  }
  // focus({ preventScroll }) is ignored before Chromium 64: restore scroll positions.
  var supportsPreventScroll = false;
  try { document.createElement("div").focus({ get preventScroll() { supportsPreventScroll = true; return true; } }); } catch (e) {}
  if (!supportsPreventScroll) {
    var nativeFocus = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (options) {
      if (!options || !options.preventScroll) return nativeFocus.call(this);
      var saved = [], node = this.parentNode;
      while (node && node.nodeType === 1) { if (node.scrollTop || node.scrollLeft) saved.push([node, node.scrollTop, node.scrollLeft]); node = node.parentNode; }
      var x = window.pageXOffset, y = window.pageYOffset;
      nativeFocus.call(this);
      for (var i = 0; i < saved.length; i++) { saved[i][0].scrollTop = saved[i][1]; saved[i][0].scrollLeft = saved[i][2]; }
      if (window.pageXOffset !== x || window.pageYOffset !== y) window.scrollTo(x, y);
    };
  }
  // :focus-within support for the legacy stylesheet (.lg-focus-within class).
  try { document.querySelector(":focus-within"); } catch (e) {
    var marked = [];
    function update() {
      for (var i = 0; i < marked.length; i++) marked[i].classList.remove("lg-focus-within");
      marked = [];
      var el = document.activeElement;
      while (el && el.nodeType === 1 && el !== document.documentElement) { el.classList.add("lg-focus-within"); marked.push(el); el = el.parentNode; }
    }
    document.addEventListener("focus", update, true);
    document.addEventListener("blur", function () { setTimeout(update, 0); }, true);
  }
})();
