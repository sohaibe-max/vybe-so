use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{Mutex, RwLock, Semaphore};

const CACHE_MAX_ENTRIES: usize = 160;
const VIDEO_MAP_MAX_ENTRIES: usize = 1500;
const CACHE_TTL: Duration = Duration::from_secs(3 * 60 * 60); // 3 hours
const VISIONOS_USER_AGENT: &str =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";
const CHROME_USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackQuery {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub duration_sec: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedAudio {
    pub track_id: String,
    pub stream_url: String,
    pub content_type: String,
    pub cached: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YoutubeSearchTrack {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration_sec: u32,
    pub artwork_url: String,
}

#[derive(Debug, Clone)]
struct CachedStream {
    upstream_url: String,
    content_type: String,
    user_agent: String,
    content_length: Option<u64>,
    quality: String,
    query: TrackQuery,
    resolved_at: Instant,
}

struct ProxyShared {
    http: Client,
    secret: String,
    cache: RwLock<HashMap<String, CachedStream>>,
    video_map: RwLock<HashMap<String, String>>,
    visitor_id: RwLock<Option<String>>,
}

pub struct AudioState {
    shared: Arc<ProxyShared>,
    proxy_port: u16,
    resolve_sem: Arc<Semaphore>,
    prewarm_sem: Arc<Semaphore>,
    inflight: Mutex<HashMap<String, Arc<Mutex<()>>>>,
}

impl AudioState {
    pub fn new() -> Self {
        let http = Client::builder()
            .user_agent(CHROME_USER_AGENT)
            .connect_timeout(Duration::from_secs(8))
            .tcp_nodelay(true)
            .pool_max_idle_per_host(8)
            .pool_idle_timeout(Duration::from_secs(90))
            .build()
            .expect("Failed to initialize audio HTTP client");

        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(123456789);
        let secret = format!("{:x}", nanos ^ 0x5a5a_c3c3_9696_1234u128);

        let initial_video_map = load_video_map_from_disk();

        let shared = Arc::new(ProxyShared {
            http,
            secret,
            cache: RwLock::new(HashMap::new()),
            video_map: RwLock::new(initial_video_map),
            visitor_id: RwLock::new(None),
        });

        // Pre-fetch YouTube X-Goog-Visitor-Id once on startup in background (0ms when user clicks Play!)
        let shared_for_visitor = shared.clone();
        tauri::async_runtime::spawn(async move {
            let _ = get_or_fetch_visitor_id(&shared_for_visitor).await;
        });

        // Bind a tiny local-only HTTP streaming proxy on 127.0.0.1:0
        let std_listener = std::net::TcpListener::bind("127.0.0.1:0")
            .expect("Failed to bind local audio streaming proxy on 127.0.0.1");
        std_listener
            .set_nonblocking(true)
            .expect("Failed to configure nonblocking listener");
        let proxy_port = std_listener.local_addr().map(|a| a.port()).unwrap_or(0);

        let shared_for_server = shared.clone();
        tauri::async_runtime::spawn(async move {
            if let Ok(listener) = TcpListener::from_std(std_listener) {
                loop {
                    if let Ok((stream, _)) = listener.accept().await {
                        let _ = stream.set_nodelay(true);
                        let s = shared_for_server.clone();
                        tokio::spawn(async move {
                            let _ = handle_proxy_connection(stream, s).await;
                        });
                    }
                }
            }
        });

        Self {
            shared,
            proxy_port,
            resolve_sem: Arc::new(Semaphore::new(6)),
            prewarm_sem: Arc::new(Semaphore::new(2)),
            inflight: Mutex::new(HashMap::new()),
        }
    }

    pub async fn resolve_track(&self, query: TrackQuery, quality: String) -> Result<ResolvedAudio, String> {
        let q_key = normalize_quality(&quality);

        // 1. Instant RAM cache check (<1ms)
        if let Some(hit) = self.get_cached(&query.id, q_key).await {
            return Ok(ResolvedAudio {
                track_id: query.id.clone(),
                stream_url: self.proxy_url(&query.id),
                content_type: hit.content_type,
                cached: true,
            });
        }

        // 2. Deduplicate concurrent resolves for the same track ID (prunes idle locks to keep RAM bounded)
        let lock = {
            let mut map = self.inflight.lock().await;
            if map.len() > 160 {
                map.retain(|_, v| Arc::strong_count(v) > 1);
            }
            map.entry(query.id.clone())
                .or_insert_with(|| Arc::new(Mutex::new(())))
                .clone()
        };
        let _guard = lock.lock().await;

        // Re-check cache after waiting on inflight lock (e.g. hover/queue prewarm finished!)
        if let Some(hit) = self.get_cached(&query.id, q_key).await {
            return Ok(ResolvedAudio {
                track_id: query.id.clone(),
                stream_url: self.proxy_url(&query.id),
                content_type: hit.content_type,
                cached: true,
            });
        }

        // 3. 100% Pure-Rust VISIONOS InnerTube resolution (~300-600ms, ZERO external binaries!)
        let _permit = self
            .resolve_sem
            .acquire()
            .await
            .map_err(|e| format!("Audio resolver busy: {e}"))?;

        let (upstream_url, content_type, user_agent, content_length) =
            match resolve_via_innertube(&self.shared, &query, q_key).await {
                Ok(res) => res,
                Err(first_err) => {
                    // Self-heal once with a fresh YouTube visitor ID before reporting error
                    append_audio_log(&format!("innertube_retry track={} err={}", query.id, first_err));
                    {
                        let mut v = self.shared.visitor_id.write().await;
                        *v = None;
                    }
                    resolve_via_innertube(&self.shared, &query, q_key).await?
                }
            };

        self.insert_cache(
            query.id.clone(),
            CachedStream {
                upstream_url,
                content_type: content_type.clone(),
                user_agent,
                content_length,
                quality: q_key.to_string(),
                query: query.clone(),
                resolved_at: Instant::now(),
            },
        )
        .await;

        Ok(ResolvedAudio {
            track_id: query.id.clone(),
            stream_url: self.proxy_url(&query.id),
            content_type,
            cached: false,
        })
    }

    pub async fn prewarm_tracks(&self, queries: Vec<TrackQuery>, quality: String) {
        let q_key = normalize_quality(&quality).to_string();
        for q in queries.into_iter().take(4) {
            if self.get_cached(&q.id, &q_key).await.is_some() {
                continue;
            }
            let shared = self.shared.clone();
            let prewarm_sem = self.prewarm_sem.clone();
            let q_cloned = q_key.clone();
            // Spawn non-blocking background prewarm tasks (bounded to 2 concurrent prewarms)
            tokio::spawn(async move {
                let Ok(_permit) = prewarm_sem.acquire().await else {
                    return;
                };
                {
                    let cache = shared.cache.read().await;
                    if let Some(e) = cache.get(&q.id) {
                        if e.quality == q_cloned && e.resolved_at.elapsed() <= CACHE_TTL {
                            return;
                        }
                    }
                }
                if let Ok((upstream_url, content_type, user_agent, content_length)) =
                    resolve_via_innertube(&shared, &q, &q_cloned).await
                {
                    let mut cache = shared.cache.write().await;
                    if cache.len() >= CACHE_MAX_ENTRIES {
                        if let Some(oldest_key) = cache
                            .iter()
                            .min_by_key(|(_, v)| v.resolved_at)
                            .map(|(k, _)| k.clone())
                        {
                            cache.remove(&oldest_key);
                        }
                    }
                    cache.insert(
                        q.id.clone(),
                        CachedStream {
                            upstream_url,
                            content_type,
                            user_agent,
                            content_length,
                            quality: q_cloned,
                            query: q,
                            resolved_at: Instant::now(),
                        },
                    );
                }
            });
        }
    }

    pub async fn invalidate_track(&self, track_id: &str) {
        {
            let mut cache = self.shared.cache.write().await;
            cache.remove(track_id);
        }
        {
            let mut vid_id = self.shared.visitor_id.write().await;
            *vid_id = None;
        }
        append_audio_log(&format!("invalidate track={track_id} -> refreshing visitor_id + VISIONOS"));
    }

    /// 100% Pure-Rust YouTube search via InnerTube WEB API (~0.35s, zero external binaries)
    pub async fn search_youtube(&self, query: &str) -> Result<Vec<YoutubeSearchTrack>, String> {
        let q = query.trim();
        if q.is_empty() {
            return Ok(vec![]);
        }
        search_youtube_innertube(&self.shared, q, 15).await
    }

    fn proxy_url(&self, track_id: &str) -> String {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        format!(
            "http://127.0.0.1:{}/stream/{}?tok={}&v={}",
            self.proxy_port, track_id, self.shared.secret, nonce
        )
    }

    async fn get_cached(&self, track_id: &str, quality: &str) -> Option<CachedStream> {
        let cache = self.shared.cache.read().await;
        let entry = cache.get(track_id)?;
        if entry.quality != quality || entry.resolved_at.elapsed() > CACHE_TTL {
            return None;
        }
        Some(entry.clone())
    }

    async fn insert_cache(&self, track_id: String, entry: CachedStream) {
        let mut cache = self.shared.cache.write().await;
        if cache.len() >= CACHE_MAX_ENTRIES {
            // Evict oldest entry to keep RAM strictly bounded
            if let Some(oldest_key) = cache
                .iter()
                .min_by_key(|(_, v)| v.resolved_at)
                .map(|(k, _)| k.clone())
            {
                cache.remove(&oldest_key);
            }
        }
        cache.insert(track_id, entry);
    }
}

fn normalize_quality(q: &str) -> &'static str {
    match q {
        "low" => "low",
        "standard" => "standard",
        _ => "high",
    }
}

fn video_map_file_path() -> PathBuf {
    let base = std::env::var("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());
    base.join("NeonMusicRust").join("video_map.json")
}

fn load_video_map_from_disk() -> HashMap<String, String> {
    let path = video_map_file_path();
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<HashMap<String, String>>(&s).ok())
        .unwrap_or_default()
}

fn save_video_map_to_disk(map: &HashMap<String, String>) {
    let path = video_map_file_path();
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string(map) {
        let _ = std::fs::write(path, json);
    }
}

fn find_first_video_id(val: &Value) -> Option<String> {
    match val {
        Value::Object(map) => {
            if let Some(v) = map.get("videoId").and_then(|x| x.as_str()) {
                if v.len() == 11 {
                    return Some(v.to_string());
                }
            }
            for (_, child) in map {
                if let Some(found) = find_first_video_id(child) {
                    return Some(found);
                }
            }
            None
        }
        Value::Array(arr) => {
            for child in arr {
                if let Some(found) = find_first_video_id(child) {
                    return Some(found);
                }
            }
            None
        }
        _ => None,
    }
}

async fn find_youtube_video_id(shared: &Arc<ProxyShared>, query: &TrackQuery) -> Result<String, String> {
    // 1. Direct YouTube track (`yt_<11chars>`) — 0ms!
    if let Some(vid) = query.id.strip_prefix("yt_") {
        if vid.len() == 11 {
            return Ok(vid.to_string());
        }
    }

    // 2. Persistent disk/RAM video ID map — 0ms!
    {
        let map = shared.video_map.read().await;
        if let Some(vid) = map.get(&query.id) {
            return Ok(vid.clone());
        }
    }

    // 3. Pure-Rust YouTube Music official songs search (fast HTTP/2 keep-alive, zero Python!)
    let clean_artist = query.artist.split(',').next().unwrap_or(&query.artist).trim();
    let search_text = format!("{} {}", clean_artist, query.title.trim());

    let body = json!({
        "context": {
            "client": {
                "clientName": "WEB_REMIX",
                "clientVersion": "1.20260101.01.00",
                "hl": "en",
                "gl": "DZ"
            }
        },
        "query": search_text,
        "params": "EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D"
    });

    let resp = shared
        .http
        .post("https://music.youtube.com/youtubei/v1/search?prettyPrint=false")
        .header("Origin", "https://music.youtube.com")
        .header("Referer", "https://music.youtube.com/")
        .json(&body)
        .timeout(Duration::from_secs(7))
        .send()
        .await
        .map_err(|e| format!("YTM search network error: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("YTM search status {}", resp.status()));
    }

    let val: Value = resp
        .json()
        .await
        .map_err(|e| format!("YTM search JSON error: {e}"))?;

    let vid = match find_first_video_id(&val) {
        Some(v) => v,
        None => {
            // Pure-Rust YouTube WEB search fallback for obscure remixes not listed on YTM Songs
            let web_hits = search_youtube_innertube(shared, &search_text, 3).await?;
            web_hits
                .first()
                .and_then(|t| t.id.strip_prefix("yt_"))
                .map(|s| s.to_string())
                .ok_or_else(|| "No YouTube videoId found".to_string())?
        }
    };

    // Persist mapping so future plays of this song take 0ms for search!
    {
        let mut map = shared.video_map.write().await;
        if map.len() >= VIDEO_MAP_MAX_ENTRIES {
            if let Some(k) = map.keys().next().cloned() {
                map.remove(&k);
            }
        }
        map.insert(query.id.clone(), vid.clone());
        let snapshot = map.clone();
        tokio::task::spawn_blocking(move || save_video_map_to_disk(&snapshot));
    }

    Ok(vid)
}

async fn get_or_fetch_visitor_id(shared: &Arc<ProxyShared>) -> Result<String, String> {
    {
        let guard = shared.visitor_id.read().await;
        if let Some(ref v) = *guard {
            return Ok(v.clone());
        }
    }

    let text = shared
        .http
        .get("https://www.youtube.com/sw.js_data")
        .header("User-Agent", CHROME_USER_AGENT)
        .timeout(Duration::from_secs(6))
        .send()
        .await
        .map_err(|e| format!("Visitor ID fetch failed: {e}"))?
        .text()
        .await
        .map_err(|e| format!("Visitor ID read failed: {e}"))?;

    // Extract Google visitor token (starts with `"Cg` inside sw.js_data JSON array)
    let mut found: Option<String> = None;
    for part in text.split('"') {
        if part.starts_with("Cg")
            && part.len() >= 24
            && part.len() <= 600
            && part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'%'))
        {
            found = Some(part.to_string());
            break;
        }
    }

    let vid = found.ok_or_else(|| "Could not parse YouTube visitor ID".to_string())?;
    {
        let mut guard = shared.visitor_id.write().await;
        *guard = Some(vid.clone());
    }
    Ok(vid)
}

