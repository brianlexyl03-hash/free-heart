use reqwest::{
    Client,
    Method,
    header::HeaderMap,
};
use serde_json::{json, Value};
use std::time::{Duration, Instant};
use url::Url;

fn debug_logging_enabled() -> bool {
    std::env::var("LOG_LEVEL")
        .or_else(|_| std::env::var("RUST_LOG"))
        .map(|value| {
            value.split(',').any(|part| {
                let level = part.rsplit('=').next().unwrap_or(part).trim();
                level.eq_ignore_ascii_case("debug")
            })
        })
        .unwrap_or(false)
}

fn sensitive_key(value: &str) -> bool {
    let key: String = value
        .chars()
        .filter(|ch| ch.is_ascii_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect();
    key.contains("token")
        || key.contains("authorization")
        || key.contains("cookie")
        || key.contains("signature")
        || key == "sig"
        || key.contains("policy")
        || key == "key"
        || key.contains("secret")
        || key.contains("credential")
        || key.contains("session")
        || key == "jwt"
        || key == "keypairid"
}

fn redact_debug_string(value: &str) -> String {
    if value.to_ascii_lowercase().starts_with("bearer ") {
        return "Bearer [REDACTED]".to_string();
    }
    if let Ok(mut url) = Url::parse(value) {
        if !url.username().is_empty() || url.password().is_some() {
            let _ = url.set_username("[REDACTED]");
            let _ = url.set_password(Some("[REDACTED]"));
        }
        let pairs: Vec<(String, String)> = url
            .query_pairs()
            .map(|(key, value)| {
                (
                    key.to_string(),
                    if sensitive_key(&key) {
                        "[REDACTED]".to_string()
                    } else {
                        value.to_string()
                    },
                )
            })
            .collect();
        if !pairs.is_empty() {
            url.set_query(None);
            url.query_pairs_mut().extend_pairs(pairs);
        }
        return url.to_string();
    }
    let parts: Vec<&str> = value.split('.').collect();
    if parts.len() == 3
        && parts.iter().all(|part| {
            part.len() >= 8
                && part
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
        })
    {
        return "[REDACTED_JWT]".to_string();
    }
    value.to_string()
}

fn redact_debug_payload(value: &Value) -> Value {
    match value {
        Value::Object(object) => Value::Object(
            object
                .iter()
                .map(|(key, value)| {
                    (
                        key.clone(),
                        if sensitive_key(key) {
                            Value::String("[REDACTED]".to_string())
                        } else {
                            redact_debug_payload(value)
                        },
                    )
                })
                .collect(),
        ),
        Value::Array(values) => Value::Array(values.iter().map(redact_debug_payload).collect()),
        Value::String(value) => Value::String(redact_debug_string(value)),
        _ => value.clone(),
    }
}

fn truncate_utf8(value: &str, max_bytes: usize) -> &str {
    let mut end = value.len().min(max_bytes);
    while !value.is_char_boundary(end) {
        end -= 1;
    }
    &value[..end]
}

/// WeFeed-Short API client.
///
/// API contract was inferred from the APK's endpoint declarations.
/// Live authentication and response compatibility remain unverified.
#[derive(Clone)]
pub struct WeFeedShortClient {
    client: Client,
    base_url: String,
    host_parameter: String,
    user_agent: String,
    client_info: String,
    spoofed_ip: String,
    /// Optional valid JWT issued by WeFeed for an authorized session.
    /// Configure as a server-side secret; never commit the token.
    auth_client: crate::providers::moviebox::client::MovieBoxClient,
}

fn encode_query_component(value: &str) -> String {
    url::form_urlencoded::byte_serialize(value.as_bytes()).collect()
}

#[derive(Debug)]
pub enum WeFeedShortError {
    Network(String),
    HttpStatus(u16),
    InvalidUrl(String),
    Json(String),
    InvalidResponse(String),
}

impl std::fmt::Display for WeFeedShortError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Network(message) => write!(f, "WeFeed network error: {message}"),
            Self::HttpStatus(status) => {
                write!(f, "WeFeed returned HTTP {status}")
            }
            Self::InvalidUrl(message) => {
                write!(f, "WeFeed invalid URL: {message}")
            }
            Self::Json(message) => {
                write!(f, "WeFeed JSON error: {message}")
            }
            Self::InvalidResponse(message) => {
                write!(f, "WeFeed invalid response: {message}")
            }
        }
    }
}

