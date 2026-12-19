use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};
use tokio::sync::{Mutex, Notify};

const PATHFINDER_URL: &str = "https://api-partner.spotify.com/pathfinder/v2/query";
const SPCLIENT_BASE: &str = "https://spclient.wg.spotify.com";
const TITLE_TOKEN_PREFIX: &str = "__NM_TOK__:";
const TITLE_DBG_PREFIX: &str = "__NM_DBG__:";

// Verified 2026 Spotify Web Player Pathfinder persisted query hashes (zero 429 rate limits!)
const HASH_PROFILE_ATTRS: &str = "53bcb064f6cd18c23f752bc324a791194d20df612d8e1239c735144ab0399ced";
const HASH_FETCH_LIBRARY_TRACKS: &str = "087278b20b743578a6262c2b0b4bcd20d879c503cc359a2285baf083ef944240";
const HASH_FETCH_PLAYLIST: &str = "b39f62e9b566aa849b1780927de1450f47e02c54abf1e66e513f96e849591e41";
const HASH_SEARCH_DESKTOP: &str = "fcad5a3e0d5af727fb76966f06971c19cfa2275e6ff7671196753e008611873c";
const HASH_ARTIST_OVERVIEW: &str = "4bc52527bb77a5f8bbb9afe491e9aa725698d29ab73bff58d49169ee29800167";
const HASH_GET_ALBUM: &str = "b9bfabef66ed756e5e13f68a942deb60bd4125ec1f1be8cc42769dc0259b4b10";
const HASH_HOME: &str = "b15801631eddd11480e2ffff75f2e7e68678c3f2fa4e9893829ee6b7dff1ff0b";
const HASH_LIBRARY_MUTATION: &str = "896ebcb47815681340860d121cb5d494e157e2a78d3950385cd54e0393c67148";

