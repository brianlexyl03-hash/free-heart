# Free Heart Music

Free Heart Music is a separate Audius-backed music feature. It is deliberately isolated from the existing movie/series resolver and playback pipeline.

## Included

- Search tracks and artists through the Audius API.
- Discover trending tracks.
- Stream an individual track through a same-origin redirect endpoint.
- Persistent mini-player with play/pause, previous/next, seeking, and Media Session controls.
- Like tracks and save playlists in browser local storage.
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

Search results and audio are provided by Audius; Free Heart does not host or re-upload tracks. Catalogue availability, playback permissions, and track access are controlled by Audius and each uploader. The feature does not remove upstream advertising or access restrictions. Playlists and liked songs are stored locally in the current browser profile; they are not synchronized between devices.

## Manual smoke test

1. Open `/#/music`.
2. Confirm trending tracks appear.
3. Search for a known artist or track.
4. Start playback and verify the persistent player remains while navigating to another section.
5. Like a track, create a playlist, add a track, reload, and confirm the local library remains.
6. Confirm movie search and playback still work independently.
