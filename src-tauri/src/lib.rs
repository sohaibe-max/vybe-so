mod audio;
mod lyrics;
mod spotify;

use serde::Serialize;
use tauri::{AppHandle, State};

use audio::{AudioState, ResolvedAudio, TrackQuery, YoutubeSearchTrack};
use lyrics::{LyricsResponse, LyricsState};
use spotify::{
    open_auth_webview, AddTracksResult, AuthStatusPayload, ImportedPlaylistResult, SpotifyAlbum,
    SpotifyAlbumDetail, SpotifyArtist, SpotifyArtistOverview, SpotifyExploreFeed, SpotifyHomeData,
    SpotifyPlaylist, SpotifySearchResult, SpotifyState, SpotifyTrack, SpotifyUser,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppStatus {
    pub app_name: String,
    pub version: String,
    pub engine: String,
    pub spotify_connected: bool,
    pub spotify_user: Option<String>,
    pub spotify_avatar: Option<String>,
}

#[tauri::command]
async fn get_app_status(state: State<'_, SpotifyState>) -> Result<AppStatus, String> {
    let auth = state.status().await;
    Ok(AppStatus {
        app_name: "Vybe SO".to_string(),
        version: "1.0.0".to_string(),
        engine: "Rust + Tauri v2".to_string(),
        spotify_connected: auth.connected,
        spotify_user: auth.user.as_ref().map(|u| u.display_name.clone()),
        spotify_avatar: auth.user.and_then(|u| u.avatar_url),
    })
}

#[tauri::command]
fn window_minimize(window: tauri::Window) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
fn window_toggle_maximize(window: tauri::Window) -> Result<bool, String> {
    let is_max = window.is_maximized().map_err(|e| e.to_string())?;
    if is_max {
        window.unmaximize().map_err(|e| e.to_string())?;
        Ok(false)
    } else {
        window.maximize().map_err(|e| e.to_string())?;
        Ok(true)
    }
}

#[tauri::command]
fn window_close(window: tauri::Window) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

#[tauri::command]
fn window_start_drag(window: tauri::Window) -> Result<(), String> {
    window.start_dragging().map_err(|e| e.to_string())
}

#[tauri::command]
fn window_set_fullscreen(window: tauri::Window, fullscreen: bool) -> Result<(), String> {
    window.set_fullscreen(fullscreen).map_err(|e| e.to_string())
}

fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(((bytes.len() + 2) / 3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((triple >> 6) & 0x3f) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(triple & 0x3f) as usize] as char
        } else {
            '='
        });
    }
    out
}

#[tauri::command]
async fn fetch_artwork_data_url(url: String) -> Result<String, String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") {
        return Err("Only https artwork URLs are allowed".to_string());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client.get(trimmed).send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("Artwork HTTP {}", resp.status()));
    }
    let mime = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.split(';').next().unwrap_or("image/jpeg").trim().to_string())
        .filter(|s| s.starts_with("image/"))
        .unwrap_or_else(|| "image/jpeg".to_string());
    let bytes = resp.bytes().await.map_err(|e| e.to_string())?;
    if bytes.is_empty() || bytes.len() > 2_500_000 {
        return Err("Artwork size out of bounds".to_string());
    }
    Ok(format!("data:{};base64,{}", mime, encode_base64(&bytes)))
}

#[tauri::command]
async fn open_spotify_login(app: AppHandle) -> Result<String, String> {
    open_auth_webview(&app, false)
}

#[tauri::command]
async fn spotify_auth_status(state: State<'_, SpotifyState>) -> Result<AuthStatusPayload, String> {
    Ok(state.status().await)
}

#[tauri::command]
async fn spotify_logout(state: State<'_, SpotifyState>) -> Result<(), String> {
    state.logout().await
}

#[tauri::command]
async fn spotify_me(app: AppHandle, state: State<'_, SpotifyState>) -> Result<SpotifyUser, String> {
    state.fetch_me(&app).await
}

#[tauri::command]
async fn spotify_home(app: AppHandle, state: State<'_, SpotifyState>) -> Result<SpotifyHomeData, String> {
    state.fetch_home(&app).await
}

#[tauri::command]
async fn spotify_explore(app: AppHandle, state: State<'_, SpotifyState>) -> Result<SpotifyExploreFeed, String> {
    state.fetch_explore(&app).await
}

#[tauri::command]
async fn spotify_search(
    app: AppHandle,
    state: State<'_, SpotifyState>,
    query: String,
) -> Result<SpotifySearchResult, String> {
    state.search(&app, &query).await
}

#[tauri::command]
async fn spotify_playlists(app: AppHandle, state: State<'_, SpotifyState>) -> Result<Vec<SpotifyPlaylist>, String> {
    state.fetch_playlists(&app).await
}

#[tauri::command]
async fn spotify_playlist_tracks(
    app: AppHandle,
    state: State<'_, SpotifyState>,
    playlist_id: String,
) -> Result<Vec<SpotifyTrack>, String> {
    state.fetch_playlist_tracks(&app, &playlist_id).await
}

#[tauri::command]
async fn spotify_liked_tracks(app: AppHandle, state: State<'_, SpotifyState>) -> Result<Vec<SpotifyTrack>, String> {
    state.fetch_liked_tracks(&app).await
}

