use std::collections::HashMap;
use std::time::Duration;

use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::RwLock;

const LYRICS_CACHE_MAX: usize = 80;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricLine {
    pub time_sec: f64,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsResponse {
    pub track_id: String,
    pub synced: Vec<LyricLine>,
    pub plain: Option<String>,
    pub instrumental: bool,
}

pub struct LyricsState {
    http: Client,
    cache: RwLock<HashMap<String, LyricsResponse>>,
}

impl LyricsState {
    pub fn new() -> Self {
        let http = Client::builder()
            .user_agent("NeonMusic/1.0.0 (https://github.com/sohaibe-max)")
            .timeout(Duration::from_secs(10))
            .pool_max_idle_per_host(2)
            .build()
            .expect("Failed to initialize lyrics HTTP client");

        Self {
            http,
            cache: RwLock::new(HashMap::new()),
        }
    }

    pub async fn fetch_lyrics(
        &self,
        track_id: String,
        title: String,
        artist: String,
        duration_sec: u32,
    ) -> Result<LyricsResponse, String> {
        {
            let guard = self.cache.read().await;
            if let Some(hit) = guard.get(&track_id) {
                return Ok(hit.clone());
            }
        }

        let clean_artist = artist.split(',').next().unwrap_or(&artist).trim();
        let clean_title = clean_track_title(&title);

        // 1. Try exact match on LRCLib
        let exact_url = format!(
            "https://lrclib.net/api/get?artist_name={}&track_name={}&duration={}",
            url_encode(clean_artist),
            url_encode(&clean_title),
            duration_sec
        );

        let mut parsed = self.try_fetch_item(&exact_url, &track_id).await;

        // 2. Fallback to LRCLib search if exact match returned 404
        if parsed.is_none() {
            let search_url = format!(
                "https://lrclib.net/api/search?q={}",
                url_encode(&format!("{clean_artist} {clean_title}"))
            );
            if let Ok(resp) = self.http.get(&search_url).send().await {
                if resp.status().is_success() {
                    if let Ok(Value::Array(arr)) = resp.json::<Value>().await {
                        // Prefer first item with syncedLyrics, else first with plainLyrics
                        let best = arr
                            .iter()
                            .find(|it| {
                                it.get("syncedLyrics")
                                    .and_then(|v| v.as_str())
                                    .is_some_and(|s| !s.trim().is_empty())
                            })
                            .or_else(|| arr.first());
                        if let Some(item) = best {
                            parsed = Some(parse_lrclib_json(&track_id, item));
                        }
                    }
                }
            }
        }

        let result = parsed.unwrap_or(LyricsResponse {
            track_id: track_id.clone(),
            synced: vec![],
            plain: None,
            instrumental: false,
        });

        {
            let mut guard = self.cache.write().await;
            if guard.len() >= LYRICS_CACHE_MAX {
                if let Some(k) = guard.keys().next().cloned() {
                    guard.remove(&k);
                }
            }
            guard.insert(track_id, result.clone());
        }

        Ok(result)
    }

    async fn try_fetch_item(&self, url: &str, track_id: &str) -> Option<LyricsResponse> {
        let resp = self.http.get(url).send().await.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let val: Value = resp.json().await.ok()?;
        Some(parse_lrclib_json(track_id, &val))
    }
}

fn parse_lrclib_json(track_id: &str, val: &Value) -> LyricsResponse {
    let instrumental = val
        .get("instrumental")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let synced_raw = val
        .get("syncedLyrics")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let plain = val
        .get("plainLyrics")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let synced = parse_lrc(synced_raw);
    LyricsResponse {
        track_id: track_id.to_string(),
        synced,
        plain,
        instrumental,
    }
}

fn parse_lrc(raw: &str) -> Vec<LyricLine> {
    let mut lines = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if !trimmed.starts_with('[') {
            continue;
        }
        let Some(close_idx) = trimmed.find(']') else {
            continue;
        };
        let ts = &trimmed[1..close_idx];
        let text = trimmed[close_idx + 1..].trim();
        if text.is_empty() {
            continue;
        }
        if let Some((min_s, sec_s)) = ts.split_once(':') {
            if let (Ok(m), Ok(s)) = (min_s.parse::<f64>(), sec_s.parse::<f64>()) {
                lines.push(LyricLine {
                    time_sec: m * 60.0 + s,
                    text: text.to_string(),
                });
            }
        }
    }
    lines.sort_by(|a, b| a.time_sec.partial_cmp(&b.time_sec).unwrap_or(std::cmp::Ordering::Equal));
    lines
}

fn clean_track_title(title: &str) -> String {
    let base = title
        .split(" (feat")
        .next()
        .unwrap_or(title)
        .split(" (ft")
        .next()
        .unwrap_or(title)
        .split(" - Remaster")
        .next()
        .unwrap_or(title);
    base.trim().to_string()
}

fn url_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for b in input.as_bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*b as char);
            }
            b' ' => out.push_str("%20"),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}
