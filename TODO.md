# Free Heart redesign — TODO

## 1. Make movie search and posters useful

- Keep a professional movie-library interface centered on movie and series search, title details, posters, and real source information.
- Use the user-provided SMOV/movie-web code and docs as sources for search, poster-card, metadata, and progress patterns; use the published provider package for matching playback sources where metadata allows.
- Search results must distinguish title metadata from an available stream. Prefer real provider poster images; never substitute unrelated imagery or empty placeholder claims.
- Remove unrelated news, social/web shortcuts, shorts, live, music, radio, podcast, notification, and AI-caption features from the active product. Do not add AI or paid-service dependencies.

## 2. Integrate provider playback and identify sources

- Resolve movie sources through the SMOV/movie-web provider adapter when title identity is available, retaining provider/source names and actual quality/runtime metadata.
- Keep the existing core and configured-source fallback where applicable. Preserve candidate retry, validate media responses, and bound source probing.
- Show the selected provider/source and item source page; show runtime, license/attribution, and resolution only when supplied. Do not label unknown quality as HD.
- Keep playback errors and temporary source outages visible with retry/alternate-source actions. A metadata match or a loading instance page is not proof of playback.
- Remove timed promotional interruptions and do not pause a film to solicit follows.

## 3. Make Continue Watching and the personal library dependable

- Resume the saved movie/episode and update progress during playback; handle finished, cleared, duplicate, malformed, or unavailable storage without breaking the home screen.
- Keep Continue Watching and watchlist on this device, and label them as not synced between accounts or devices.
- Reuse the supplied movie-web progress/card pattern where it fits the existing Free Heart player and storage model.

## 4. Redesign the shell and route promises

- Replace overcrowded navigation and the feature-list homepage with a mobile-friendly movie-library interface.
- Page metadata and links must describe only the features that remain; no bare `/downloads` link may point to a non-existent page.
- Remove misleading claims about universal playback, AI captions, or unverified quality. Preserve supported private downloads only when the selected route supports them.

## 5. Validate the implementation and state deployment limits

- Add focused tests for the provider adapter, source labeling, Commons thumbnails/license/runtime mapping, minimum-duration filters where relevant, and local library state.
- Run the existing Node test suite and syntax checks after implementation; clean generated test artifacts.
- Report exactly which sources and playback paths were tested. If production remains unreachable, state that deployed playback is unverified; do not claim a GitHub push without remote write access.

## Verification status (2026-12-02)

- **Verified locally:** server syntax check; all 48 server tests; browser-module syntax checks for app, player, service worker, and library state; manifest JSON parse; and `git diff --check`.
- **Verified locally:** HTTP smoke responses: health and shell returned 200; a missing title returned 404; sitemap correctly reported 503 because `PUBLIC_SITE_URL` is unset in this local environment.
- **Not verified:** live SMOV/movie-web provider playback in a real browser, production-domain playback, and deployment. Search results and source-resolution metadata do not prove that a third-party stream plays.
- **Preserved:** uncommitted music and radio changes remain in this workspace and are included in the package; no Git commit or push has been made.