impl std::error::Error for WeFeedShortError {}

impl WeFeedShortClient {
    pub fn new() -> Self {
        let (user_agent, client_info) =
            crate::providers::moviebox::crypto::generate_client_info_and_ua();

        let spoofed_ip =
            crate::providers::moviebox::crypto::random_spoofed_ip();

        let client = crate::net::http_client_builder()
            .timeout(Duration::from_secs(15))
            .connect_timeout(Duration::from_secs(5))
            .build()
            .unwrap_or_else(|_| Client::new());

        Self {
            client,
            base_url: "https://api6.aoneroom.com".to_string(),
            host_parameter: "sapi.aoneroom.com".to_string(),
            user_agent,
            client_info,
            spoofed_ip,
            auth_client: crate::providers::moviebox::client::MovieBoxClient::new(),
        }
    }

    /// Override the API base URL for controlled testing.
    ///
    /// Only use a trusted API host. This does not bypass authentication,
    /// access controls, DRM, or provider restrictions.
    pub fn with_base_url(mut self, base_url: impl Into<String>) -> Self {
        self.base_url = base_url.into().trim_end_matches('/').to_string();
        self
    }

    /// Override the `host` query parameter expected by the API.
    pub fn with_host_parameter(
        mut self,
        host: impl Into<String>,
    ) -> Self {
        self.host_parameter = host.into();
        self
    }

    fn make_url(
        &self,
        path: &str,
        query: &[(&str, String)],
    ) -> Result<String, WeFeedShortError> {
        let joined = format!(
            "{}{}",
            self.base_url.trim_end_matches('/'),
            if path.starts_with('/') {
                path.to_string()
            } else {
                format!("/{path}")
            }
        );

        let mut url = Url::parse(&joined)
            .map_err(|error| {
                WeFeedShortError::InvalidUrl(error.to_string())
            })?;

        {
            let mut pairs = url.query_pairs_mut();
            for (key, value) in query {
                pairs.append_pair(key, value);
            }
        }

        Ok(url.into())
    }

    fn signed_headers(
        &self,
        method: &str,
        url: &str,
        body: Option<&str>,
    ) -> HeaderMap {
        crate::providers::moviebox::crypto::build_signed_headers(
            method,
            url,
            body,
            None,
            &self.user_agent,
            &self.client_info,
            &self.spoofed_ip,
        )
    }

    async fn request_json(
        &self,
        method: Method,
        path: &str,
        query: &[(&str, String)],
        body: Option<Value>,
    ) -> Result<Value, WeFeedShortError> {
        let url = self.make_url(path, query)?;

        let body_text = body
            .as_ref()
            .map(serde_json::to_string)
            .transpose()
            .map_err(|error| {
                WeFeedShortError::Json(error.to_string())
            })?;

        let method_text = method.as_str();
        let headers = self.signed_headers(
            method_text,
            &url,
            body_text.as_deref(),
        );

        let mut request = self
            .client
            .request(method, &url)
            .headers(headers);

        // Automatically obtain the anonymous visitor JWT through the app's
        // existing signed visitor-login flow; no manual WEFEED_JWT is required.
        let token = self.auth_client.ensure_session().await.map_err(|error| {
            WeFeedShortError::Network(format!("Could not acquire automatic guest session: {error}"))
        })?;
        request = request.header(
            reqwest::header::AUTHORIZATION,
            format!("Bearer {token}"),
        );

        if let Some(body_text) = body_text {
            request = request
                .header(
                    reqwest::header::CONTENT_TYPE,
                    "application/json",
                )
                .body(body_text);
        }

        let response = request
            .send()
            .await
            .map_err(|error| {
                WeFeedShortError::Network(error.to_string())
            })?;

        let status = response.status();

        if !status.is_success() {
            if status.as_u16() == 401 {
                return Err(WeFeedShortError::InvalidResponse(
                    "WeFeed guest session could not be acquired automatically".to_string(),
                ));
            }
            return Err(WeFeedShortError::HttpStatus(status.as_u16()));
        }

        let bytes = response
            .bytes()
            .await
            .map_err(|error| {
                WeFeedShortError::Network(error.to_string())
            })?;

        let value: Value = serde_json::from_slice(&bytes)
            .map_err(|error| {
                WeFeedShortError::Json(error.to_string())
            })?;

        // Do not silently treat an API-level error as an empty catalogue.
        if value.get("code").and_then(Value::as_i64)
            .is_some_and(|code| code != 0 && code != 200)
        {
            return Err(WeFeedShortError::InvalidResponse(
                value
                    .get("message")
                    .and_then(Value::as_str)
                    .unwrap_or("API reported an error")
                    .to_string(),
            ));
        }

        Ok(value)
    }

