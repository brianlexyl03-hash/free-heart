# Free Heart Radio and Newsroom

## Radio: a real dial, not an imaginary DJ

Radio has two different modes. **Mood Radio** plays independent-music discoveries from Audius; it starts with a random pick among the best-ranked candidates, then shuffles the listening order. Likes, “Not for me,” and skips adjust later recommendations in this browser. This is a lightweight recommendation layer, not a claim to reproduce Pandora's proprietary Music Genome Project.

**Live Radio** searches the community-maintained Radio Browser directory. Search requests go through `/api/radio/stations?q=...`; choosing a station calls `/api/radio/stations/:uuid/play` so the directory can count the click. “Surprise me anywhere” asks for a random batch of HTTPS streams marked healthy at 128 kbps or better, prefers stations not recently heard in this browser, and falls back to the least-recently-heard station available in the returned batch. Mood order and the global station dial are intentionally variable; no two taps need land on the same thing.

Free Heart does not insert scripted station intros, synthetic DJ chatter, or RSS headlines into Radio. It has no original spoken host. Any live voices or programming heard on a selected internet station belong to that broadcaster. The station itself owns and serves its stream; Radio Browser is a directory, not a broadcaster or guarantee of uptime or audible quality.

## Music playback and local data

The music player uses one persistent browser audio element. The queue supports Play Next, Add to Queue, previous/next, shuffle, repeat, and automatic catalogue discovery when the current queue runs out. Playback failures show an actionable status in the mini-player.

Liked tracks, playlists, and station feedback are stored in the current browser profile. They are not synchronized between accounts or devices. The versioned JSON backup merges on import rather than replacing the destination library; moving data between devices remains a manual export/copy/import process.

## Music source reality check

Track search and playback currently use [Audius](https://docs.audius.org/api/). Audius is a real open independent-music catalog, but it is not a full worldwide major-label catalog and Free Heart does not claim that it is. A broadly familiar full-track service needs a provider-approved integration, credentials, and any required user subscription or commercial license. Spotify's own [Web Playback SDK guide](https://developer.spotify.com/documentation/web-playback-sdk/tutorials/getting-started) says it uses a Spotify Premium account and lists restrictions on commercial streaming apps and broadcasting. [Apple MusicKit](https://developer.apple.com/musickit/) supports catalog playback after a user authorizes an Apple Music account and requires developer tokens. Jamendo offers a large independent catalog, but its [API terms](https://devportal.jamendo.com/api_terms_of_use) restrict free API use to non-commercial projects and define advertising revenue as commercial use; Free Heart has optional ad/sponsorship features, so that would need explicit permission before use. Free Heart does not scrape consumer services or pretend previews are full tracks.

## The separate Newsroom briefing

The Podcast page remains a separate, source-linked RSS briefing; it is not part of Radio and does not generate an original show. The server refreshes the configured world, business, technology, science, entertainment, and football feeds approximately once per minute. `GET /api/audio/news?category=all` provides current stories, timestamps, publishers, summaries, and the existing reported/corroborated/official labels. The Podcast page can read headlines and short feed summaries with the device/browser's built-in voice; it links back to sources and does not copy full publisher articles.

## Important operating limits

- RSS updates are periodic, not second-by-second; publishers control when stories appear and change.
- The Podcast page uses the device/browser speech engine. Voice quality and background playback vary by device and browser; it is not an MP3, public podcast RSS feed, or guaranteed 24-hour broadcast.
- Music playlists, likes, station feedback, and recent station history stay in local browser storage unless moved manually with a backup.
- Radio Browser entries can go stale. A healthy HTTPS listing and bitrate do not prove the stream is currently reachable, compatible with a given browser, or actually delivering the advertised audio quality.
- Random station history covers only stations that began playing in this browser. Clearing browser data may make them new again.
- Audius supplies independent-music discovery, not a universal or major-label catalog.
- Automated checks do not verify live Audius playback, Radio Browser stream availability, or the Render deployment; those require separate live checks.
- Free Heart does not own the external music or radio streams. Attribution, rights, and provider terms remain applicable.

## Useful references

- [Audius API](https://docs.audius.org/api/)
- [Radio Browser API](https://docs.radio-browser.info/)
- [Radio Browser directory](https://www.radio-browser.info/)
- [Spotify Web Playback SDK](https://developer.spotify.com/documentation/web-playback-sdk/tutorials/getting-started)
- [Apple MusicKit](https://developer.apple.com/musickit/)
- [Jamendo API terms](https://devportal.jamendo.com/api_terms_of_use)
