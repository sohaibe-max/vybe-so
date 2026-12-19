import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'

export interface AppStatus {
  appName: string
  version: string
  engine: string
  spotifyConnected: boolean
  spotifyUser: string | null
  spotifyAvatar: string | null
}

export interface SpotifyUser {
  id: string
  displayName: string
  avatarUrl: string | null
}

export interface AuthStatusPayload {
  connected: boolean
  user: SpotifyUser | null
}

export interface SpotifyTrack {
  id: string
  uri: string
  title: string
  artist: string
  artistId: string | null
  album: string
  albumId: string | null
  durationSec: number
  artworkUrl: string | null
}

export interface SpotifyPlaylist {
  id: string
  name: string
  owner: string
  ownerId: string
  description: string | null
  artworkUrl: string | null
  trackCount: number
}

export interface SpotifyAlbum {
  id: string
  name: string
  artist: string
  releaseYear: string
  totalTracks: number
  artworkUrl: string | null
}

export interface SpotifyArtist {
  id: string
  name: string
  genres: string[]
  followers: number
  artworkUrl: string | null
}

export interface SpotifyHomeData {
  recommended: SpotifyTrack[]
  recent: SpotifyTrack[]
}

export interface ExploreItem {
  id: string
  kind: 'playlist' | 'album' | 'artist' | 'track' | string
  title: string
  subtitle: string
  artworkUrl: string | null
  ownerOrArtist: string | null
  uri: string
}

export interface ExploreSection {
  id: string
  title: string
  items: ExploreItem[]
}

export interface SpotifyExploreFeed {
  shortcuts: ExploreItem[]
  sections: ExploreSection[]
}

export interface SpotifySearchResult {
  tracks: SpotifyTrack[]
  albums: SpotifyAlbum[]
  artists: SpotifyArtist[]
  playlists: SpotifyPlaylist[]
}

export interface SpotifyArtistOverview {
  artist: SpotifyArtist
  topTracks: SpotifyTrack[]
  albums: SpotifyAlbum[]
}

export interface SpotifyAlbumDetail {
  album: SpotifyAlbum
  tracks: SpotifyTrack[]
}

export interface AddTracksResult {
  addedCount: number
  skippedDuplicates: number
}

export interface ImportedPlaylistResult {
  playlist: SpotifyPlaylist
  tracks: SpotifyTrack[]
  alreadyInLibrary: boolean
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export async function getAppStatus(): Promise<AppStatus> {
  if (!isTauriRuntime()) {
    return {
      appName: 'Vybe SO',
      version: '1.0.0',
      engine: 'Rust + Tauri v2 (Preview)',
      spotifyConnected: false,
      spotifyUser: null,
      spotifyAvatar: null,
    }
  }
  return invoke<AppStatus>('get_app_status')
}

export async function minimizeWindow(): Promise<void> {
  if (isTauriRuntime()) await invoke('window_minimize')
}

export async function toggleMaximizeWindow(): Promise<boolean> {
  if (!isTauriRuntime()) return false
  return invoke<boolean>('window_toggle_maximize')
}

export async function closeWindow(): Promise<void> {
  if (isTauriRuntime()) await invoke('window_close')
}

export async function startWindowDrag(): Promise<void> {
  if (isTauriRuntime()) await invoke('window_start_drag')
}

export async function setWindowFullscreen(fullscreen: boolean): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('window_set_fullscreen', { fullscreen })
  }
}

export async function fetchArtworkDataUrl(url: string): Promise<string> {
  if (!isTauriRuntime()) return url
  return invoke<string>('fetch_artwork_data_url', { url })
}

export async function openSpotifyLogin(): Promise<string> {
  if (!isTauriRuntime()) return 'preview'
  return invoke<string>('open_spotify_login')
}

export async function spotifyAuthStatus(): Promise<AuthStatusPayload> {
  if (!isTauriRuntime()) return { connected: false, user: null }
  return invoke<AuthStatusPayload>('spotify_auth_status')
}

export async function spotifyLogout(): Promise<void> {
  if (isTauriRuntime()) await invoke('spotify_logout')
}

export async function spotifyHome(): Promise<SpotifyHomeData> {
  return invoke<SpotifyHomeData>('spotify_home')
}

export async function spotifyExplore(): Promise<SpotifyExploreFeed> {
  return invoke<SpotifyExploreFeed>('spotify_explore')
}

export async function spotifySearch(query: string): Promise<SpotifySearchResult> {
  return invoke<SpotifySearchResult>('spotify_search', { query })
}

