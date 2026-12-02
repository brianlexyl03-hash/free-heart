mod addon_sources;

use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
};
use moviebox_tui::{
    providers::{
        ReleaseProvider,
        models::{
            CatalogItem, MediaDetails, MediaType, ProviderError, ProviderKind, ProviderMediaId, Release,
            SourceMirror,
        },
    },
    service::MovieBoxService,
};
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, net::SocketAddr, sync::Arc, time::Instant};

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

#[derive(Clone)]
struct AppState {
    service: Arc<MovieBoxService>,
}

#[derive(Debug, Serialize)]
struct ErrorBody {
    error: &'static str,
    message: String,
}

struct ApiError {
    status: StatusCode,
    kind: &'static str,
    message: String,
}

impl ApiError {
    fn provider(err: ProviderError) -> Self {
        Self {
            status: match err {
                ProviderError::NotFound => StatusCode::NOT_FOUND,
                ProviderError::RateLimited(_) => StatusCode::TOO_MANY_REQUESTS,
                ProviderError::Network(_) | ProviderError::Unavailable(_) => {
                    StatusCode::BAD_GATEWAY
                }
                ProviderError::Parsing(_) => StatusCode::BAD_GATEWAY,
            },
            kind: "provider_error",
            message: err.to_string(),
        }
    }