const SPOTIFY_CAPTURE_JS: &str = r#"
(() => {
  try {
    if (window.__nmHooked) return;
    window.__nmHooked = true;
    let capturedToken = '';
    let capturedClientToken = '';
    let capturedAppVer = '';
    let capturedExp = 0;
    let sentOnce = false;

    const pushTitle = () => {
      if (!capturedToken || sentOnce || location.hostname !== 'open.spotify.com') return;
      sentOnce = true;
      let displayName = '';
      try {
        const btn = document.querySelector('[data-testid="user-widget-link"]');
        if (btn) displayName = btn.getAttribute('aria-label') || btn.getAttribute('title') || '';
      } catch {}
      const payload = JSON.stringify({
        accessToken: capturedToken,
        clientToken: capturedClientToken || null,
        appVersion: capturedAppVer || null,
        displayName: displayName || null,
        expiresAtMs: capturedExp || (Date.now() + 3300 * 1000)
      });
      document.title = '__NM_TOK__:' + payload;
    };

    const emitToken = (tok, exp) => {
      if (!tok || typeof tok !== 'string') return;
      const clean = tok.replace(/^Bearer\s+/i, '').trim();
      if (clean.length < 30 || clean === capturedToken) return;
      capturedToken = clean;
      if (exp && Number(exp) > Date.now()) capturedExp = Number(exp);
      if (capturedClientToken) {
        pushTitle();
      } else {
        setTimeout(pushTitle, 450);
      }
    };

    const recordHeader = (k, v) => {
      if (!k || !v) return;
      const lk = String(k).toLowerCase();
      const sv = String(v);
      if (lk === 'authorization' && /^Bearer\s+/i.test(sv)) {
        emitToken(sv, 0);
      } else if (lk === 'client-token' && sv.length > 20) {
        capturedClientToken = sv;
        if (capturedToken && !sentOnce) pushTitle();
      } else if (lk === 'spotify-app-version' && sv.length > 2) {
        capturedAppVer = sv;
      }
    };

    const extractAuthFromHeaders = (headers) => {
      if (!headers) return;
      try {
        if (typeof headers.forEach === 'function') {
          headers.forEach((v, k) => recordHeader(k, v));
        } else if (Array.isArray(headers)) {
          for (const pair of headers) {
            if (pair && pair.length >= 2) recordHeader(pair[0], pair[1]);
          }
        } else if (typeof headers === 'object') {
          for (const k of Object.keys(headers)) recordHeader(k, headers[k]);
        }
      } catch {}
    };

    const inspectJson = (obj) => {
      if (!obj || typeof obj !== 'object') return;
      if (typeof obj.accessToken === 'string' && !obj.isAnonymous) {
        emitToken(obj.accessToken, obj.accessTokenExpirationTimestampMs);
      }
      if (typeof obj.access_token === 'string') {
        emitToken(obj.access_token, Date.now() + (Number(obj.expires_in) || 3300) * 1000);
      }
      if (obj.session && typeof obj.session.accessToken === 'string' && !obj.session.isAnonymous) {
        emitToken(obj.session.accessToken, obj.session.accessTokenExpirationTimestampMs);
      }
      if (obj.granted_token && typeof obj.granted_token.token === 'string') {
        capturedClientToken = obj.granted_token.token;
        if (capturedToken && !sentOnce) pushTitle();
      }
    };

    if (typeof Headers !== 'undefined') {
      const origSet = Headers.prototype.set;
      if (origSet) {
        Headers.prototype.set = function(name, value) {
          try { if (location.hostname === 'open.spotify.com') recordHeader(name, value); } catch {}
          return origSet.apply(this, arguments);
        };
      }
      const origAppend = Headers.prototype.append;
      if (origAppend) {
        Headers.prototype.append = function(name, value) {
          try { if (location.hostname === 'open.spotify.com') recordHeader(name, value); } catch {}
          return origAppend.apply(this, arguments);
        };
      }
    }

    if (typeof Response !== 'undefined' && Response.prototype.json) {
      const origResJson = Response.prototype.json;
      Response.prototype.json = function() {
        const p = origResJson.apply(this, arguments);
        if (location.hostname === 'open.spotify.com') {
          p.then((data) => { try { inspectJson(data); } catch {} }).catch(() => {});
        }
        return p;
      };
    }

    const origFetch = window.fetch;
    if (origFetch) {
      window.fetch = async function(input, init) {
        try {
          if (location.hostname === 'open.spotify.com') {
            if (init && init.headers) extractAuthFromHeaders(init.headers);
            if (input && typeof input === 'object' && input.headers) extractAuthFromHeaders(input.headers);
          }
        } catch {}
        const res = await origFetch.apply(this, arguments);
        try {
          const url = typeof input === 'string' ? input : (input && input.url) || '';
          if (location.hostname === 'open.spotify.com' && (url.includes('/api/token') || url.includes('token'))) {
            res.clone().json().then((d) => inspectJson(d)).catch(() => {});
          }
        } catch {}
        return res;
      };
    }

    const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;
    if (origSetHeader) {
      XMLHttpRequest.prototype.setRequestHeader = function(name, value) {
        try { if (location.hostname === 'open.spotify.com') recordHeader(name, value); } catch {}
        return origSetHeader.apply(this, arguments);
      };
    }

    const origJsonParse = JSON.parse;
    if (origJsonParse) {
      JSON.parse = function() {
        const res = origJsonParse.apply(this, arguments);
        try {
          if (location.hostname === 'open.spotify.com' && res && typeof res === 'object') inspectJson(res);
        } catch {}
        return res;
      };
    }

    const tryParseMaybeB64 = (raw) => {
      if (!raw) return;
      const trimmed = raw.trim();
      try { inspectJson(JSON.parse(trimmed)); return; } catch {}
      try { inspectJson(JSON.parse(atob(trimmed))); } catch {}
    };

    const scanDom = () => {
      if (location.hostname !== 'open.spotify.com' || sentOnce) return;
      for (const id of ['session', 'appServerConfig']) {
        const el = document.getElementById(id);
        if (el && el.textContent) tryParseMaybeB64(el.textContent);
      }
    };

    document.addEventListener('DOMContentLoaded', scanDom);
    setInterval(scanDom, 600);
  } catch {}
})();
"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpotifyUser {
    pub id: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpotifyTrack {
    pub id: String,
    pub uri: String,
    pub title: String,
    pub artist: String,
    pub artist_id: Option<String>,
    pub album: String,
    pub album_id: Option<String>,
    pub duration_sec: u32,
    pub artwork_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpotifyPlaylist {
    pub id: String,
    pub name: String,
    pub owner: String,
    pub owner_id: String,
    pub description: Option<String>,
    pub artwork_url: Option<String>,
    pub track_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpotifyAlbum {
    pub id: String,
    pub name: String,
    pub artist: String,
    pub release_year: String,
    pub total_tracks: u32,
    pub artwork_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedPlaylistResult {
    pub playlist: SpotifyPlaylist,
    pub tracks: Vec<SpotifyTrack>,
    pub already_in_library: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExploreItem {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub subtitle: String,
    pub artwork_url: Option<String>,
    pub owner_or_artist: Option<String>,
    pub uri: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExploreSection {
    pub id: String,
    pub title: String,
    pub items: Vec<ExploreItem>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpotifyExploreFeed {
    pub shortcuts: Vec<ExploreItem>,
    pub sections: Vec<ExploreSection>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpotifyArtist {
    pub id: String,
    pub name: String,
    pub genres: Vec<String>,
    pub followers: u64,
    pub artwork_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpotifyHomeData {
    pub recommended: Vec<SpotifyTrack>,
    pub recent: Vec<SpotifyTrack>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpotifySearchResult {
    pub tracks: Vec<SpotifyTrack>,
    pub albums: Vec<SpotifyAlbum>,
    pub artists: Vec<SpotifyArtist>,
    pub playlists: Vec<SpotifyPlaylist>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpotifyArtistOverview {
    pub artist: SpotifyArtist,
    pub top_tracks: Vec<SpotifyTrack>,
    pub albums: Vec<SpotifyAlbum>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpotifyAlbumDetail {
    pub album: SpotifyAlbum,
    pub tracks: Vec<SpotifyTrack>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddTracksResult {
    pub added_count: usize,
    pub skipped_duplicates: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatusPayload {
    pub connected: bool,
    pub user: Option<SpotifyUser>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredSession {
    access_token: String,
    #[serde(default)]
    client_token: Option<String>,
    #[serde(default)]
    app_version: Option<String>,
    expires_at_ms: u64,
    sp_dc: Option<String>,
    user: Option<SpotifyUser>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CapturedTokenPayload {
    access_token: String,
    #[serde(default)]
    client_token: Option<String>,
    #[serde(default)]
    app_version: Option<String>,
    #[serde(default)]
    display_name: Option<String>,
    expires_at_ms: u64,
}

pub struct SpotifyState {
    http: Client,
    session: Mutex<Option<StoredSession>>,
    refresh_lock: Mutex<()>,
    auth_notify: Arc<Notify>,
    playlist_locks: Mutex<HashMap<String, Arc<Mutex<()>>>>,
    playlist_id_cache: Mutex<HashMap<String, HashSet<String>>>,
}

impl SpotifyState {
    pub fn new() -> Self {
        let http = Client::builder()
            .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36")
            .timeout(Duration::from_secs(20))
            .pool_max_idle_per_host(4)
            .build()
            .expect("Failed to initialize reqwest HTTP client");

        let loaded = load_session_from_disk();
        Self {
            http,
            session: Mutex::new(loaded),
            refresh_lock: Mutex::new(()),
            auth_notify: Arc::new(Notify::new()),
            playlist_locks: Mutex::new(HashMap::new()),
            playlist_id_cache: Mutex::new(HashMap::new()),
        }
    }

    pub async fn status(&self) -> AuthStatusPayload {
        let guard = self.session.lock().await;
        match guard.as_ref() {
            Some(s) if !s.access_token.is_empty() => AuthStatusPayload {
                connected: true,
                user: s.user.clone(),
            },
            _ => AuthStatusPayload {
                connected: false,
                user: None,
            },
        }
    }

    pub async fn logout(&self) -> Result<(), String> {
        {
            let mut guard = self.session.lock().await;
            *guard = None;
        }
        {
            let mut cache = self.playlist_id_cache.lock().await;
            cache.clear();
        }
        let path = session_file_path();
        if path.exists() {
            let _ = std::fs::remove_file(path);
        }
        Ok(())
    }

    async fn get_playlist_mutex(&self, playlist_id: &str) -> Arc<Mutex<()>> {
        let mut map = self.playlist_locks.lock().await;
        map.entry(playlist_id.to_string())
            .or_insert_with(|| Arc::new(Mutex::new(())))
            .clone()
    }

    async fn get_valid_creds(&self, app: &AppHandle) -> Result<(String, Option<String>, Option<String>), String> {
        let now = now_ms();
        {
            let guard = self.session.lock().await;
            if let Some(s) = guard.as_ref() {
                if !s.access_token.is_empty() && s.expires_at_ms > now + 120_000 {
                    return Ok((
                        s.access_token.clone(),
                        s.client_token.clone(),
                        s.app_version.clone(),
                    ));
                }
            } else {
                return Err("Not signed in to Spotify yet.".to_string());
            }
        }

        let _refresh_guard = self.refresh_lock.lock().await;
        {
            let guard = self.session.lock().await;
            if let Some(s) = guard.as_ref() {
                if !s.access_token.is_empty() && s.expires_at_ms > now_ms() + 120_000 {
                    return Ok((
                        s.access_token.clone(),
                        s.client_token.clone(),
                        s.app_version.clone(),
                    ));
                }
            }
        }

        let notified = self.auth_notify.notified();
        open_auth_webview(app, true)?;

        let refreshed = tokio::time::timeout(Duration::from_secs(18), notified).await;
        if let Some(win) = app.get_webview_window("spotify-refresh") {
            let _ = win.close();
        }

        if refreshed.is_ok() {
            let guard = self.session.lock().await;
            if let Some(s) = guard.as_ref() {
                if !s.access_token.is_empty() {
                    return Ok((
                        s.access_token.clone(),
                        s.client_token.clone(),
                        s.app_version.clone(),
                    ));
                }
            }
        }

        Err("Spotify session expired — please click Connect Spotify to sign in again.".to_string())
    }

    fn apply_webplayer_headers(
        &self,
        mut req: reqwest::RequestBuilder,
        token: &str,
        client_token: Option<&str>,
        app_version: Option<&str>,
    ) -> reqwest::RequestBuilder {
        req = req
            .bearer_auth(token)
            .header("Accept", "application/json")
            .header("Origin", "https://open.spotify.com")
            .header("Referer", "https://open.spotify.com/")
            .header("app-platform", "WebPlayer");
        if let Some(ct) = client_token {
            req = req.header("client-token", ct);
        }
        if let Some(av) = app_version {
            req = req.header("spotify-app-version", av);
        }
        req
    }

    async fn pathfinder_raw(
        &self,
        token: &str,
        client_token: Option<&str>,
        app_version: Option<&str>,
        op: &str,
        sha256: &str,
        variables: Value,
    ) -> Result<Value, String> {
        let body = json!({
            "operationName": op,
            "variables": variables,
            "extensions": {
                "persistedQuery": {
                    "version": 1,
                    "sha256Hash": sha256
                }
            }
        });
        let req = self.apply_webplayer_headers(
            self.http.post(PATHFINDER_URL),
            token,
            client_token,
            app_version,
        );
        let resp = req
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("Network error: {e}"))?;
        let status = resp.status();
        let text = resp.text().await.map_err(|e| e.to_string())?;
        if !status.is_success() {
            return Err(format!("Pathfinder {op} error ({status}): {}", truncate_err(&text)));
        }
        serde_json::from_str(&text).map_err(|e| format!("Invalid Pathfinder JSON: {e}"))
    }

    async fn pathfinder(&self, app: &AppHandle, op: &str, sha256: &str, variables: Value) -> Result<Value, String> {
        let (token, ct, av) = self.get_valid_creds(app).await?;
        match self
            .pathfinder_raw(&token, ct.as_deref(), av.as_deref(), op, sha256, variables.clone())
            .await
        {
            Ok(v) => Ok(v),
            Err(err) if err.contains("401") => {
                {
                    let mut guard = self.session.lock().await;
                    if let Some(s) = guard.as_mut() {
                        s.expires_at_ms = 0;
                    }
                }
                let (fresh, fct, fav) = self.get_valid_creds(app).await?;
                self.pathfinder_raw(&fresh, fct.as_deref(), fav.as_deref(), op, sha256, variables)
                    .await
            }
            Err(err) => Err(err),
        }
    }

    async fn spclient_send(
        &self,
        app: &AppHandle,
        method: reqwest::Method,
        path: &str,
        body: Option<Value>,
    ) -> Result<Value, String> {
        let (token, ct, av) = self.get_valid_creds(app).await?;
        let url = format!("{SPCLIENT_BASE}{path}");
        let mut req = self.apply_webplayer_headers(
            self.http.request(method, &url),
            &token,
            ct.as_deref(),
            av.as_deref(),
        );
        if let Some(b) = body {
            req = req.json(&b);
        }
        let resp = req.send().await.map_err(|e| format!("Network error: {e}"))?;
        let status = resp.status();
        let text = resp.text().await.map_err(|e| e.to_string())?;
        if !status.is_success() {
            return Err(format!("spclient error ({status}): {}", truncate_err(&text)));
        }
        if text.trim().is_empty() {
            return Ok(Value::Null);
        }
        serde_json::from_str(&text).map_err(|e| format!("Invalid spclient JSON: {e}"))
    }

    async fn save_captured_token(
        &self,
        app: &AppHandle,
        access_token: String,
        client_token: Option<String>,
        app_version: Option<String>,
        hint_name: Option<String>,
        expires_at_ms: u64,
    ) -> Result<AuthStatusPayload, String> {
        let mut user = SpotifyUser {
            id: String::new(),
            display_name: hint_name
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| "Spotify Account".to_string()),
            avatar_url: None,
        };

        // Fetch real profile via Pathfinder profileAttributes (zero 429!)
        if let Ok(val) = self
            .pathfinder_raw(
                &access_token,
                client_token.as_deref(),
                app_version.as_deref(),
                "profileAttributes",
                HASH_PROFILE_ATTRS,
                json!({}),
            )
            .await
        {
            if let Some(parsed) = parse_pf_profile(&val) {
                user = parsed;
            }
        }

        let stored = StoredSession {
            access_token,
            client_token,
            app_version,
            expires_at_ms,
            sp_dc: None,
            user: Some(user.clone()),
        };

        save_session_to_disk(&stored)?;
        {
            let mut guard = self.session.lock().await;
            *guard = Some(stored);
        }

        let payload = AuthStatusPayload {
            connected: true,
            user: Some(user),
        };
        let _ = app.emit("spotify-auth-updated", &payload);
        self.auth_notify.notify_waiters();
        Ok(payload)
    }

    async fn ensure_username(&self, app: &AppHandle) -> Result<String, String> {
        {
            let guard = self.session.lock().await;
            if let Some(id) = guard.as_ref().and_then(|s| s.user.as_ref()).map(|u| u.id.clone()) {
                if !id.is_empty() && id != "me" {
                    return Ok(id);
                }
            }
        }
        let me = self.fetch_me(app).await?;
        Ok(me.id)
    }

    pub async fn fetch_me(&self, app: &AppHandle) -> Result<SpotifyUser, String> {
        let val = self
            .pathfinder(app, "profileAttributes", HASH_PROFILE_ATTRS, json!({}))
            .await?;
        let user = parse_pf_profile(&val)
            .ok_or_else(|| "Could not parse Spotify profile.".to_string())?;
        let mut guard = self.session.lock().await;
        if let Some(s) = guard.as_mut() {
            s.user = Some(user.clone());
            let _ = save_session_to_disk(s);
        }
        Ok(user)
    }

    pub async fn fetch_liked_tracks(&self, app: &AppHandle) -> Result<Vec<SpotifyTrack>, String> {
        let mut tracks = Vec::new();
        let mut offset = 0usize;
        for _ in 0..4 {
            let val = self
                .pathfinder(
                    app,
                    "fetchLibraryTracks",
                    HASH_FETCH_LIBRARY_TRACKS,
                    json!({ "offset": offset, "limit": 50 }),
                )
                .await?;
            let items = val
                .pointer("/data/me/library/tracks/items")
                .and_then(|v| v.as_array());
            let Some(arr) = items else { break };
            let count = arr.len();
            for item in arr {
                let uri = item.pointer("/track/_uri").and_then(|v| v.as_str());
                if let Some(data) = item.pointer("/track/data") {
                    if let Some(t) = parse_pf_track(data, uri) {
                        tracks.push(t);
                    }
                }
            }
            if count < 50 {
                break;
            }
            offset += 50;
        }
        Ok(tracks)
    }

    pub async fn fetch_playlists(&self, app: &AppHandle) -> Result<Vec<SpotifyPlaylist>, String> {
        let uid = self.ensure_username(app).await?;
        let rl = self
            .spclient_send(
                app,
                reqwest::Method::GET,
                &format!("/playlist/v2/user/{uid}/rootlist?decorate=revision,length,attributes,timestamp,owner"),
                None,
            )
            .await?;

        let uris: Vec<String> = rl
            .pointer("/contents/items")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|it| it.get("uri").and_then(|u| u.as_str()))
                    .filter(|u| u.starts_with("spotify:playlist:"))
                    .map(|s| s.to_string())
                    .take(40)
                    .collect()
            })
            .unwrap_or_default();

        let mut playlists = Vec::new();
        for uri in uris {
            if let Ok(val) = self
                .pathfinder(
                    app,
                    "fetchPlaylist",
                    HASH_FETCH_PLAYLIST,
                    json!({
                        "uri": uri,
                        "offset": 0,
                        "limit": 1,
                        "enableWatchFeedEntrypoint": false
                    }),
                )
                .await
            {
                if let Some(pl) = parse_pf_playlist(&val, &uri) {
                    playlists.push(pl);
                }
            }
        }
        Ok(playlists)
    }

    pub async fn fetch_playlist_tracks(&self, app: &AppHandle, playlist_id: &str) -> Result<Vec<SpotifyTrack>, String> {
        let uri = if playlist_id.starts_with("spotify:playlist:") {
            playlist_id.to_string()
        } else {
            format!("spotify:playlist:{playlist_id}")
        };
        let mut tracks = Vec::new();
        let mut ids_set = HashSet::new();
        let mut offset = 0usize;

        for _ in 0..6 {
            let val = self
                .pathfinder(
                    app,
                    "fetchPlaylist",
                    HASH_FETCH_PLAYLIST,
                    json!({
                        "uri": uri,
                        "offset": offset,
                        "limit": 100,
                        "enableWatchFeedEntrypoint": false
                    }),
                )
                .await?;
            let items = val
                .pointer("/data/playlistV2/content/items")
                .and_then(|v| v.as_array());
            let Some(arr) = items else { break };
            let count = arr.len();
            for item in arr {
                if let Some(data) = item.pointer("/itemV2/data") {
                    if let Some(t) = parse_pf_track(data, None) {
                        ids_set.insert(normalize_track_id(&t.id));
                        tracks.push(t);
                    }
                }
            }
            if count < 100 {
                break;
            }
            offset += 100;
        }

        let mut cache = self.playlist_id_cache.lock().await;
        cache.insert(strip_uri_prefix(playlist_id), ids_set);

        Ok(tracks)
    }

    pub async fn fetch_home(&self, app: &AppHandle) -> Result<SpotifyHomeData, String> {
        let liked = self.fetch_liked_tracks(app).await.unwrap_or_default();
        let playlists = self.fetch_playlists(app).await.unwrap_or_default();

        // Pull tracks from first user playlist + liked songs + top tracks of followed artists for rich Recommended & Recent
        let mut recommended = Vec::new();
        let mut seen = HashSet::new();

        if let Some(first_pl) = playlists.first() {
            if let Ok(pl_tracks) = self.fetch_playlist_tracks(app, &first_pl.id).await {
                for t in pl_tracks {
                    if seen.insert(t.id.clone()) {
                        recommended.push(t);
                    }
                }
            }
        }

        for t in &liked {
            if seen.insert(t.id.clone()) {
                recommended.push(t.clone());
            }
        }

        // Enrich with top tracks of user's followed artists so Recommended feels fresh
        if recommended.len() < 15 {
            if let Ok(artists) = self.fetch_followed_artists(app).await {
                for art in artists.into_iter().take(2) {
                    if let Ok(ov) = self.fetch_artist_overview(app, &art.id).await {
                        for t in ov.top_tracks {
                            if seen.insert(t.id.clone()) {
                                recommended.push(t);
                            }
                        }
                    }
                }
            }
        }

        let recent = if !liked.is_empty() {
            liked
        } else {
            recommended.iter().take(20).cloned().collect()
        };

        Ok(SpotifyHomeData { recommended, recent })
    }

    pub async fn fetch_explore(&self, app: &AppHandle) -> Result<SpotifyExploreFeed, String> {
        let mut shortcuts: Vec<ExploreItem> = Vec::new();
        let mut sections: Vec<ExploreSection> = Vec::new();

        // 1. Try Spotify's live personalized Pathfinder `home` query (music-only facet first, fallback to unfiltered)
        let pf_resp = match self
            .pathfinder(
                app,
                "home",
                HASH_HOME,
                json!({
                    "timeZone": "Africa/Algiers",
                    "sp_t": "",
                    "facet": "music-chip",
                    "sectionItemsLimit": 12,
                    "includeHomeChapterVideoCards": false,
                    "includeEpisodeContentRatingsV2": false
                }),
            )
            .await
        {
            Ok(v) if v.pointer("/data/home/sectionContainer/sections/items").is_some() => Some(v),
            _ => self
                .pathfinder(
                    app,
                    "home",
                    HASH_HOME,
                    json!({
                        "timeZone": "Africa/Algiers",
                        "sp_t": "",
                        "facet": "",
                        "sectionItemsLimit": 12,
                        "includeHomeChapterVideoCards": false,
                        "includeEpisodeContentRatingsV2": false
                    }),
                )
                .await
                .ok(),
        };

        if let Some(val) = pf_resp {
            if let Some(sec_arr) = val
                .pointer("/data/home/sectionContainer/sections/items")
                .and_then(|v| v.as_array())
            {
                for (idx, sec) in sec_arr.iter().enumerate() {
                    let sec_type = sec
                        .pointer("/data/__typename")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let raw_title = sec
                        .pointer("/data/title/transformedLabel")
                        .and_then(|v| v.as_str())
                        .or_else(|| sec.pointer("/data/title/text").and_then(|v| v.as_str()))
                        .unwrap_or("")
                        .trim();

                    // Filter out non-music sections (podcasts, episodes, audiobooks, onboarding banners)
                    let lower_title = raw_title.to_lowercase();
                    if lower_title.contains("episode")
                        || lower_title.contains("podcast")
                        || lower_title.contains("audiobook")
                        || lower_title.contains("getting started")
                        || lower_title.contains("show")
                    {
                        continue;
                    }

                    let mut parsed_items = Vec::new();
                    if let Some(items_arr) = sec.pointer("/sectionItems/items").and_then(|v| v.as_array()) {
                        for it in items_arr {
                            if let Some(card) = parse_pf_explore_item(it) {
                                parsed_items.push(card);
                            }
                        }
                    }

                    if parsed_items.is_empty() {
                        continue;
                    }

                    if sec_type.contains("Shorts") || (raw_title.is_empty() && shortcuts.is_empty() && idx == 0) {
                        for item in parsed_items.into_iter().take(8) {
                            if !shortcuts.iter().any(|s| s.uri == item.uri) {
                                shortcuts.push(item);
                            }
                        }
                        continue;
                    }

                    // Build clean title (some "More like <Artist>" sections put artist name inside headerEntity)
                    let title = if !raw_title.is_empty() {
                        raw_title.to_string()
                    } else if let Some(ent_name) = sec
                        .pointer("/data/headerEntity/data/profile/name")
                        .and_then(|v| v.as_str())
                    {
                        format!("More like {ent_name}")
                    } else {
                        continue;
                    };

                    if parsed_items.len() >= 2 {
                        let sec_uri = sec
                            .get("uri")
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string())
                            .unwrap_or_else(|| format!("sec-{idx}"));
                        sections.push(ExploreSection {
                            id: sec_uri,
                            title,
                            items: parsed_items.into_iter().take(12).collect(),
                        });
                    }
                }
            }
        }

        // 2. Supplement shortcuts up to 8 cards (playlists + followed artists + library albums)
        let followed_artists = self.fetch_followed_artists(app).await.unwrap_or_default();
        if shortcuts.len() < 8 {
            if let Ok(pls) = self.fetch_playlists(app).await {
                for p in pls.into_iter().take(4) {
                    let uri = format!("spotify:playlist:{}", p.id);
                    if shortcuts.len() < 8 && !shortcuts.iter().any(|s| s.uri == uri) {
                        shortcuts.push(ExploreItem {
                            id: p.id,
                            kind: "playlist".to_string(),
                            title: p.name,
                            subtitle: p.owner.clone(),
                            artwork_url: p.artwork_url,
                            owner_or_artist: Some(p.owner),
                            uri,
                        });
                    }
                }
            }
            for a in followed_artists.iter().take(4) {
                let uri = format!("spotify:artist:{}", a.id);
                if shortcuts.len() < 8 && !shortcuts.iter().any(|s| s.uri == uri) {
                    shortcuts.push(ExploreItem {
                        id: a.id.clone(),
                        kind: "artist".to_string(),
                        title: a.name.clone(),
                        subtitle: "Artist".to_string(),
                        artwork_url: a.artwork_url.clone(),
                        owner_or_artist: None,
                        uri,
                    });
                }
            }
            if shortcuts.len() < 8 {
                if let Ok(albs) = self.fetch_saved_albums(app).await {
                    for alb in albs.into_iter().take(6) {
                        let uri = format!("spotify:album:{}", alb.id);
                        if shortcuts.len() < 8 && !shortcuts.iter().any(|s| s.uri == uri) {
                            shortcuts.push(ExploreItem {
                                id: alb.id,
                                kind: "album".to_string(),
                                title: alb.name,
                                subtitle: alb.artist.clone(),
                                artwork_url: alb.artwork_url,
                                owner_or_artist: Some(alb.artist),
                                uri,
                            });
                        }
                    }
                }
            }
        }

        // 3. Always ensure "Your favorite artists" is present when user follows any artist
        let has_fav_artists = sections
            .iter()
            .any(|s| s.title.to_lowercase().contains("favorite artist"));
        if !has_fav_artists && !followed_artists.is_empty() {
            sections.insert(
                0,
                ExploreSection {
                    id: "your-favorite-artists".to_string(),
                    title: "Your favorite artists".to_string(),
                    items: followed_artists
                        .iter()
                        .map(|a| ExploreItem {
                            uri: format!("spotify:artist:{}", a.id),
                            id: a.id.clone(),
                            kind: "artist".to_string(),
                            title: a.name.clone(),
                            subtitle: "Favorite Artist".to_string(),
                            artwork_url: a.artwork_url.clone(),
                            owner_or_artist: None,
                        })
                        .collect(),
                },
            );
        }

        // 4. Enrich with rich curated shelves (aiming for 7+ lively categories like Spotify/Apple Music)
        if sections.len() < 6 {
            let seed_primary = followed_artists
                .first()
                .map(|a| a.name.clone())
                .unwrap_or_else(|| "Maghreb Rap".to_string());
            let seed_secondary = followed_artists
                .get(1)
                .map(|a| a.name.clone())
                .unwrap_or_else(|| "Rap Francais Maghreb".to_string());

            let (r_primary, r_second, r_chill, r_focus, r_fresh) = tokio::join!(
                self.search(app, &seed_primary),
                self.search(app, &seed_secondary),
                self.search(app, "Late Night Chill Vibes"),
                self.search(app, "Deep Focus Lo-Fi"),
                self.search(app, "New Music Friday Hits 2026")
            );

            let followed_ids: HashSet<String> = followed_artists.iter().map(|a| a.id.clone()).collect();

            if let Ok(sr) = r_primary {
                if !sr.playlists.is_empty() {
                    sections.push(ExploreSection {
                        id: "made-for-you-primary".to_string(),
                        title: format!("Made For You · {seed_primary}"),
                        items: sr
                            .playlists
                            .into_iter()
                            .take(10)
                            .map(|p| ExploreItem {
                                uri: format!("spotify:playlist:{}", p.id),
                                id: p.id,
                                kind: "playlist".to_string(),
                                title: p.name,
                                subtitle: format!("By {}", p.owner),
                                artwork_url: p.artwork_url,
                                owner_or_artist: Some(p.owner),
                            })
                            .collect(),
                    });
                }
                if !sr.albums.is_empty() {
                    sections.push(ExploreSection {
                        id: "jump-back-in".to_string(),
                        title: "Jump back in".to_string(),
                        items: sr
                            .albums
                            .into_iter()
                            .take(10)
                            .map(|a| ExploreItem {
                                uri: format!("spotify:album:{}", a.id),
                                id: a.id,
                                kind: "album".to_string(),
                                title: a.name,
                                subtitle: a.artist.clone(),
                                artwork_url: a.artwork_url,
                                owner_or_artist: Some(a.artist),
                            })
                            .collect(),
                    });
                }
                // Build "Artists you might like" from Spotify's official `relatedContent.relatedArtists`
                // (100% real verified artists like Spotify's "Fans also like" — ZERO fake copycats!)
                let mut discover_artists: Vec<ExploreItem> = Vec::new();
                let mut seen_art = followed_ids.clone();
                for fav in followed_artists.iter().take(3) {
                    if let Ok(rel_list) = self.fetch_related_artists(app, &fav.id).await {
                        for a in rel_list {
                            if a.artwork_url.is_some() && seen_art.insert(a.id.clone()) {
                                discover_artists.push(ExploreItem {
                                    uri: format!("spotify:artist:{}", a.id),
                                    id: a.id,
                                    kind: "artist".to_string(),
                                    title: a.name,
                                    subtitle: "Artist · Tap to follow".to_string(),
                                    artwork_url: a.artwork_url,
                                    owner_or_artist: None,
                                });
                            }
                            if discover_artists.len() >= 12 {
                                break;
                            }
                        }
                    }
                    if discover_artists.len() >= 12 {
                        break;
                    }
                }
                // Fallback only if user follows 0 artists yet: use verified search artists with real photos
                if discover_artists.len() < 2 {
                    for a in sr.artists {
                        if a.artwork_url.is_some() && seen_art.insert(a.id.clone()) {
                            discover_artists.push(ExploreItem {
                                uri: format!("spotify:artist:{}", a.id),
                                id: a.id,
                                kind: "artist".to_string(),
                                title: a.name,
                                subtitle: "Artist · Tap to follow".to_string(),
                                artwork_url: a.artwork_url,
                                owner_or_artist: None,
                            });
                        }
                        if discover_artists.len() >= 10 {
                            break;
                        }
                    }
                }
                if discover_artists.len() >= 2 {
                    sections.push(ExploreSection {
                        id: "artists-to-discover".to_string(),
                        title: "Artists you might like".to_string(),
                        items: discover_artists,
                    });
                }
            }

            if let Ok(sr) = r_second {
                if !sr.playlists.is_empty() {
                    let shelf_title = if followed_artists.len() >= 2 {
                        format!("More like {seed_secondary}")
                    } else {
                        "Trending Rap & Hip-Hop".to_string()
                    };
                    sections.push(ExploreSection {
                        id: "trending-rap".to_string(),
                        title: shelf_title,
                        items: sr
                            .playlists
                            .into_iter()
                            .take(10)
                            .map(|p| ExploreItem {
                                uri: format!("spotify:playlist:{}", p.id),
                                id: p.id,
                                kind: "playlist".to_string(),
                                title: p.name,
                                subtitle: format!("By {}", p.owner),
                                artwork_url: p.artwork_url,
                                owner_or_artist: Some(p.owner),
                            })
                            .collect(),
                    });
                }
            }

            if let Ok(sr) = r_chill {
                if !sr.playlists.is_empty() {
                    sections.push(ExploreSection {
                        id: "chill-late-night".to_string(),
                        title: "Chill & Late Night".to_string(),
                        items: sr
                            .playlists
                            .into_iter()
                            .take(10)
                            .map(|p| ExploreItem {
                                uri: format!("spotify:playlist:{}", p.id),
                                id: p.id,
                                kind: "playlist".to_string(),
                                title: p.name,
                                subtitle: format!("By {}", p.owner),
                                artwork_url: p.artwork_url,
                                owner_or_artist: Some(p.owner),
                            })
                            .collect(),
                    });
                }
            }

            if let Ok(sr) = r_focus {
                if !sr.playlists.is_empty() {
                    sections.push(ExploreSection {
                        id: "focus-ambient".to_string(),
                        title: "Focus & Lo-Fi".to_string(),
                        items: sr
                            .playlists
                            .into_iter()
                            .take(10)
                            .map(|p| ExploreItem {
                                uri: format!("spotify:playlist:{}", p.id),
                                id: p.id,
                                kind: "playlist".to_string(),
                                title: p.name,
                                subtitle: format!("By {}", p.owner),
                                artwork_url: p.artwork_url,
                                owner_or_artist: Some(p.owner),
                            })
                            .collect(),
                    });
                }
            }

            if let Ok(sr) = r_fresh {
                if !sr.albums.is_empty() {
                    sections.push(ExploreSection {
                        id: "fresh-new-releases".to_string(),
                        title: "Fresh New Releases".to_string(),
                        items: sr
                            .albums
                            .into_iter()
                            .take(10)
                            .map(|a| ExploreItem {
                                uri: format!("spotify:album:{}", a.id),
                                id: a.id,
                                kind: "album".to_string(),
                                title: a.name,
                                subtitle: a.artist.clone(),
                                artwork_url: a.artwork_url,
                                owner_or_artist: Some(a.artist),
                            })
                            .collect(),
                    });
                }
            }
        }

        Ok(SpotifyExploreFeed {
            shortcuts: shortcuts.into_iter().take(8).collect(),
            sections: sections.into_iter().take(9).collect(),
        })
    }

    pub async fn search(&self, app: &AppHandle, query: &str) -> Result<SpotifySearchResult, String> {
        let q = query.trim();
        if q.is_empty() {
            return Ok(SpotifySearchResult {
                tracks: vec![],
                albums: vec![],
                artists: vec![],
                playlists: vec![],
            });
        }
        let val = self
            .pathfinder(
                app,
                "searchDesktop",
                HASH_SEARCH_DESKTOP,
                json!({
                    "searchTerm": q,
                    "offset": 0,
                    "limit": 25,
                    "numberOfTopResults": 6,
                    "includeAudiobooks": false,
                    "includeArtistHasConcertsField": false,
                    "includePreReleases": false,
                    "includeLocalConcertsField": false,
                    "includeAuthors": false
                }),
            )
            .await?;

        let tracks = val
            .pointer("/data/searchV2/tracksV2/items")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|it| it.pointer("/item/data").and_then(|d| parse_pf_track(d, None)))
                    .collect()
            })
            .unwrap_or_default();

        let raw_artists: Vec<(bool, SpotifyArtist)> = val
            .pointer("/data/searchV2/artists/items")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|it| {
                        let d = it.get("data")?;
                        let verified = d
                            .pointer("/profile/verified")
                            .and_then(|v| v.as_bool())
                            .unwrap_or(false);
                        parse_pf_artist_card(d).map(|art| (verified, art))
                    })
                    .collect()
            })
            .unwrap_or_default();

        // Prefer ONLY official verified Spotify artists (blocks fake copycat accounts)
        let verified_only: Vec<SpotifyArtist> = raw_artists
            .iter()
            .filter(|(v, a)| *v && a.artwork_url.is_some())
            .map(|(_, a)| a.clone())
            .collect();
        let artists: Vec<SpotifyArtist> = if !verified_only.is_empty() {
            verified_only
        } else {
            raw_artists
                .into_iter()
                .filter(|(_, a)| a.artwork_url.is_some())
                .map(|(_, a)| a)
                .collect()
        };

        let albums = val
            .pointer("/data/searchV2/albumsV2/items")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|it| it.get("data").and_then(parse_pf_album_card))
                    .collect()
            })
            .unwrap_or_default();

        let playlists = val
            .pointer("/data/searchV2/playlists/items")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|it| it.get("data").and_then(parse_pf_search_playlist))
                    .collect()
            })
            .unwrap_or_default();

        Ok(SpotifySearchResult {
            tracks,
            albums,
            artists,
            playlists,
        })
    }

    pub async fn fetch_followed_artists(&self, app: &AppHandle) -> Result<Vec<SpotifyArtist>, String> {
        let uid = self.ensure_username(app).await?;
        let col = self
            .spclient_send(
                app,
                reqwest::Method::POST,
                "/collection/v2/paging",
                Some(json!({
                    "username": uid,
                    "set": "artist",
                    "pagination_token": "",
                    "limit": 30
                })),
            )
            .await?;

        let uris: Vec<String> = col
            .get("items")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|it| it.get("uri").and_then(|u| u.as_str()))
                    .map(|s| s.to_string())
                    .take(20)
                    .collect()
            })
            .unwrap_or_default();

        let mut artists = Vec::new();
        for uri in uris {
            let id = strip_uri_prefix(&uri);
            if let Ok(ov) = self.fetch_artist_overview(app, &id).await {
                artists.push(ov.artist);
            }
        }
        Ok(artists)
    }

    pub async fn fetch_saved_albums(&self, app: &AppHandle) -> Result<Vec<SpotifyAlbum>, String> {
        // Derive unique albums from Liked Songs & user's playlists (zero 403/429!)
        let mut albums = Vec::new();
        let mut seen = HashSet::new();

        let mut seed_tracks = self.fetch_liked_tracks(app).await.unwrap_or_default();
        if let Ok(pls) = self.fetch_playlists(app).await {
            if let Some(first) = pls.first() {
                if let Ok(pt) = self.fetch_playlist_tracks(app, &first.id).await {
                    seed_tracks.extend(pt);
                }
            }
        }

        for t in seed_tracks {
            if let Some(aid) = t.album_id {
                if seen.insert(aid.clone()) {
                    albums.push(SpotifyAlbum {
                        id: aid,
                        name: t.album,
                        artist: t.artist,
                        release_year: String::new(),
                        total_tracks: 0,
                        artwork_url: t.artwork_url,
                    });
                }
            }
        }
        Ok(albums)
    }

    pub async fn fetch_album_detail(&self, app: &AppHandle, album_id: &str) -> Result<SpotifyAlbumDetail, String> {
        let uri = if album_id.starts_with("spotify:album:") {
            album_id.to_string()
        } else {
            format!("spotify:album:{album_id}")
        };
        let val = self
            .pathfinder(
                app,
                "getAlbum",
                HASH_GET_ALBUM,
                json!({
                    "uri": uri,
                    "locale": "",
                    "offset": 0,
                    "limit": 50
                }),
            )
            .await?;

        let alb_node = val
            .pointer("/data/albumUnion")
            .ok_or_else(|| "Album not found".to_string())?;
        let name = alb_node
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("Album")
            .to_string();
        let (artist, _) = parse_pf_artists(alb_node.get("artists"));
        let artwork_url = pick_pf_cover(alb_node.pointer("/coverArt/sources"));
        let release_year = alb_node
            .pointer("/date/isoString")
            .and_then(|v| v.as_str())
            .map(|s| s.chars().take(4).collect())
            .unwrap_or_default();
        let clean_id = strip_uri_prefix(album_id);

        let tracks: Vec<SpotifyTrack> = alb_node
            .pointer("/tracksV2/items")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|it| {
                        let tr = it.get("track")?;
                        let t_uri = tr.get("uri").and_then(|v| v.as_str())?;
                        let t_id = strip_uri_prefix(t_uri);
                        let t_title = tr.get("name").and_then(|v| v.as_str())?.to_string();
                        let (t_artist, t_artist_id) = parse_pf_artists(tr.get("artists"));
                        let dur_ms = tr
                            .pointer("/duration/totalMilliseconds")
                            .and_then(|v| v.as_u64())
                            .unwrap_or(0);
                        Some(SpotifyTrack {
                            id: t_id,
                            uri: t_uri.to_string(),
                            title: t_title,
                            artist: t_artist,
                            artist_id: t_artist_id,
                            album: name.clone(),
                            album_id: Some(clean_id.clone()),
                            duration_sec: (dur_ms / 1000) as u32,
                            artwork_url: artwork_url.clone(),
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();

        let album = SpotifyAlbum {
            id: clean_id,
            name,
            artist,
            release_year,
            total_tracks: tracks.len() as u32,
            artwork_url,
        };

        Ok(SpotifyAlbumDetail { album, tracks })
    }

    pub async fn fetch_related_artists(&self, app: &AppHandle, artist_id: &str) -> Result<Vec<SpotifyArtist>, String> {
        let uri = if artist_id.starts_with("spotify:artist:") {
            artist_id.to_string()
        } else {
            format!("spotify:artist:{artist_id}")
        };
        let val = self
            .pathfinder(
                app,
                "queryArtistOverview",
                HASH_ARTIST_OVERVIEW,
                json!({
                    "uri": uri,
                    "locale": "",
                    "includePrerelease": false
                }),
            )
            .await?;

        let related = val
            .pointer("/data/artistUnion/relatedContent/relatedArtists/items")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|it| {
                        let a_uri = it
                            .get("uri")
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string())
                            .or_else(|| {
                                it.get("id")
                                    .and_then(|v| v.as_str())
                                    .map(|id| format!("spotify:artist:{id}"))
                            })?;
                        let name = it.pointer("/profile/name").and_then(|v| v.as_str())?.to_string();
                        let artwork_url = pick_pf_cover(it.pointer("/visuals/avatarImage/sources"));
                        Some(SpotifyArtist {
                            id: strip_uri_prefix(&a_uri),
                            name,
                            genres: vec![],
                            followers: 0,
                            artwork_url,
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();

        Ok(related)
    }

    pub async fn fetch_artist_overview(&self, app: &AppHandle, artist_id: &str) -> Result<SpotifyArtistOverview, String> {
        let uri = if artist_id.starts_with("spotify:artist:") {
            artist_id.to_string()
        } else {
            format!("spotify:artist:{artist_id}")
        };
        let val = self
            .pathfinder(
                app,
                "queryArtistOverview",
                HASH_ARTIST_OVERVIEW,
                json!({
                    "uri": uri,
                    "locale": "",
                    "includePrerelease": false
                }),
            )
            .await?;

        let node = val
            .pointer("/data/artistUnion")
            .ok_or_else(|| "Artist not found".to_string())?;
        let name = node
            .pointer("/profile/name")
            .and_then(|v| v.as_str())
            .unwrap_or("Artist")
            .to_string();
        let followers = node
            .pointer("/stats/followers")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        let artwork_url = pick_pf_cover(node.pointer("/visuals/avatarImage/sources"));

        let top_tracks: Vec<SpotifyTrack> = node
            .pointer("/discography/topTracks/items")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|it| it.get("track").and_then(|t| parse_pf_track(t, None)))
                    .collect()
            })
            .unwrap_or_default();

        let mut albums = Vec::new();
        let mut seen = HashSet::new();
        for group in ["/discography/albums/items", "/discography/singles/items"] {
            if let Some(arr) = node.pointer(group).and_then(|v| v.as_array()) {
                for g in arr {
                    if let Some(rels) = g.pointer("/releases/items").and_then(|v| v.as_array()) {
                        for rel in rels {
                            if let Some(mut alb) = parse_pf_album_card(rel) {
                                if alb.artist == "Unknown Artist" {
                                    alb.artist = name.clone();
                                }
                                if seen.insert(alb.id.clone()) {
                                    albums.push(alb);
                                }
                            }
                        }
                    }
                }
            }
        }

        Ok(SpotifyArtistOverview {
            artist: SpotifyArtist {
                id: strip_uri_prefix(artist_id),
                name,
                genres: vec![],
                followers,
                artwork_url,
            },
            top_tracks,
            albums,
        })
    }

    pub async fn create_playlist(&self, app: &AppHandle, name: &str) -> Result<SpotifyPlaylist, String> {
        let clean = name.trim();
        if clean.is_empty() {
            return Err("Playlist name cannot be empty.".to_string());
        }
        let uid = self.ensure_username(app).await?;
        let display_name = {
            let guard = self.session.lock().await;
            guard
                .as_ref()
                .and_then(|s| s.user.as_ref())
                .map(|u| u.display_name.clone())
                .unwrap_or_else(|| uid.clone())
        };

        let created = self
            .spclient_send(
                app,
                reqwest::Method::POST,
                "/playlist/v2/playlist",
                Some(json!({
                    "ops": [{
                        "kind": "UPDATE_LIST_ATTRIBUTES",
                        "updateListAttributes": {
                            "newAttributes": {
                                "values": {
                                    "name": clean,
                                    "description": "Created in NeonMusic"
                                }
                            }
                        }
                    }]
                })),
            )
            .await?;

        let uri = created
            .get("uri")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "Spotify did not return playlist URI".to_string())?
            .to_string();

        // Attach new playlist to user's rootlist
        let _ = self
            .spclient_send(
                app,
                reqwest::Method::POST,
                &format!("/playlist/v2/user/{uid}/rootlist/changes"),
                Some(json!({
                    "deltas": [{
                        "ops": [{
                            "kind": "ADD",
                            "add": {
                                "fromIndex": 0,
                                "items": [{ "uri": uri }],
                                "addFirst": true
                            }
                        }]
                    }]
                })),
            )
            .await;

        Ok(SpotifyPlaylist {
            id: strip_uri_prefix(&uri),
            name: clean.to_string(),
            owner: display_name,
            owner_id: uid,
            description: Some("Created in NeonMusic".to_string()),
            artwork_url: None,
            track_count: 0,
        })
    }

    pub async fn import_playlist_by_link(
        &self,
        app: &AppHandle,
        input: &str,
    ) -> Result<ImportedPlaylistResult, String> {
        let playlist_id = extract_spotify_playlist_id(input).ok_or_else(|| {
            "Invalid Spotify playlist link. Paste a URL like https://open.spotify.com/playlist/..."
                .to_string()
        })?;
        let uri = format!("spotify:playlist:{playlist_id}");

        // 1. Fetch playlist metadata via Pathfinder
        let val = self
            .pathfinder(
                app,
                "fetchPlaylist",
                HASH_FETCH_PLAYLIST,
                json!({
                    "uri": uri,
                    "offset": 0,
                    "limit": 100,
                    "enableWatchFeedEntrypoint": false
                }),
            )
            .await?;

        let playlist = parse_pf_playlist(&val, &uri)
            .ok_or_else(|| "Playlist not found or is private on Spotify.".to_string())?;

        // 2. Fetch full track list (populates playlist_id_cache for Zero-Duplicate Guard too)
        let tracks = self.fetch_playlist_tracks(app, &playlist.id).await.unwrap_or_default();

        // 3. Check if already in user's rootlist so we don't add duplicates
        let uid = self.ensure_username(app).await?;
        let existing = self.fetch_playlists(app).await.unwrap_or_default();
        let already_in_library = existing.iter().any(|p| p.id == playlist.id);

        if !already_in_library {
            self.spclient_send(
                app,
                reqwest::Method::POST,
                &format!("/playlist/v2/user/{uid}/rootlist/changes"),
                Some(json!({
                    "deltas": [{
                        "ops": [{
                            "kind": "ADD",
                            "add": {
                                "fromIndex": 0,
                                "items": [{ "uri": uri }],
                                "addFirst": true
                            }
                        }]
                    }]
                })),
            )
            .await?;
        }

        Ok(ImportedPlaylistResult {
            playlist: SpotifyPlaylist {
                track_count: if tracks.is_empty() {
                    playlist.track_count
                } else {
                    tracks.len() as u32
                },
                ..playlist
            },
            tracks,
            already_in_library,
        })
    }

    /// STRICT ZERO-DUPLICATE GUARD IN RUST (Zero 429 — uses Pathfinder + spclient delta!)
    pub async fn add_tracks_deduped(
        &self,
        app: &AppHandle,
        playlist_id: &str,
        track_ids: Vec<String>,
    ) -> Result<AddTracksResult, String> {
        let clean_pl_id = strip_uri_prefix(playlist_id);
        let pl_mutex = self.get_playlist_mutex(&clean_pl_id).await;
        let _lock = pl_mutex.lock().await;

        // 1. Fetch fresh existing tracks via Pathfinder (zero 429!)
        let existing_tracks = self.fetch_playlist_tracks(app, &clean_pl_id).await?;
        let mut existing: HashSet<String> = existing_tracks
            .into_iter()
            .map(|t| normalize_track_id(&t.id))
            .collect();

        // 2. Merge with in-memory dedupe cache
        {
            let cache = self.playlist_id_cache.lock().await;
            if let Some(cached) = cache.get(&clean_pl_id) {
                for id in cached {
                    existing.insert(id.clone());
                }
            }
        }

        // 3. Filter strictly unique tracks
        let mut to_add_items = Vec::new();
        let mut to_add_norm = Vec::new();
        let mut skipped_duplicates = 0usize;

        for raw in track_ids {
            let norm = normalize_track_id(&raw);
            if norm.is_empty() {
                continue;
            }
            if existing.contains(&norm) {
                skipped_duplicates += 1;
                continue;
            }
            existing.insert(norm.clone());
            to_add_items.push(json!({ "uri": format!("spotify:track:{norm}") }));
            to_add_norm.push(norm);
        }

        if to_add_items.is_empty() {
            return Ok(AddTracksResult {
                added_count: 0,
                skipped_duplicates,
            });
        }

        self.spclient_send(
            app,
            reqwest::Method::POST,
            &format!("/playlist/v2/playlist/{clean_pl_id}/changes"),
            Some(json!({
                "deltas": [{
                    "ops": [{
                        "kind": "ADD",
                        "add": {
                            "items": to_add_items,
                            "addLast": true
                        }
                    }]
                }]
            })),
        )
        .await?;

        {
            let mut cache = self.playlist_id_cache.lock().await;
            let entry = cache.entry(clean_pl_id).or_default();
            for id in &to_add_norm {
                entry.insert(id.clone());
            }
        }

        Ok(AddTracksResult {
            added_count: to_add_norm.len(),
            skipped_duplicates,
        })
    }

    pub async fn remove_track_from_playlist(
        &self,
        app: &AppHandle,
        playlist_id: &str,
        track_id: &str,
    ) -> Result<(), String> {
        let clean_pl_id = strip_uri_prefix(playlist_id);
        let pl_mutex = self.get_playlist_mutex(&clean_pl_id).await;
        let _lock = pl_mutex.lock().await;

        let norm = normalize_track_id(track_id);
        let target_uri = format!("spotify:track:{norm}");

        self.spclient_send(
            app,
            reqwest::Method::POST,
            &format!("/playlist/v2/playlist/{clean_pl_id}/changes"),
            Some(json!({
                "deltas": [{
                    "ops": [{
                        "kind": "REM",
                        "rem": {
                            "items": [{ "uri": target_uri }],
                            "itemsAsKey": true
                        }
                    }]
                }]
            })),
        )
        .await?;

        let mut cache = self.playlist_id_cache.lock().await;
        if let Some(set) = cache.get_mut(&clean_pl_id) {
            set.remove(&norm);
        }
        Ok(())
    }

    pub async fn remove_playlist_from_library(&self, app: &AppHandle, playlist_id: &str) -> Result<(), String> {
        let clean_pl_id = strip_uri_prefix(playlist_id);
        let uid = self.ensure_username(app).await?;
        let uri = format!("spotify:playlist:{clean_pl_id}");

        self.spclient_send(
            app,
            reqwest::Method::POST,
            &format!("/playlist/v2/user/{uid}/rootlist/changes"),
            Some(json!({
                "deltas": [{
                    "ops": [{
                        "kind": "REM",
                        "rem": {
                            "items": [{ "uri": uri }],
                            "itemsAsKey": true
                        }
                    }]
                }]
            })),
        )
        .await?;

        let mut cache = self.playlist_id_cache.lock().await;
        cache.remove(&clean_pl_id);
        Ok(())
    }

    pub async fn toggle_like(&self, app: &AppHandle, track_id: &str, like: bool) -> Result<(), String> {
        let norm = normalize_track_id(track_id);
        let uri = format!("spotify:track:{norm}");
        let (op, vars) = if like {
            (
                "addToLibrary",
                json!({
                    "libraryItemUris": [uri],
                    "interactionId": Value::Null
                }),
            )
        } else {
            (
                "removeFromLibrary",
                json!({
                    "libraryItemUris": [uri]
                }),
            )
        };
        let resp = self.pathfinder(app, op, HASH_LIBRARY_MUTATION, vars).await?;
        if let Some(errs) = resp.get("errors").and_then(|v| v.as_array()) {
            if !errs.is_empty() {
                let msg = errs[0]
                    .get("message")
                    .and_then(|m| m.as_str())
                    .unwrap_or("Library update failed");
                return Err(msg.to_string());
            }
        }
        Ok(())
    }

    pub async fn toggle_follow_artist(&self, app: &AppHandle, artist_id: &str, follow: bool) -> Result<(), String> {
        let clean = strip_uri_prefix(artist_id);
        let uri = format!("spotify:artist:{clean}");
        let (op, vars) = if follow {
            (
                "addToLibrary",
                json!({
                    "libraryItemUris": [uri],
                    "interactionId": Value::Null
                }),
            )
        } else {
            (
                "removeFromLibrary",
                json!({
                    "libraryItemUris": [uri]
                }),
            )
        };
        let resp = self.pathfinder(app, op, HASH_LIBRARY_MUTATION, vars).await?;
        if let Some(errs) = resp.get("errors").and_then(|v| v.as_array()) {
            if !errs.is_empty() {
                let msg = errs[0]
                    .get("message")
                    .and_then(|m| m.as_str())
                    .unwrap_or("Artist follow failed");
                return Err(msg.to_string());
            }
        }
        Ok(())
    }
}

