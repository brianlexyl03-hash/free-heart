# Draft issue: Add offline fixture coverage for MovieBox homepage groups

**Labels:** `good-first-issue`

## Goal
Add an offline fixture replay for the MovieBox homepage tab endpoint. `MovieBoxClient::get_homepage()` requests `GET /wefeed-mobile-bff/tab-operating`, and `moviebox_homepage_json_to_catalog()` normalizes its groups; this endpoint currently has no focused fixture replay test.

## Scope
Add one small, sanitized response fixture with a representative group and subject. Replay it through the homepage adapter and assert the normalized catalog item (and any relevant browse metric) without a live request. Keep the fixture free of visitor tokens, cookies, signed URLs, personal data, and private media. Treat this as a one-afternoon task; do not broaden it into a homepage redesign or add a live upstream test.

## Acceptance criteria
The fixture test passes deterministically offline and verifies the relevant `items`/`subjects` mapping. The Rust test suite passes. Upstream response shapes can change without notice; keep the fixture and parser expectation explicit.