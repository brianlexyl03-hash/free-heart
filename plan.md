# Free Heart movie finder — product and implementation plan

## Product decision

The active Free Heart experience is a focused movie library: search, film details, source information, playback, Continue Watching, a device-local watchlist, and file downloads when the selected source supports them. The search combines the existing title catalogue with public/open-media sources to broaden coverage while filtering generic short uploads and clip-like records. A catalogue result or successful metadata match is never presented as proof that media can be played or fully downloaded.

Existing music/radio code and work remain preserved in the repository, but this pass does not change or extend music, radio, or football news. The active navigation stays film-focused. No AI or paid-service dependency is added.

## Sources and availability behavior

Use the existing Free Heart title catalogue and Rust core, Internet Archive feature-film records, reviewed open-media records, and the Movie-Web provider adapter when catalogue metadata contains a supported explicit IMDb/TMDB identity. Apply duration/title filters to generic Commons, LOC, and NASA records and preserve source/rights information where available. The catalogue is intentionally broader than confirmed availability: sources can rate-limit, go offline, change files, or contain incomplete metadata, so availability is checked at the selected title/source and time of use.

Playback may use the browser-compatibility remux path. File downloads use the raw stream route rather than the playback remux route; HLS downloads use a bounded playlist/first-segment preflight. An 8 KB sample or a successful media probe is not proof that every later segment or an entire file will finish. Progress remains indeterminate when the total is unknown, and a partial range response is not treated as the whole file size. Completed files are kept in private browser storage until the user chooses **Save to device**, using the native save picker where available or a separate browser-managed download fallback.

Continue Watching and My List are local to the device/browser and are not synchronized across accounts or devices.

## Implementation structure

Keep the Fastify API, Rust media sidecar, and vanilla JavaScript PWA. `web/index.html` owns the film-focused app shell and navigation; `web/app.js` owns home/search/title/player/download routes; `web/player.js` owns browser playback; `web/download-state.mjs` holds shared progress helpers; `web/library-state.mjs` owns local continuation/watchlist storage; `web/sw.js` handles resumable downloads and completed-file export; `web/styles.css` contains the film visual system.

On the server, `server/src/index.js` composes search, metadata, source resolution, playback, preflight, and download endpoints. `server/src/archive-org.js` searches Archive feature-film records; `server/src/open-media-sources.js` filters and maps open-media records; `server/src/movie-web-providers.js` adapts explicit provider identities; `server/src/download-routes.js` maps playback candidates to raw-file or HLS download routes. Keep tests for ranking/filtering, source mapping, route selection, and download progress in `server/test/`.

## Design direction

Chosen direction: **archival film journal**—a considered, film-first library rather than a generic streaming clone. Warm paper and carbon ink provide the base; vermilion marks primary actions and playback progress. Use an editorial search hero, compact film shelves, source-aware details, restrained transitions, accessible controls, and reduced-motion support. The brand voice stays plain, human, and source-aware; unknown resolution is never labelled HD.

## Verification status

Local automated checks on 2026-12-03 passed: 59 Node tests, 2 Rust tests, server checks, changed-module syntax checks, and `git diff --check`. A local browser test confirmed playback and a complete download/export for one Internet Archive Big Buck Bunny item. A different Wikimedia Commons item was rate-limited (HTTP 429) and its local playback attempt returned HTTP 502; it was reported unavailable.

No live HLS title, production deployment, native save-picker path, or actual Android playback/export was verified in this pass. These results do not establish universal movie availability. See `TODO.md` for exact test observations, source links, and remaining limitations.
