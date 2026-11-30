# Free Heart Music

Free Heart Music is a separate Audius-backed independent-music feature. It is deliberately isolated from the existing movie/series resolver and playback pipeline. Audius is a real provider, but it is not a universal or major-label catalog; Free Heart does not claim worldwide access to every commercial release.

## Included

- Search tracks and artists through the Audius API.
- Discover trending tracks.
- Stream an individual track through a same-origin redirect endpoint.
- Persistent mini-player with play/pause, previous/next, seeking, and Media Session controls.
- Like tracks, save playlists, queue tracks, and use shuffle/repeat/autoplay controls.
- Export a versioned JSON backup and import it as a merge, including local radio feedback.
- Start a mood station with a preference-aware first pick followed by a freshly shuffled queue; likes, “Not for me,” and manual skips shape later discovery on this browser.
- Spin into random HTTPS internet-radio streams from around the world; stations heard recently are avoided on this browser when possible.
- Mobile-responsive Music navigation and page.

## API

- `GET /api/music/trending`
- `GET /api/music/search?q=...`
- `GET /api/music/stream/:id`

The server uses the fixed Audius API origin and validates query and track identifiers. It does not accept arbitrary stream URLs or proxy arbitrary hosts.

## Configuration

- `AUDIUS_APP_NAME` (optional; defaults to `freeheart`)
- `AUDIUS_API_KEY` (optional; server-side only)

The API key is sent only as a server-side `x-api-key` header and is never embedded in frontend JavaScript. A free Audius developer API key is recommended for current API access and higher rate limits; configure it in the hosting environment and redeploy.

## Data and rights

Search results and audio are provided by Audius; Free Heart does not host or re-upload tracks. Catalogue availability, playback permissions, and track access are controlled by Audius and each uploader. The feature does not remove upstream advertising or access restrictions. Playlists, liked songs, and radio feedback are stored locally in the current browser profile; they are not synchronized between accounts or devices. The JSON backup is a manual transfer tool, not account sync: copy the downloaded file to the other device and import it there. Import merges tracks and feedback without replacing the destination library.

Likes give matching artists and genres a modest ranking boost in later recommendations. “Not for me” excludes that track from future station/autoplay discovery. A manual skip is remembered as a softer station signal; natural track completion is not counted as a skip. These preferences remain on this browser unless moved with a backup.

## Manual smoke test

1. Open `/#/music`.
2. Confirm trending tracks appear.
3. Search for a known artist or track.
4. Start playback and verify the persistent player remains while navigating to another section.
5. Like a track, create a playlist, add a track, reload, and confirm the local library remains.
6. Export a backup, import it into a clean browser profile, and confirm the library and feedback merge without automatic synchronization.
7. Confirm movie search and playback still work independently.

Automated tests cover backup parsing, validation, merging, and recommendation ranking without calling a live provider. They do not establish current Audius stream availability or validate a deployed Free Heart instance.