async fn resolve_via_innertube(
    shared: &Arc<ProxyShared>,
    query: &TrackQuery,
    quality: &str,
) -> Result<(String, String, String, Option<u64>), String> {
    let (vid, visitor_id) = tokio::try_join!(
        find_youtube_video_id(shared, query),
        get_or_fetch_visitor_id(shared)
    )?;

    let body = json!({
        "context": {
            "client": {
                "clientName": "VISIONOS",
                "clientVersion": "1.02",
                "deviceMake": "Apple",
                "deviceModel": "RealityDevice17,1",
                "userAgent": VISIONOS_USER_AGENT,
                "osName": "visionOS",
                "osVersion": "26.5.23O471",
                "hl": "en",
                "timeZone": "UTC",
                "utcOffsetMinutes": 0
            }
        },
        "videoId": vid,
        "contentCheckOk": true,
        "racyCheckOk": true
    });

    let resp = shared
        .http
        .post("https://www.youtube.com/youtubei/v1/player?prettyPrint=false")
        .header("User-Agent", VISIONOS_USER_AGENT)
        .header("X-Youtube-Client-Name", "101")
        .header("X-Youtube-Client-Version", "1.02")
        .header("Origin", "https://www.youtube.com")
        .header("X-Goog-Visitor-Id", &visitor_id)
        .json(&body)
        .timeout(Duration::from_secs(7))
        .send()
        .await
        .map_err(|e| format!("VISIONOS player error: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("VISIONOS player status {}", resp.status()));
    }

    let val: Value = resp
        .json()
        .await
        .map_err(|e| format!("VISIONOS player JSON error: {e}"))?;

    let status = val
        .pointer("/playabilityStatus/status")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if status != "OK" {
        return Err(format!("VISIONOS playability: {status}"));
    }

    let formats = val
        .pointer("/streamingData/adaptiveFormats")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "No adaptiveFormats".to_string())?;

    let mut audio_candidates: Vec<(u64, String, String, Option<u64>)> = Vec::new();
    for fmt in formats {
        let mime = fmt.get("mimeType").and_then(|v| v.as_str()).unwrap_or("");
        if !mime.starts_with("audio/") {
            continue;
        }
        let Some(url) = fmt.get("url").and_then(|v| v.as_str()) else {
            continue;
        };
        let bitrate = fmt.get("bitrate").and_then(|v| v.as_u64()).unwrap_or(0);
        let content_len = fmt.get("contentLength").and_then(|v| {
            v.as_u64()
                .or_else(|| v.as_str().and_then(|s| s.parse::<u64>().ok()))
        });
        let ct = mime
            .split(';')
            .next()
            .unwrap_or("audio/webm")
            .trim()
            .to_string();
        audio_candidates.push((bitrate, url.to_string(), ct, content_len));
    }

    if audio_candidates.is_empty() {
        return Err("No direct audio URL in VISIONOS response".to_string());
    }

    audio_candidates.sort_by_key(|(br, _, _, _)| *br);

    // Prefer universal hardware-decoded M4A/AAC (itag 140) on Windows WebView2 for zero NotSupportedError,
    // falling back to Opus/WebM only if no MP4 audio stream exists.
    let mp4_candidates: Vec<_> = audio_candidates
        .iter()
        .filter(|(_, _, ct, _)| ct == "audio/mp4")
        .cloned()
        .collect();
    let pool = if !mp4_candidates.is_empty() {
        &mp4_candidates
    } else {
        &audio_candidates
    };

    let chosen = match quality {
        "low" => pool.first().cloned(),
        _ => pool.last().cloned(),
    }
    .ok_or_else(|| "No audio candidate".to_string())?;

    Ok((chosen.1, chosen.2, VISIONOS_USER_AGENT.to_string(), chosen.3))
}

