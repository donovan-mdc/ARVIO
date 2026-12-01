// Runtime polyfills for Chromium 53 (LG webOS TV 4.x). Loaded synchronously in
// <head> before any Next.js chunk, so every API below exists by the time React
// boots. Each polyfill feature-detects; on modern engines this file is inert.
import "core-js/stable";
import "abortcontroller-polyfill/dist/polyfill-patch-fetch";
import { ResizeObserver as JuggleResizeObserver } from "@juggle/resize-observer";
import "pepjs";
import smoothscroll from "smoothscroll-polyfill";
import "wicg-inert";
import "./abort-signal";
import "./dom";
import "./crypto";
import "./intl";
import "./legacy-css-runtime";
import { installScrollIntoView } from "./scroll-into-view";
import { installTvPerformance } from "./perf";

if (typeof window.ResizeObserver !== "function") window.ResizeObserver = JuggleResizeObserver;
smoothscroll.polyfill();
installScrollIntoView(); // after smoothscroll: it only handles the boolean/top-aligned form
installTvPerformance(); // last: wraps the scroll methods installed above
