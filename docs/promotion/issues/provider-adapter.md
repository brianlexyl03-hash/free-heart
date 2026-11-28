# Draft issue: Add one permitted provider adapter with offline fixtures

**Labels:** `good-first-issue`

## Goal
Add one small adapter for a source whose automated access is permitted, following [the provider contribution guide](../../providers.md). Keep this to catalog search and details so the work fits an afternoon; playback and release resolution are out of scope.

## Scope
State the source-access assumptions in the PR. Implement the shared `Provider` interface and normalize results into the repository's shared models. Add a small, sanitized fixture and deterministic replay tests; do not include tokens, cookies, signatures, signed media URLs, personal data, or private media. Map provider errors to the shared `ProviderError` variants and report only supported capabilities.

## Acceptance criteria
The fixture replay runs offline and covers at least one successful result plus one malformed or empty case. The adapter is registered only as far as needed to compile and exercise it; do not enable it by default unless the source and maintenance case justify that. The Rust test suite passes, and no test depends on the live provider.

Do not bypass authentication, DRM, paywalls, geo restrictions, or other access controls. Upstream behavior can change without notice.