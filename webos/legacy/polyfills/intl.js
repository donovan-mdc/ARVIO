// Intl.DateTimeFormat options newer than Chromium 53: hourCycle (73),
// dateStyle/timeStyle (76) and formatToParts (57). ARVIO's 24-hour clock,
// guide times and Xtream catch-up stamps depend on them.
(function () {
  var Native = Intl.DateTimeFormat;
  var probe = new Native("en-US", { hour: "numeric", hourCycle: "h23" }).resolvedOptions();
  var needsCycle = !("hourCycle" in probe) && !/^\d{2}$/.test(new Native("en-US", { hour: "numeric", hourCycle: "h23" }).format(new Date(2020, 0, 1, 13)).replace(/\D/g, "").slice(0, 2));
  var needsStyle = false;
  try { needsStyle = !("dateStyle" in new Native("en-US", { dateStyle: "medium" }).resolvedOptions()); } catch (e) { needsStyle = true; }
  var DATE = { full: { weekday: "long", year: "numeric", month: "long", day: "numeric" }, long: { year: "numeric", month: "long", day: "numeric" }, medium: { year: "numeric", month: "short", day: "numeric" }, short: { year: "2-digit", month: "numeric", day: "numeric" } };
  var TIME = { full: { hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short" }, long: { hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short" }, medium: { hour: "numeric", minute: "2-digit", second: "2-digit" }, short: { hour: "numeric", minute: "2-digit" } };
  function fix(options) {
    if (!options || typeof options !== "object") return options;
    var o = {}, k;
    for (k in options) if (Object.prototype.hasOwnProperty.call(options, k)) o[k] = options[k];
    if (needsCycle && o.hourCycle && o.hour12 === undefined) o.hour12 = o.hourCycle === "h11" || o.hourCycle === "h12";
    if (needsStyle && (o.dateStyle || o.timeStyle)) {
      var d = DATE[o.dateStyle], t = TIME[o.timeStyle];
      delete o.dateStyle; delete o.timeStyle;
      for (k in d || {}) o[k] = d[k];
      for (k in t || {}) o[k] = t[k];
    }
    return o;
  }
  if (needsCycle || needsStyle) {
    var Patched = function DateTimeFormat(locales, options) {
      return new Native(locales, fix(options));
    };
    Patched.prototype = Native.prototype;
    Patched.supportedLocalesOf = Native.supportedLocalesOf;
    Intl.DateTimeFormat = Patched;
    ["toLocaleString", "toLocaleDateString", "toLocaleTimeString"].forEach(function (name) {
      var orig = Date.prototype[name];
      Date.prototype[name] = function (locales, options) { return orig.call(this, locales, fix(options)); };
    });
  }
  if (typeof Native.prototype.formatToParts !== "function") {
    var FIELDS = ["weekday", "era", "year", "month", "day", "hour", "minute", "second", "timeZoneName"];
    Native.prototype.formatToParts = function (date) {
      var ro = this.resolvedOptions(), parts = [];
      for (var i = 0; i < FIELDS.length; i++) {
        var f = FIELDS[i];
        if (!ro[f]) continue;
        var opts = { timeZone: ro.timeZone };
        opts[f] = ro[f];
        if (f === "hour") opts.hour12 = ro.hour12;
        var text = new Native(ro.locale, opts).format(date);
        if (f === "hour") text = text.replace(/\s?[AaPp]\.?[Mm]\.?/, "");
        if (f === "minute" || f === "second") { text = text.replace(/\D/g, ""); if (ro[f] === "2-digit" && text.length < 2) text = "0" + text; }
        if (parts.length) parts.push({ type: "literal", value: f === "minute" || f === "second" ? ":" : f === "hour" ? " " : "/" });
        parts.push({ type: f, value: text });
      }
      if (ro.hour12 && ro.hour) {
        var ampm = new Native(ro.locale, { hour: "numeric", hour12: true, timeZone: ro.timeZone }).format(date).replace(/[\d\s]/g, "");
        parts.push({ type: "literal", value: " " }, { type: "dayPeriod", value: ampm });
      }
      return parts;
    };
  }
})();
