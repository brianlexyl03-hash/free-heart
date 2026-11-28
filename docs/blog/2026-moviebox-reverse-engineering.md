https://github.com/brianlexyl03-hash/free-heart

# The wall

I started from a straightforward question: why could the MovieBox Android app make requests that an ordinary client could not? The answer was not one magic header. The current implementation is a pile-up of client identity, request canonicalization, a timestamped MAC, a visitor session, and some tolerance for multiple API hosts. That distinction matters. Reproducing a request shape is not the same thing as reproducing an app’s trust environment, and a successful response on one day says nothing conclusive about upstream stability tomorrow.

I treat this as protocol archaeology, not a claim that I have defeated a protection mechanism. The code does not establish that it bypasses DRM, a paywall, or authentication; nor do I claim that upstream behavior is stable or endorsed. It implements requests against endpoints that the client code expects to be available. The difference between “I can form this request” and “the service will authorize and serve this content” is the wall I kept in view.

# How discovery actually went (mitmproxy against the APK, apksigner for the certificate)

My discovery path began with the two concrete tools in my notes: mitmproxy against the APK’s traffic, and apksigner to inspect the APK certificate. I used the proxy as a way to observe request and response structure—what headers traveled with calls, how paths and bodies were shaped, and what changed between app requests—rather than treating a captured request as a permanent specification. I used apksigner’s certificate information as the source for the signing-certificate fingerprint that the client-build metadata appeared to depend on. This is the account of that investigation; the source code itself can only show what the Rust client now computes, not independently prove every observation from the original capture.

The useful result was a set of hypotheses that could be separated into parts and tested against the implementation: a token-looking header derived from time, a signature over request fields, client metadata that includes a build tag, and a bearer session token. The code’s `crypto.rs` now expresses those as separate functions, which is much more maintainable than hard-coding a single captured header blob. The client also contacts a pool of API bases and obtains a visitor session before normal calls. That is a workflow, not a static request replay.

The certificate fingerprint is particularly easy to misread. The current source does not sign requests with the APK certificate. Instead, the fingerprint influences `x-client-build` and a corresponding value inserted into `x-client-info`. Request authentication is a separate HMAC operation. The distinction helped me avoid collapsing “the APK was signed with this certificate” into “the certificate is the HMAC key.” In this implementation, those are different inputs with different roles.

# The signing scheme and why it is shaped this way

The canonical request string in `crypto.rs` makes the MAC inputs explicit. It normalizes the method to uppercase, includes Accept and Content-Type, then the body length, timestamp, a body digest, and a URL made from the path plus sorted query parameters. Empty body fields are represented as empty strings. Query keys are ordered with a `BTreeMap`; repeated values for a key are accumulated and emitted in their encountered order. For a body larger than 102,400 bytes, the digest covers only the first 102,400 bytes, while the length field remains the full body length. Those details are part of the implementation contract whether or not they match every upstream revision.

Here is the canonicalization function copied directly from the current Rust implementation:

```rust
pub fn build_canonical_string(
    method: &str,
    accept: Option<&str>,
    content_type: Option<&str>,
    url: &str,
    body: Option<&str>,
    timestamp_ms: u64,
) -> String {
    let canonical_url = if let Ok(parsed) = Url::parse(url) {
        let path = parsed.path();
        let query = sorted_query_string(url);
        if query.is_empty() {
            path.to_string()
        } else {
            format!("{}?{}", path, query)
        }
    } else {
        url.to_string()
    };

    let body_bytes = body.map(|b| b.as_bytes());
    let (body_hash, body_length) = if let Some(bytes) = body_bytes {
        let len = bytes.len();
        let truncated = if len > SIGNATURE_BODY_MAX_BYTES {
            &bytes[..SIGNATURE_BODY_MAX_BYTES]
        } else {
            bytes
        };
        (crate::cache::md5_hex_bytes(truncated), len.to_string())
    } else {
        (String::new(), String::new())
    };

    format!(
        "{}\n{}\n{}\n{}\n{}\n{}\n{}",
        method.to_uppercase(),
        accept.unwrap_or(""),
        content_type.unwrap_or(""),
        body_length,
        timestamp_ms,
        body_hash,
        canonical_url
    )
}
```

The next layer computes HMAC-MD5 over that string and Base64-encodes the result into a `timestamp|2|signature` value. A separate client-token header contains the decimal timestamp and the MD5 of its reversed decimal text. The build tag has another format: timestamp-derived digits, a three-digit random component, and an MD5 of the certificate fingerprint, the literal build salt, and that stamp. The source uses a stock certificate fingerprint if `MOVIEBOX_CERT_SHA256` is unset or fails basic 64-hex-character validation; it accepts an override signing secret in hex, otherwise using a compiled fallback key. These defaults make the client runnable without configuration, but they also make misconfiguration look deceptively like a protocol failure.

