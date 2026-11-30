# Free Heart — self-hosted streaming PWA for movie discovery and live matchday

<!-- DEMO GIF PLACEHOLDER — record a short demo GIF and replace this line; see MANUAL_STEPS.md. -->

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/brianlexyl03-hash/free-heart)

## Screenshots

| Discover | Player | Clip Studio |
|---|---|---|
| ![Free Heart discovery home screen](assets/app-screenshot.png) | Screenshot slot: `assets/screenshots/player.png` | Screenshot slot: `assets/screenshots/clip-studio.png` |

## MovieBox API

This repository includes a source-grounded reference to the MovieBox client protocol and a standalone Python client:

- [MovieBox API reference](docs/moviebox-api.md)
- [Standalone `moviebox_client.py`](moviebox_client.py)

Use the client only in ways permitted by the upstream service and applicable law. The reference documents the behavior implemented in this repository; it does not promise that upstream endpoints or credentials will remain stable.

## Features

- Installable, mobile-first PWA for discovering movies, series, short dramas, live news, matchday information, and independent music.
- Playback with subtitle and quality controls and fallback between supported sources.
- Audius-powered independent-music discovery with queue management (Play Next, Add to Queue, shuffle, repeat, and automatic discovery), persistent mini-player, liked songs, and locally saved playlists. Free Heart Radio adds preference-aware mood stations and a genuinely live, random worldwide dial through the community-maintained Radio Browser directory. Radio has no fake DJ, synthetic station intro, or RSS-headline break; the separate Newsroom page remains an attributed, periodically refreshed RSS briefing read by the device voice. Audio features run through separate `/api/music/*`, `/api/radio/*`, and `/api/audio/news` routes and do not modify movie playback; Audius is not represented as a universal or major-label music catalog.
- Internet Archive discovery and playback for supported public media.
- Private offline saves for supported files and a built-in Clip Studio for short edits.
- Optional caption tools, push notifications, and publishing hand-offs through configured integrations.

## Quick start

Requirements: Node.js 20+, Rust 1.90+, and network access for the pinned upstream provider checkout.

```sh
sh scripts/vendor-upstream.sh
sh scripts/start.sh
```

Open [http://localhost:3000](http://localhost:3000). The application is also deployed at [free-heart.de.deplexo.com](https://free-heart.de.deplexo.com).

To run the standalone MovieBox search client, install its only non-standard dependency and pass a search term:

```sh
python -m pip install curl_cffi
python moviebox_client.py "Inception"
```

## Attribution

The Rust media-core portion is vendored from MovieBox-Tui. Review [PROVENANCE.md](PROVENANCE.md) and [NOTICE](NOTICE) for the recorded source revision and attribution details.

## License

The project includes [MIT](LICENSE-MIT) and [Apache-2.0](LICENSE-APACHE) license files. Third-party components and vendored upstream code retain their applicable notices and license terms; see [NOTICE](NOTICE) and [PROVENANCE.md](PROVENANCE.md).

## Deployment and configuration

The repository includes a Dockerfile and a Render Blueprint. To deploy with Render, create a Blueprint from this repository and set `PUBLIC_SITE_URL` to the deployed HTTPS origin. Render provides `PORT`; the gateway binds to `0.0.0.0`, while the Rust sidecar is intended to remain private within the deployment.

| Variable | Purpose |
|---|---|
| `PUBLIC_SITE_URL` | Canonical URLs, Open Graph metadata, robots, and sitemaps |
| `NEWS_DB_FILE`, `NEWS_RSS_FEEDS` | Optional persistent store and permissioned news feeds |
| `SEARCH_AD_URL`, `SEARCH_AD_*` | Optional, clearly labelled sponsored search tile |
| `FIRST_PARTY_CAMPAIGNS_ENABLED`, `FIRST_PARTY_CAMPAIGNS_JSON` | Optional cross-promotions for your own apps and features |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Optional Web Push delivery |
| `AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY` | Optional server-managed caption provider |
| `ADMIN_PASSWORD` | Protects owner controls |
| `SOCIAL_WHATSAPP_URL` | Optional contact link |
| `PUSH_CONCURRENCY`, `LIVE_ALERT_INTERVAL_MS` | Bounded push fan-out and live-score polling |
| `UPSTREAM_COMMIT` | Records the pinned upstream provider revision |
| `AUDIUS_APP_NAME` | Optional Audius application identifier (defaults to `freeheart`) |
| `AUDIUS_API_KEY` | Server-side Audius API key sent as x-api-key; never expose it to the browser |

Keep secrets in the deployment environment; do not commit API keys, passwords, or private credentials.

## Responsible use and current limitations

Use media sources and clips that you are authorized to access and republish. The project does not claim to bypass paywalls, geo restrictions, authentication, DRM, or provider access controls. Provider availability and upstream APIs can change without notice. HLS playback uses the authenticated relay; downloads use the server-side FFmpeg remux path when FFmpeg is available. Browser background work and push delivery depend on device, browser, and deployment configuration. Search indexing and ranking depend on the deployed site and external search engines; no ranking position is guaranteed.

## Contact and collaboration

Software engineer open to thoughtful collaboration, engineering discussions, and project contributions.

- Email: [brianlexyl03@gmail.com](mailto:brianlexyl03@gmail.com)
- WhatsApp: [+254 769 485 902](https://wa.me/254769485902)

Please include the repository, issue, or feature area in your message.

## Contributing and project updates

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, test commands, and how to add a provider. For architecture and feature details, start with the documentation in [`docs/`](docs/). See [TEST_REPORT.md](TEST_REPORT.md) for recorded checks and the [central project, download, and achievement index](https://github.com/brianlexyl03-hash/fuskamo/blob/main/PORTFOLIO.md) for verified project updates.