    /// GET /wefeed-short-bff/app/config
    pub async fn app_config(
        &self,
        keys: &str,
        version: &str,
    ) -> Result<Value, WeFeedShortError> {
        self.request_json(
            Method::GET,
            "/wefeed-short-bff/app/config",
            &[
                ("keys", keys.to_string()),
                ("version", version.to_string()),
            ],
            None,
        )
        .await
    }

    /// POST /wefeed-mobile-bff/subject-api/search/v2
    pub async fn search(
        &self,
        keyword: &str,
        page: usize,
        per_page: usize,
    ) -> Result<Value, WeFeedShortError> {
        self.auth_client
            .post(
                "/wefeed-mobile-bff/subject-api/search/v2",
                &json!({
                "keyword": keyword,
                "perPage": per_page.clamp(1, 50),
                "page": page.max(1),
                "subjectType": 0
                }),
            )
            .await
            .map_err(|error| WeFeedShortError::Network(error.to_string()))
    }

    /// GET /wefeed-mobile-bff/subject-api/get
    pub async fn get_info(
        &self,
        subject_id: &str,
    ) -> Result<Value, WeFeedShortError> {
        self.auth_client
            .get(&format!(
                "/wefeed-mobile-bff/subject-api/get?subjectId={}",
                encode_query_component(subject_id)
            ))
            .await
            .map_err(|error| WeFeedShortError::Network(error.to_string()))
    }

    /// GET /wefeed-mobile-bff/subject-api/season-info
    pub async fn mini_list(
        &self,
        subject_id: &str,
        _start_position: usize,
        _end_position: usize,
        _pager_mode: &str,
    ) -> Result<Value, WeFeedShortError> {
        self.auth_client
            .get(&format!(
                "/wefeed-mobile-bff/subject-api/season-info?subjectId={}",
                encode_query_component(subject_id)
            ))
            .await
            .map_err(|error| WeFeedShortError::Network(error.to_string()))
    }

    /// GET /wefeed-short-bff/subject-api/resource
    pub async fn resource_page(
        &self,
        subject_id: &str,
        page: usize,
        per_page: usize,
        resolution: Option<&str>,
    ) -> Result<Value, WeFeedShortError> {
        let mut query = format!(
            "subjectId={}&page={}&perPage={}&se=1",
            encode_query_component(subject_id),
            page.max(1),
            per_page.clamp(1, 20)
        );
        if let Some(resolution) = resolution {
            query.push_str("&resolution=");
            query.push_str(&encode_query_component(resolution));
        }
        self.auth_client
            .get(&format!(
                "/wefeed-mobile-bff/subject-api/resource?{query}"
            ))
            .await
            .map_err(|error| WeFeedShortError::Network(error.to_string()))
    }