pub fn open_auth_webview(app: &AppHandle, silent: bool) -> Result<String, String> {
    append_auth_log(&format!("open_auth_webview silent={silent}"));
    let label = if silent { "spotify-refresh" } else { "spotify-login" };
    if let Some(existing) = app.get_webview_window(label) {
        if !silent {
            let _ = existing.set_focus();
        }
        return Ok("focused".to_string());
    }

    let raw_url = if silent {
        "https://open.spotify.com/"
    } else {
        "https://accounts.spotify.com/en/login?continue=https%3A%2F%2Fopen.spotify.com%2F"
    };
    let parsed: tauri::Url = raw_url.parse().map_err(|e| format!("Invalid URL: {e}"))?;
    let app_handle = app.clone();
    let processing = Arc::new(std::sync::atomic::AtomicBool::new(false));

    let mut builder = WebviewWindowBuilder::new(app, label, WebviewUrl::External(parsed))
        .title("Sign in to Spotify — NeonMusic")
        .inner_size(520.0, 720.0)
        .center()
        .visible(!silent)
        .initialization_script(SPOTIFY_CAPTURE_JS)
        .on_page_load(|_win, payload| {
            let host = payload.url().host_str().unwrap_or("");
            append_auth_log(&format!("page_load host={host}"));
        })
        .on_document_title_changed(move |win, title| {
            if let Some(dbg) = title.strip_prefix(TITLE_DBG_PREFIX) {
                append_auth_log(&format!("dbg {dbg}"));
                return;
            }
            if let Some(json_str) = title.strip_prefix(TITLE_TOKEN_PREFIX) {
                append_auth_log("token_title_received");
                if let Ok(captured) = serde_json::from_str::<CapturedTokenPayload>(json_str) {
                    if processing.swap(true, std::sync::atomic::Ordering::SeqCst) {
                        return;
                    }
                    let app_clone = app_handle.clone();
                    let win_clone = win.clone();
                    let processing_clone = processing.clone();
                    tauri::async_runtime::spawn(async move {
                        let _ = win_clone.close();
                        let state = app_clone.state::<SpotifyState>();
                        match state
                            .save_captured_token(
                                &app_clone,
                                captured.access_token,
                                captured.client_token,
                                captured.app_version,
                                captured.display_name,
                                captured.expires_at_ms,
                            )
                            .await
                        {
                            Ok(_) => {
                                append_auth_log("auth_saved_ok");
                            }
                            Err(err) => {
                                append_auth_log(&format!("auth_save_err: {err}"));
                                processing_clone.store(false, std::sync::atomic::Ordering::SeqCst);
                                let _ = app_clone.emit("spotify-auth-error", err);
                            }
                        }
                    });
                }
            }
        });

    if silent {
        builder = builder.skip_taskbar(true);
    }

    builder.build().map_err(|e| e.to_string())?;
    Ok("opened".to_string())
}