#[tauri::command]
async fn spotify_albums(app: AppHandle, state: State<'_, SpotifyState>) -> Result<Vec<SpotifyAlbum>, String> {
    state.fetch_saved_albums(&app).await
}

#[tauri::command]
async fn spotify_album_detail(
    app: AppHandle,
    state: State<'_, SpotifyState>,
    album_id: String,
) -> Result<SpotifyAlbumDetail, String> {
    state.fetch_album_detail(&app, &album_id).await
}

#[tauri::command]
async fn spotify_artists(app: AppHandle, state: State<'_, SpotifyState>) -> Result<Vec<SpotifyArtist>, String> {
    state.fetch_followed_artists(&app).await
}

#[tauri::command]
async fn spotify_artist_overview(
    app: AppHandle,
    state: State<'_, SpotifyState>,
    artist_id: String,
) -> Result<SpotifyArtistOverview, String> {
    state.fetch_artist_overview(&app, &artist_id).await
}

#[tauri::command]
async fn spotify_create_playlist(
    app: AppHandle,
    state: State<'_, SpotifyState>,
    name: String,
) -> Result<SpotifyPlaylist, String> {
    state.create_playlist(&app, &name).await
}

#[tauri::command]
async fn spotify_import_playlist(
    app: AppHandle,
    state: State<'_, SpotifyState>,
    link: String,
) -> Result<ImportedPlaylistResult, String> {
    state.import_playlist_by_link(&app, &link).await
}

#[tauri::command]
async fn spotify_add_tracks(
    app: AppHandle,
    state: State<'_, SpotifyState>,
    playlist_id: String,
    track_ids: Vec<String>,
) -> Result<AddTracksResult, String> {
    state.add_tracks_deduped(&app, &playlist_id, track_ids).await
}

#[tauri::command]
async fn spotify_remove_track(
    app: AppHandle,
    state: State<'_, SpotifyState>,
    playlist_id: String,
    track_id: String,
) -> Result<(), String> {
    state.remove_track_from_playlist(&app, &playlist_id, &track_id).await
}

#[tauri::command]
async fn spotify_remove_playlist(
    app: AppHandle,
    state: State<'_, SpotifyState>,
    playlist_id: String,
) -> Result<(), String> {
    state.remove_playlist_from_library(&app, &playlist_id).await
}

#[tauri::command]
async fn spotify_toggle_like(
    app: AppHandle,
    state: State<'_, SpotifyState>,
    track_id: String,
    like: bool,
) -> Result<(), String> {
    state.toggle_like(&app, &track_id, like).await
}

#[tauri::command]
async fn spotify_toggle_follow_artist(
    app: AppHandle,
    state: State<'_, SpotifyState>,
    artist_id: String,
    follow: bool,
) -> Result<(), String> {
    state.toggle_follow_artist(&app, &artist_id, follow).await
}

#[tauri::command]
async fn audio_resolve(
    state: State<'_, AudioState>,
    track: TrackQuery,
    quality: String,
) -> Result<ResolvedAudio, String> {
    state.resolve_track(track, quality).await
}

#[tauri::command]
async fn audio_prewarm(
    state: State<'_, AudioState>,
    tracks: Vec<TrackQuery>,
    quality: String,
) -> Result<(), String> {
    state.prewarm_tracks(tracks, quality).await;
    Ok(())
}

#[tauri::command]
async fn audio_invalidate(state: State<'_, AudioState>, track_id: String) -> Result<(), String> {
    state.invalidate_track(&track_id).await;
    Ok(())
}

#[tauri::command]
async fn youtube_search(
    state: State<'_, AudioState>,
    query: String,
) -> Result<Vec<YoutubeSearchTrack>, String> {
    state.search_youtube(&query).await
}

#[tauri::command]
async fn fetch_lyrics(
    state: State<'_, LyricsState>,
    track_id: String,
    title: String,
    artist: String,
    duration_sec: u32,
) -> Result<LyricsResponse, String> {
    state
        .fetch_lyrics(track_id, title, artist, duration_sec)
        .await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(SpotifyState::new())
        .manage(AudioState::new())
        .manage(LyricsState::new())
        .invoke_handler(tauri::generate_handler![
            get_app_status,
            window_minimize,
            window_toggle_maximize,
            window_close,
            window_start_drag,
            window_set_fullscreen,
            fetch_artwork_data_url,
            open_spotify_login,
            spotify_auth_status,
            spotify_logout,
            spotify_me,
            spotify_home,
            spotify_explore,
            spotify_search,
            spotify_playlists,
            spotify_playlist_tracks,
            spotify_liked_tracks,
            spotify_albums,
            spotify_album_detail,
            spotify_artists,
            spotify_artist_overview,
            spotify_create_playlist,
            spotify_import_playlist,
            spotify_add_tracks,
            spotify_remove_track,
            spotify_remove_playlist,
            spotify_toggle_like,
            spotify_toggle_follow_artist,
            audio_resolve,
            audio_prewarm,
            audio_invalidate,
            youtube_search,
            fetch_lyrics,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Vybe SO");
}
