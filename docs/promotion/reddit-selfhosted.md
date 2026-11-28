# r/selfhosted draft

**Title**

```text
I documented a MovieBox API client while building a self-hosted streaming PWA
```

**Link**

```text
https://github.com/brianlexyl03-hash/free-heart/blob/main/docs/blog/2026-moviebox-reverse-engineering.md
```

**Body**

```text
I have been building Free Heart, a mobile-first PWA that can be self-hosted, and I wrote up the protocol work behind one of its provider adapters.

The interesting parts were not just request signing. I also had to separate a successful resource lookup from a genuinely playable stream: some upstream responses led to short notice clips or rotated placeholder URLs. The article walks through the request shape, the failure modes I could reproduce, and the parts that still need fixture coverage.

This is a technical write-up, not a recommendation to bypass DRM, authentication, paywalls, or provider rules. Upstream behavior can change, and the implementation should be used only within the provider's permitted access.

If you maintain a self-hosted media tool, I would appreciate feedback on what makes protocol documentation and fixture tests useful to contributors.
```