fn parse_duration_clock(raw: &str) -> u32 {
    let mut total: u32 = 0;
    for part in raw.trim().split(':') {
        let Ok(n) = part.trim().parse::<u32>() else {
            return 0;
        };
        total = total.saturating_mul(60).saturating_add(n);
    }
    total
}

fn extract_text_runs(val: Option<&Value>) -> String {
    let Some(v) = val else {
        return String::new();
    };
    if let Some(s) = v.get("simpleText").and_then(|x| x.as_str()) {
        return s.trim().to_string();
    }
    if let Some(runs) = v.get("runs").and_then(|x| x.as_array()) {
        let mut out = String::new();
        for r in runs {
            if let Some(t) = r.get("text").and_then(|x| x.as_str()) {
                out.push_str(t);
            }
        }
        return out.trim().to_string();
    }
    String::new()
}

fn collect_video_renderers(
    val: &Value,
    seen: &mut std::collections::HashSet<String>,
    out: &mut Vec<YoutubeSearchTrack>,
    limit: usize,
) {
    if out.len() >= limit {
        return;
    }
    match val {
        Value::Object(map) => {
            if let Some(vr) = map.get("videoRenderer").and_then(|x| x.as_object()) {
                if let Some(vid) = vr.get("videoId").and_then(|x| x.as_str()) {
                    if vid.len() == 11 && !seen.contains(vid) {
                        let dur_str = extract_text_runs(vr.get("lengthText"));
                        let duration_sec = parse_duration_clock(&dur_str);
                        if duration_sec >= 15 && duration_sec <= 7200 {
                            let title = extract_text_runs(vr.get("title"));
                            let owner = extract_text_runs(vr.get("ownerText"));
                            let byline = if owner.is_empty() {
                                extract_text_runs(vr.get("longBylineText"))
                            } else {
                                owner
                            };
                            let artist = if byline.is_empty() {
                                "YouTube".to_string()
                            } else {
                                byline
                            };
                            let artwork_url = vr
                                .get("thumbnail")
                                .and_then(|t| t.get("thumbnails"))
                                .and_then(|arr| arr.as_array())
                                .and_then(|arr| arr.last())
                                .and_then(|t| t.get("url"))
                                .and_then(|u| u.as_str())
                                .map(|s| s.to_string())
                                .unwrap_or_else(|| format!("https://i.ytimg.com/vi/{vid}/hqdefault.jpg"));

                            if !title.is_empty() {
                                seen.insert(vid.to_string());
                                out.push(YoutubeSearchTrack {
                                    id: format!("yt_{vid}"),
                                    title,
                                    artist,
                                    album: "YouTube".to_string(),
                                    duration_sec,
                                    artwork_url,
                                });
                            }
                        }
                    }
                }
            }
            for child in map.values() {
                if out.len() >= limit {
                    break;
                }
                collect_video_renderers(child, seen, out, limit);
            }
        }
        Value::Array(arr) => {
            for child in arr {
                if out.len() >= limit {
                    break;
                }
                collect_video_renderers(child, seen, out, limit);
            }
        }
        _ => {}
    }
}

