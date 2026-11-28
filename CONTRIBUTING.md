# Contributing

Thanks for helping improve Free Heart. Focus changes on a clearly described issue, keep provider integrations within the source's documented access rules, and avoid committing credentials, cookies, signed URLs, or private media. Upstream providers can change without notice, so deterministic fixture replays matter; do not make ordinary test runs depend on a live provider.

## Scope and setup

Small, reviewable changes are easiest to land. Before starting a larger feature, open or comment on an issue so the design and lawful source assumptions can be agreed first. The `good-first-issue` label is reserved for tasks that a contributor with the required language/tooling can complete in roughly an afternoon.

Requirements are Node.js 20+, Rust 1.90+, and network access to fetch the pinned upstream checkout when setting up a fresh workspace.

```sh
sh scripts/vendor-upstream.sh
```

The app can be started locally with:

```sh
sh scripts/start.sh
```

## Run both test suites

Run the Node server checks and tests:

```sh
cd server
npm ci
npm run check
npm test
```

From the repository root, run the Rust core and integration tests with `DISPLAY` unset:

```sh
env -u DISPLAY cargo test --manifest-path third_party/moviebox-tui/src/Cargo.toml
```

If you modify a Rust file, format that file with the stable Rust toolchain. The vendored upstream tree may contain pre-existing formatting differences, so avoid reformatting unrelated files.

## Add a provider adapter

Read [the provider guide](docs/providers.md) before implementing a new adapter. In brief:

1. Confirm that the source is authorized for the intended use and that the integration does not bypass authentication, DRM, paywalls, geo restrictions, or other access controls.
2. Implement the narrow provider interface and keep provider-specific parsing isolated from shared search, playback, and persistence behavior.
3. Define explicit timeouts, error handling, and stable normalized output. Preserve attribution and source metadata.
4. Add sanitized, deterministic fixtures for representative success, empty, and failure responses. Remove cookies, signatures, personal data, and any URL that grants access before adding a fixture.
5. Add tests that replay the fixtures, then run both suites above. Use live upstream checks only as opt-in diagnostics when an endpoint cannot be tested from a fixture.

## Good first issues

A task labelled `good-first-issue` should have a bounded outcome, acceptance criteria, and a size that fits an afternoon. Ask a question in the issue before taking a task if the source, expected behavior, or fixture format is unclear. For provider work, start from `docs/providers.md` and include a fixture replay.

## Pull request checklist

- Explain the user-visible or maintenance benefit and link the issue.
- Describe any source-access assumptions and keep secrets out of code, logs, fixtures, and screenshots.
- Add or update deterministic tests for the behavior changed.
- Run the Node checks/tests and Rust suite, and report the results.
- Keep unrelated formatting, generated files, and refactors out of the patch.
