# Adding a provider adapter

This guide describes the provider interface in the vendored Rust media core at `third_party/moviebox-tui/src/src/providers/`. Keep new integrations narrow, deterministic under test, and within the source's permitted access rules. A provider adapter must not bypass authentication, DRM, paywalls, geo restrictions, or other access controls. Upstream sites and APIs can change without notice; fixture replays are essential.

## The interface

The shared traits are in `third_party/moviebox-tui/src/src/providers/mod.rs`:

```rust
pub trait Provider: Send + Sync {
    fn id(&self) -> ProviderKind;
    fn capabilities(&self) -> ProviderCapabilities;
    async fn search(&self, query: &str, page: usize) -> Result<Vec<CatalogItem>, ProviderError>;
    async fn details(&self, id: &str) -> Result<MediaDetails, ProviderError>;
}

pub trait ReleaseProvider: Send + Sync {
    async fn episode_streams(
        &self,
        id: &str,
        season: usize,
        episode: usize,
    ) -> Result<Vec<Release>, ProviderError>;
}
```

Implement `Provider` for search and title details. Implement `ReleaseProvider` when the source can list playable resources for a movie or a particular series episode. The MovieBox and 4KHDHub modules are concrete examples; `third_party/moviebox-tui/src/src/providers/fourkhdhub/mod.rs` shows a small trait adapter that maps a provider-specific error into the shared error type.

`ProviderCapabilities` declares `supports_search`, `supports_pagination`, `supports_series`, `supports_subtitles`, and `supports_homepage`. Report only capabilities the adapter actually supports. The shared data contracts live in `providers/models.rs`:

- `CatalogItem` uses a `ProviderMediaId` (`provider` plus string `value`), title, `MediaType`, and optional year, poster URL, and season count.
- `MediaDetails` carries normalized metadata, genres, seasons/episodes, and audio-track/dub choices.
- `Release` contains filename, quality, codec, language, byte size, optional season/episode, mirrors, and optional resource ID.
- `SourceMirror` carries a display label, resolver URL, required headers, and a `direct_file` flag. Keep expiring credentials in memory; do not store signed URLs or cookies in fixtures.
- `ProviderError` distinguishes network, rate-limit, not-found, parsing, and unavailable cases. Translate provider-specific errors at the adapter boundary so callers can display consistent messages.

## Implementation steps

1. **Check the source and scope.** Confirm that using the source is allowed. Identify whether it offers search, details, releases, subtitles, homepage data, or series. Do not build a provider around undocumented or unauthorized access.
2. **Keep the transport/parser separate.** Put provider-specific HTTP, HTML/JSON parsing, and error types in a module under `third_party/moviebox-tui/src/src/providers/<provider>/`. Prefer a small client/parser split like `fourkhdhub/{client,parser,hubcloud}.rs` over putting networking and normalization in a single global service.
3. **Normalize into shared models.** Parse source-specific names at the edge, then return stable IDs and normalized `CatalogItem`, `MediaDetails`, `Release`, and `SourceMirror` values. Preserve source attribution in mirror labels and do not mark a resolver URL as a direct file unless it is one.
4. **Implement the traits and error conversion.** Add `Provider` for search/details and, where appropriate, `ReleaseProvider` for episode releases. Map transport errors to `Network`, valid missing records to `NotFound`, malformed responses to `Parsing`, and temporary/upstream failures to `Unavailable` or `RateLimited` as appropriate. Avoid returning a successful empty list for a malformed response if that would conceal a parsing failure.
5. **Register the provider deliberately.** Export the new module from `third_party/moviebox-tui/src/src/providers/mod.rs`. A provider intended to appear in the main selection flow also needs a `ProviderKind` variant and its associated serialization, label, parser, and cache-key handling in `third_party/moviebox-tui/src/src/providers/models.rs`; update `ProviderKind::ENABLED` only when it should be visible by default. Search the call sites of `ProviderKind::ENABLED` and provider construction before changing the registry. TUI selection and request dispatch live under `third_party/moviebox-tui/src/src/tui/app/` (notably `run.rs`, `mouse.rs`, `requests.rs`, and `search.rs`). Update every exhaustive match that the compiler identifies, and wire the new adapter into the relevant construction/dispatch path rather than stopping at a module that compiles but is never used.
6. **Add deterministic fixtures and tests.** Save sanitized response snippets as fixtures. Remove cookies, bearer tokens, personal data, signatures, signed media URLs, and any URL that grants access. Cover representative success, empty, malformed, and error cases; for episodes, test the requested season/episode and prevent cross-episode results. Prefer a local HTTP stub or pure parser test to a live upstream request.
7. **Run both suites and report them.** Follow the commands below. Do not make ordinary tests depend on provider availability.

## Fixture replay convention

Upstream providers change without notice, so fixture replays matter. Keep fixtures small and versioned with their parser tests. A useful fixture test asserts both normalized output and rejection behavior—for example, that an invalid URL is rejected, that duplicate captions are deduplicated, or that a resource for another episode is not returned. If a live smoke test is genuinely useful, make it opt-in/ignored in ordinary runs, use fixed non-sensitive probes, and avoid printing tokens or signed media URLs.

## Testing

From the repository root, install/fetch the pinned provider checkout if setting up a fresh workspace, then run the Rust suite with `DISPLAY` unset:

```sh
sh scripts/vendor-upstream.sh
env -u DISPLAY cargo test --manifest-path third_party/moviebox-tui/src/Cargo.toml
```

Run the Node server check and tests separately:

```sh
cd server
npm ci
npm run check
npm test
```

A Rust provider change should pass the Rust suite; a change affecting the server or shared API should pass both. Report the commands and results in the pull request, and keep unrelated generated files or vendored formatting churn out of the patch.

## Good first issue sizing

A `good-first-issue` should have a bounded outcome, acceptance criteria, and a size that a contributor with the required tooling can complete in about an afternoon. One new adapter for a single permitted source, with a sanitized fixture and replay test, is a reasonable example. Ask for clarification before taking an issue if source permission, expected data shape, or fixture sanitization is unclear.
