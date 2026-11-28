# Draft issue: Extend subtitle language aliases

**Labels:** `good-first-issue`

## Goal
Extend the existing ISO language normalization used by the subtitle/caption sidecar flow. The current `language_to_code()` helper is in `third_party/moviebox-tui/src/src/providers/moviebox/title.rs` and is used by `third_party/moviebox-tui/src/src/tui/app/download.rs`. Fill a small, documented set of missing aliases; do not replace the existing map.

## Scope
Add a focused set of missing ISO 639-1 names/codes and, where useful, common ISO 639-2 aliases. Preserve current mappings and the fallback for unknown values. Add table-driven unit tests for the new aliases, including case or whitespace normalization if relevant. Keep this offline and bounded to an afternoon; no provider or network changes.

## Acceptance criteria
Existing aliases continue to pass; new aliases resolve to the intended two-letter code; unknown values still return `None`; and the Rust test suite passes, including the new unit tests.