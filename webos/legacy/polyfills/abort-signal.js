// AbortSignal additions newer than the abortcontroller-polyfill baseline:
// reason, throwIfAborted(), AbortSignal.timeout(), AbortSignal.any().
(function () {
  var AC = window.AbortController, AS = window.AbortSignal;
  if (!AC || !AS) return;
  function abortError(name, message) {
    try { return new DOMException(message, name); } catch (e) { var err = new Error(message); err.name = name; return err; }
  }
  var nativeAbort = AC.prototype.abort;
  if (!("reason" in AS.prototype)) {
    AC.prototype.abort = function (reason) {
      var signal = this.signal;
      if (!signal.aborted) {
        try { Object.defineProperty(signal, "reason", { value: reason === undefined ? abortError("AbortError", "signal is aborted without reason") : reason, configurable: true }); } catch (e) {}
      }
      return nativeAbort.call(this, reason);
    };
  }
  if (typeof AS.prototype.throwIfAborted !== "function") {
    AS.prototype.throwIfAborted = function () { if (this.aborted) throw this.reason === undefined ? abortError("AbortError", "signal is aborted without reason") : this.reason; };
  }
  if (typeof AS.timeout !== "function") {
    AS.timeout = function (ms) {
      var c = new AC();
      setTimeout(function () { c.abort(abortError("TimeoutError", "signal timed out")); }, ms);
      return c.signal;
    };
  }
  if (typeof AS.any !== "function") {
    AS.any = function (signals) {
      var c = new AC();
      var list = Array.prototype.slice.call(signals);
      for (var i = 0; i < list.length; i++) {
        if (list[i].aborted) { c.abort(list[i].reason); return c.signal; }
      }
      list.forEach(function (s) { s.addEventListener("abort", function () { c.abort(s.reason); }); });
      return c.signal;
    };
  }
  if (typeof AS.abort !== "function") {
    AS.abort = function (reason) { var c = new AC(); c.abort(reason); return c.signal; };
  }
})();