    fn bad_request(message: impl Into<String>) -> Self {
        Self {
            status: StatusCode::BAD_REQUEST,
            kind: "bad_request",
            message: message.into(),
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (
            self.status,
            Json(ErrorBody {
                error: self.kind,
                message: self.message,
            }),
        )
            .into_response()
    }
}

#[derive(Debug, Deserialize)]
struct SearchQuery {
    q: String,
    page: Option<usize>,
}

#[derive(Debug, Serialize)]
struct SearchResponse {
    results: Vec<ItemResponse>,
    page: usize,
    #[serde(rename = "hasMore")]
    has_more: bool,
}

#[derive(Debug, Serialize)]
struct ItemResponse {
    id: String,
    title: String,
    year: Option<String>,
    poster: Option<String>,
    #[serde(rename = "type")]
    media_type: &'static str,
    source: &'static str,
    #[serde(rename = "isShort")]
    is_short: bool,
}

#[derive(Debug, Serialize)]
struct EpisodeResponse {
    key: String,
    label: String,
}

#[derive(Debug, Serialize)]
struct TitleResponse {
    id: String,
    title: String,
    year: Option<String>,
    poster: Option<String>,
    #[serde(rename = "type")]
    media_type: &'static str,
    overview: Option<String>,
    episodes: Vec<EpisodeResponse>,
    source: &'static str,
    #[serde(rename = "isShort")]
    is_short: bool,
}

#[derive(Debug, Deserialize)]
struct ResolveRequest {
    id: String,
    episode: Option<String>,
    resolution: Option<u32>,
}

#[derive(Debug, Serialize)]
struct SubtitleResponse {
    lang: String,
    label: String,
    url: String,
}

#[derive(Debug, Serialize)]
struct ResolveResponse {
    url: String,
    kind: &'static str,
    headers: HashMap<String, String>,
    candidates: Vec<ResolveCandidate>,
    subtitles: Vec<SubtitleResponse>,
    resolutions: Vec<u32>,
    #[serde(rename = "expectedDurationSeconds")]
    expected_duration_seconds: Option<u32>,
    #[serde(rename = "selectedResolution")]
    selected_resolution: u32,
}

#[derive(Debug, Serialize)]
struct ResolveCandidate {
    url: String,
    kind: &'static str,
    headers: HashMap<String, String>,
}

#[derive(Debug, Serialize)]
struct HealthResponse {
    ok: bool,
    core: &'static str,
}

fn duration_seconds(value: Option<&str>) -> Option<u32> {
    let raw = value?.trim().to_ascii_lowercase();
    if raw.is_empty() { return None; }
    if raw.contains(':') {
        let parts: Vec<u32> = raw.split(':').filter_map(|part| part.trim().parse().ok()).collect();
        return match parts.as_slice() {
            [minutes, seconds] => Some(minutes.saturating_mul(60).saturating_add(*seconds)),
            [hours, minutes, seconds] => Some(hours.saturating_mul(3600).saturating_add(minutes.saturating_mul(60)).saturating_add(*seconds)),
            _ => None,
        };
    }
    let mut total = 0u32;
    let mut found = false;
    for token in raw.split_whitespace() {
        let (number, multiplier) = if let Some(number) = token.strip_suffix('h') { (number, 3600) }
            else if let Some(number) = token.strip_suffix('m') { (number, 60) }
            else if let Some(number) = token.strip_suffix('s') { (number, 1) }
            else { continue };
        if let Ok(number) = number.parse::<u32>() {
            total = total.saturating_add(number.saturating_mul(multiplier));
            found = true;
        }
    }
    found.then_some(total)
}

fn item_response(item: CatalogItem) -> ItemResponse {
    let is_short = item.id.provider == ProviderKind::MovieBox && item.id.value.starts_with("wefeedshort~");
    let public_id = if item.id.provider == ProviderKind::MovieBox
        && item.id.value.starts_with("wefeedshort~")
    {
        format!(
            "wefeedshort:{}",
            item.id.value.trim_start_matches("wefeedshort~")
        )
    } else {
        format!("{}:{}", item.id.provider.cache_key(), item.id.value)
    };
    ItemResponse {
        // Keep the provider in the opaque web ID so playback can route to the
        // same provider that produced the search result.
        id: public_id,
        title: item.title,
        year: item.year,
        poster: item.poster_url,
        media_type: match item.media_type {
            MediaType::Movie => "movie",
            MediaType::Series => "series",
        },
        source: if is_short { "wefeed" } else { item.id.provider.cache_key() },
        is_short,
    }
}

fn title_response(details: MediaDetails) -> TitleResponse {
    let is_short = details.id.provider == ProviderKind::MovieBox && details.id.value.starts_with("wefeedshort~");
    let episodes = details
        .seasons
        .iter()
        .flat_map(|season| {
            season.episodes.iter().map(move |episode| EpisodeResponse {
                key: format!("s{}e{}", season.number, episode.number),
                label: format!(
                    "S{:02}E{:02}{}",
                    season.number,
                    episode.number,
                    episode
                        .title
                        .as_deref()
                        .map(|title| format!(" — {title}"))
                        .unwrap_or_default()
                ),
            })
        })
        .collect();
    TitleResponse {
        id: if details.id.provider == ProviderKind::MovieBox
            && details.id.value.starts_with("wefeedshort~")
        {
            format!(
                "wefeedshort:{}",
                details.id.value.trim_start_matches("wefeedshort~")
            )
        } else {
            format!("{}:{}", details.id.provider.cache_key(), details.id.value)
        },
        title: details.title,
        year: details.year,
        poster: details.poster_url,
        media_type: match details.media_type {
            MediaType::Movie => "movie",
            MediaType::Series => "series",
        },
        overview: details.description,
        episodes,
        source: if is_short { "wefeed" } else { details.id.provider.cache_key() },
        is_short,
    }
}

fn parse_media_id(raw: &str) -> Result<(ProviderKind, String), ApiError> {
    let Some((provider_name, subject_id)) = raw.split_once(':') else {
        // IDs created by older builds were MovieBox-only IDs.
        return Ok((ProviderKind::MovieBox, raw.to_string()));
    };
    if provider_name.eq_ignore_ascii_case("wefeedshort") {
        if subject_id.is_empty() {
            return Err(ApiError::bad_request("Invalid short-drama id"));
        }
        return Ok((
            ProviderKind::MovieBox,
            if subject_id.starts_with("wefeedshort~") {
                subject_id.to_string()
            } else {
                format!("wefeedshort~{subject_id}")
            },
        ));
    }
    let provider = ProviderKind::parse(provider_name)
        .ok_or_else(|| ApiError::bad_request("Unknown media provider"))?;
    if subject_id.is_empty() {
        return Err(ApiError::bad_request("Invalid media id"));
    }
    Ok((provider, subject_id.to_string()))
}

async fn provider_releases(
    service: &MovieBoxService,
    provider: ProviderKind,
    subject_id: &str,
    season: usize,
    episode: usize,
    is_series: bool,
) -> Result<Vec<Release>, ProviderError> {
    if provider == ProviderKind::MovieBox && subject_id.starts_with("wefeedshort~") {
        let started = Instant::now();
        let result = service
            .wefeed_episode_streams(subject_id, season, episode)
            .await;
        if debug_logging_enabled() {
            eprintln!(
                "[DEBUG] wefeed_episode_streams subject_id={} season={} episode={} elapsed_ms={} outcome={}",
                subject_id,
                season,
                episode,
                started.elapsed().as_millis(),
                if result.is_ok() { "ok" } else { "error" },
            );
        }
        return result;
    }

    match provider {
        ProviderKind::MovieBox => {
            service
                .client
                .episode_streams(subject_id, season, episode)
                .await
        }
        ProviderKind::FourKHdHub => {
            service
                .fourk_client
                .as_ref()
                .ok_or_else(|| ProviderError::Unavailable("4KHDHub is unavailable".to_string()))?
                .episode_streams(subject_id, season, episode)
                .await
        }
        ProviderKind::Dramachi => service
            .dramachi_client
            .episode_streams(subject_id, season, episode)
            .await
            .map_err(ProviderError::from),
        ProviderKind::BdixCircleFtp => service
            .circleftp_client
            .episode_streams(subject_id, season, episode)
            .await,
        ProviderKind::BdixDhakaFlix => service
            .dhakaflix_client
            .episode_streams(subject_id, season, episode)
            .await,
        ProviderKind::Addons => {
            let configured = moviebox_tui::config::load_addons();
            let (releases, _blocked_sources) = moviebox_tui::providers::addons::aggregate_streams(
                &service.addon_client,
                &configured,
                subject_id,
                season,
                episode,
                is_series,
            )
            .await;
            if releases.is_empty() {
                Err(ProviderError::Unavailable(format!(
                    "No direct HTTP/HLS stream was returned by configured add-ons for {subject_id}"
                )))
            } else {
                Ok(releases)
            }
        }
        _ => Err(ProviderError::Unavailable(format!(
            "{provider} playback is not enabled for the web adapter"
        ))),
    }
}

fn title_key(value: &str) -> String {
    value
        .chars()
        .filter(|ch| ch.is_alphanumeric())
        .flat_map(|ch| ch.to_lowercase())
        .collect()
}

fn likely_same_title(left: &CatalogItem, requested_title: &str, requested_year: Option<&str>) -> bool {
    let a = title_key(&left.title);
    let b = title_key(requested_title);
    if a.is_empty() || b.is_empty() {
        return false;
    }
    let title_matches = a == b || a.contains(&b) || b.contains(&a);
    let year_matches = match (requested_year, left.year.as_deref()) {
        (Some(wanted), Some(actual)) => wanted == actual,
        _ => true,
    };
    title_matches && year_matches
}

async fn fallback_movie_releases(
    service: &MovieBoxService,
    details: &MediaDetails,
    season: usize,
    episode: usize,
) -> Result<(ProviderKind, String, Vec<Release>), ProviderError> {
    let mut providers = vec![
        ProviderKind::FourKHdHub,
        ProviderKind::Dramachi,
        ProviderKind::BdixCircleFtp,
        ProviderKind::BdixDhakaFlix,
    ];
    if addon_sources::enabled() {
        providers.push(ProviderKind::Addons);
    }
    for provider in providers {
        let Ok(items) = service.search_typed(provider, &details.title, 1).await else {
            continue;
        };
        for item in items.iter().filter(|item| {
            likely_same_title(item, &details.title, details.year.as_deref())
        }) {
            if let Ok(releases) = provider_releases(
                service,
                provider,
                &item.id.value,
                season,
                episode,
                details.is_series(),
            )
            .await
            {
                if releases.iter().any(|release| release.direct_url().is_some()) {
                    return Ok((provider, item.id.value.clone(), releases));
                }
            }
        }
    }
    Err(ProviderError::Unavailable(
        "No configured provider returned a playable stream for this title".to_string(),
    ))
}

fn episode_parts(value: Option<&str>) -> Result<(usize, usize), ApiError> {
    let Some(value) = value.filter(|value| !value.trim().is_empty()) else {
        return Ok((0, 0));
    };
    let lower = value.trim().to_ascii_lowercase();
    let Some(rest) = lower.strip_prefix('s') else {
        return Err(ApiError::bad_request("Episode must use the s1e2 format"));
    };
    let Some((season, episode)) = rest.split_once('e') else {
        return Err(ApiError::bad_request("Episode must use the s1e2 format"));
    };
    let season = season
        .parse::<usize>()
        .map_err(|_| ApiError::bad_request("Invalid season number"))?;
    let episode = episode
        .parse::<usize>()
        .map_err(|_| ApiError::bad_request("Invalid episode number"))?;
    if season == 0 || episode == 0 {
        return Err(ApiError::bad_request("Season and episode must be positive"));
    }
    Ok((season, episode))
}

async fn health() -> Json<HealthResponse> {
    Json(HealthResponse {
        ok: true,
        core: "upstream-moviebox-tui",
    })
}

fn is_open_film_demo_query(query: &str) -> bool {
    let q = query.to_ascii_lowercase();
    q.contains("big buck bunny") || q.contains("open film demo") || q.trim() == "stream test"
}

fn public_domain_demo_catalog_item() -> CatalogItem {
    CatalogItem {
        id: ProviderMediaId {
            provider: ProviderKind::Addons,
            value: "movie:tt1254207".to_string(),
        },
        title: "Big Buck Bunny — Open-Licensed Playback Test".to_string(),
        media_type: MediaType::Movie,
        year: Some("2008".to_string()),
        poster_url: Some("https://live.metahub.space/poster/small/tt1254207/img".to_string()),
        season_count: None,
    }
}

fn public_domain_demo_title(id: &str) -> TitleResponse {
    TitleResponse {
        id: id.to_string(),
        title: "Big Buck Bunny — Open-Licensed Playback Test".to_string(),
        year: Some("2008".to_string()),
        poster: Some("https://live.metahub.space/poster/small/tt1254207/img".to_string()),
        media_type: "movie",
        overview: Some("Open-licensed short film by the Blender Foundation, included to test Free Heart playback. Preserve the film's attribution when redistributing.".to_string()),
        episodes: Vec::new(),
        source: "addons",
        is_short: false,
    }
}

fn public_domain_demo_release() -> Release {
    Release {
        provider: ProviderKind::Addons,
        filename: "Big Buck Bunny — open-licensed playback test.mp4".to_string(),
        quality: Some("1080p".to_string()),
        codec: Some("H.264".to_string()),
        language: Some("English".to_string()),
        size_bytes: None,
        season: None,
        episode: None,
        mirrors: vec![
            SourceMirror {
                label: "Open film demo · Google sample mirror".to_string(),
                resolver_url: "https://storage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4".to_string(),
                headers: Vec::new(),
                direct_file: true,
            },
            SourceMirror {
                label: "Open film demo · Stremio public-domain mirror".to_string(),
                resolver_url: "http://distribution.bbb3d.renderfarming.net/video/mp4/bbb_sunflower_1080p_30fps_normal.mp4".to_string(),
                headers: Vec::new(),
                direct_file: true,
            },
        ],
        resource_id: None,
    }
}

async fn search(
    State(state): State<AppState>,
    Query(query): Query<SearchQuery>,
) -> Result<Json<SearchResponse>, ApiError> {
    let q = query.q.trim();
    if q.is_empty() || q.len() > 100 {
        return Err(ApiError::bad_request("q must contain 1–100 characters"));
    }
    let page = query.page.unwrap_or(1).clamp(1, 50);

    // A known open-licensed test film gives us a deterministic way to verify
    // the complete browser -> resolve -> tokenized byte-range stream path.
    if page == 1 && is_open_film_demo_query(q) {
        return Ok(Json(SearchResponse {
            results: vec![item_response(public_domain_demo_catalog_item())],
            page,
            has_more: false,
        }));
    }

    // Search primary providers and add Stremio-compatible streaming add-ons
    // only when at least one configured stream-capable add-on loaded at boot.
    let mut providers = vec![
        ProviderKind::MovieBox,
        ProviderKind::FourKHdHub,
        ProviderKind::Dramachi,
        ProviderKind::BdixCircleFtp,
        ProviderKind::BdixDhakaFlix,
    ];
    if addon_sources::enabled() {
        providers.push(ProviderKind::Addons);
    }
    // Query all enabled providers concurrently instead of serially.
    let search_results = futures::future::join_all(
        providers.iter().map(|provider| state.service.search_typed(*provider, q, page)),
    ).await;
    let mut results = Vec::new();
    let mut last_error = None;
    let mut has_more = false;
    for result in search_results {
        match result {
            Ok(mut items) => { has_more |= items.len() >= 15; results.append(&mut items); }
            Err(error) => last_error = Some(error),
        }
    }

    // WeFeed Short is optional: an upstream failure must not break other search providers.
    if state.service.wefeed_short_enabled() {
        match tokio::time::timeout(
            std::time::Duration::from_secs(7),
            state.service.search_wefeed(q, page),
        ).await {
            Ok(Ok(mut items)) => {
                    has_more |= items.len() >= 15;
                results.append(&mut items);
            }
            Ok(Err(error)) => eprintln!("WeFeed Short search skipped: {error}"),
            Err(_) => eprintln!("WeFeed Short search timed out"),
        }
    }

    if results.is_empty() {
        if let Some(error) = last_error { return Err(ApiError::provider(error)); }
        return Ok(Json(SearchResponse { results: Vec::new(), page, has_more: false }));
    }
    // Deduplicate by provider-aware ID before sorting; alphabetical sorting
    // does not guarantee duplicate entries are adjacent.
    let mut seen_ids = std::collections::HashSet::new();
    results.retain(|item| seen_ids.insert(item.id.clone()));
    results.sort_by(|left, right| left.title.to_lowercase().cmp(&right.title.to_lowercase()));
    Ok(Json(SearchResponse {
        results: results.into_iter().map(item_response).collect(),
        page,
        has_more,
    }))
}

async fn shorts(
    State(state): State<AppState>,
    Query(query): Query<SearchQuery>,
) -> Result<Json<SearchResponse>, ApiError> {
    let q = query.q.trim();
    if q.is_empty() || q.len() > 100 {
        return Err(ApiError::bad_request("q must contain 1–100 characters"));
    }
    let page = query.page.unwrap_or(1).clamp(1, 50);
    let items = tokio::time::timeout(
        std::time::Duration::from_secs(7),
        state.service.search_wefeed(q, page),
    )
    .await
    .map_err(|_| ApiError {
        status: StatusCode::GATEWAY_TIMEOUT,
        kind: "wefeed_timeout",
        message: "WeFeed Short catalogue timed out".to_string(),
    })?
    .map_err(ApiError::provider)?;
    let has_more = items.len() >= 15;
    Ok(Json(SearchResponse {
        results: items.into_iter().map(item_response).collect(),
        page,
        has_more,
    }))
}

async fn title(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<TitleResponse>, ApiError> {
    if id.is_empty() || id.len() > 96 {
        return Err(ApiError::bad_request("Invalid title id"));
    }
    let (provider, subject_id) = parse_media_id(&id)?;
    if provider == ProviderKind::Addons && subject_id == "movie:tt1254207" {
        return Ok(Json(public_domain_demo_title(&id)));
    }
    let details = (if provider == ProviderKind::MovieBox
            && subject_id.starts_with("wefeedshort~")
        {
            state.service.details_wefeed(&subject_id).await
        } else {
            state.service.details_typed(provider, &subject_id).await
        })
        .map_err(|error| match error {
            ProviderError::NotFound => ApiError {
                status: StatusCode::NOT_FOUND,
                kind: "title_not_found",
                message: "This title is not available from the selected source".to_string(),
            },
            other => ApiError::provider(other),
        })?;
    Ok(Json(title_response(details)))
}

fn allowed_headers(mirror: &SourceMirror) -> HashMap<String, String> {
    mirror
        .headers
        .iter()
        .filter_map(|(name, value)| {
            let key = name.to_ascii_lowercase();
            (key == "referer" || key == "user-agent" || key == "cookie" || key == "origin")
                .then(|| (key, value.clone()))
        })
        .collect()
}

fn resolve_candidates(release: &Release) -> Vec<ResolveCandidate> {
    release
        .mirrors
        .iter()
        .filter(|mirror| {
            mirror.resolver_url.starts_with("http://")
                || mirror.resolver_url.starts_with("https://")
        })
        .map(|mirror| ResolveCandidate {
            url: mirror.resolver_url.clone(),
            kind: if mirror.resolver_url.to_ascii_lowercase().contains(".m3u8") {
                "hls"
            } else {
                "file"
            },
            headers: allowed_headers(mirror),
        })
        .collect()
}

fn open_film_demo_resolve_response() -> Option<ResolveResponse> {
    let candidates = resolve_candidates(&public_domain_demo_release());
    let first = candidates.first()?;
    Some(ResolveResponse {
        url: first.url.clone(),
        kind: first.kind,
        headers: first.headers.clone(),
        candidates,
        subtitles: Vec::new(),
        resolutions: vec![1080],
        expected_duration_seconds: None,
        selected_resolution: 1080,
    })
}

async fn resolve(
    State(state): State<AppState>,
    Json(request): Json<ResolveRequest>,
) -> Result<Json<ResolveResponse>, ApiError> {
    if request.id.is_empty() || request.id.len() > 96 {
        return Err(ApiError::bad_request("Invalid title id"));
    }
    let (provider, subject_id) = parse_media_id(&request.id)?;
    let (mut season, mut episode) = episode_parts(request.episode.as_deref())?;
    // WeFeed Shorts are episodic even when a title card is opened without an
    // explicit episode query. The upstream play-info endpoint rejects s0e0.
    if provider == ProviderKind::MovieBox
        && subject_id.starts_with("wefeedshort~")
        && season == 0
        && episode == 0
    {
        season = 1;
        episode = 1;
    }
    if provider == ProviderKind::Addons && subject_id == "movie:tt1254207" {
        return open_film_demo_resolve_response()
            .map(Json)
            .ok_or_else(|| ApiError {
                status: StatusCode::BAD_GATEWAY,
                kind: "stream_unavailable",
                message: "The open-film test stream has no usable mirrors".to_string(),
            });
    }
    let details = (if provider == ProviderKind::MovieBox
            && subject_id.starts_with("wefeedshort~")
        {
            state.service.details_wefeed(&subject_id).await
        } else {
            state.service.details_typed(provider, &subject_id).await
        })
        .map_err(|error| match error {
            ProviderError::NotFound => ApiError {
                status: StatusCode::NOT_FOUND,
                kind: "title_not_found",
                message: "This title is not available from the selected source".to_string(),
            },
            other => ApiError::provider(other),
        })?;
    let primary = provider_releases(
        &state.service,
        provider,
        &subject_id,
        season,
        episode,
        details.is_series(),
    )
    .await;
    let (active_provider, active_subject_id, releases) = match primary {
        Ok(releases) if releases.iter().any(|release| release.direct_url().is_some()) => {
            (provider, subject_id.clone(), releases)
        }
        Err(primary_error) if provider == ProviderKind::MovieBox && subject_id.starts_with("wefeedshort~") => {
            return Err(ApiError::provider(primary_error));
        }
        Err(primary_error) if provider == ProviderKind::MovieBox => fallback_movie_releases(
            &state.service,
            &details,
            season,
            episode,
        )
        .await
        .map_err(|_| ApiError::provider(primary_error))?,
        Ok(_) if provider == ProviderKind::MovieBox && subject_id.starts_with("wefeedshort~") => {
            return Err(ApiError {
                status: StatusCode::BAD_GATEWAY,
                kind: "wefeed_source_unavailable",
                message: "WeFeed returned no playable episode source; MovieBox sources are not used as a fallback for short dramas".to_string(),
            });
        }
        Ok(_) if provider == ProviderKind::MovieBox => fallback_movie_releases(
            &state.service,
            &details,
            season,
            episode,
        )
        .await
        .map_err(|_| ApiError {
            status: StatusCode::BAD_GATEWAY,
            kind: "provider_error",
            message: "No configured provider returned a playable stream for this title".to_string(),
        })?,
        // A failed primary source must not strand a title. Try the other
        // configured, title-matched providers before returning an error,
        // regardless of which provider supplied the catalogue result.
        Err(primary_error) => fallback_movie_releases(
            &state.service,
            &details,
            season,
            episode,
        )
        .await
        .map_err(|fallback_error| ApiError {
            status: StatusCode::BAD_GATEWAY,
            kind: "provider_error",
            message: format!(
                "The selected source failed ({primary_error}); alternate providers also failed ({fallback_error})"
            ),
        })?,
        Ok(releases) => (provider, subject_id.clone(), releases),
    };
    let mut resolutions: Vec<u32> = releases
        .iter()
        .map(|release| release.resolution_u64().min(u32::MAX as u64) as u32)
        .filter(|resolution| *resolution > 0)
        .collect();
    resolutions.sort_unstable_by(|left, right| right.cmp(left));
    resolutions.dedup();
    let mut playable: Vec<&Release> = releases
        .iter()
        .filter(|release| release.direct_url().is_some())
        .collect();
    playable.sort_by(|left, right| {
        if let Some(wanted) = request.resolution {
            let l = (left.resolution_u64() as u32).abs_diff(wanted);
            let r = (right.resolution_u64() as u32).abs_diff(wanted);
            l.cmp(&r).then_with(|| right.resolution_u64().cmp(&left.resolution_u64()))
        } else {
            right.resolution_u64().cmp(&left.resolution_u64())
        }
    });
    let release = playable.first().copied().ok_or_else(|| ApiError {
        status: StatusCode::NOT_FOUND,
        kind: "stream_unavailable",
        message: format!("No playable stream is available from {active_provider}; try another search result or quality"),
    })?;
    // A release can expose several mirrors, and a provider can expose several
    // releases. Keep all unique HTTP/HLS candidates in quality order so the
    // gateway can fail over instead of repeatedly retrying one broken CDN.
    let mut seen_urls = std::collections::HashSet::new();
    let candidates = playable
        .iter()
        .flat_map(|item| resolve_candidates(item))
        .filter(|candidate| seen_urls.insert(candidate.url.clone()))
        .collect::<Vec<_>>();
    let first = candidates.first().ok_or_else(|| ApiError {
        status: StatusCode::NOT_FOUND,
        kind: "stream_unavailable",
        message: format!(
            "No playable stream is available from {active_provider}; try another search result or quality"
        ),
    })?;
    let url = first.url.clone();
    let kind = first.kind;
    let subtitles = if active_provider == ProviderKind::MovieBox && !active_subject_id.starts_with("wefeedshort~") {
        if let Some(resource_id) = release.resource_id.as_deref() {
            state
                .service
                .get_ext_captions(
                    &active_subject_id,
                    resource_id,
                    &details.sibling_ids(),
                    season,
                    episode,
                )
                .await
                .unwrap_or_default()
                .into_iter()
                .filter(|subtitle| {
                    subtitle.url.starts_with("http://") || subtitle.url.starts_with("https://")
                })
                .map(|subtitle| SubtitleResponse {
                    lang: subtitle.name.clone(),
                    label: subtitle.name,
                    url: subtitle.url,
                })
                .collect()
        } else {
            Vec::new()
        }
    } else {
        Vec::new()
    };
    Ok(Json(ResolveResponse {
        url,
        kind,
        headers: first.headers.clone(),
        candidates,
        subtitles,
        selected_resolution: release.resolution_u64().min(u32::MAX as u64) as u32,
        resolutions,
        expected_duration_seconds: duration_seconds(details.duration.as_deref()),
    }))
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let bind = std::env::var("CORE_BIND").unwrap_or_else(|_| "127.0.0.1:7070".to_string());
    let addr: SocketAddr = bind.parse()?;
    let service = Arc::new(MovieBoxService::new());
    // Load configured add-ons before accepting requests; otherwise the first
    // search can be cached without add-on results for several minutes.
    addon_sources::configure(&service).await;
    let state = AppState { service };
    let app = Router::new()
        .route("/health", get(health))
        .route("/search", get(search))
        .route("/shorts", get(shorts))
        .route("/title/{id}", get(title))
        .route("/resolve", post(resolve))
        .with_state(state);
    let listener = tokio::net::TcpListener::bind(addr).await?;
    println!("free-core listening on {addr}");
    axum::serve(listener, app).await?;
    Ok(())
}