export async function spotifyPlaylists(): Promise<SpotifyPlaylist[]> {
  return invoke<SpotifyPlaylist[]>('spotify_playlists')
}

export async function spotifyPlaylistTracks(playlistId: string): Promise<SpotifyTrack[]> {
  return invoke<SpotifyTrack[]>('spotify_playlist_tracks', { playlistId })
}

export async function spotifyLikedTracks(): Promise<SpotifyTrack[]> {
  return invoke<SpotifyTrack[]>('spotify_liked_tracks')
}

export async function spotifyAlbums(): Promise<SpotifyAlbum[]> {
  return invoke<SpotifyAlbum[]>('spotify_albums')
}

export async function spotifyAlbumDetail(albumId: string): Promise<SpotifyAlbumDetail> {
  return invoke<SpotifyAlbumDetail>('spotify_album_detail', { albumId })
}

export async function spotifyArtists(): Promise<SpotifyArtist[]> {
  return invoke<SpotifyArtist[]>('spotify_artists')
}

export async function spotifyArtistOverview(artistId: string): Promise<SpotifyArtistOverview> {
  return invoke<SpotifyArtistOverview>('spotify_artist_overview', { artistId })
}

export async function spotifyCreatePlaylist(name: string): Promise<SpotifyPlaylist> {
  return invoke<SpotifyPlaylist>('spotify_create_playlist', { name })
}

export async function spotifyImportPlaylist(link: string): Promise<ImportedPlaylistResult> {
  return invoke<ImportedPlaylistResult>('spotify_import_playlist', { link })
}

export async function spotifyAddTracks(playlistId: string, trackIds: string[]): Promise<AddTracksResult> {
  return invoke<AddTracksResult>('spotify_add_tracks', { playlistId, trackIds })
}

export async function spotifyRemoveTrack(playlistId: string, trackId: string): Promise<void> {
  return invoke('spotify_remove_track', { playlistId, trackId })
}

export async function spotifyRemovePlaylist(playlistId: string): Promise<void> {
  return invoke('spotify_remove_playlist', { playlistId })
}

export async function spotifyToggleLike(trackId: string, like: boolean): Promise<void> {
  return invoke('spotify_toggle_like', { trackId, like })
}

export async function spotifyToggleFollowArtist(artistId: string, follow: boolean): Promise<void> {
  return invoke('spotify_toggle_follow_artist', { artistId, follow })
}

export async function onSpotifyAuthUpdated(
  handler: (payload: AuthStatusPayload) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {}
  return listen<AuthStatusPayload>('spotify-auth-updated', (ev) => {
    handler(ev.payload)
  })
}

export interface TrackQuery {
  id: string
  title: string
  artist: string
  durationSec: number
}

export interface ResolvedAudio {
  trackId: string
  streamUrl: string
  contentType: string
  cached: boolean
}

export interface LyricLine {
  timeSec: number
  text: string
}

export interface LyricsResponse {
  trackId: string
  synced: LyricLine[]
  plain: string | null
  instrumental: boolean
}

export async function spotifyMe(): Promise<SpotifyUser> {
  return invoke<SpotifyUser>('spotify_me')
}

export async function audioResolve(track: TrackQuery, quality: string): Promise<ResolvedAudio> {
  return invoke<ResolvedAudio>('audio_resolve', { track, quality })
}

export async function audioPrewarm(tracks: TrackQuery[], quality: string): Promise<void> {
  if (!isTauriRuntime() || tracks.length === 0) return
  await invoke('audio_prewarm', { tracks, quality })
}

export async function audioInvalidate(trackId: string): Promise<void> {
  if (!isTauriRuntime()) return
  await invoke('audio_invalidate', { trackId })
}

export interface YoutubeSearchTrack {
  id: string
  title: string
  artist: string
  album: string
  durationSec: number
  artworkUrl: string
}

export async function youtubeSearch(query: string): Promise<YoutubeSearchTrack[]> {
  if (!isTauriRuntime()) return []
  return invoke<YoutubeSearchTrack[]>('youtube_search', { query })
}

export async function fetchLyrics(
  trackId: string,
  title: string,
  artist: string,
  durationSec: number,
): Promise<LyricsResponse> {
  return invoke<LyricsResponse>('fetch_lyrics', { trackId, title, artist, durationSec })
}

export async function onSpotifyAuthError(handler: (message: string) => void): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {}
  return listen<string>('spotify-auth-error', (ev) => {
    handler(ev.payload)
  })
}
