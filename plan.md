# Free Heart redesign plan

## Product decision

Free Heart becomes a focused movie library: search, useful posters, movie details, visible source information, reliable playback, Continue Watching, a local watchlist, and downloads where the selected source supports them. Use the user-provided SMOV/movie-web code, docs, and instance directory as implementation references and source integrations. The current backend stays in place; add the published `@movie-web/providers` package where its metadata can be matched, and keep Free Heart's core and configured sources as fallbacks. Show the actual source/provider and any source-supplied quality/runtime. A metadata match is not a playback check, and an instance page loading is not proof a stream works.

Continue Watching and watchlist are device-local; clearly say they are not synced. Remove radio, music, live, short-drama, news, social-search, AI-caption, notification, promo-gate, and other disconnected features from the active navigation and playback flow. No AI or paid-service dependency is added.

Search and posters use the title metadata already returned by Free Heart's catalog, applying the movie-web result-card pattern and preferring records with real artwork. Playback tries matched sources, reports the actual provider, and never presents unknown quality as HD. Commons items may show per-file license, attribution, canonical source, duration and thumbnail from the Commons API. When a source is unavailable, show an actionable retry/alternate-source state instead of calling it playable.

## Implementation approach

Keep the Fastify API, Rust media sidecar, and vanilla JavaScript PWA. Use the movie-web provider package's current published API behind a small server adapter: accept movie identity metadata, run the provider scraper, convert its HLS/file qualities to Free Heart's candidate shape, and retain provider names. Preserve the existing core/add-on resolver path as a fallback; do not claim success unless the returned candidate passes the existing media checks and a playback attempt can be confirmed. Use bounded candidate probing.

Use the existing `web/player.js` rather than replacing it. Remove the app-level timed promo interruptions. Extract local continuation/watchlist operations into a small testable module; preserve existing storage where possible. Narrow active search presentation to movies and series, with no unrelated news/web shortcuts. Repair source, license, runtime, and poster details at the adapter boundary. Keep SEO routes aligned with the actual product.

Project structure: `web/index.html` owns app shell, navigation, and metadata; `web/app.js` owns home/search/title/watch/library/download routes; `web/player.js` owns playback; `web/library-state.mjs` owns local continuation/watchlist storage; `web/styles.css` provides the visual system; `server/src/movie-web-providers.js` adapts the SMOV/movie-web provider package; `server/src/open-media-sources.js` owns Commons metadata; `server/src/index.js` composes search, metadata, and playback routes; `server/test/` covers adapters and state.

## Design

Three directions considered: archival film journal (0.08), midnight screening room (0.07), and independent-cinema lobby (0.06). Chosen: **archival film journal**.

- **Design Movement:** contemporary editorial design for a well-curated film library, with tactile archive-card cues rather than a generic streamer clone.
- **Core Principles:** source before spectacle; film-first hierarchy; calm accessible controls; progress that stays private and predictable.
- **Color Philosophy:** warm paper and carbon ink make the catalogue feel considered; vermilion marks actions and playback progress.
- **Layout Paradigm:** search-led editorial hero followed by compact, wide film shelves; one restrained utility navigation instead of a wall of feature tabs.
- **Signature Elements:** fine perforation rule on section headings; source-and-quality stamp on playable cards; poster captions with runtime and actual resolution when known.
- **Interaction Philosophy:** search responds quickly and reports empty/error states honestly; title pages reveal source before playback; playback never pauses for promotions.
- **Animation:** short opacity/position transitions only; no autoplay or parallax; respect `prefers-reduced-motion`.
- **Typography System:** Georgia for editorial headlines; system sans-serif for controls; tabular numerals for runtime and progress; body text 16px minimum on mobile.
- **Brand Essence:** an easy, honest place to find and resume films; personality: **curious, clear, dependable**.
- **Brand Voice:** plain, human, source-aware microcopy. Examples: “Pick up where you left off.” “This source is taking a breather. Try another.”
- **Wordmark & Logo:** retain the compact `free` wordmark with a fine-lined film-frame mark and a small heart-shaped cutout; preserve an accessible text label.
- **Signature Brand Color:** archive vermilion `#c74936`.

## Completion state

This plan describes an implementation target, not a claim that every external provider or deployed playback route has been verified. Local checks and external playback checks are reported separately. An unreachable host or a dynamic loading shell is not proof of working playback.
