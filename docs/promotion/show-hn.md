# Show HN draft

**Title**

```text
Show HN: Free Heart, a streaming PWA with a documented MovieBox API client
```

**Submission URL**

```text
https://github.com/brianlexyl03-hash/free-heart/blob/main/docs/blog/2026-moviebox-reverse-engineering.md
```

**Optional text**

```text
I built Free Heart as a mobile-first, self-hosted PWA and wrote up the parts of the MovieBox client that were hardest to make reliable: request signing, rotating media URLs, and placeholder clips that look like real streams until playback begins. The article describes what the implementation can verify, what it cannot, and the failure cases that forced changes. The source reference and a small standalone client are in the repository; this does not bypass DRM, authentication, or paywalls. I would especially value feedback on fixture-driven testing and on how to keep protocol notes accurate as the upstream changes.
```

**First comment — repository context**

```text
Repository: https://github.com/brianlexyl03-hash/free-heart

The MovieBox adapter is based on the checked-in Rust implementation. It sorts query parameters before building the signing string, derives request signatures and a client-build tag, and keeps the visitor token in the client's session state. During testing, a successful resource lookup could still yield a rotating placeholder clip, so the resolver now rejects known notice paths and guards implausibly small resources. The reference documents observed request behavior and failure cases; it does not claim the upstream protocol is stable or that the project has provider endorsement.
```
