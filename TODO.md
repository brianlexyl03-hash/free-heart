# Free Heart movie finder — work log

## Current scope

Build the broadest practical movie finder this project can support with its free catalogue and public-media sources, while keeping title records distinct from proof of playback or download availability. Search combines the existing movie catalogue, Internet Archive feature-film records, and open-media sources. Generic Commons, LOC, and NASA records are screened for minimum runtime and clip-like titles; curated open-film results remain available. Explicit IMDb/TMDB identities in catalogue metadata can be passed to the Movie-Web provider adapter even when the catalogue key is opaque.

For each selected title, resolve only source candidates that pass the server’s video/runtime checks when those checks are conclusive. Playback may use the remux path for browser compatibility. File downloads use the direct resumable byte-stream route instead of the playback remux route; HLS downloads first check the playlist and an 8 KB sample from its first media segment. Neither preflight proves that later HLS segments or a complete file will finish.

Download progress is byte-based. Unknown total size stays indeterminate, partial-response length is not treated as the whole movie’s size, and the worker resumes from checkpoints and retries after an idle period. Finished files live in private browser storage until the user taps **Save to device**, which uses a save picker when available or a separate browser-managed download otherwise. Continue Watching and My List remain device-local.

Do not claim universal availability. Catalogues are incomplete, media hosts can rate-limit or change files, and one title’s check says nothing about other titles. Preserve existing music/radio work, but this pass does not extend music, radio, or football news. No paid service or AI dependency was added.

## Follow-up work

- Deduplicate equivalent search records across source IDs while preserving genuinely distinct editions, qualities, and licensed files; the Big Buck Bunny search currently returns overlapping Commons/Open-Movie variants.
- Add a positive end-to-end HLS preflight test with a controlled test manifest and segment; no live HLS item was conclusively verified in this pass.
- Test source diversity and the device-export path on real Android browsers. The browser smoke test below used an isolated desktop browser, not the user’s device.
- Continue checking provider/source availability; a search hit or metadata match is not a successful playback or full-download test.

## Verification status (2026-12-03)

### Automated checks

- **Server tests:** `npm test` — 59 passed, 0 failed, including focused tests for Archive feature-film/runtime mapping, movie-web identity matching, unknown download totals, partial-response totals, and raw-file versus HLS download-route mapping.
- **Rust core:** `cargo test --manifest-path core/Cargo.toml` — 2 passed, 0 failed.
- **Syntax/whitespace:** `npm --prefix server run check`; `node --check` for the changed browser modules; `git diff --check` — passed.

### Local API and browser evidence

- The local API and Rust core health endpoints returned HTTP 200. `GET /api/search?q=Big%20Buck%20Bunny&page=1` returned HTTP 200, five visible records, and `hasMore: true`.
- The Big Buck Bunny Archive title record loaded from [Internet Archive](https://archive.org/details/BigBuckBunny_124). `/api/resolve` returned HTTP 200 with two file candidates; playback used `/api/remux/:token`, while the corrected download URLs used `/api/stream/:token`.
- In the isolated browser, the Archive video element reported 640×360, duration 596.48 seconds, no media error, and `paused: false`; its current time advanced from 21.56 to 21.90 seconds across a 1.5-second observation. This verifies a working local browser playback path for this one title at the time checked, not every frame or every title.
- The download sheet reported **15.7 KB sampled**, **61.9 MB reported total**, and a successful 360p / 9-minute playback probe. The sheet explicitly warned that a sample does not prove the entire file will finish.
- One complete Archive download finished in the service worker and appeared as **Ready · 61.9 MB** in private browser storage. The isolated browser’s Save to device fallback produced a separate 59.0 MiB file; ffprobe read it as a 61,878,609-byte MP4 containing H.264 640×360 video and AAC audio, duration 596.48 seconds. The temporary export was removed after validation. The native save-picker route and actual Android export were not tested.
- A distinct Commons file, [Big Buck Bunny 4K.webm](https://commons.wikimedia.org/wiki/File:Big_Buck_Bunny_4K.webm), was a search result but its raw Wikimedia host returned HTTP 429 in a bounded HEAD check; the local browser playback attempt then returned HTTP 502. The download sheet correctly rejected it as unavailable. This is a concrete example that a title hit is not proof a source works.

### Not verified / limits

- No guarantee that every movie worldwide is searchable, playable, or downloadable; no such guarantee is technically supportable from these sources.
- No positive live HLS download/export test, no broad per-title availability sweep, and no end-to-end test on the production domain or the user’s Android device.
- The one completed Big Buck Bunny file proves one source path at one time only; later files, mirrors, and hosts can behave differently.
- No Git commit or push has been made. Keep the working tree changes local and uncommitted; do not push without the user’s separate instruction.
