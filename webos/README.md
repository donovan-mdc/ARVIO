# ARVIO for LG webOS TV (webOS 4.x and newer)

ARVIO on LG TVs is the same app as ARVIO Web: the same screens, settings,
TV remote navigation, add-ons, home servers, Live TV, Music and player. It is
not a separate rewrite, so features land on the TV when they land in `web/`.

webOS TV 4.0 / 4.5 (2018–2019 LG TVs) runs web apps on **Chromium 53**, which
cannot run a modern Next.js 15 / React 19 build. This folder adds a
**TV build** step that makes ARVIO Web's output run there, plus the webOS app
that opens it.

```
TV (webOS app, .ipk)  ──LAN──▶  your ARVIO server (TV build, Docker or Node)
  launcher: remembers the           same server as self-hosted ARVIO Web;
  server address, opens it          desktop/phone browsers keep working
```

The server is required: ARVIO Web's API routes (TMDB, Trakt/SIMKL sessions,
media proxy, subtitles, cloud sign-in) run on Node 22, which webOS 4.x cannot
host on the TV itself.

## 1. Run the server (TV build)

From the repository root:

```sh
cp web/.env.selfhost.example web/.env.local   # set TMDB_API_KEY (and optional keys)
docker compose -f webos/compose.tv.yaml up -d --build
```

The port is published on your LAN (`ARVIO_BIND_ADDRESS`, default `0.0.0.0:3000`)
because the TV has to reach it. Do not expose it to the internet.

Without Docker (Node.js 22.19+):

```sh
cd web && npm ci && npm run setup:selfhost      # then edit .env.local
echo "NEXT_PUBLIC_LEGACY_TV=true" >> .env.local
cd ../webos && npm ci && cd ../web
node ../webos/legacy/build.mjs --prepare && npm run build && node ../webos/legacy/build.mjs
npm run start -- --hostname 0.0.0.0
```

## 2. Install the TV app

`npm run package` (in `webos/`) builds `dist/tv.arvio.webos_1.0.0_all.ipk`.
Install it with Developer Mode and the webOS CLI:

```sh
npx ares-setup-device            # add your TV (Developer Mode app → IP + passphrase)
npx ares-install -d <tv> dist/tv.arvio.webos_1.0.0_all.ipk
```

or with webOS Dev Manager / Homebrew Channel. On first launch enter the server
address, e.g. `http://192.168.1.20:3000`. The app remembers it; press **RED**
on the remote during the "Connecting" screen to change it.

## What the TV build does (webos/legacy)

`legacy/build.mjs` post-processes `web/.next/static` after `next build`.
Modern browsers keep getting the modern behaviour; everything below only takes
effect where the engine needs it.

| Layer | What | How |
| --- | --- | --- |
| JS syntax | async/await, `?.`, `??`, object spread, class fields, unicode/named-group regex… | Babel regex plugins + esbuild → Chromium 53 syntax, each chunk wrapped in an IIFE, verified by re-parsing as ES2016 |
| JS APIs | `Object.entries/fromEntries`, `structuredClone`, `AbortSignal.timeout/any`, `ResizeObserver`, Pointer Events, `scrollIntoView({block,inline})`, `focus({preventScroll})`, `crypto.randomUUID`, DOM `append/replaceWith/…`, `inert`, `:focus-within` | `public/legacy-tv/polyfills.js`, loaded synchronously before Next.js (`NEXT_PUBLIC_LEGACY_TV=true`) |
| CSS values | `clamp/min/max`, `dvh/svh`, `env()`, `color-mix()`, `rgb(… / a)`, 8-digit hex, `inset`, logical properties, `place-*`, font weights like 650 | a Chromium 53-valid fallback declaration inserted before the modern one (viewport math at 1920×1080); `color-mix()` with the live accent colour is computed at runtime |
| CSS selectors | `:is/:where`, `:focus-visible`, `:focus-within`, list `:not()`, `::placeholder` | rules split so one unknown selector no longer drops a whole rule, plus a legacy twin under `html.lg-css` |
| Layout | CSS Grid (Chromium 57+), flex `gap` (84+), `aspect-ratio` (88+), container units | grid → flexbox (tracks, `auto-flow: column` rails, `auto-fill` grids, spans, `justify-self`), gated by a runtime `data-lg-grid` mark so overridden grids are left alone; gap → margins; aspect-ratio/`cq*` sized by the runtime |
| Buttons | Chromium 53 cannot lay out `<button>` children with flex/grid | `legacy-buttons.js` re-expresses each flex button's layout (rows inline, columns stacked, centring) |
| Focus rings | outlines are square on 53 | rounded box-shadow ring with the TV geometry |

Verified against a real Chromium 53 build (the webOS 4.x engine) side by side
with current Chromium, comparing element geometry screen by screen.

### Known engine limits on webOS 4.x

* No `backdrop-filter`: blurred glass surfaces (and the Liquid Glass look) are
  drawn without background blur, on a denser tint.
* Playback is what the TV's own `<video>` pipeline decodes; streams that need
  in-browser remuxing (MKV → MP4 via Web Workers) depend on the TV's memory.
* Variable fonts are not supported: Inter ships as static weights, and SF Pro
  needs Apple's static `.otf` files.

## Appearance settings added with the port

* **Look → Liquid Glass** (Settings › Home and appearance): translucent
  capsule navigation, glass panels and controls with specular rims and a
  brighter focus lens. Works on every ARVIO Web target.
* **Font → Inter / SF Pro / System**. Inter is bundled (SIL OFL) and matches
  the Android app. SF Pro cannot be redistributed under Apple's licence: put
  your own `SF-Pro-Text-*.otf` files in `webos/fonts/sf-pro` (Docker) or
  `web/fonts/sf-pro` (Node); see the README there. No rebuild needed.

## Development

* `node legacy/build.mjs ../web` re-runs the transform (it keeps the pristine
  output in `.next/static.pristine`, so it can be re-run after edits).
* `LEGACY_DEBUG=1` skips minification of the lowered chunks.
* `npm run package` rebuilds the .ipk from `app/src`.
