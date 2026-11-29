# Free Heart Radio and Newsroom

## Music playback

The existing Audius-backed music service is extended with a single persistent browser audio element. The queue supports Play Next, Add to Queue, previous/next, shuffle, repeat, and automatic catalogue discovery when the current queue runs out. Likes and playlists remain local to the current browser profile.

## Mood stations

The Radio page exposes curated starting prompts (Feel Good, Late Night, Energy Boost, Focus, Heartbreak, Afrobeats, Hip-Hop, and Throwbacks). A station starts from an Audius search seed. Its queue excludes tracks the listener has thumbed down on this device. Likes and dislikes are station feedback inputs; this is a lightweight recommendation layer, not a claim to reproduce Pandora's proprietary Music Genome Project.

Station introductions use the device's built-in speech synthesis when available. Music catalogue and streaming availability remain controlled by Audius and each uploader.

## Live internet radio

The live station directory uses the community-maintained Radio Browser API. Search requests go through `/api/radio/stations?q=...`; selecting a station calls `/api/radio/stations/:uuid/play` so Radio Browser can count the listener click. Only HTTPS stream URLs are returned to avoid mixed-content playback failures on the HTTPS Free Heart site. Radio Browser is community operated and provides no uptime guarantee.

## Free Heart Newsroom

The server's existing RSS news service now also fetches world, business, technology, science, entertainment, and football feeds. The normal news refresh cycle checks these groups approximately once per minute. `GET /api/audio/news?category=all` combines the current stories, timestamps, publishers, summaries, and existing reported/corroborated/official labels.

The Podcast page reads the briefing aloud with the browser's native Speech Synthesis API. The user can choose an installed voice, play or stop a briefing, and enable periodic checks that speak newly discovered stories. It does not copy entire publisher articles; it reads the RSS headline and short feed summary and preserves source links.

### Important operating limits

- This is a periodically refreshed briefing, not second-by-second live reporting. RSS publishers control when stories appear and update.
- Speech uses the device/browser's installed voices. No paid TTS account or server-side audio-generation key is required.
- Browser speech synthesis is not guaranteed to continue with the screen locked, browser suspended, or app closed. Background behavior depends on Android and browser policy.
- The current spoken briefing is generated on the listening device; it is not yet a downloadable MP3 or a public podcast RSS feed.
- Music playlists, likes, and station feedback are stored locally in browser storage; they are not yet account-synced.
- Live radio stations must publish a working HTTPS stream. Directory records can become stale or unavailable.
- No music or news provider is represented as owned by Free Heart. Attribution and provider terms remain applicable.

## Useful references

- [Audius API](https://docs.audius.co/api/)
- [Radio Browser API](https://docs.radio-browser.info/)
- [Pandora Music Genome Project overview](https://www.pandora.com/corporate/mgp.shtml)
- [Wavely podcast/radio player](https://github.com/bndF1/wavely)
- [Nova Media Radio: live news + TTS + Icecast](https://github.com/nikodindon/nova-media-radio)