I can see why the request is shaped this way: canonicalization makes query ordering irrelevant, the timestamp gives the server a freshness input, and the request digest ties a signature to the body. The client-build value is likely intended to bind app identity metadata to a package/build context. That is an interpretation of the construction, not evidence of the server’s exact verification policy. The code’s seeded Android-like user-agent and client-info fields, plus a randomized forwarded IP, are implementation choices; they should not be mistaken for proof of a real device or a stable server-side requirement.

# The placeholder clip problem and detection

A concrete failure mode in the current adapter is the placeholder clip. Some returned resource links can point to notice or upgrade media rather than a title’s expected file. `adapt.rs` identifies known marker hashes, `/notice.mp4`, and URLs on a particular host’s `/other/` path. The release pipeline also counts matching play-info URLs. Separately, it discards resources whose declared size is below 8 MiB. That is a useful defensive filter, but not a general classifier: a small legitimate short, trailer, or episode could be rejected, while an incorrectly labeled placeholder above the cutoff could pass. A missing size is not rejected by that size check.

For an item with no mirror whose URL looks like a known notice, the client tries a resource-position lookup using the resource identifier and failed URL. The adapter then matches the returned resource identifier and episode coordinates, accepts only HTTP(S), replaces the placeholder’s size with the recovered item’s size, and marks the mirror as a direct file. The code comments and tests make clear that placeholder metadata must not be carried over as if it described the recovered file. If all routes fail, the error can specifically say the provider is serving a placeholder clip, rather than reporting a generic empty result.

That is detection and a best-effort alternate lookup—not evidence of a universal content workaround. The marker list is finite, upstream may rotate notice assets, and the alternate endpoint may return nothing or a changed shape. The precise observed behavior is the hard-coded marker and size logic in the repository; marker rotation is a plausible failure scenario, not something this source proves has happened.

# Certificate drift

The source gives certificate drift a narrow, explicit seam: `MOVIEBOX_CERT_SHA256` can replace the fallback fingerprint. The value is checked for length and hexadecimal characters, but not normalized to lowercase before it is concatenated into the build-tag input. The digest routine may therefore produce different output for upper- and lowercase representations of the same fingerprint. That is a code-level consequence, not a claim about how the upstream server treats case. If the installed APK is re-signed, or the value is copied incorrectly, `x-client-build` can diverge even while the HMAC key and request canonicalization are unchanged.

I would not infer from that field alone that certificate mismatch is the cause of a 403. The client retries across hosts for selected statuses, and the authentication token can also expire or be rejected. Separating those variables is essential: record the certificate digest from the actual package, confirm the exact configured representation, and then inspect whether the failure is reproducible across request signatures and fresh sessions. The repository’s fallback is a convenience, not a guarantee that it matches every APK build.

# What still breaks and what I would do differently

The code itself reflects several assumptions worth making visible. The API adapter recognizes multiple alternate names for identifiers and titles, but it still expects specific nested structures such as `streams`, `resourceDetectors`, or a `list`. A schema change can quietly produce no releases because many adapters return an empty vector for missing fields. The host client also parses successful JSON and unwraps a top-level `data` field; a changed envelope or a non-JSON success response can send it into its host-fallback path. Those are observable behaviors. Predicting that upstream will change them is speculation, but these are obvious seams to monitor.

There is also a subtle stale-media risk in deduplication. `push_release_if_unique` removes the query string before comparing URLs, so two signed URLs with the same base path collapse into one release—even if their query parameters differ. The tests explicitly encode this behavior for two tokenized manifest URLs. It may be correct when those are duplicate representations, but if the query distinguishes a fresh signature, rendition, or other meaningful variant, discarding one can leave the client holding the less useful or expired link. That consequence is an inference from the comparison rule, not proof that a stale URL has been observed in production.

If I were doing this again, I would keep capture notes per endpoint and compare normalized request fields instead of storing opaque full requests. I would add redacted diagnostic output for canonicalization inputs, certificate fingerprint source, selected host, response envelope, and the specific placeholder rule that fired—never dumping bearer tokens or signed media URLs. I would also add fixtures only from captured, permission-appropriate responses with secrets scrubbed, and test schema variations and signature normalization explicitly. Finally, I would make every fallback visible: a missing certificate override, an absent size, a failed resource-position lookup, and a parse-to-empty conversion should be distinguishable in logs and tests.

That would not make upstream behavior dependable, and it would not turn this into a DRM, paywall, or authentication bypass. It would make failures easier to explain, and it would keep the client’s assumptions honest as the service changes.

https://github.com/brianlexyl03-hash/free-heart