fn session_file_path() -> PathBuf {
    let base = std::env::var("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());
    base.join("NeonMusicRust").join("session.json")
}

fn append_auth_log(line: &str) {
    let path = session_file_path().with_file_name("auth.log");
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let truncate = std::fs::metadata(&path).map(|m| m.len() > 65_536).unwrap_or(false);
    if let Ok(mut f) = std::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .append(!truncate)
        .truncate(truncate)
        .open(path)
    {
        use std::io::Write;
        let _ = writeln!(f, "[{}] {}", now_ms(), line);
    }
}

fn load_session_from_disk() -> Option<StoredSession> {
    let path = session_file_path();
    let data = std::fs::read_to_string(path).ok()?;
    serde_json::from_str::<StoredSession>(&data).ok()
}

fn save_session_to_disk(session: &StoredSession) -> Result<(), String> {
    let path = session_file_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(session).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn strip_uri_prefix(raw: &str) -> String {
    raw.trim()
        .rsplit(':')
        .next()
        .unwrap_or(raw.trim())
        .to_string()
}

fn extract_spotify_playlist_id(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(idx) = trimmed.find("playlist:") {
        let rest = &trimmed[idx + "playlist:".len()..];
        let id: String = rest
            .chars()
            .take_while(|c| c.is_ascii_alphanumeric())
            .collect();
        if id.len() >= 16 {
            return Some(id);
        }
    }
    if let Some(idx) = trimmed.find("/playlist/") {
        let rest = &trimmed[idx + "/playlist/".len()..];
        let id: String = rest
            .chars()
            .take_while(|c| c.is_ascii_alphanumeric())
            .collect();
        if id.len() >= 16 {
            return Some(id);
        }
    }
    if trimmed.len() == 22 && trimmed.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Some(trimmed.to_string());
    }
    None
}

fn normalize_track_id(raw: &str) -> String {
    strip_uri_prefix(raw)
}

fn truncate_err(s: &str) -> String {
    s.chars().take(180).collect()
}

fn pick_pf_cover(sources_opt: Option<&Value>) -> Option<String> {
    let arr = sources_opt?.as_array()?;
    // Prefer ~300px source for crisp low-RAM thumbnails, fallback to first available
    for src in arr {
        let w = src.get("width").and_then(|v| v.as_u64()).unwrap_or(0);
        if (240..=360).contains(&w) {
            if let Some(u) = src.get("url").and_then(|v| v.as_str()) {
                return Some(u.to_string());
            }
        }
    }
    arr.first()
        .and_then(|s| s.get("url"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
}

fn parse_pf_profile(val: &Value) -> Option<SpotifyUser> {
    let prof = val.pointer("/data/me/profile")?;
    let username = prof.get("username").and_then(|v| v.as_str())?.to_string();
    let display_name = prof
        .get("name")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&username)
        .to_string();
    let avatar_url = pick_pf_cover(prof.pointer("/avatar/sources"));
    Some(SpotifyUser {
        id: username,
        display_name,
        avatar_url,
    })
}

fn parse_pf_artists(artists_obj: Option<&Value>) -> (String, Option<String>) {
    let Some(arr) = artists_obj.and_then(|a| a.get("items")).and_then(|v| v.as_array()) else {
        return ("Unknown Artist".to_string(), None);
    };
    let names: Vec<&str> = arr
        .iter()
        .filter_map(|a| a.pointer("/profile/name").and_then(|n| n.as_str()))
        .collect();
    let first_id = arr
        .first()
        .and_then(|a| a.get("uri"))
        .and_then(|v| v.as_str())
        .map(strip_uri_prefix);
    let joined = if names.is_empty() {
        "Unknown Artist".to_string()
    } else {
        names.join(", ")
    };
    (joined, first_id)
}

fn parse_pf_track(data: &Value, uri_hint: Option<&str>) -> Option<SpotifyTrack> {
    let uri_str = data
        .get("uri")
        .and_then(|v| v.as_str())
        .or(uri_hint)?;
    if !uri_str.starts_with("spotify:track:") {
        return None;
    }
    let id = strip_uri_prefix(uri_str);
    let title = data.get("name").and_then(|v| v.as_str())?.to_string();
    let (artist, artist_id) = parse_pf_artists(data.get("artists"));
    let album_obj = data.get("albumOfTrack");
    let album = album_obj
        .and_then(|a| a.get("name"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let album_id = album_obj
        .and_then(|a| a.get("uri"))
        .and_then(|v| v.as_str())
        .map(strip_uri_prefix);
    let artwork_url = pick_pf_cover(album_obj.and_then(|a| a.pointer("/coverArt/sources")));
    let dur_ms = data
        .pointer("/duration/totalMilliseconds")
        .or_else(|| data.pointer("/trackDuration/totalMilliseconds"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);

    Some(SpotifyTrack {
        id,
        uri: uri_str.to_string(),
        title,
        artist,
        artist_id,
        album,
        album_id,
        duration_sec: (dur_ms / 1000) as u32,
        artwork_url,
    })
}

fn parse_pf_playlist(val: &Value, fallback_uri: &str) -> Option<SpotifyPlaylist> {
    let pl = val.pointer("/data/playlistV2")?;
    let name = pl.get("name").and_then(|v| v.as_str())?.to_string();
    let uri = pl
        .get("uri")
        .and_then(|v| v.as_str())
        .unwrap_or(fallback_uri);
    let owner = pl
        .pointer("/ownerV2/data/name")
        .and_then(|v| v.as_str())
        .unwrap_or("Spotify")
        .to_string();
    let owner_id = pl
        .pointer("/ownerV2/data/username")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let description = pl
        .get("description")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.to_string());
    let artwork_url = pl
        .pointer("/images/items")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .and_then(|img| pick_pf_cover(img.get("sources")));
    let track_count = pl
        .pointer("/content/totalCount")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;

    Some(SpotifyPlaylist {
        id: strip_uri_prefix(uri),
        name,
        owner,
        owner_id,
        description,
        artwork_url,
        track_count,
    })
}

fn parse_pf_search_playlist(data: &Value) -> Option<SpotifyPlaylist> {
    let uri = data.get("uri").and_then(|v| v.as_str())?;
    let name = data.get("name").and_then(|v| v.as_str())?.to_string();
    let owner = data
        .pointer("/ownerV2/data/name")
        .and_then(|v| v.as_str())
        .unwrap_or("Spotify")
        .to_string();
    let artwork_url = data
        .pointer("/images/items")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .and_then(|img| pick_pf_cover(img.get("sources")));

    Some(SpotifyPlaylist {
        id: strip_uri_prefix(uri),
        name,
        owner,
        owner_id: String::new(),
        description: None,
        artwork_url,
        track_count: 0,
    })
}

fn parse_pf_album_card(data: &Value) -> Option<SpotifyAlbum> {
    let uri = data.get("uri").and_then(|v| v.as_str())?;
    let name = data.get("name").and_then(|v| v.as_str())?.to_string();
    let (artist, _) = parse_pf_artists(data.get("artists"));
    let release_year = data
        .pointer("/date/year")
        .and_then(|v| v.as_u64())
        .map(|y| y.to_string())
        .unwrap_or_default();
    let total_tracks = data
        .pointer("/tracks/totalCount")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    let artwork_url = pick_pf_cover(data.pointer("/coverArt/sources"));

    Some(SpotifyAlbum {
        id: strip_uri_prefix(uri),
        name,
        artist,
        release_year,
        total_tracks,
        artwork_url,
    })
}

fn parse_pf_artist_card(data: &Value) -> Option<SpotifyArtist> {
    let uri = data.get("uri").and_then(|v| v.as_str())?;
    let name = data.pointer("/profile/name").and_then(|v| v.as_str())?.to_string();
    let artwork_url = pick_pf_cover(data.pointer("/visuals/avatarImage/sources"));

    Some(SpotifyArtist {
        id: strip_uri_prefix(uri),
        name,
        genres: vec![],
        followers: 0,
        artwork_url,
    })
}

fn strip_html_tags(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut in_tag = false;
    for ch in input.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#x27;", "'")
        .trim()
        .to_string()
}

fn parse_pf_explore_item(item: &Value) -> Option<ExploreItem> {
    let content = item.get("content")?;
    let data = content.get("data")?;
    let kind_name = data
        .get("__typename")
        .and_then(|v| v.as_str())
        .or_else(|| content.get("__typename").and_then(|v| v.as_str()))
        .unwrap_or("");
    let uri = data
        .get("uri")
        .and_then(|v| v.as_str())
        .or_else(|| item.get("uri").and_then(|v| v.as_str()))?;

    // Only accept pure music entities (skip podcasts, episodes, audiobooks, shows)
    if uri.contains(":episode:") || uri.contains(":show:") || uri.contains(":audiobook:") {
        return None;
    }

    if kind_name.contains("Playlist") || uri.starts_with("spotify:playlist:") {
        let title = data.get("name").and_then(|v| v.as_str())?.trim().to_string();
        if title.is_empty() {
            return None;
        }
        let owner = data
            .pointer("/ownerV2/data/name")
            .and_then(|v| v.as_str())
            .unwrap_or("Spotify")
            .to_string();
        let desc = data
            .get("description")
            .and_then(|v| v.as_str())
            .map(strip_html_tags)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("By {owner}"));
        let artwork_url = data
            .pointer("/images/items")
            .and_then(|v| v.as_array())
            .and_then(|arr| arr.first())
            .and_then(|img| pick_pf_cover(img.get("sources")));
        return Some(ExploreItem {
            id: strip_uri_prefix(uri),
            kind: "playlist".to_string(),
            title,
            subtitle: desc,
            artwork_url,
            owner_or_artist: Some(owner),
            uri: uri.to_string(),
        });
    }

    if kind_name.contains("Album") || uri.starts_with("spotify:album:") {
        let title = data.get("name").and_then(|v| v.as_str())?.trim().to_string();
        if title.is_empty() {
            return None;
        }
        let (artist, _) = parse_pf_artists(data.get("artists"));
        let artwork_url = pick_pf_cover(data.pointer("/coverArt/sources"));
        return Some(ExploreItem {
            id: strip_uri_prefix(uri),
            kind: "album".to_string(),
            title,
            subtitle: artist.clone(),
            artwork_url,
            owner_or_artist: Some(artist),
            uri: uri.to_string(),
        });
    }

    if kind_name.contains("Artist") || uri.starts_with("spotify:artist:") {
        let title = data
            .pointer("/profile/name")
            .and_then(|v| v.as_str())?
            .trim()
            .to_string();
        if title.is_empty() {
            return None;
        }
        let artwork_url = pick_pf_cover(data.pointer("/visuals/avatarImage/sources"));
        return Some(ExploreItem {
            id: strip_uri_prefix(uri),
            kind: "artist".to_string(),
            title,
            subtitle: "Artist".to_string(),
            artwork_url,
            owner_or_artist: None,
            uri: uri.to_string(),
        });
    }

    if kind_name.contains("Track") || uri.starts_with("spotify:track:") {
        let t = parse_pf_track(data, Some(uri))?;
        return Some(ExploreItem {
            id: t.id,
            kind: "track".to_string(),
            title: t.title,
            subtitle: t.artist.clone(),
            artwork_url: t.artwork_url,
            owner_or_artist: Some(t.artist),
            uri: t.uri,
        });
    }

    None
}
