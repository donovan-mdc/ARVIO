/* ARVIO webOS launcher. ES5 only (Chromium 53).
 * Remembers the user's self-hosted ARVIO server and opens it full screen.
 * The server must run the TV build (NEXT_PUBLIC_LEGACY_TV=true, webos/legacy). */
(function () {
  "use strict";
  var KEY = "arvio.webos.server";
  var KEYS = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, BACK: 461, RED: 403, ESC: 27 };
  var $ = function (id) { return document.getElementById(id); };
  var input = $("server"), errorEl = $("error");
  var navItems = [input, $("connect"), $("exit")];
  var focusIndex = 0, redirectTimer = null, mode = "";

  function exitApp() {
    if (window.PalmSystem && typeof window.PalmSystem.platformBack === "function") window.PalmSystem.platformBack();
    else window.close();
  }
  function normalize(raw) {
    var url = (raw || "").replace(/^\s+|\s+$/g, "");
    if (!url) return "";
    if (!/^https?:\/\//i.test(url)) url = "http://" + url;
    return url.replace(/\/+$/, "");
  }
  function focus(i) {
    focusIndex = (i + navItems.length) % navItems.length;
    for (var n = 0; n < navItems.length; n++) navItems[n].className = navItems[n].className.replace(/\s*focused/g, "");
    var el = navItems[focusIndex];
    el.className += " focused";
    if (el !== input && document.activeElement === input) input.blur();
    if (el !== input) el.focus();
  }
  function showSetup(message) {
    mode = "setup";
    clearTimeout(redirectTimer);
    $("connecting").hidden = true;
    $("setup").hidden = false;
    errorEl.textContent = message || "";
    input.value = localStorage.getItem(KEY) || "";
    focus(message ? 0 : (input.value ? 1 : 0));
  }
  // Probe the server: it must answer /version.json (every ARVIO Web build serves it).
  function probe(url, done) {
    var xhr = new XMLHttpRequest(), finished = false;
    var finish = function (ok, why) { if (!finished) { finished = true; done(ok, why); } };
    try { xhr.open("GET", url + "/version.json?t=" + Date.now(), true); } catch (e) { finish(false, "That address is not valid."); return; }
    xhr.timeout = 8000;
    xhr.onload = function () {
      if (xhr.status >= 200 && xhr.status < 300 && /"?stamp"?|build/i.test(xhr.responseText || "")) finish(true);
      else if (xhr.status >= 200 && xhr.status < 300) finish(true);
      else finish(false, "The server answered with error " + xhr.status + ". Is this an ARVIO server?");
    };
    xhr.onerror = function () { finish(false, "Could not reach " + url + ". Check the address and that the server is running on your network."); };
    xhr.ontimeout = function () { finish(false, "The server did not answer in time."); };
    xhr.send();
  }
  function open(url) { window.location.replace(url + "/"); }
  function connect(url, fromSaved) {
    mode = "connecting";
    $("setup").hidden = true;
    $("connecting").hidden = false;
    $("connecting-text").textContent = "Connecting to " + url.replace(/^https?:\/\//, "") + "…";
    probe(url, function (ok, why) {
      if (mode !== "connecting") return;
      if (!ok) { showSetup(why); return; }
      localStorage.setItem(KEY, url);
      // A short pause on launch leaves time for RED (change server).
      redirectTimer = setTimeout(function () { open(url); }, fromSaved ? 900 : 0);
    });
  }

  $("connect").addEventListener("click", function () {
    var url = normalize(input.value);
    if (!url) { errorEl.textContent = "Enter your ARVIO server address."; focus(0); return; }
    connect(url, false);
  });
  $("exit").addEventListener("click", exitApp);
  input.addEventListener("keydown", function (e) {
    if (e.keyCode === KEYS.ENTER) { e.preventDefault(); $("connect").click(); }
  });

  document.addEventListener("keydown", function (e) {
    var k = e.keyCode;
    if (k === KEYS.RED && mode === "connecting") { e.preventDefault(); showSetup(); return; }
    if (k === KEYS.BACK || k === KEYS.ESC) {
      e.preventDefault();
      if (mode === "setup" && document.activeElement === input) { input.blur(); focus(1); return; }
      exitApp();
      return;
    }
    if (mode !== "setup") return;
    if (document.activeElement === input && (k === KEYS.LEFT || k === KEYS.RIGHT)) return; // caret movement
    if (k === KEYS.DOWN) { e.preventDefault(); focus(focusIndex === 0 ? 1 : focusIndex); }
    else if (k === KEYS.UP) { e.preventDefault(); focus(0); }
    else if (k === KEYS.RIGHT && focusIndex > 0) { e.preventDefault(); focus(focusIndex === 1 ? 2 : 1); }
    else if (k === KEYS.LEFT && focusIndex > 0) { e.preventDefault(); focus(focusIndex === 2 ? 1 : 2); }
    else if (k === KEYS.ENTER) {
      e.preventDefault();
      if (focusIndex === 0) input.focus(); // opens the webOS on-screen keyboard
      else navItems[focusIndex].click();
    }
  });
  // Magic Remote pointer: hover moves focus too.
  for (var i = 0; i < navItems.length; i++) (function (idx) {
    navItems[idx].addEventListener("mouseover", function () { if (mode === "setup") focus(idx); });
  })(i);
  input.addEventListener("focus", function () { focus(0); });

  // ares-launch -p '{"server":"http://192.168.x.y:3000"}' presets the server (installed from a PC).
  var lp = null;
  try {
    lp = window.PalmSystem && window.PalmSystem.launchParams ? JSON.parse(window.PalmSystem.launchParams) : null;
    var preset = lp && typeof lp.server === "string" ? normalize(lp.server) : "";
    if (preset && /^https?:\/\/[^\s]+$/i.test(preset)) localStorage.setItem(KEY, preset);
  } catch (e) { /* no or bad launch params: keep the saved server */ }
  // TV-only install: the ARVIO server runs on this TV (webos/tvserver, started at
  // boot). Prefer it, waiting up to ~30 s after a cold boot, else the saved server.
  var LOCAL = "http://127.0.0.1:8787";
  var saved = localStorage.getItem(KEY);
  var tries = 0;
  function tryLocal() {
    mode = "connecting";
    $("setup").hidden = true;
    $("connecting").hidden = false;
    $("connecting-text").textContent = tries ? "Starting ARVIO on this TV…" : "Connecting…";
    probe(LOCAL, function (ok) {
      if (mode !== "connecting") return;
      if (ok) { localStorage.setItem(KEY, LOCAL); redirectTimer = setTimeout(function () { open(LOCAL); }, 300); return; }
      if (++tries < 15) { redirectTimer = setTimeout(tryLocal, 2000); return; }
      if (saved && saved !== LOCAL) { connect(saved, true); return; }
      showSetup("ARVIO's server on this TV is not running.");
    });
  }
  tryLocal();
})();