async fn search_youtube_innertube(
    shared: &Arc<ProxyShared>,
    query: &str,
    limit: usize,
) -> Result<Vec<YoutubeSearchTrack>, String> {
    let body = json!({
        "context": {
            "client": {
                "clientName": "WEB",
                "clientVersion": "2.20260101.00.00",
                "hl": "en",
                "gl": "DZ"
            }
        },
        "query": query
    });

    let resp = shared
        .http
        .post("https://www.youtube.com/youtubei/v1/search?prettyPrint=false")
        .header("Origin", "https://www.youtube.com")
        .header("Referer", "https://www.youtube.com/")
        .json(&body)
        .timeout(Duration::from_secs(8))
        .send()
        .await
        .map_err(|e| format!("YouTube search network error: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("YouTube search HTTP {}", resp.status()));
    }

    let val: Value = resp
        .json()
        .await
        .map_err(|e| format!("YouTube search JSON error: {e}"))?;

    let mut seen = std::collections::HashSet::new();
    let mut results = Vec::new();
    collect_video_renderers(&val, &mut seen, &mut results, limit);
    Ok(results)
}

async fn handle_proxy_connection(
    mut stream: TcpStream,
    shared: Arc<ProxyShared>,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let mut reader = BufReader::new(&mut stream);
    let mut req_line = String::new();
    let first_read = tokio::time::timeout(Duration::from_secs(5), reader.read_line(&mut req_line)).await;
    match first_read {
        Ok(Ok(0)) | Err(_) => return Ok(()),
        Ok(Err(e)) => return Err(e.into()),
        Ok(Ok(_)) => {}
    }

    let mut parts = req_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");

    let mut range_header: Option<String> = None;
    for _ in 0..48 {
        let mut line = String::new();
        let n = match tokio::time::timeout(Duration::from_secs(5), reader.read_line(&mut line)).await {
            Ok(Ok(n)) => n,
            _ => break,
        };
        if n == 0 || line == "\r\n" || line == "\n" {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            if k.eq_ignore_ascii_case("range") {
                range_header = Some(v.trim().to_string());
            }
        }
    }

    let stream = reader.into_inner();

    if method == "OPTIONS" {
        let resp = "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: Range\r\nAccess-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\r\nConnection: close\r\n\r\n";
        stream.write_all(resp.as_bytes()).await?;
        return Ok(());
    }

    if method != "GET" && method != "HEAD" {
        stream
            .write_all(b"HTTP/1.1 405 Method Not Allowed\r\nConnection: close\r\n\r\n")
            .await?;
        return Ok(());
    }

    // Parse `/stream/<track_id>?tok=<secret>`
    let Some(rest) = target.strip_prefix("/stream/") else {
        stream
            .write_all(b"HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n")
            .await?;
        return Ok(());
    };
    let (track_id, qs) = rest.split_once('?').unwrap_or((rest, ""));
    let tok_ok = qs
        .split('&')
        .filter_map(|p| p.split_once('='))
        .any(|(k, v)| k == "tok" && v == shared.secret);

    if !tok_ok {
        stream
            .write_all(b"HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n")
            .await?;
        return Ok(());
    }

    let cached = {
        let map = shared.cache.read().await;
        map.get(track_id).cloned()
    };
    let Some(entry) = cached else {
        stream
            .write_all(b"HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n")
            .await?;
        return Ok(());
    };

    // Direct single-connection HTTP/2 passthrough streaming.
    // If upstream returns 403/410 (e.g. 4G CGNAT IP switch or expired visitor_id), transparently
    // re-resolve a fresh VISIONOS URL BEFORE sending any headers to WebView2 (zero playback errors!).
    let mut active_entry = entry;
    let mut up_req = shared
        .http
        .get(&active_entry.upstream_url)
        .header("User-Agent", &active_entry.user_agent);
    if let Some(ref range) = range_header {
        up_req = up_req.header("Range", range);
    }

    let mut up_resp = match up_req.send().await {
        Ok(r) => r,
        Err(_) => {
            stream
                .write_all(b"HTTP/1.1 502 Bad Gateway\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n")
                .await?;
            return Ok(());
        }
    };

    if up_resp.status().as_u16() == 403 || up_resp.status().as_u16() == 410 {
        append_audio_log(&format!(
            "proxy_self_heal track={track_id} status={} -> refreshing VISIONOS URL",
            up_resp.status().as_u16()
        ));
        {
            let mut vid_id = shared.visitor_id.write().await;
            *vid_id = None;
        }
        if let Ok((fresh_url, fresh_ct, fresh_ua, fresh_len)) =
            resolve_via_innertube(&shared, &active_entry.query, &active_entry.quality).await
        {
            active_entry.upstream_url = fresh_url;
            active_entry.content_type = fresh_ct;
            active_entry.user_agent = fresh_ua;
            active_entry.content_length = fresh_len;
            active_entry.resolved_at = Instant::now();
            {
                let mut cache = shared.cache.write().await;
                cache.insert(track_id.to_string(), active_entry.clone());
            }
            let mut retry_req = shared
                .http
                .get(&active_entry.upstream_url)
                .header("User-Agent", &active_entry.user_agent);
            if let Some(ref range) = range_header {
                retry_req = retry_req.header("Range", range);
            }
            if let Ok(r2) = retry_req.send().await {
                up_resp = r2;
            }
        }
    }

    let status = up_resp.status();
    if status.as_u16() >= 400 {
        append_audio_log(&format!(
            "proxy_upstream_err track={track_id} status={} range={:?}",
            status.as_u16(),
            range_header
        ));
    }
    let status_line = format!(
        "HTTP/1.1 {} {}\r\n",
        status.as_u16(),
        status.canonical_reason().unwrap_or("OK")
    );

    let ct = up_resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .filter(|s| s.starts_with("audio/") || s.starts_with("video/"))
        .unwrap_or(&active_entry.content_type);

    let mut hdrs = String::with_capacity(320);
    hdrs.push_str(&status_line);
    hdrs.push_str(&format!("Content-Type: {ct}\r\n"));
    hdrs.push_str("Accept-Ranges: bytes\r\n");
    hdrs.push_str("Access-Control-Allow-Origin: *\r\n");
    hdrs.push_str("Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\r\n");
    if let Some(cl) = up_resp
        .headers()
        .get("content-length")
        .and_then(|v| v.to_str().ok())
    {
        hdrs.push_str(&format!("Content-Length: {cl}\r\n"));
    } else if range_header.is_none() {
        if let Some(tot) = active_entry.content_length {
            hdrs.push_str(&format!("Content-Length: {tot}\r\n"));
        }
    }
    if let Some(cr) = up_resp
        .headers()
        .get("content-range")
        .and_then(|v| v.to_str().ok())
    {
        hdrs.push_str(&format!("Content-Range: {cr}\r\n"));
    }
    hdrs.push_str("Connection: close\r\n\r\n");
    stream.write_all(hdrs.as_bytes()).await?;

    if method == "HEAD" {
        return Ok(());
    }

    // Stream directly chunk-by-chunk (bounded RAM — never loads whole song into memory!)
    while let Some(chunk) = up_resp.chunk().await? {
        if stream.write_all(&chunk).await.is_err() {
            break;
        }
    }

    let _ = stream.flush().await;
    Ok(())
}

fn append_audio_log(line: &str) {
    let path = video_map_file_path().with_file_name("audio.log");
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    // Cap log file at 64 KB so disk usage stays bounded forever
    let truncate = std::fs::metadata(&path).map(|m| m.len() > 65_536).unwrap_or(false);
    if let Ok(mut f) = std::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .append(!truncate)
        .truncate(truncate)
        .open(path)
    {
        use std::io::Write;
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let _ = writeln!(f, "[{ts}] {line}");
    }
}