    /// GET /wefeed-mobile-bff/subject-api/play-info/v2
    ///
    /// This is the current authenticated playback contract. It is preferred
    /// over catalog metadata URLs, which may be update/interstitial media.
    pub async fn play_info(
        &self,
        subject_id: &str,
        season: usize,
        episode: usize,
    ) -> Result<Value, WeFeedShortError> {
        let query = format!(
            "subjectId={}&se={}&ep={}",
            encode_query_component(subject_id),
            season,
            episode,
        );
        let started = Instant::now();
        let response = self
            .auth_client
            .get(&format!(
                "/wefeed-mobile-bff/subject-api/play-info/v2?{query}"
            ))
            .await;
        if debug_logging_enabled() {
            match &response {
                Ok(payload) => {
                    let redacted = redact_debug_payload(payload);
                    let serialized = serde_json::to_string(&redacted)
                        .unwrap_or_else(|_| "[unserializable]".to_string());
                    eprintln!(
                        "[DEBUG] wefeed play-info/v2 subject_id={} season={} episode={} elapsed_ms={} raw_payload_redacted_first_2k={}",
                        subject_id,
                        season,
                        episode,
                        started.elapsed().as_millis(),
                        truncate_utf8(&serialized, 2048),
                    );
                }
                Err(_) => eprintln!(
                    "[DEBUG] wefeed play-info/v2 subject_id={} season={} episode={} elapsed_ms={} outcome=error",
                    subject_id,
                    season,
                    episode,
                    started.elapsed().as_millis(),
                ),
            }
        }
        response.map_err(|error| WeFeedShortError::Network(error.to_string()))
    }

    /// GET /wefeed-short-bff/subject-api/resource-position
    pub async fn resource_position(
        &self,
        subject_id: &str,
        resource_id: &str,
        resource_num: usize,
        resolution: Option<&str>,
    ) -> Result<Value, WeFeedShortError> {
        let mut query = vec![
            ("host", self.host_parameter.clone()),
            ("subjectId", subject_id.to_string()),
            ("resourceId", resource_id.to_string()),
            ("resourceNum", resource_num.to_string()),
        ];

        if let Some(resolution) = resolution {
            query.push(("resolution", resolution.to_string()));
        }

        self.request_json(
            Method::GET,
            "/wefeed-short-bff/subject-api/resource-position",
            &query,
            None,
        )
        .await
    }

    /// POST /wefeed-short-bff/subject-api/search
    ///
    /// The APK route was identified, but the exact request body schema
    /// still needs to be confirmed from a real request.
    pub async fn subject_search(
        &self,
        body: Value,
    ) -> Result<Value, WeFeedShortError> {
        self.request_json(
            Method::POST,
            "/wefeed-short-bff/subject-api/search",
            &[("host", self.host_parameter.clone())],
            Some(body),
        )
        .await
    }
}

impl Default for WeFeedShortClient {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_api_base_url_can_be_overridden() {
        let client = WeFeedShortClient::new()
            .with_base_url("https://example.invalid");

        assert_eq!(
            client.base_url,
            "https://example.invalid"
        );
    }

    #[test]
    fn test_url_encodes_query_parameters() {
        let client = WeFeedShortClient::new();

        let url = client
            .make_url(
                "/wefeed-short-bff/shorts/get-info",
                &[
                    ("subjectId", "title id/1".to_string()),
                    ("host", client.host_parameter.clone()),
                ],
            )
            .expect("URL should be valid");

        let parsed = Url::parse(&url).expect("URL should parse");

        assert_eq!(
            parsed.query_pairs()
                .find(|(key, _)| key == "subjectId")
                .map(|(_, value)| value.into_owned()),
            Some("title id/1".to_string())
        );
    }

    #[test]
    fn test_debug_payload_redacts_tokens_and_signed_url_parameters() {
        let payload = json!({
            "accessToken": "private-token-value",
            "data": {
                "url": "https://cdn.example/video.m3u8?token=stream-secret&signature=sig-secret&quality=1080p"
            }
        });
        let redacted = redact_debug_payload(&payload);
        let text = serde_json::to_string(&redacted).unwrap();
        assert!(!text.contains("private-token-value"));
        assert!(!text.contains("stream-secret"));
        assert!(!text.contains("sig-secret"));
        assert!(text.contains("[REDACTED]"));
        assert!(text.contains("quality=1080p"));
    }

    #[test]
    fn test_debug_payload_truncation_preserves_utf8_and_stays_within_byte_cap() {
        let payload = "💡".repeat(600);
        let truncated = truncate_utf8(&payload, 2048);
        assert!(truncated.len() <= 2048);
        assert_eq!(truncated.chars().count(), 512);
    }
}
