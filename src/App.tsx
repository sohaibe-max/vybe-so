import { HugeiconsIcon } from '@hugeicons/react'
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  FavouriteIcon,
  MoreHorizontalIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PlusSignIcon,
  PreviousIcon,
  RepeatIcon,
  Search01Icon,
  Settings01Icon,
  ShuffleIcon,
  SidebarLeftIcon,
  SpotifyIcon,
  VolumeHighIcon,
  VolumeMute01Icon,
} from '@hugeicons/core-free-icons'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { GlassButton } from '@/components/liquid-glass'
import { Checkbox } from '@/components/liquid-glass/controls/Checkbox'
import { RangeSlider } from '@/components/liquid-glass/controls/RangeSlider'
import { Switch } from '@/components/liquid-glass/controls/Switch'
import {
  createDialogController,
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog'
import {
  GlassDropdownMenu,
  GlassDropdownMenuContent,
  GlassDropdownMenuItem,
  GlassDropdownMenuSeparator,
  GlassDropdownMenuTrigger,
} from '@/components/liquid-glass/glass-dropdown-menu'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { GlassToaster, toast } from '@/components/liquid-glass/glass-toast'
import {
  CinemaMode,
  CINEMA_EFFECT_ORDER,
  CINEMA_LYRIC_STYLE_ORDER,
  type CinemaEffectMode,
  type CinemaLyricStyle,
} from '@/components/CinemaMode'
import { LiquidSegmentedCapsule } from '@/components/LiquidSegmentedCapsule'
import { LiquidVerticalNav } from '@/components/LiquidVerticalNav'
import {
  formatDuration,
  INITIAL_PLAYLISTS,
  INITIAL_TRACKS,
  type Playlist,
  type Track,
} from '@/data/demoLibrary'
import {
  audioInvalidate,
  audioPrewarm,
  audioResolve,
  closeWindow,
  fetchLyrics,
  getAppStatus,
  isTauriRuntime,
  minimizeWindow,
  onSpotifyAuthError,
  onSpotifyAuthUpdated,
  openSpotifyLogin,
  spotifyAddTracks,
  spotifyAlbumDetail,
  spotifyAlbums,
  spotifyArtistOverview,
  spotifyArtists,
  spotifyCreatePlaylist,
  spotifyExplore,
  spotifyHome,
  spotifyImportPlaylist,
  spotifyLikedTracks,
  spotifyLogout,
  spotifyMe,
  spotifyPlaylists,
  spotifyPlaylistTracks,
  spotifyRemovePlaylist,
  spotifyRemoveTrack,
  spotifySearch,
  spotifyToggleFollowArtist,
  spotifyToggleLike,
  startWindowDrag,
  toggleMaximizeWindow,
  youtubeSearch,
  type AppStatus,
  type ExploreItem,
  type LyricsResponse,
  type SpotifyAlbum,
  type SpotifyAlbumDetail,
  type SpotifyArtist,
  type SpotifyArtistOverview,
  type SpotifyExploreFeed,
  type SpotifyPlaylist,
  type SpotifySearchResult,
  type SpotifyTrack,
  type YoutubeSearchTrack,
} from '@/lib/tauri'

type NavSection = 'home' | 'explore' | 'library' | 'playlists' | 'artist' | 'album' | 'settings'
type HomeTab = 'now_playing' | 'recommended' | 'recent'
type LibrarySubTab = 'liked' | 'albums' | 'artists'
type RightViewTab = 'up_next' | 'lyrics'
type SpeedMode = 'normal' | 'slowed' | 'sped_up'

const SPEED_MODES: { id: SpeedMode; label: string; rate: number; preservesPitch: boolean }[] = [
  { id: 'normal', label: 'Normal', rate: 1.0, preservesPitch: true },
  { id: 'slowed', label: 'Slowed', rate: 0.85, preservesPitch: false },
  { id: 'sped_up', label: 'Sped Up', rate: 1.15, preservesPitch: false },
]

const WAVEFORM_BARS = [
  24, 38, 28, 52, 68, 44, 30, 56, 78, 62, 40, 26, 48, 72, 86, 64, 42, 34, 58, 80,
  92, 70, 48, 36, 62, 84, 74, 50, 32, 46, 68, 88, 76, 54, 38, 28, 52, 74, 60, 42,
  30, 48, 64, 52, 36, 26, 44, 58, 46, 32, 24, 38, 30, 22, 28, 18,
]

const EARTHY_PALETTES: [string, string, string, string][] = [
  ['#8da393', '#c89b7e', '#e5d4c1', '#6e8173'],
  ['#b59e88', '#83988a', '#dfd6c9', '#9b775f'],
  ['#7e9587', '#d1bfa9', '#ece6dc', '#5f7367'],
  ['#a4866f', '#8ea292', '#e7dfd4', '#6c7c6f'],
  ['#97a99b', '#c6a78c', '#ede8df', '#76867a'],
  ['#76887c', '#b7896d', '#e0d3c3', '#5a685e'],
]

function paletteForId(id: string): [string, string, string, string] {
  let hash = 0
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  return EARTHY_PALETTES[hash % EARTHY_PALETTES.length]
}

interface UiTrack extends Track {
  artistId?: string | null
  albumId?: string | null
}

function fromSpotifyTrack(t: SpotifyTrack): UiTrack {
  return {
    id: t.id,
    title: t.title,
    artist: t.artist,
    artistId: t.artistId,
    album: t.album,
    albumId: t.albumId,
    durationSec: t.durationSec,
    artworkUrl: t.artworkUrl ?? undefined,
    palette: paletteForId(t.id),
  }
}

function fromYoutubeTrack(t: YoutubeSearchTrack): UiTrack {
  return {
    id: t.id,
    title: t.title,
    artist: t.artist,
    album: t.album,
    durationSec: t.durationSec,
    artworkUrl: t.artworkUrl,
    palette: paletteForId(t.id),
  }
}

interface UiPlaylist extends Playlist {
  artworkUrl?: string | null
  remoteCount?: number
  tracksLoaded?: boolean
}

function OrganicCoverArt({
  track,
  className = 'size-full',
}: {
  track: { id: string; title: string; artworkUrl?: string; palette: [string, string, string, string] }
  className?: string
}) {
  if (track.artworkUrl) {
    return (
      <img
        src={track.artworkUrl}
        alt={track.title}
        loading="lazy"
        decoding="async"
        className={`${className} object-cover`}
        draggable={false}
      />
    )
  }
  const [c1, c2, c3, c4] = track.palette
  const seed = track.id.charCodeAt(track.id.length - 1) % 3
  return (
    <svg
      viewBox="0 0 220 220"
      preserveAspectRatio="xMidYMid slice"
      className={className}
      aria-hidden
    >
      <defs>
        <linearGradient id={`bg-${track.id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={c3} />
          <stop offset="100%" stopColor="#efe9df" />
        </linearGradient>
      </defs>
      <rect width="220" height="220" fill={`url(#bg-${track.id})`} />
      <path
        d={
          seed === 0
            ? 'M -20 40 C 35 15, 95 65, 130 20 C 175 -15, 210 25, 240 55 L 240 -20 L -20 -20 Z'
            : 'M -10 80 C 45 20, 120 90, 180 35 C 210 10, 235 40, 240 60 L 240 -20 L -20 -20 Z'
        }
        fill={c1}
        opacity="0.78"
      />
      <ellipse cx={seed === 1 ? 65 : 152} cy={seed === 2 ? 78 : 92} rx="86" ry="64" fill={c2} opacity="0.62" />
      <path
        d="M -20 155 C 40 115, 95 185, 155 135 C 190 105, 215 130, 240 148 L 240 240 L -20 240 Z"
        fill={c4}
        opacity="0.72"
      />
      <ellipse cx={seed === 0 ? 52 : 145} cy={seed === 0 ? 174 : 168} rx="78" ry="52" fill={c2} opacity="0.58" />
      <circle cx={112} cy={106} r="36" fill="#f7f2ea" opacity="0.55" />
    </svg>
  )
}

const RECENT_HISTORY_KEY = 'neonmusic.recent.v1'
const PREFS_KEY = 'neonmusic.prefs.v1'

interface UserPrefs {
  volume: number
  muted: boolean
  audioQuality: string
  prewarmEnabled: boolean
  hardwareMediaKeys: boolean
  shuffle: boolean
  repeat: boolean
  speedMode: SpeedMode
  sidebarOpen: boolean
  cinemaEffect: CinemaEffectMode
  cinemaLyricStyle: CinemaLyricStyle
  darkMode: boolean
}

const DEFAULT_PREFS: UserPrefs = {
  volume: 78,
  muted: false,
  audioQuality: 'high',
  prewarmEnabled: true,
  hardwareMediaKeys: true,
  shuffle: false,
  repeat: false,
  speedMode: 'normal',
  sidebarOpen: true,
  cinemaEffect: 'fluid',
  cinemaLyricStyle: 'apple',
  darkMode: false,
}

function loadPersistedPrefs(): UserPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY)
    if (!raw) return DEFAULT_PREFS
    const p = JSON.parse(raw) as Partial<UserPrefs>
    return {
      volume: typeof p.volume === 'number' ? Math.max(0, Math.min(100, p.volume)) : DEFAULT_PREFS.volume,
      muted: typeof p.muted === 'boolean' ? p.muted : DEFAULT_PREFS.muted,
      audioQuality: p.audioQuality === 'low' || p.audioQuality === 'standard' || p.audioQuality === 'high' ? p.audioQuality : DEFAULT_PREFS.audioQuality,
      prewarmEnabled: typeof p.prewarmEnabled === 'boolean' ? p.prewarmEnabled : DEFAULT_PREFS.prewarmEnabled,
      hardwareMediaKeys: typeof p.hardwareMediaKeys === 'boolean' ? p.hardwareMediaKeys : DEFAULT_PREFS.hardwareMediaKeys,
      shuffle: typeof p.shuffle === 'boolean' ? p.shuffle : DEFAULT_PREFS.shuffle,
      repeat: typeof p.repeat === 'boolean' ? p.repeat : DEFAULT_PREFS.repeat,
      speedMode: p.speedMode === 'normal' || p.speedMode === 'slowed' || p.speedMode === 'sped_up' ? p.speedMode : DEFAULT_PREFS.speedMode,
      sidebarOpen: typeof p.sidebarOpen === 'boolean' ? p.sidebarOpen : DEFAULT_PREFS.sidebarOpen,
      cinemaEffect:
        p.cinemaEffect === 'fluid' || p.cinemaEffect === 'water' || p.cinemaEffect === 'ribbon'
          ? p.cinemaEffect
          : DEFAULT_PREFS.cinemaEffect,
      cinemaLyricStyle:
        p.cinemaLyricStyle === 'apple' ||
        p.cinemaLyricStyle === 'karaoke' ||
        p.cinemaLyricStyle === 'center' ||
        p.cinemaLyricStyle === 'editorial' ||
        p.cinemaLyricStyle === 'kinetic'
          ? p.cinemaLyricStyle
          : DEFAULT_PREFS.cinemaLyricStyle,
      darkMode: typeof p.darkMode === 'boolean' ? p.darkMode : DEFAULT_PREFS.darkMode,
    }
  } catch {
    return DEFAULT_PREFS
  }
}

function loadPersistedRecent(): UiTrack[] {
  try {
    const raw = window.localStorage.getItem(RECENT_HISTORY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((t): t is UiTrack => Boolean(t && typeof t.id === 'string' && typeof t.title === 'string'))
  } catch {
    return []
  }
}

function savePersistedRecent(tracks: UiTrack[]) {
  try {
    window.localStorage.setItem(RECENT_HISTORY_KEY, JSON.stringify(tracks.slice(0, 50)))
  } catch {}
}

export default function App() {
  const [status, setStatus] = useState<AppStatus | null>(null)
  const [spotifyConnected, setSpotifyConnected] = useState(false)
  const [spotifyUser, setSpotifyUser] = useState<string | null>(null)
  const [spotifyAvatar, setSpotifyAvatar] = useState<string | null>(null)
  const [syncingLibrary, setSyncingLibrary] = useState(false)
  const wasConnectedRef = useRef(false)
  const queueSeededRef = useRef(false)
  const syncInFlightRef = useRef(false)

  const [initialPrefs] = useState<UserPrefs>(() => loadPersistedPrefs())

  const [section, setSection] = useState<NavSection>('home')
  const [homeTab, setHomeTab] = useState<HomeTab>('now_playing')
  const [librarySubTab, setLibrarySubTab] = useState<LibrarySubTab>('liked')
  const [rightViewTab, setRightViewTab] = useState<RightViewTab>('up_next')
  const [speedMode, setSpeedMode] = useState<SpeedMode>(initialPrefs.speedMode)
  const [activePlaylistId, setActivePlaylistId] = useState<string>(INITIAL_PLAYLISTS[0].id)
  const [sidebarOpen, setSidebarOpen] = useState(initialPrefs.sidebarOpen)
  const [searchQuery, setSearchQuery] = useState('')
  const [isMaximized, setIsMaximized] = useState(false)
  const [navHistory, setNavHistory] = useState<NavSection[]>(['home'])
  const [historyIdx, setHistoryIdx] = useState(0)

  // Track registry + live Spotify state (hydrates real persisted Recently Played history immediately)
  const [persistedRecentInit] = useState<UiTrack[]>(() => loadPersistedRecent())
  const [trackMap, setTrackMap] = useState<Map<string, UiTrack>>(() => {
    const map = new Map<string, UiTrack>(INITIAL_TRACKS.map((t) => [t.id, t]))
    for (const t of persistedRecentInit) map.set(t.id, t)
    return map
  })
  const [recommendedIds, setRecommendedIds] = useState<string[]>(() => INITIAL_TRACKS.map((t) => t.id))
  const [recentIds, setRecentIds] = useState<string[]>(() =>
    persistedRecentInit.length > 0
      ? persistedRecentInit.map((t) => t.id)
      : [...INITIAL_TRACKS].reverse().map((t) => t.id),
  )
  const [likedOrder, setLikedOrder] = useState<string[]>(['trk-1', 'trk-3', 'trk-6'])
  const [likedIds, setLikedIds] = useState<Set<string>>(() => new Set(['trk-1', 'trk-3', 'trk-6']))
  const [playlists, setPlaylists] = useState<UiPlaylist[]>(INITIAL_PLAYLISTS)
  const [albums, setAlbums] = useState<SpotifyAlbum[]>([])
  const [artists, setArtists] = useState<SpotifyArtist[]>([])

  const [loadingPlaylistId, setLoadingPlaylistId] = useState<string | null>(null)
  const [searchSource, setSearchSource] = useState<'spotify' | 'youtube'>('spotify')
  const [searchResult, setSearchResult] = useState<SpotifySearchResult | null>(null)
  const [ytSearchTracks, setYtSearchTracks] = useState<UiTrack[]>([])
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [artistOverview, setArtistOverview] = useState<SpotifyArtistOverview | null>(null)
  const [albumDetail, setAlbumDetail] = useState<SpotifyAlbumDetail | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [browsedPlaylist, setBrowsedPlaylist] = useState<{ playlist: SpotifyPlaylist; tracks: UiTrack[] } | null>(null)
  const [exploreFeed, setExploreFeed] = useState<SpotifyExploreFeed | null>(null)
  const [loadingExplore, setLoadingExplore] = useState(false)
  const [expandedShelfIds, setExpandedShelfIds] = useState<Set<string>>(() => new Set())
  const [togglingFollowId, setTogglingFollowId] = useState<string | null>(null)
  const sidebarSearchInputRef = useRef<HTMLInputElement | null>(null)
  const exploreSearchInputRef = useRef<HTMLInputElement | null>(null)
  const searchEpochRef = useRef<number>(0)

  // Real Rust audio streaming + LRCLib synced lyrics state
  const [queueIds, setQueueIds] = useState<string[]>(() => INITIAL_TRACKS.map((t) => t.id))
  const [currentIndex, setCurrentIndex] = useState<number>(0)
  const [isPlaying, setIsPlaying] = useState<boolean>(false)
  const [audioLoading, setAudioLoading] = useState<boolean>(false)
  const [realDurationSec, setRealDurationSec] = useState<number | null>(null)
  const [shuffle, setShuffle] = useState<boolean>(initialPrefs.shuffle)
  const [repeat, setRepeat] = useState<boolean>(initialPrefs.repeat)
  const [progressSec, setProgressSec] = useState<number>(0)
  const [volume, setVolume] = useState<number>(initialPrefs.volume)
  const [muted, setMuted] = useState<boolean>(initialPrefs.muted)
  const [showVolumeBar, setShowVolumeBar] = useState<boolean>(false)
  const [lyricsData, setLyricsData] = useState<LyricsResponse | null>(null)
  const [lyricsLoading, setLyricsLoading] = useState<boolean>(false)

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const loadedKeyRef = useRef<string | null>(null)
  const playEpochRef = useRef<number>(0)
  const retriedTrackRef = useRef<string | null>(null)
  const lastTimeUpdateRef = useRef<number>(0)
  const activeLyricRef = useRef<HTMLButtonElement | null>(null)
  const hoverPrewarmTimerRef = useRef<number | null>(null)

  const [audioQuality, setAudioQuality] = useState<string>(initialPrefs.audioQuality)
  const [prewarmEnabled, setPrewarmEnabled] = useState<boolean>(initialPrefs.prewarmEnabled)
  const [dedupeGuard, setDedupeGuard] = useState<boolean>(true)
  const [hardwareMediaKeys, setHardwareMediaKeys] = useState<boolean>(initialPrefs.hardwareMediaKeys)
  const [cinemaMode, setCinemaMode] = useState<boolean>(false)
  const [cinemaEffect, setCinemaEffect] = useState<CinemaEffectMode>(initialPrefs.cinemaEffect)
  const [cinemaLyricStyle, setCinemaLyricStyle] = useState<CinemaLyricStyle>(initialPrefs.cinemaLyricStyle)
  const [darkMode, setDarkMode] = useState<boolean>(initialPrefs.darkMode)
  const uiTheme: 'light' | 'dark' = darkMode ? 'dark' : 'light'

  // Sync Tailwind .dark root class so bilalgursen/liquid-glass components natively switch to Dark Liquid Glass
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode)
    document.documentElement.style.colorScheme = darkMode ? 'dark' : 'light'
  }, [darkMode])

  const cycleCinemaEffect = useCallback(() => {
    setCinemaEffect((prev) => {
      const idx = CINEMA_EFFECT_ORDER.indexOf(prev)
      return CINEMA_EFFECT_ORDER[(idx + 1) % CINEMA_EFFECT_ORDER.length]
    })
  }, [])

  const cycleCinemaLyricStyle = useCallback(() => {
    setCinemaLyricStyle((prev) => {
      const idx = CINEMA_LYRIC_STYLE_ORDER.indexOf(prev)
      return CINEMA_LYRIC_STYLE_ORDER[(idx + 1) % CINEMA_LYRIC_STYLE_ORDER.length]
    })
  }, [])

  // Persist user preferences cleanly across restarts
  useEffect(() => {
    try {
      const prefs: UserPrefs = {
        volume,
        muted,
        audioQuality,
        prewarmEnabled,
        hardwareMediaKeys,
        shuffle,
        repeat,
        speedMode,
        sidebarOpen,
        cinemaEffect,
        cinemaLyricStyle,
        darkMode,
      }
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
    } catch {}
  }, [volume, muted, audioQuality, prewarmEnabled, hardwareMediaKeys, shuffle, repeat, speedMode, sidebarOpen, cinemaEffect, cinemaLyricStyle, darkMode])

  const scheduleHoverPrewarm = useCallback(
    (track: UiTrack) => {
      if (!prewarmEnabled || !isTauriRuntime()) return
      if (hoverPrewarmTimerRef.current) window.clearTimeout(hoverPrewarmTimerRef.current)
      hoverPrewarmTimerRef.current = window.setTimeout(() => {
        void audioPrewarm(
          [{ id: track.id, title: track.title, artist: track.artist, durationSec: track.durationSec }],
          audioQuality,
        ).catch(() => {})
      }, 90)
    },
    [prewarmEnabled, audioQuality],
  )

  const [createPlaylistDialog] = useState(() => createDialogController())
  const [addToPlaylistDialog] = useState(() => createDialogController())
  const [removePlaylistDialog] = useState(() => createDialogController())
  const [pendingTrackForPlaylist, setPendingTrackForPlaylist] = useState<UiTrack | null>(null)
  const [removingPlaylist, setRemovingPlaylist] = useState(false)
  const [importingPlaylist, setImportingPlaylist] = useState(false)

  const recordRecentlyPlayed = useCallback((track: UiTrack) => {
    if (!track || track.id.startsWith('trk-')) return
    setTrackMap((prev) => {
      if (prev.has(track.id)) return prev
      const next = new Map(prev)
      next.set(track.id, track)
      return next
    })
    setRecentIds((prev) => {
      const next = [track.id, ...prev.filter((id) => id !== track.id && !id.startsWith('trk-'))].slice(0, 50)
      const persisted = loadPersistedRecent()
      const merged = [track, ...persisted.filter((t) => t.id !== track.id)].slice(0, 50)
      savePersistedRecent(merged)
      return next
    })
  }, [])

  const registerTracks = useCallback((items: UiTrack[]) => {
    if (items.length === 0) return
    setTrackMap((prev) => {
      const next = new Map(prev)
      for (const item of items) next.set(item.id, item)
      return next
    })
  }, [])

  const syncSpotifyLibrary = useCallback(async () => {
    if (syncInFlightRef.current) return
    syncInFlightRef.current = true
    setSyncingLibrary(true)
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
    try {
      const incomingTracks: UiTrack[] = []
      let anySuccess = false

      // Refresh real Spotify display name & avatar first
      try {
        const me = await spotifyMe()
        if (me.displayName) setSpotifyUser(me.displayName)
        if (me.avatarUrl) setSpotifyAvatar(me.avatarUrl)
      } catch {}

      // Gentle sequential sync with 250ms pacing to avoid Spotify Web Player 429 bursts
      try {
        const pls = await spotifyPlaylists()
        if (pls.length > 0) {
          setPlaylists((prev) =>
            pls.map((p) => {
              const existing = prev.find((old) => old.id === p.id)
              return {
                id: p.id,
                name: p.name,
                owner: p.owner,
                trackIds: existing?.tracksLoaded ? existing.trackIds : [],
                artworkUrl: p.artworkUrl ?? existing?.artworkUrl,
                remoteCount: p.trackCount || existing?.remoteCount,
                tracksLoaded: Boolean(existing?.tracksLoaded),
              }
            }),
          )
          setActivePlaylistId((cur) => (pls.some((p) => p.id === cur) ? cur : pls[0].id))
          anySuccess = true
        }
      } catch {}

      await pause(250)

      try {
        const likedRaw = await spotifyLikedTracks()
        const liked = likedRaw.map(fromSpotifyTrack)
        incomingTracks.push(...liked)
        const ids = liked.map((t) => t.id)
        setLikedOrder(ids)
        setLikedIds(new Set(ids))
        if (liked.length > 0) anySuccess = true
      } catch {}

      await pause(250)

      try {
        const home = await spotifyHome()
        const rec = home.recommended.map(fromSpotifyTrack)
        const rct = home.recent.map(fromSpotifyTrack)
        incomingTracks.push(...rec, ...rct)
        if (rec.length > 0) {
          setRecommendedIds(rec.map((t) => t.id))
          anySuccess = true
        }
        if (rct.length > 0) {
          const saved = loadPersistedRecent()
          if (saved.length > 0) {
            incomingTracks.push(...saved)
            const savedIds = saved.map((t) => t.id)
            const mergedIds = [...savedIds, ...rct.map((t) => t.id).filter((id) => !savedIds.includes(id))].slice(0, 50)
            setRecentIds(mergedIds)
          } else {
            setRecentIds(rct.map((t) => t.id))
          }
          anySuccess = true
        }
        if (!queueSeededRef.current) {
          const savedSeed = loadPersistedRecent()
          const seedQueue = savedSeed.length > 0 ? savedSeed : rct.length > 0 ? rct : rec
          if (seedQueue.length > 0) {
            queueSeededRef.current = true
            setQueueIds(seedQueue.map((t) => t.id))
            setCurrentIndex(0)
            setProgressSec(0)
          }
        }
      } catch {}

      await pause(250)

      try {
        const albs = await spotifyAlbums()
        setAlbums(albs)
        if (albs.length > 0) anySuccess = true
      } catch {}

      await pause(250)

      try {
        const arts = await spotifyArtists()
        setArtists(arts)
        if (arts.length > 0) anySuccess = true
      } catch {}

      await pause(200)

      try {
        const exp = await spotifyExplore()
        if (exp.shortcuts.length > 0 || exp.sections.length > 0) {
          setExploreFeed(exp)
          anySuccess = true
        }
      } catch {}

      registerTracks(incomingTracks)
      if (!anySuccess && incomingTracks.length === 0) {
        toast.info('Spotify rate limit active', {
          description: 'Wait a few seconds then click your profile name to refresh.',
        })
      }
    } catch (err) {
      toast.error('Spotify sync failed', { description: String(err) })
    } finally {
      syncInFlightRef.current = false
      setSyncingLibrary(false)
    }
  }, [registerTracks])

  useEffect(() => {
    let unlisten: (() => void) | null = null
    let unlistenErr: (() => void) | null = null
    void getAppStatus()
      .then((s) => {
        setStatus(s)
        setSpotifyConnected(s.spotifyConnected)
        wasConnectedRef.current = s.spotifyConnected
        setSpotifyUser(s.spotifyUser)
        setSpotifyAvatar(s.spotifyAvatar)
        if (s.spotifyConnected) {
          void syncSpotifyLibrary()
        }
      })
      .catch(() => {})

    void onSpotifyAuthUpdated((payload) => {
      const alreadyConnected = wasConnectedRef.current
      wasConnectedRef.current = payload.connected
      setSpotifyConnected(payload.connected)
      if (payload.user?.displayName) setSpotifyUser(payload.user.displayName)
      if (payload.user?.avatarUrl) setSpotifyAvatar(payload.user.avatarUrl)

      // Silent 1-hour background token refresh when already signed in: DO NOT toast or wipe/re-sync playlists!
      if (payload.connected && !alreadyConnected) {
        toast.success('Connected to Spotify', {
          description: payload.user ? `Welcome, ${payload.user.displayName}` : 'Syncing your library…',
        })
        void syncSpotifyLibrary()
      }
    }).then((fn) => {
      unlisten = fn
    })

    void onSpotifyAuthError((msg) => {
      toast.error('Spotify sign-in issue', { description: msg })
    }).then((fn) => {
      unlistenErr = fn
    })

    return () => {
      if (unlisten) unlisten()
      if (unlistenErr) unlistenErr()
    }
  }, [syncSpotifyLibrary])

  // Lazy-load selected Spotify playlist tracks when opened
  useEffect(() => {
    if (!spotifyConnected || section !== 'playlists') return
    const pl = playlists.find((p) => p.id === activePlaylistId)
    if (!pl || pl.tracksLoaded) return
    let cancelled = false
    setLoadingPlaylistId(pl.id)
    void spotifyPlaylistTracks(pl.id)
      .then((items) => {
        if (cancelled) return
        const mapped = items.map(fromSpotifyTrack)
        registerTracks(mapped)
        const ids = mapped.map((t) => t.id)
        setPlaylists((prev) =>
          prev.map((p) =>
            p.id === pl.id ? { ...p, trackIds: ids, remoteCount: ids.length, tracksLoaded: true } : p,
          ),
        )
      })
      .catch((err) => {
        if (!cancelled) toast.error('Could not load playlist', { description: String(err) })
      })
      .finally(() => {
        if (!cancelled) setLoadingPlaylistId(null)
      })
    return () => {
      cancelled = true
    }
  }, [spotifyConnected, section, activePlaylistId, playlists, registerTracks])

  // Live global search (Spotify 100M+ catalog OR direct YouTube audio search)
  const searchTimerRef = useRef<number | null>(null)
  const runGlobalSearch = useCallback(
    (rawQuery: string, source: 'spotify' | 'youtube') => {
      const q = rawQuery.trim()
      if (q.length < 2) {
        setSearchResult(null)
        setYtSearchTracks([])
        setSearchError(null)
        setSearching(false)
        return
      }
      const epoch = ++searchEpochRef.current
      setSearching(true)
      setSearchError(null)

      const useYoutube = source === 'youtube' || !spotifyConnected
      if (useYoutube) {
        void youtubeSearch(q)
          .then((items) => {
            if (epoch !== searchEpochRef.current) return
            const mapped = items.map(fromYoutubeTrack)
            setYtSearchTracks(mapped)
            registerTracks(mapped)
          })
          .catch((err) => {
            if (epoch !== searchEpochRef.current) return
            setSearchError(String(err))
          })
          .finally(() => {
            if (epoch === searchEpochRef.current) setSearching(false)
          })
      } else {
        void spotifySearch(q)
          .then((res) => {
            if (epoch !== searchEpochRef.current) return
            setSearchResult(res)
            registerTracks(res.tracks.map(fromSpotifyTrack))
          })
          .catch((err) => {
            if (epoch !== searchEpochRef.current) return
            setSearchError(String(err))
          })
          .finally(() => {
            if (epoch === searchEpochRef.current) setSearching(false)
          })
      }
    },
    [spotifyConnected, registerTracks],
  )

  const isSpotifyPlaylistLink =
    searchQuery.includes('open.spotify.com/playlist/') || searchQuery.includes('spotify:playlist:')

  useEffect(() => {
    const q = searchQuery.trim()
    if (q.length < 2 || isSpotifyPlaylistLink) {
      setSearchResult(null)
      setYtSearchTracks([])
      setSearchError(null)
      setSearching(false)
      return
    }
    if (searchTimerRef.current) window.clearTimeout(searchTimerRef.current)
    setSearching(true)
    const delay = searchSource === 'youtube' ? 420 : 260
    searchTimerRef.current = window.setTimeout(() => {
      runGlobalSearch(q, searchSource)
    }, delay)

    return () => {
      if (searchTimerRef.current) window.clearTimeout(searchTimerRef.current)
    }
  }, [searchQuery, searchSource, runGlobalSearch])

  const allLocalTracks = useMemo(() => Array.from(trackMap.values()), [trackMap])
  const currentTrack: UiTrack = trackMap.get(queueIds[currentIndex] ?? '') ?? INITIAL_TRACKS[0]
  const activePlaylist = playlists.find((p) => p.id === activePlaylistId) ?? playlists[0]

  const navigateTo = (next: NavSection) => {
    setSection(next)
    setNavHistory((prev) => {
      const sliced = prev.slice(0, historyIdx + 1)
      if (sliced[sliced.length - 1] === next) return sliced
      const updated = [...sliced, next]
      setHistoryIdx(updated.length - 1)
      return updated
    })
  }

  const goBack = () => {
    if (historyIdx <= 0) return
    const nextIdx = historyIdx - 1
    setHistoryIdx(nextIdx)
    setSection(navHistory[nextIdx])
  }

  const goForward = () => {
    if (historyIdx >= navHistory.length - 1) return
    const nextIdx = historyIdx + 1
    setHistoryIdx(nextIdx)
    setSection(navHistory[nextIdx])
  }

  const openArtist = async (artistId: string) => {
    if (!spotifyConnected) return
    setSearchQuery('')
    navigateTo('artist')
    setLoadingDetail(true)
    try {
      const data = await spotifyArtistOverview(artistId)
      setArtistOverview(data)
      registerTracks(data.topTracks.map(fromSpotifyTrack))
    } catch (err) {
      toast.error('Could not load artist', { description: String(err) })
    } finally {
      setLoadingDetail(false)
    }
  }

  const openAlbum = async (albumId: string) => {
    if (!spotifyConnected) return
    setSearchQuery('')
    navigateTo('album')
    setLoadingDetail(true)
    try {
      const data = await spotifyAlbumDetail(albumId)
      setAlbumDetail(data)
      registerTracks(data.tracks.map(fromSpotifyTrack))
    } catch (err) {
      toast.error('Could not load album', { description: String(err) })
    } finally {
      setLoadingDetail(false)
    }
  }

  // Lazy-fetch personalized Explore shelves if user opens Explore before initial sync finished
  useEffect(() => {
    if (!spotifyConnected || section !== 'explore' || exploreFeed || loadingExplore) return
    let cancelled = false
    setLoadingExplore(true)
    void spotifyExplore()
      .then((exp) => {
        if (!cancelled) setExploreFeed(exp)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingExplore(false)
      })
    return () => {
      cancelled = true
    }
  }, [spotifyConnected, section, exploreFeed, loadingExplore])

  const followedArtistIds = useMemo(() => new Set(artists.map((a) => a.id)), [artists])

  const toggleFollowArtist = async (artist: SpotifyArtist) => {
    if (!spotifyConnected) {
      toast.info('Connect Spotify first to save favorite artists')
      return
    }
    const wasFollowed = followedArtistIds.has(artist.id)
    const nextFollow = !wasFollowed
    setTogglingFollowId(artist.id)

    // Optimistic update for Library -> Artists & Explore -> Your favorite artists
    setArtists((prev) =>
      nextFollow
        ? [artist, ...prev.filter((a) => a.id !== artist.id)]
        : prev.filter((a) => a.id !== artist.id),
    )

    setExploreFeed((prev) => {
      if (!prev) return prev
      const favItem: ExploreItem = {
        id: artist.id,
        kind: 'artist',
        title: artist.name,
        subtitle: 'Favorite Artist',
        artworkUrl: artist.artworkUrl,
        ownerOrArtist: null,
        uri: `spotify:artist:${artist.id}`,
      }
      const nextSections = prev.sections.map((sec) => {
        if (!sec.title.toLowerCase().includes('favorite artist')) return sec
        const nextItems = nextFollow
          ? [favItem, ...sec.items.filter((it) => it.id !== artist.id)]
          : sec.items.filter((it) => it.id !== artist.id)
        return { ...sec, items: nextItems }
      })
      const hasFavSection = nextSections.some((s) => s.title.toLowerCase().includes('favorite artist'))
      if (nextFollow && !hasFavSection) {
        nextSections.unshift({
          id: 'your-favorite-artists',
          title: 'Your favorite artists',
          items: [favItem],
        })
      }
      return { ...prev, sections: nextSections }
    })

    try {
      await spotifyToggleFollowArtist(artist.id, nextFollow)
      if (nextFollow) {
        toast.success('Added to Favorite Artists', {
          description: `${artist.name} now appears in Explore & Library`,
        })
      } else {
        toast('Removed from Favorite Artists', { description: artist.name })
      }
      // Quietly refresh Explore shelves in background to personalize around updated favorites
      void spotifyExplore()
        .then((fresh) => {
          if (fresh.shortcuts.length > 0 || fresh.sections.length > 0) setExploreFeed(fresh)
        })
        .catch(() => {})
    } catch (err) {
      // Rollback on failure
      setArtists((prev) =>
        wasFollowed
          ? [artist, ...prev.filter((a) => a.id !== artist.id)]
          : prev.filter((a) => a.id !== artist.id),
      )
      toast.error('Could not update Favorite Artists', { description: String(err) })
    } finally {
      setTogglingFollowId(null)
    }
  }

  const openExploreItem = (item: ExploreItem) => {
    if (item.kind === 'artist') {
      void openArtist(item.id)
    } else if (item.kind === 'album') {
      void openAlbum(item.id)
    } else if (item.kind === 'playlist') {
      void openPublicPlaylist({
        id: item.id,
        name: item.title,
        owner: item.ownerOrArtist ?? 'Spotify',
        ownerId: '',
        description: item.subtitle,
        artworkUrl: item.artworkUrl,
        trackCount: 0,
      })
    } else if (item.kind === 'track') {
      const tr: UiTrack = {
        id: item.id,
        title: item.title,
        artist: item.ownerOrArtist ?? item.subtitle,
        album: '',
        durationSec: 210,
        artworkUrl: item.artworkUrl ?? undefined,
        palette: paletteForId(item.id),
      }
      playTrackFromList(tr, [tr.id])
    }
  }

  const playExploreItemDirectly = async (item: ExploreItem) => {
    try {
      if (item.kind === 'track') {
        openExploreItem(item)
        return
      }
      if (item.kind === 'playlist') {
        const items = await spotifyPlaylistTracks(item.id)
        const mapped = items.map(fromSpotifyTrack)
        if (mapped.length > 0) {
          registerTracks(mapped)
          playTrackFromList(mapped[0], mapped.map((t) => t.id))
        }
      } else if (item.kind === 'album') {
        const det = await spotifyAlbumDetail(item.id)
        const mapped = det.tracks.map(fromSpotifyTrack)
        if (mapped.length > 0) {
          registerTracks(mapped)
          playTrackFromList(mapped[0], mapped.map((t) => t.id))
        }
      } else if (item.kind === 'artist') {
        const ov = await spotifyArtistOverview(item.id)
        const mapped = ov.topTracks.map(fromSpotifyTrack)
        if (mapped.length > 0) {
          registerTracks(mapped)
          playTrackFromList(mapped[0], mapped.map((t) => t.id))
        }
      }
    } catch (err) {
      toast.error('Could not start playback', { description: String(err) })
    }
  }

  const openPublicPlaylist = async (pl: SpotifyPlaylist) => {
    if (!spotifyConnected) return
    setSearchQuery('')
    setBrowsedPlaylist({ playlist: pl, tracks: [] })
    navigateTo('playlists')
    setLoadingDetail(true)
    try {
      const items = await spotifyPlaylistTracks(pl.id)
      const mapped = items.map(fromSpotifyTrack)
      registerTracks(mapped)
      setBrowsedPlaylist({ playlist: pl, tracks: mapped })
    } catch (err) {
      toast.error('Could not load playlist', { description: String(err) })
    } finally {
      setLoadingDetail(false)
    }
  }

  const playNextInQueue = useCallback(
    (track: UiTrack) => {
      registerTracks([track])
      setQueueIds((prev) => {
        const insertAt = Math.min(prev.length, currentIndex + 1)
        const next = [...prev]
        next.splice(insertAt, 0, track.id)
        return next
      })
      toast.success('Playing next', { description: track.title })
    },
    [registerTracks, currentIndex],
  )

  const handleRemovePlaylist = async (pl: UiPlaylist) => {
    setRemovingPlaylist(true)
    try {
      if (spotifyConnected) {
        await spotifyRemovePlaylist(pl.id)
      }
      setPlaylists((prev) => {
        const remaining = prev.filter((p) => p.id !== pl.id)
        if (activePlaylistId === pl.id && remaining.length > 0) {
          setActivePlaylistId(remaining[0].id)
        } else if (remaining.length === 0) {
          navigateTo('home')
        }
        return remaining
      })
      setBrowsedPlaylist(null)
      toast('Removed playlist', { description: pl.name })
    } catch (err) {
      toast.error('Could not remove playlist', { description: String(err) })
    } finally {
      setRemovingPlaylist(false)
    }
  }

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null
      const typing =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'b') {
        ev.preventDefault()
        setSidebarOpen((v) => !v)
      } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
        ev.preventDefault()
        cycleCinemaEffect()
      } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'l') {
        ev.preventDefault()
        cycleCinemaLyricStyle()
      } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault()
        if (sidebarSearchInputRef.current) {
          sidebarSearchInputRef.current.focus()
          sidebarSearchInputRef.current.select()
        } else {
          navigateTo('explore')
          window.setTimeout(() => exploreSearchInputRef.current?.focus(), 40)
        }
      } else if (ev.key === 'Escape') {
        setCinemaMode(false)
      } else if (!typing && ev.key.toLowerCase() === 'f') {
        ev.preventDefault()
        setCinemaMode((v) => !v)
      } else if (!typing && ev.code === 'Space') {
        ev.preventDefault()
        setIsPlaying((p) => !p)
      } else if (!typing && ev.code === 'ArrowRight') {
        ev.preventDefault()
        const audio = audioRef.current
        if (audio && audio.readyState >= 1) {
          const next = Math.min(audio.duration || 0, audio.currentTime + 5)
          audio.currentTime = next
          setProgressSec(next)
        }
      } else if (!typing && ev.code === 'ArrowLeft') {
        ev.preventDefault()
        const audio = audioRef.current
        if (audio && audio.readyState >= 1) {
          const next = Math.max(0, audio.currentTime - 5)
          audio.currentTime = next
          setProgressSec(next)
        }
      } else if (!typing && ev.code === 'ArrowUp') {
        ev.preventDefault()
        setMuted(false)
        setVolume((v) => Math.min(100, v + 5))
      } else if (!typing && ev.code === 'ArrowDown') {
        ev.preventDefault()
        setMuted(false)
        setVolume((v) => Math.max(0, v - 5))
      } else if (!typing && ev.key.toLowerCase() === 'm') {
        ev.preventDefault()
        setMuted((m) => !m)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [cycleCinemaEffect, cycleCinemaLyricStyle])

  const effectiveDurationSec =
    realDurationSec && Number.isFinite(realDurationSec) && realDurationSec > 0
      ? Math.round(realDurationSec)
      : Math.max(1, currentTrack.durationSec)

  const playbackRefs = useRef({
    repeat,
    shuffle,
    queueIds,
    currentIndex,
    currentTrack,
    audioQuality,
    volume,
    muted,
    prewarmEnabled,
    trackMap,
  })
  playbackRefs.current = {
    repeat,
    shuffle,
    queueIds,
    currentIndex,
    currentTrack,
    audioQuality,
    volume,
    muted,
    prewarmEnabled,
    trackMap,
  }

  const applySpeedToAudio = useCallback((audio: HTMLAudioElement, mode: SpeedMode) => {
    const preset = SPEED_MODES.find((m) => m.id === mode) ?? SPEED_MODES[0]
    const el = audio as HTMLAudioElement & {
      preservesPitch?: boolean
      webkitPreservesPitch?: boolean
    }
    el.preservesPitch = preset.preservesPitch
    el.webkitPreservesPitch = preset.preservesPitch
    audio.playbackRate = preset.rate
  }, [])

  const getOrCreateAudio = useCallback((): HTMLAudioElement => {
    if (audioRef.current) return audioRef.current
    const audio = new Audio()
    audio.preload = 'auto'

    audio.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setRealDurationSec(audio.duration)
      }
    })
    audio.addEventListener('canplay', () => setAudioLoading(false))
    audio.addEventListener('playing', () => {
      setAudioLoading(false)
      recordRecentlyPlayed(playbackRefs.current.currentTrack)
    })
    audio.addEventListener('waiting', () => setAudioLoading(true))
    audio.addEventListener('timeupdate', () => {
      const now = performance.now()
      if (now - lastTimeUpdateRef.current < 180) return
      lastTimeUpdateRef.current = now
      setProgressSec(audio.currentTime)
    })
    audio.addEventListener('ended', () => {
      const cfg = playbackRefs.current
      if (cfg.repeat) {
        audio.currentTime = 0
        setProgressSec(0)
        void audio.play().catch(() => {})
        return
      }
      const len = Math.max(1, cfg.queueIds.length)
      if (cfg.shuffle && len > 1) {
        let nextIdx = cfg.currentIndex
        while (nextIdx === cfg.currentIndex) {
          nextIdx = Math.floor(Math.random() * len)
        }
        setCurrentIndex(nextIdx)
      } else {
        setCurrentIndex((idx) => (idx + 1) % len)
      }
      setProgressSec(0)
    })
    audio.addEventListener('error', () => {
      if (!audio.src || audio.src === window.location.href) return
      // Ignore stale error events if element has no active media error
      if (!audio.error) return
      const cfg = playbackRefs.current
      const track = cfg.currentTrack
      if (retriedTrackRef.current !== track.id && isTauriRuntime()) {
        retriedTrackRef.current = track.id
        loadedKeyRef.current = null
        void audioInvalidate(track.id).then(() => {
          setAudioLoading(true)
          void audioResolve(
            { id: track.id, title: track.title, artist: track.artist, durationSec: track.durationSec },
            cfg.audioQuality,
          )
            .then((res) => {
              loadedKeyRef.current = `${track.id}:${cfg.audioQuality}`
              audio.src = res.streamUrl
              audio.volume = cfg.muted ? 0 : Math.max(0, Math.min(1, cfg.volume / 100))
              return audio.play()
            })
            .catch((err) => {
              if (String(err).includes('AbortError')) return
              setAudioLoading(false)
              setIsPlaying(false)
              toast.error('Playback error', { description: String(err) })
            })
        })
        return
      }
      setAudioLoading(false)
      setIsPlaying(false)
      toast.error('Could not play track', { description: `${track.title} — ${track.artist}` })
    })

    audioRef.current = audio
    return audio
  }, [])

  // Cleanup audio element cleanly on unmount
  useEffect(() => {
    return () => {
      const audio = audioRef.current
      if (audio) {
        audio.pause()
        audio.removeAttribute('src')
        audio.load()
      }
    }
  }, [])

  // Apply native playback speed & pitch smoothly whenever user switches Normal / Slowed / Sped Up
  useEffect(() => {
    if (audioRef.current) {
      applySpeedToAudio(audioRef.current, speedMode)
    }
  }, [speedMode, applySpeedToAudio])

  // Sync volume & mute directly to live HTMLAudioElement
  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    audio.volume = muted ? 0 : Math.max(0, Math.min(1, volume / 100))
  }, [volume, muted])

  const seekTo = useCallback(
    (targetSec: number) => {
      const clamped = Math.max(0, Math.min(effectiveDurationSec, targetSec))
      setProgressSec(clamped)
      const audio = audioRef.current
      if (audio && audio.readyState >= 1) {
        audio.currentTime = clamped
      }
    },
    [effectiveDurationSec],
  )

  const prevTrack = useCallback(() => {
    const audio = audioRef.current
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0
      setProgressSec(0)
      return
    }
    setCurrentIndex((i) => (i - 1 + queueIds.length) % Math.max(1, queueIds.length))
    setProgressSec(0)
  }, [queueIds.length])

  const nextTrack = useCallback(() => {
    const len = Math.max(1, queueIds.length)
    if (shuffle && len > 1) {
      setCurrentIndex((i) => {
        let next = i
        while (next === i) next = Math.floor(Math.random() * len)
        return next
      })
    } else {
      setCurrentIndex((i) => (i + 1) % len)
    }
    setProgressSec(0)
  }, [queueIds.length, shuffle])

  // Core real-audio effect: resolves via Rust yt-dlp proxy, plays, and prewarms next 2 tracks
  useEffect(() => {
    const key = `${currentTrack.id}:${audioQuality}`

    if (!isTauriRuntime()) {
      // Fallback ticker when viewing Vite preview outside Tauri desktop app
      if (!isPlaying) return
      const id = window.setInterval(() => {
        setProgressSec((prev) => {
          if (prev + 1 >= Math.max(1, currentTrack.durationSec)) {
            if (repeat) return 0
            setCurrentIndex((idx) => (idx + 1) % Math.max(1, queueIds.length))
            return 0
          }
          return prev + 1
        })
      }, 1000)
      return () => window.clearInterval(id)
    }

    const audio = getOrCreateAudio()

    if (!isPlaying) {
      audio.pause()
      setAudioLoading(false)
      if (loadedKeyRef.current !== key) {
        loadedKeyRef.current = null
        setRealDurationSec(null)
      }
      return
    }

    // Same track already loaded — resume instantaneously
    if (loadedKeyRef.current === key && audio.src) {
      applySpeedToAudio(audio, speedMode)
      audio.volume = muted ? 0 : Math.max(0, Math.min(1, volume / 100))
      void audio.play().catch((err) => {
        setIsPlaying(false)
        toast.error('Could not resume playback', { description: String(err) })
      })
      return
    }

    const epoch = ++playEpochRef.current
    retriedTrackRef.current = null
    // Pause cleanly WITHOUT calling removeAttribute('src') + load() (which queues a bogus async error event that races with instant prewarmed tracks!)
    audio.pause()
    setRealDurationSec(null)
    setProgressSec(0)
    setAudioLoading(true)

    void audioResolve(
      {
        id: currentTrack.id,
        title: currentTrack.title,
        artist: currentTrack.artist,
        durationSec: currentTrack.durationSec,
      },
      audioQuality,
    )
      .then((res) => {
        if (epoch !== playEpochRef.current) return
        loadedKeyRef.current = key
        audio.src = res.streamUrl
        applySpeedToAudio(audio, speedMode)
        audio.volume = playbackRefs.current.muted
          ? 0
          : Math.max(0, Math.min(1, playbackRefs.current.volume / 100))
        audio.currentTime = 0
        void audio.play().catch((err) => {
          const msg = String(err)
          if (epoch !== playEpochRef.current || msg.includes('AbortError')) return
          // If this is the first failure, let the audio `error` handler auto-retry silently without a premature popup
          if (msg.includes('NotSupportedError') && retriedTrackRef.current !== currentTrack.id) return
          setAudioLoading(false)
          setIsPlaying(false)
          toast.error('Playback issue', { description: msg })
        })

        // Prewarm the next 2 tracks in background so Next is instant
        const cfg = playbackRefs.current
        if (cfg.prewarmEnabled && cfg.queueIds.length > 1) {
          const nextQueries = []
          for (let offset = 1; offset <= 2 && offset < cfg.queueIds.length; offset++) {
            const idx = (cfg.currentIndex + offset) % cfg.queueIds.length
            const nextT = cfg.trackMap.get(cfg.queueIds[idx])
            if (nextT && nextT.id !== currentTrack.id) {
              nextQueries.push({
                id: nextT.id,
                title: nextT.title,
                artist: nextT.artist,
                durationSec: nextT.durationSec,
              })
            }
          }
          if (nextQueries.length > 0) {
            void audioPrewarm(nextQueries, cfg.audioQuality).catch(() => {})
          }
        }
      })
      .catch((err) => {
        if (epoch !== playEpochRef.current) return
        loadedKeyRef.current = null
        setAudioLoading(false)
        setIsPlaying(false)
        toast.error('Could not stream track', { description: String(err) })
      })
  }, [currentTrack.id, currentTrack.title, currentTrack.artist, currentTrack.durationSec, isPlaying, audioQuality, getOrCreateAudio, queueIds.length, repeat])

  // Windows Media Keys (SMTC) via navigator.mediaSession
  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    const ms = navigator.mediaSession
    if (!hardwareMediaKeys) {
      ms.setActionHandler('play', null)
      ms.setActionHandler('pause', null)
      ms.setActionHandler('previoustrack', null)
      ms.setActionHandler('nexttrack', null)
      ms.setActionHandler('seekto', null)
      return
    }
    try {
      ms.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album,
        artwork: currentTrack.artworkUrl
          ? [{ src: currentTrack.artworkUrl, sizes: '512x512', type: 'image/jpeg' }]
          : [],
      })
      ms.playbackState = isPlaying ? 'playing' : 'paused'
      ms.setActionHandler('play', () => setIsPlaying(true))
      ms.setActionHandler('pause', () => setIsPlaying(false))
      ms.setActionHandler('previoustrack', () => prevTrack())
      ms.setActionHandler('nexttrack', () => nextTrack())
      ms.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') seekTo(details.seekTime)
      })
    } catch {}
  }, [hardwareMediaKeys, currentTrack.title, currentTrack.artist, currentTrack.album, currentTrack.artworkUrl, isPlaying, prevTrack, nextTrack, seekTo])

  // Live LRCLib Synced Lyrics (fetched on demand when Lyrics tab or Cinema Mode is active, cached in Rust)
  useEffect(() => {
    if ((rightViewTab !== 'lyrics' && !cinemaMode) || !isTauriRuntime()) return
    if (lyricsData?.trackId === currentTrack.id) return
    let cancelled = false
    setLyricsLoading(true)
    void fetchLyrics(currentTrack.id, currentTrack.title, currentTrack.artist, currentTrack.durationSec)
      .then((res) => {
        if (!cancelled) setLyricsData(res)
      })
      .catch(() => {
        if (!cancelled) {
          setLyricsData({ trackId: currentTrack.id, synced: [], plain: null, instrumental: false })
        }
      })
      .finally(() => {
        if (!cancelled) setLyricsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [rightViewTab, cinemaMode, currentTrack.id, currentTrack.title, currentTrack.artist, currentTrack.durationSec, lyricsData?.trackId])

  const activeLyricIdx = useMemo(() => {
    if (!lyricsData || lyricsData.trackId !== currentTrack.id || lyricsData.synced.length === 0) return -1
    let idx = -1
    for (let i = 0; i < lyricsData.synced.length; i++) {
      if (lyricsData.synced[i].timeSec <= progressSec + 0.25) idx = i
      else break
    }
    return idx
  }, [lyricsData, currentTrack.id, progressSec])

  useEffect(() => {
    if (rightViewTab === 'lyrics' && activeLyricIdx >= 0) {
      activeLyricRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [rightViewTab, activeLyricIdx])

  // Startup & queue prewarm: silently pre-resolve current track + next 2 tracks so first Play click is instant!
  useEffect(() => {
    if (!prewarmEnabled || !isTauriRuntime() || queueIds.length === 0) return
    const batch: { id: string; title: string; artist: string; durationSec: number }[] = []
    for (let offset = 0; offset < 3 && offset < queueIds.length; offset++) {
      const idx = (currentIndex + offset) % queueIds.length
      const t = trackMap.get(queueIds[idx])
      if (t && !t.id.startsWith('trk-')) {
        batch.push({ id: t.id, title: t.title, artist: t.artist, durationSec: t.durationSec })
      }
    }
    if (batch.length === 0) return
    const timer = window.setTimeout(() => {
      void audioPrewarm(batch, audioQuality).catch(() => {})
    }, 300)
    return () => window.clearTimeout(timer)
  }, [prewarmEnabled, queueIds, currentIndex, trackMap, audioQuality])

  const playTrackFromList = (track: UiTrack, listIds: string[]) => {
    registerTracks([track])
    const nextQueue = listIds.length > 0 ? listIds : [track.id]
    const idx = Math.max(0, nextQueue.indexOf(track.id))
    setQueueIds(nextQueue)
    setCurrentIndex(idx)
    setProgressSec(0)
    setIsPlaying(true)
  }

  const toggleLike = async (track: UiTrack) => {
    const wasLiked = likedIds.has(track.id)
    setLikedIds((prev) => {
      const next = new Set(prev)
      if (wasLiked) next.delete(track.id)
      else next.add(track.id)
      return next
    })
    setLikedOrder((prev) => (wasLiked ? prev.filter((id) => id !== track.id) : [track.id, ...prev.filter((id) => id !== track.id)]))

    if (spotifyConnected && !track.id.startsWith('yt_')) {
      try {
        await spotifyToggleLike(track.id, !wasLiked)
      } catch (err) {
        toast.error('Could not update Liked Songs', { description: String(err) })
        return
      }
    }

    if (wasLiked) toast('Removed from Liked Songs', { description: track.title })
    else toast.success('Saved to Liked Songs', { description: track.title })
  }

  const openAddTrackToPlaylist = (track: UiTrack) => {
    setPendingTrackForPlaylist(track)
    void addToPlaylistDialog.open()
  }

  const addTrackToPlaylist = async (playlistId: string, track: UiTrack) => {
    const target = playlists.find((p) => p.id === playlistId)
    if (!target) return
    addToPlaylistDialog.close()

    if (track.id.startsWith('yt_')) {
      toast.info('Switch search to Spotify to save to Spotify playlists', {
        description: 'YouTube tracks play directly here, while Spotify tracks sync to your playlists.',
      })
      return
    }

    if (spotifyConnected) {
      try {
        const res = await spotifyAddTracks(playlistId, [track.id])
        if (res.addedCount === 0 && res.skippedDuplicates > 0) {
          toast.info('Already in playlist (Zero-Duplicate Guard)', {
            description: `${track.title} is already in ${target.name}`,
          })
          return
        }
        setPlaylists((prev) =>
          prev.map((pl) =>
            pl.id === playlistId
              ? {
                  ...pl,
                  trackIds: pl.trackIds.includes(track.id) ? pl.trackIds : [...pl.trackIds, track.id],
                  remoteCount: (pl.remoteCount ?? pl.trackIds.length) + res.addedCount,
                }
              : pl,
          ),
        )
        toast.success(`Added to ${target.name}`, { description: track.title })
      } catch (err) {
        toast.error('Could not add track', { description: String(err) })
      }
      return
    }

    if (dedupeGuard && target.trackIds.includes(track.id)) {
      toast.info('Already in playlist', {
        description: `${track.title} is already in ${target.name}`,
      })
      return
    }
    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId ? { ...pl, trackIds: [...pl.trackIds, track.id] } : pl,
      ),
    )
    toast.success(`Added to ${target.name}`, { description: track.title })
  }

  const removeTrackFromPlaylist = async (playlistId: string, track: UiTrack) => {
    const target = playlists.find((p) => p.id === playlistId)
    if (spotifyConnected) {
      try {
        await spotifyRemoveTrack(playlistId, track.id)
      } catch (err) {
        toast.error('Could not remove track', { description: String(err) })
        return
      }
    }
    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId
          ? {
              ...pl,
              trackIds: pl.trackIds.filter((id) => id !== track.id),
              remoteCount: Math.max(0, (pl.remoteCount ?? pl.trackIds.length) - 1),
            }
          : pl,
      ),
    )
    toast('Removed from playlist', {
      description: target ? `${track.title} · ${target.name}` : track.title,
    })
  }

  const handleImportPlaylistLink = async (rawLink: string) => {
    const clean = rawLink.trim()
    if (!clean) return
    if (!spotifyConnected) {
      toast.info('Connect Spotify first to import a playlist by link')
      return
    }
    setImportingPlaylist(true)
    try {
      const res = await spotifyImportPlaylist(clean)
      const mapped = res.tracks.map(fromSpotifyTrack)
      registerTracks(mapped)
      const uiPl: UiPlaylist = {
        id: res.playlist.id,
        name: res.playlist.name,
        owner: res.playlist.owner,
        trackIds: mapped.map((t) => t.id),
        artworkUrl: res.playlist.artworkUrl,
        remoteCount: mapped.length || res.playlist.trackCount,
        tracksLoaded: true,
      }
      setPlaylists((prev) => [uiPl, ...prev.filter((p) => p.id !== uiPl.id)])
      setBrowsedPlaylist(null)
      setActivePlaylistId(uiPl.id)
      setSearchQuery('')
      navigateTo('playlists')
      if (res.alreadyInLibrary) {
        toast.info('Playlist already in your library', { description: `${uiPl.name} (${mapped.length} songs)` })
      } else {
        toast.success('Playlist added from Spotify link', {
          description: `${uiPl.name} · ${mapped.length} songs`,
        })
      }
    } catch (err) {
      toast.error('Could not import playlist', { description: String(err) })
    } finally {
      setImportingPlaylist(false)
    }
  }

  const handleCreatePlaylist = async (name: string) => {
    const clean = name.trim()
    if (!clean) return
    // Smart auto-detect: if user pasted a Spotify playlist link even in Create mode, import it directly!
    if (clean.includes('open.spotify.com/playlist/') || clean.includes('spotify:playlist:')) {
      await handleImportPlaylistLink(clean)
      return
    }
    if (spotifyConnected) {
      try {
        const created = await spotifyCreatePlaylist(clean)
        const uiPl: UiPlaylist = {
          id: created.id,
          name: created.name,
          owner: created.owner,
          trackIds: [],
          artworkUrl: created.artworkUrl,
          remoteCount: 0,
          tracksLoaded: true,
        }
        setPlaylists((prev) => [uiPl, ...prev])
        setBrowsedPlaylist(null)
        setActivePlaylistId(uiPl.id)
        navigateTo('playlists')
        toast.success('Playlist created on Spotify', { description: clean })
      } catch (err) {
        toast.error('Could not create playlist', { description: String(err) })
      }
      return
    }

    const created: UiPlaylist = {
      id: `pl-${Date.now()}`,
      name: clean,
      owner: spotifyUser ?? 'You',
      trackIds: [],
      tracksLoaded: true,
    }
    setPlaylists((prev) => [created, ...prev])
    setBrowsedPlaylist(null)
    setActivePlaylistId(created.id)
    navigateTo('playlists')
    toast.success('Playlist created', { description: clean })
  }

  const handleConnectSpotify = async () => {
    try {
      const res = await openSpotifyLogin()
      toast.success('Spotify sign-in opened', {
        description:
          res === 'preview'
            ? 'Run NeonMusic desktop app to sign in with Spotify.'
            : 'Sign in inside the Spotify window — NeonMusic syncs automatically.',
      })
    } catch (err) {
      toast.error('Could not open Spotify sign-in', { description: String(err) })
    }
  }

  const handleLogout = async () => {
    await spotifyLogout()
    wasConnectedRef.current = false
    queueSeededRef.current = false
    setSpotifyConnected(false)
    setSpotifyUser(null)
    setSpotifyAvatar(null)
    setPlaylists(INITIAL_PLAYLISTS)
    setActivePlaylistId(INITIAL_PLAYLISTS[0].id)
    setAlbums([])
    setArtists([])
    toast('Signed out of Spotify')
  }

  const upNextTracks = useMemo(() => {
    const upcoming: { track: UiTrack; queueIdx: number }[] = []
    for (let offset = 1; offset < queueIds.length; offset++) {
      const idx = (currentIndex + offset) % queueIds.length
      const t = trackMap.get(queueIds[idx])
      if (t) upcoming.push({ track: t, queueIdx: idx })
    }
    return upcoming
  }, [queueIds, currentIndex, trackMap])

  const displayedTracks = useMemo((): UiTrack[] => {
    const q = searchQuery.trim().toLowerCase()
    if (q) {
      if (searchSource === 'youtube' || !spotifyConnected) {
        if (ytSearchTracks.length > 0 || searching) return ytSearchTracks
      }
      if (spotifyConnected && searchSource === 'spotify') {
        if (searchResult) return searchResult.tracks.map(fromSpotifyTrack)
        if (searching) return []
      }
      return allLocalTracks.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          t.album.toLowerCase().includes(q),
      )
    }

    if (section === 'playlists') {
      if (browsedPlaylist) return browsedPlaylist.tracks
      return (activePlaylist?.trackIds ?? [])
        .map((id) => trackMap.get(id))
        .filter((t): t is UiTrack => Boolean(t))
    }
    if (section === 'library' && librarySubTab === 'liked') {
      return likedOrder.map((id) => trackMap.get(id)).filter((t): t is UiTrack => Boolean(t))
    }
    if (section === 'home' && homeTab === 'recent') {
      return recentIds.map((id) => trackMap.get(id)).filter((t): t is UiTrack => Boolean(t))
    }
    if (section === 'artist' && artistOverview) {
      return artistOverview.topTracks.map(fromSpotifyTrack)
    }
    if (section === 'album' && albumDetail) {
      return albumDetail.tracks.map(fromSpotifyTrack)
    }
    return recommendedIds.map((id) => trackMap.get(id)).filter((t): t is UiTrack => Boolean(t))
  }, [
    searchQuery,
    searchSource,
    ytSearchTracks,
    searching,
    spotifyConnected,
    searchResult,
    allLocalTracks,
    section,
    browsedPlaylist,
    activePlaylist,
    trackMap,
    librarySubTab,
    likedOrder,
    homeTab,
    recentIds,
    recommendedIds,
    artistOverview,
    albumDetail,
  ])

  // Visible list prewarm: when opening a playlist/album/artist/search, prewarm top 3 songs in background
  useEffect(() => {
    if (!prewarmEnabled || !isTauriRuntime() || displayedTracks.length === 0) return
    const top3 = displayedTracks
      .slice(0, 3)
      .filter((t) => !t.id.startsWith('trk-'))
      .map((t) => ({ id: t.id, title: t.title, artist: t.artist, durationSec: t.durationSec }))
    if (top3.length === 0) return
    const timer = window.setTimeout(() => {
      void audioPrewarm(top3, audioQuality).catch(() => {})
    }, 350)
    return () => window.clearTimeout(timer)
  }, [prewarmEnabled, displayedTracks, audioQuality])

  const progressPercent =
    effectiveDurationSec > 0 ? Math.min(100, Math.round((progressSec / effectiveDurationSec) * 100)) : 0

  const isSearchingView = searchQuery.trim().length > 0
  const isNowPlayingHero = section === 'home' && homeTab === 'now_playing' && !isSearchingView

  const WindowDots = () => (
    <div className="flex items-center gap-2">
      <button
        type="button"
        aria-label="Close window"
        onClick={() => void closeWindow()}
        className="size-3 rounded-full bg-[#7f867f]/75 transition-colors hover:bg-[#d66c5c]"
      />
      <button
        type="button"
        aria-label="Minimize window"
        onClick={() => void minimizeWindow()}
        className="size-3 rounded-full bg-[#929991]/70 transition-colors hover:bg-[#d4a459]"
      />
      <button
        type="button"
        aria-label="Toggle maximize window"
        onClick={() => void toggleMaximizeWindow().then(setIsMaximized)}
        className="size-3 rounded-full bg-[#9aa299]/65 transition-colors hover:bg-[#6fa07a]"
      />
    </div>
  )

  const renderTrackList = (list: UiTrack[], showRemoveFromPlaylist = false) => (
    <section className="rounded-[24px] border border-white/75 bg-white/48 p-3 shadow-[0_8px_28px_rgba(30,32,30,0.05)] backdrop-blur-xl">
      <div className="grid grid-cols-[36px_minmax(0,1.6fr)_minmax(0,1fr)_64px_84px] items-center gap-3 border-b border-black/[0.06] px-3 pb-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#787d76]">
        <span className="text-center">#</span>
        <span>Title</span>
        <span>Album</span>
        <span className="text-right">Time</span>
        <span className="text-right">Actions</span>
      </div>

      {list.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2.5 py-14 text-center">
          <HugeiconsIcon icon={SpotifyIcon} size={30} className="text-[#697c6f]" />
          <p className="text-sm font-semibold text-[#1e201e]">
            {loadingPlaylistId || syncingLibrary || searching ? 'Loading from Spotify…' : 'No songs here yet'}
          </p>
          <p className="max-w-sm text-xs text-[#6d726b]">
            {spotifyConnected
              ? 'Try searching or adding songs from Recommended.'
              : 'Click Connect Spotify at the bottom left to load your real library.'}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-0.5 pt-1">
          {list.map((track, idx) => {
            const isCurrent = currentTrack.id === track.id
            const isLiked = likedIds.has(track.id)
            return (
              <div
                key={`${track.id}-${idx}`}
                onMouseEnter={() => scheduleHoverPrewarm(track)}
                onDoubleClick={() => playTrackFromList(track, list.map((t) => t.id))}
                className={`group grid grid-cols-[36px_minmax(0,1.6fr)_minmax(0,1fr)_64px_84px] items-center gap-3 rounded-xl px-3 py-2 transition-colors ${
                  isCurrent ? 'bg-white/80 shadow-xs' : 'hover:bg-white/50'
                }`}
              >
                <button
                  type="button"
                  aria-label={isCurrent && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
                  onClick={() => {
                    if (isCurrent) setIsPlaying((p) => !p)
                    else playTrackFromList(track, list.map((t) => t.id))
                  }}
                  className="flex size-8 items-center justify-center rounded-lg text-xs tabular-nums text-[#6d726b] hover:text-[#1e201e]"
                >
                  {isCurrent ? (
                    <HugeiconsIcon icon={isPlaying ? PauseIcon : PlayIcon} size={15} className="text-[#4e6b56]" />
                  ) : (
                    <span>{idx + 1}</span>
                  )}
                </button>

                <div className="flex min-w-0 items-center gap-3">
                  <button
                    type="button"
                    aria-label={isCurrent && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
                    onClick={() => {
                      if (isCurrent) setIsPlaying((p) => !p)
                      else playTrackFromList(track, list.map((t) => t.id))
                    }}
                    className="group/cov relative size-10 shrink-0 overflow-hidden rounded-[10px] border border-white/70"
                  >
                    <OrganicCoverArt track={track} />
                    <span
                      className={`absolute inset-0 flex items-center justify-center bg-[#1e241f]/45 text-white transition-opacity ${
                        isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      <HugeiconsIcon icon={isCurrent && isPlaying ? PauseIcon : PlayIcon} size={15} />
                    </span>
                  </button>
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (isCurrent) setIsPlaying((p) => !p)
                        else playTrackFromList(track, list.map((t) => t.id))
                      }}
                      className={`block max-w-full truncate text-left text-[13.5px] font-semibold hover:underline ${
                        isCurrent ? 'text-[#43614c]' : 'text-[#1e201e]'
                      }`}
                    >
                      {track.title}
                    </button>
                    {track.artistId && spotifyConnected ? (
                      <button
                        type="button"
                        onClick={() => void openArtist(track.artistId!)}
                        className="block max-w-full truncate text-left text-xs text-[#6a6f68] hover:text-[#1e201e] hover:underline"
                      >
                        {track.artist}
                      </button>
                    ) : (
                      <p className="truncate text-xs text-[#6a6f68]">{track.artist}</p>
                    )}
                  </div>
                </div>

                {track.albumId && spotifyConnected ? (
                  <button
                    type="button"
                    onClick={() => void openAlbum(track.albumId!)}
                    className="truncate text-left text-xs text-[#6c716a] hover:text-[#1e201e] hover:underline"
                  >
                    {track.album}
                  </button>
                ) : (
                  <span className="truncate text-xs text-[#6c716a]">{track.album}</span>
                )}

                <span className="text-right text-xs tabular-nums text-[#6c716a]">
                  {formatDuration(track.durationSec)}
                </span>

                <div className="flex items-center justify-end gap-1">
                  <button
                    type="button"
                    aria-label={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                    onClick={() => void toggleLike(track)}
                    className={`flex size-8 items-center justify-center rounded-lg transition-colors ${
                      isLiked ? 'text-[#4e6b56]' : 'text-[#878c85] hover:text-[#1e201e]'
                    }`}
                  >
                    <HugeiconsIcon icon={FavouriteIcon} size={16} />
                  </button>

                  <GlassDropdownMenu>
                    <GlassDropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label={`More actions for ${track.title}`}
                        className="flex size-8 items-center justify-center rounded-lg text-[#6c716a] hover:bg-black/[0.06] hover:text-[#1e201e]"
                      >
                        <HugeiconsIcon icon={MoreHorizontalIcon} size={16} />
                      </button>
                    </GlassDropdownMenuTrigger>
                    <GlassDropdownMenuContent>
                      <GlassDropdownMenuItem onSelect={() => playNextInQueue(track)}>
                        Play Next
                      </GlassDropdownMenuItem>
                      <GlassDropdownMenuItem
                        onSelect={() => {
                          setQueueIds((q) => [...q, track.id])
                          toast.success('Added to queue', { description: track.title })
                        }}
                      >
                        Add to Queue
                      </GlassDropdownMenuItem>
                      <GlassDropdownMenuItem onSelect={() => openAddTrackToPlaylist(track)}>
                        Add to Playlist
                      </GlassDropdownMenuItem>
                      {track.artistId && spotifyConnected && (
                        <GlassDropdownMenuItem onSelect={() => void openArtist(track.artistId!)}>
                          Go to Artist
                        </GlassDropdownMenuItem>
                      )}
                      {track.albumId && spotifyConnected && (
                        <GlassDropdownMenuItem onSelect={() => void openAlbum(track.albumId!)}>
                          Go to Album
                        </GlassDropdownMenuItem>
                      )}
                      {showRemoveFromPlaylist && activePlaylist && (
                        <>
                          <GlassDropdownMenuSeparator />
                          <GlassDropdownMenuItem
                            destructive
                            onSelect={() => void removeTrackFromPlaylist(activePlaylist.id, track)}
                          >
                            Remove from Playlist
                          </GlassDropdownMenuItem>
                        </>
                      )}
                    </GlassDropdownMenuContent>
                  </GlassDropdownMenu>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )

  return (
    <div className={`flex h-dvh w-dvw overflow-hidden ${isMaximized ? 'p-0' : 'p-[2px]'}`}>
      {/* SERENE FROSTED GLASS WINDOW — Light Sage Earthy OR Tahoe Obsidian Dark Glass */}
      <div
        id="neon-shell"
        className={`relative isolate flex min-h-0 min-w-0 flex-1 overflow-hidden border border-white/85 bg-[#ebe5dc]/72 text-[#1e201e] shadow-[inset_0_1.5px_0_rgba(255,255,255,0.95),inset_0_-1px_0_rgba(255,255,255,0.45)] transition-colors duration-300 ${
          darkMode ? 'neon-dark' : ''
        } ${isMaximized ? 'rounded-none border-0' : 'rounded-[28px]'}`}
      >
        {/* LAYER 1: Organic atmospheric shapes behind frosted glass (Dark Mode reacts to real album cover!) */}
        {darkMode ? (
          <div aria-hidden className="pointer-events-none absolute inset-0 -z-20 overflow-hidden bg-[#08090c]">
            {/* Fallback deep slate-silver ambient base (always visible when a track has no cover) */}
            <svg viewBox="0 0 1200 760" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full">
              <rect width="1200" height="760" fill="#08090c" />
              <ellipse cx="280" cy="140" rx="440" ry="300" fill="#3a4352" opacity="0.34" />
              <ellipse cx="965" cy="230" rx="390" ry="270" fill="#444d5c" opacity="0.26" />
              <ellipse cx="1010" cy="540" rx="340" ry="240" fill="#2a303c" opacity="0.30" />
            </svg>
            {/* Live Album-Art Reactive Glow (Zero idle GPU loop — repaints only when song changes!) */}
            {currentTrack.artworkUrl && (
              <div
                key={currentTrack.artworkUrl}
                className="absolute inset-0 opacity-62 transition-opacity duration-700"
              >
                <img
                  src={currentTrack.artworkUrl}
                  alt=""
                  draggable={false}
                  className="absolute -top-[18%] -left-[12%] h-[128%] w-[86%] scale-[1.24] object-cover opacity-80"
                  style={{ filter: 'blur(78px) saturate(1.85) contrast(1.12)' }}
                />
                <img
                  src={currentTrack.artworkUrl}
                  alt=""
                  draggable={false}
                  className="absolute -right-[14%] -bottom-[20%] h-[126%] w-[84%] scale-[1.28] -rotate-12 object-cover opacity-70"
                  style={{ filter: 'blur(88px) saturate(1.95) contrast(1.10)' }}
                />
              </div>
            )}
          </div>
        ) : (
          <svg
            aria-hidden
            viewBox="0 0 1200 760"
            preserveAspectRatio="xMidYMid slice"
            className="pointer-events-none absolute inset-0 -z-20 size-full"
          >
            <rect width="1200" height="760" fill="#eee8df" />
            <ellipse
              cx="260"
              cy="125"
              rx="420"
              ry="290"
              fill={currentTrack.palette[0]}
              opacity="0.72"
              style={{ transition: 'fill 700ms ease' }}
            />
            <ellipse
              cx="430"
              cy="355"
              rx="270"
              ry="210"
              fill={currentTrack.palette[1]}
              opacity="0.62"
              style={{ transition: 'fill 700ms ease' }}
            />
            <ellipse
              cx="965"
              cy="230"
              rx="370"
              ry="265"
              fill={currentTrack.palette[2]}
              opacity="0.88"
              style={{ transition: 'fill 700ms ease' }}
            />
            <ellipse
              cx="1045"
              cy="320"
              rx="250"
              ry="190"
              fill={currentTrack.palette[1]}
              opacity="0.54"
              style={{ transition: 'fill 700ms ease' }}
            />
            <ellipse
              cx="1020"
              cy="525"
              rx="310"
              ry="225"
              fill={currentTrack.palette[3]}
              opacity="0.52"
              style={{ transition: 'fill 700ms ease' }}
            />
            <ellipse cx="640" cy="640" rx="480" ry="240" fill="#f6f2eb" opacity="0.82" />
          </svg>
        )}

        {/* LAYER 2: Thick silky frosted glass diffusion sheet */}
        <div
          aria-hidden
          className={`pointer-events-none absolute inset-0 -z-10 backdrop-blur-[54px] backdrop-saturate-[1.42] ${
            darkMode
              ? 'bg-gradient-to-br from-[#0a0b0f]/52 via-[#0c0d12]/62 to-[#08090d]/74'
              : 'bg-gradient-to-br from-white/44 via-white/24 to-[#f5efe6]/46'
          }`}
        />
        <div
          aria-hidden
          className={`pointer-events-none absolute inset-x-0 top-0 -z-10 h-24 bg-gradient-to-b to-transparent ${
            darkMode ? 'from-white/[0.07]' : 'from-white/45'
          }`}
        />

        {/* LEFT FROSTED SIDEBAR */}
        {sidebarOpen && (
          <aside className="flex w-[244px] shrink-0 flex-col border-r border-black/[0.06] bg-white/58 shadow-[inset_-1px_0_0_rgba(255,255,255,0.65)] backdrop-blur-2xl">
            <div
              onMouseDown={(ev) => {
                if ((ev.target as HTMLElement).closest('button')) return
                void startWindowDrag()
              }}
              onDoubleClick={() => void toggleMaximizeWindow().then(setIsMaximized)}
              className="flex h-13 shrink-0 items-center justify-between px-4"
            >
              <WindowDots />
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                  title={darkMode ? 'Light Mode' : 'Tahoe Dark Mode'}
                  onClick={() => setDarkMode((d) => !d)}
                  className="flex size-8 items-center justify-center rounded-lg text-[#4f544e] transition-colors hover:bg-black/[0.06] hover:text-[#1e201e]"
                >
                  {darkMode ? (
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="4" />
                      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                    </svg>
                  ) : (
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                    </svg>
                  )}
                </button>
                <button
                  type="button"
                  aria-label="Hide sidebar"
                  title="Hide sidebar (Ctrl+B)"
                  onClick={() => setSidebarOpen(false)}
                  className="flex size-8 items-center justify-center rounded-lg text-[#4f544e] transition-colors hover:bg-black/[0.06] hover:text-[#1e201e]"
                >
                  <HugeiconsIcon icon={SidebarLeftIcon} size={17} />
                </button>
              </div>
            </div>

            {/* Frosted Live Search Input */}
            <div className="px-4 pb-3">
              <label className="flex h-9 items-center gap-2 rounded-xl border border-black/[0.08] bg-white/55 px-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] transition-colors focus-within:border-[#768f7d]/50 focus-within:bg-white/80">
                <HugeiconsIcon icon={Search01Icon} size={15} className="shrink-0 text-[#72766f]" />
                <input
                  ref={sidebarSearchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && searchQuery.trim().length >= 2) {
                      if (searchTimerRef.current) window.clearTimeout(searchTimerRef.current)
                      if (isSpotifyPlaylistLink) void handleImportPlaylistLink(searchQuery)
                      else runGlobalSearch(searchQuery, searchSource)
                    } else if (e.key === 'Escape') {
                      setSearchQuery('')
                    }
                  }}
                  placeholder="Search music..."
                  aria-label="Search music and artists"
                  className="w-full bg-transparent text-[13px] text-[#1e201e] outline-none placeholder:text-[#7c8079]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearchQuery('')}
                    className="text-xs text-[#72766f] hover:text-[#1e201e]"
                  >
                    ×
                  </button>
                )}
              </label>
            </div>

            {/* Scrollable Vertical WebGL2 Liquid Glass Navigation + Playlists */}
            <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-2 py-1">
              <LiquidVerticalNav
                aria-label="Primary navigation"
                itemHeight={42}
                theme={uiTheme}
                value={
                  searchQuery.trim() === '' &&
                  (section === 'home' || section === 'explore' || section === 'library' || section === 'playlists')
                    ? section
                    : null
                }
                onValueChange={(key) => {
                  setSearchQuery('')
                  setBrowsedPlaylist(null)
                  navigateTo(key as NavSection)
                }}
                options={[
                  { value: 'home', label: 'Home', icon: 'home' },
                  { value: 'explore', label: 'Explore', icon: 'explore' },
                  { value: 'library', label: 'Library', icon: 'library' },
                  { value: 'playlists', label: 'Playlists', icon: 'playlists' },
                ]}
              />

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between px-3.5 pb-0.5">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#7c8079]">
                    Your Playlists
                  </span>
                  <button
                    type="button"
                    aria-label="Create playlist"
                    onClick={() => void createPlaylistDialog.open()}
                    className="flex size-7 items-center justify-center rounded-full border border-white/80 bg-white/75 text-[#5b615b] shadow-xs transition-colors hover:bg-white hover:text-[#1e201e]"
                  >
                    <HugeiconsIcon icon={PlusSignIcon} size={14} />
                  </button>
                </div>

                <LiquidVerticalNav
                  aria-label="Your playlists"
                  itemHeight={54}
                  theme={uiTheme}
                  value={section === 'playlists' && searchQuery.trim() === '' ? activePlaylistId : null}
                  onValueChange={(plId) => {
                    setSearchQuery('')
                    setBrowsedPlaylist(null)
                    setActivePlaylistId(plId)
                    navigateTo('playlists')
                  }}
                  options={playlists.map((pl) => {
                    const count = pl.remoteCount ?? pl.trackIds.length
                    return {
                      value: pl.id,
                      label: pl.name,
                      icon: 'playlist-item' as const,
                      richCard: true,
                      artworkUrl: pl.artworkUrl ?? null,
                      subtitle: `${pl.owner || 'Spotify'} · ${count} ${count === 1 ? 'track' : 'tracks'}`,
                    }
                  })}
                />
              </div>
            </div>

            {/* Bottom Profile / Spotify Connect + Settings Gear */}
            <div className="flex shrink-0 items-center justify-between border-t border-black/[0.06] px-4 py-3">
              <button
                type="button"
                onClick={() => {
                  if (spotifyConnected) void syncSpotifyLibrary()
                  else void handleConnectSpotify()
                }}
                title={spotifyConnected ? 'Click to refresh Spotify library' : 'Sign in to Spotify'}
                className="flex min-w-0 items-center gap-2.5 rounded-xl py-1 pr-2 text-left transition-colors hover:bg-black/[0.04]"
              >
                {spotifyAvatar ? (
                  <img
                    src={spotifyAvatar}
                    alt={spotifyUser ?? 'Spotify'}
                    className="size-8 shrink-0 rounded-full border border-white/80 object-cover shadow-xs"
                  />
                ) : (
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#8aa090] to-[#b8957a] text-xs font-semibold text-white shadow-xs">
                    {spotifyUser ? spotifyUser.slice(0, 1).toUpperCase() : 'V'}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-[#1e201e]">
                    {spotifyUser ?? 'Connect Spotify'}
                  </p>
                  <p className="truncate text-[10.5px] text-[#757a73]">
                    {syncingLibrary
                      ? 'Syncing Spotify…'
                      : spotifyConnected
                        ? 'Spotify Connected'
                        : `${status?.engine ?? 'Rust · Vybe SO'}`}
                  </p>
                </div>
              </button>

              <button
                type="button"
                aria-label="Settings"
                onClick={() => {
                  setSearchQuery('')
                  navigateTo('settings')
                }}
                className={`flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                  section === 'settings'
                    ? 'bg-white/80 text-[#1e201e] shadow-xs'
                    : 'text-[#5c615b] hover:bg-black/[0.06] hover:text-[#1e201e]'
                }`}
              >
                <HugeiconsIcon icon={Settings01Icon} size={17} />
              </button>
            </div>
          </aside>
        )}

        {/* RIGHT MAIN FROSTED STAGE */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-white/10">
          {/* Top Navigation Bar */}
          <header
            onMouseDown={(ev) => {
              if ((ev.target as HTMLElement).closest('button, input, [role="tablist"]')) return
              void startWindowDrag()
            }}
            onDoubleClick={() => void toggleMaximizeWindow().then(setIsMaximized)}
            className="grid h-14 shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b border-black/[0.06] px-5"
          >
            <div className="flex items-center gap-2">
              {!sidebarOpen && (
                <>
                  <WindowDots />
                  <button
                    type="button"
                    aria-label="Show sidebar"
                    title="Show sidebar (Ctrl+B)"
                    onClick={() => setSidebarOpen(true)}
                    className="ml-2 flex size-8 items-center justify-center rounded-lg text-[#4f544e] transition-colors hover:bg-black/[0.06] hover:text-[#1e201e]"
                  >
                    <HugeiconsIcon icon={SidebarLeftIcon} size={17} />
                  </button>
                  <button
                    type="button"
                    aria-label={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                    title={darkMode ? 'Light Mode' : 'Tahoe Dark Mode'}
                    onClick={() => setDarkMode((d) => !d)}
                    className="flex size-8 items-center justify-center rounded-lg text-[#4f544e] transition-colors hover:bg-black/[0.06] hover:text-[#1e201e]"
                  >
                    {darkMode ? (
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="4" />
                        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                      </svg>
                    ) : (
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                      </svg>
                    )}
                  </button>
                </>
              )}
              <button
                type="button"
                aria-label="Back"
                disabled={historyIdx <= 0}
                onClick={goBack}
                className="flex size-8 items-center justify-center rounded-lg text-[#565b55] transition-colors hover:bg-black/[0.06] hover:text-[#1e201e] disabled:opacity-35"
              >
                <HugeiconsIcon icon={ArrowLeft01Icon} size={16} />
              </button>
              <button
                type="button"
                aria-label="Forward"
                disabled={historyIdx >= navHistory.length - 1}
                onClick={goForward}
                className="flex size-8 items-center justify-center rounded-lg text-[#565b55] transition-colors hover:bg-black/[0.06] hover:text-[#1e201e] disabled:opacity-35"
              >
                <HugeiconsIcon icon={ArrowRight01Icon} size={16} />
              </button>
            </div>

            {section === 'home' && !isSearchingView ? (
              <LiquidSegmentedCapsule
                aria-label="View tabs"
                height={42}
                theme={uiTheme}
                className="w-[396px]"
                value={homeTab}
                onValueChange={(v) => {
                  setSearchQuery('')
                  setHomeTab(v as HomeTab)
                  navigateTo('home')
                }}
                options={[
                  { value: 'now_playing', label: 'Now Playing' },
                  { value: 'recommended', label: 'Recommended' },
                  { value: 'recent', label: 'Recently Played' },
                ]}
              />
            ) : (
              <div className="text-[13px] font-semibold tracking-tight text-[#4c524b]">
                {isSearchingView
                  ? 'Search'
                  : section === 'explore'
                    ? 'Explore'
                    : section === 'library'
                      ? 'Library'
                      : section === 'playlists'
                        ? browsedPlaylist?.playlist.name ?? activePlaylist?.name ?? 'Playlists'
                        : section === 'artist'
                          ? artistOverview?.artist.name ?? 'Artist'
                          : section === 'album'
                            ? albumDetail?.album.name ?? 'Album'
                            : 'Settings'}
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              {!sidebarOpen && (
                <button
                  type="button"
                  aria-label="Search music"
                  title="Search new songs (Ctrl+K)"
                  onClick={() => {
                    navigateTo('explore')
                    window.setTimeout(() => exploreSearchInputRef.current?.focus(), 40)
                  }}
                  className="flex h-8 items-center gap-1.5 rounded-full border border-white/75 bg-white/55 px-3 text-xs font-medium text-[#3b403a] transition-colors hover:bg-white/85"
                >
                  <HugeiconsIcon icon={Search01Icon} size={14} />
                  <span>Search</span>
                </button>
              )}
              {section === 'playlists' && !isSearchingView && (
                <GlassButton
                  size="sm"
                  material="clear"
                  tint={darkMode ? 0.06 : 0.35}
                  icon={<HugeiconsIcon icon={PlusSignIcon} />}
                  iconPosition="start"
                  onClick={() => void createPlaylistDialog.open()}
                >
                  New Playlist
                </GlassButton>
              )}
            </div>
          </header>

          {/* MAIN CONTENT CANVAS */}
          <main className="flex min-h-0 flex-1 flex-col overflow-y-auto px-10 py-7">
            {isNowPlayingHero ? (
              <div className="mx-auto flex min-h-0 w-full max-w-[920px] flex-1 flex-col justify-between gap-7">
                <div className="flex flex-1 flex-col items-center justify-center gap-6 pt-2">
                  <div className="size-[220px] overflow-hidden rounded-[22px] border border-white/70 shadow-[0_20px_44px_rgba(48,42,36,0.18)]">
                    <OrganicCoverArt track={currentTrack} />
                  </div>

                  <LiquidSegmentedCapsule
                    aria-label="Playback speed mode"
                    height={40}
                    theme={uiTheme}
                    className="w-[276px]"
                    value={speedMode}
                    onValueChange={(v) => {
                      const next = v as SpeedMode
                      setSpeedMode(next)
                      if (audioRef.current) applySpeedToAudio(audioRef.current, next)
                    }}
                    options={SPEED_MODES.map((m) => ({ value: m.id, label: m.label }))}
                  />
                </div>

                <div className="grid grid-cols-1 items-end gap-10 pb-2 lg:grid-cols-[minmax(0,1.45fr)_260px]">
                  {/* Left: Now Playing + Waveform + Scrubber + Transport */}
                  <div className="flex flex-col gap-4">
                    <div className="flex items-end justify-between gap-4">
                      <div className="min-w-0">
                        <p className="flex items-center gap-2 text-[12px] font-medium text-[#6f746d]">
                          <span>Now Playing</span>
                          {audioLoading && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#7d9583]/18 px-2 py-0.5 text-[10.5px] font-semibold text-[#47614e]">
                              <span className="size-1.5 animate-pulse rounded-full bg-[#47614e]" />
                              Loading audio…
                            </span>
                          )}
                        </p>
                        <h1 className="mt-0.5 truncate text-[28px] leading-tight font-bold tracking-[-0.025em] text-[#1e201e]">
                          {currentTrack.title}
                        </h1>
                        {currentTrack.artistId && spotifyConnected ? (
                          <button
                            type="button"
                            onClick={() => void openArtist(currentTrack.artistId!)}
                            className="mt-0.5 block max-w-full truncate text-left text-[14px] text-[#5c615b] hover:text-[#1e201e] hover:underline"
                          >
                            {currentTrack.artist}
                          </button>
                        ) : (
                          <p className="mt-0.5 truncate text-[14px] text-[#5c615b]">{currentTrack.artist}</p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5 pb-1">
                        <button
                          type="button"
                          aria-label={likedIds.has(currentTrack.id) ? 'Unlike track' : 'Like track'}
                          onClick={() => void toggleLike(currentTrack)}
                          className={`flex size-9 items-center justify-center rounded-full transition-colors ${
                            likedIds.has(currentTrack.id)
                              ? 'bg-[#7d9583]/20 text-[#4e6b56]'
                              : 'text-[#555a54] hover:bg-black/[0.06] hover:text-[#1e201e]'
                          }`}
                        >
                          <HugeiconsIcon icon={FavouriteIcon} size={18} />
                        </button>

                        <GlassDropdownMenu>
                          <GlassDropdownMenuTrigger asChild>
                            <button
                              type="button"
                              aria-label="More options"
                              className="flex size-9 items-center justify-center rounded-full text-[#555a54] transition-colors hover:bg-black/[0.06] hover:text-[#1e201e]"
                            >
                              <HugeiconsIcon icon={MoreHorizontalIcon} size={18} />
                            </button>
                          </GlassDropdownMenuTrigger>
                          <GlassDropdownMenuContent>
                            <GlassDropdownMenuItem onSelect={() => openAddTrackToPlaylist(currentTrack)}>
                              Add to Playlist
                            </GlassDropdownMenuItem>
                            <GlassDropdownMenuItem
                              onSelect={() => {
                                setQueueIds((q) => [...q, currentTrack.id])
                                toast.success('Added to queue', { description: currentTrack.title })
                              }}
                            >
                              Add to Queue
                            </GlassDropdownMenuItem>
                            {currentTrack.artistId && spotifyConnected && (
                              <GlassDropdownMenuItem onSelect={() => void openArtist(currentTrack.artistId!)}>
                                Go to Artist
                              </GlassDropdownMenuItem>
                            )}
                          </GlassDropdownMenuContent>
                        </GlassDropdownMenu>
                      </div>
                    </div>

                    {/* Interactive Acoustic Waveform */}
                    <div
                      role="slider"
                      aria-label="Waveform seek"
                      aria-valuemin={0}
                      aria-valuemax={effectiveDurationSec}
                      aria-valuenow={Math.round(progressSec)}
                      tabIndex={0}
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect()
                        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
                        seekTo(ratio * effectiveDurationSec)
                      }}
                      className="flex h-10 cursor-pointer items-center justify-between gap-[3px]"
                    >
                      {WAVEFORM_BARS.map((barH, idx) => {
                        const pct = (idx / WAVEFORM_BARS.length) * 100
                        const passed = pct <= progressPercent
                        return (
                          <span
                            key={idx}
                            style={{ height: `${Math.max(18, barH)}%` }}
                            className={`w-[3px] rounded-full transition-colors ${
                              passed ? 'bg-[#657569]' : 'bg-[#2a2e2a]/22'
                            }`}
                          />
                        )
                      })}
                    </div>

                    <div className="flex flex-col gap-1">
                      <RangeSlider
                        label=""
                        showValue={false}
                        size="sm"
                        theme={uiTheme}
                        restFrost={0}
                        color={darkMode ? '#b8c2cf' : '#76887a'}
                        value={progressPercent}
                        onChange={(pct) => seekTo((pct / 100) * effectiveDurationSec)}
                      />
                      <span className="text-[11.5px] font-medium tabular-nums text-[#6d726b]">
                        {formatDuration(progressSec)} / {formatDuration(effectiveDurationSec)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          aria-label="Previous track"
                          onClick={prevTrack}
                          className="flex size-9 items-center justify-center rounded-full text-[#373b36] transition-colors hover:bg-black/[0.06]"
                        >
                          <HugeiconsIcon icon={PreviousIcon} size={18} />
                        </button>

                        <button
                          type="button"
                          aria-label={isPlaying ? 'Pause' : 'Play'}
                          onClick={() => setIsPlaying((p) => !p)}
                          className="flex size-11 items-center justify-center rounded-full border border-white/80 bg-white/82 text-[#1e201e] shadow-[0_4px_16px_rgba(30,32,30,0.10)] transition-transform hover:scale-[1.03] active:scale-[0.97]"
                        >
                          {audioLoading ? (
                            <span className="size-4 animate-spin rounded-full border-2 border-[#47614e]/25 border-t-[#47614e]" />
                          ) : (
                            <HugeiconsIcon icon={isPlaying ? PauseIcon : PlayIcon} size={19} />
                          )}
                        </button>

                        <button
                          type="button"
                          aria-label="Next track"
                          onClick={nextTrack}
                          className="flex size-9 items-center justify-center rounded-full text-[#373b36] transition-colors hover:bg-black/[0.06]"
                        >
                          <HugeiconsIcon icon={NextIcon} size={18} />
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          aria-label="Shuffle"
                          onClick={() => setShuffle((s) => !s)}
                          className={`flex size-8 items-center justify-center rounded-full transition-colors ${
                            shuffle
                              ? 'bg-[#7d9583]/22 text-[#3f5946]'
                              : 'text-[#555a54] hover:bg-black/[0.06] hover:text-[#1e201e]'
                          }`}
                        >
                          <HugeiconsIcon icon={ShuffleIcon} size={16} />
                        </button>
                        <button
                          type="button"
                          aria-label="Repeat"
                          onClick={() => setRepeat((r) => !r)}
                          className={`flex size-8 items-center justify-center rounded-full transition-colors ${
                            repeat
                              ? 'bg-[#7d9583]/22 text-[#3f5946]'
                              : 'text-[#555a54] hover:bg-black/[0.06] hover:text-[#1e201e]'
                          }`}
                        >
                          <HugeiconsIcon icon={RepeatIcon} size={16} />
                        </button>
                        <button
                          type="button"
                          aria-label={muted ? 'Unmute' : 'Volume'}
                          onClick={() => setShowVolumeBar((v) => !v)}
                          className="flex size-8 items-center justify-center rounded-full text-[#555a54] transition-colors hover:bg-black/[0.06] hover:text-[#1e201e]"
                        >
                          <HugeiconsIcon
                            icon={muted || volume === 0 ? VolumeMute01Icon : VolumeHighIcon}
                            size={16}
                          />
                        </button>
                        {showVolumeBar && (
                          <div className="w-24">
                            <RangeSlider
                              label=""
                              showValue={false}
                              size="sm"
                              theme={uiTheme}
                              restFrost={0}
                              color={darkMode ? '#b8c2cf' : '#76887a'}
                              value={muted ? 0 : volume}
                              onChange={(v) => {
                                setMuted(false)
                                setVolume(v)
                              }}
                            />
                          </div>
                        )}
                        <button
                          type="button"
                          aria-label="Cinema Fullscreen Mode (F)"
                          title="Cinema Fullscreen Lyrics (F)"
                          onClick={() => setCinemaMode(true)}
                          className="rounded-full p-1.5 text-[#5a5f59] transition-colors hover:bg-white/60 hover:text-[#1e201e]"
                        >
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M8 3H5a2 2 0 0 0-2 2v3" />
                            <path d="M21 8V5a2 2 0 0 0-2-2h-3" />
                            <path d="M3 16v3a2 2 0 0 0 2 2h3" />
                            <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
                          </svg>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Right: Up Next / Synced Lyrics */}
                  <div className="flex flex-col gap-3">
                    <LiquidSegmentedCapsule
                      aria-label="Queue or Lyrics"
                      height={36}
                      theme={uiTheme}
                      className="w-[176px]"
                      value={rightViewTab}
                      onValueChange={(v) => setRightViewTab(v as RightViewTab)}
                      options={[
                        { value: 'up_next', label: 'Up Next' },
                        { value: 'lyrics', label: 'Lyrics' },
                      ]}
                    />

                    {rightViewTab === 'lyrics' ? (
                      <div className="flex h-[176px] flex-col gap-1.5 overflow-y-auto rounded-2xl border border-white/75 bg-white/45 px-4 py-3 text-left">
                        {lyricsLoading ? (
                          <div className="flex h-full items-center justify-center text-[12px] text-[#6a6f68]">
                            Searching synced lyrics…
                          </div>
                        ) : lyricsData && lyricsData.trackId === currentTrack.id && lyricsData.synced.length > 0 ? (
                          lyricsData.synced.map((line, idx) => {
                            const active = idx === activeLyricIdx
                            return (
                              <button
                                key={`${line.timeSec}-${idx}`}
                                ref={active ? activeLyricRef : null}
                                type="button"
                                onClick={() => seekTo(line.timeSec)}
                                className={`block w-full rounded-lg px-1.5 py-0.5 text-left text-[12.5px] leading-snug transition-all ${
                                  active
                                    ? 'bg-[#7d9583]/18 font-semibold text-[#1e201e]'
                                    : idx < activeLyricIdx
                                      ? 'text-[#6c716a]/70 hover:text-[#1e201e]'
                                      : 'text-[#4e534d] hover:text-[#1e201e]'
                                }`}
                              >
                                {line.text}
                              </button>
                            )
                          })
                        ) : lyricsData && lyricsData.trackId === currentTrack.id && lyricsData.instrumental ? (
                          <div className="flex h-full items-center justify-center text-[12px] text-[#6a6f68]">
                            Instrumental track
                          </div>
                        ) : lyricsData && lyricsData.trackId === currentTrack.id && lyricsData.plain ? (
                          <p className="whitespace-pre-line text-[12px] leading-relaxed text-[#4f544e]">
                            {lyricsData.plain}
                          </p>
                        ) : (
                          <div className="flex h-full flex-col items-center justify-center gap-1 text-center">
                            <p className="text-[12px] font-semibold text-[#3f5946]">{currentTrack.title}</p>
                            <p className="text-[11.5px] text-[#6d726b]">No synced lyrics found for this track.</p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex h-[176px] flex-col gap-1.5 overflow-y-auto pr-1 [scrollbar-width:thin]">
                        {upNextTracks.slice(0, 15).map(({ track, queueIdx }) => (
                          <button
                            key={`${track.id}-${queueIdx}`}
                            type="button"
                            onMouseEnter={() => scheduleHoverPrewarm(track)}
                            onClick={() => {
                              setCurrentIndex(queueIdx)
                              setProgressSec(0)
                              setIsPlaying(true)
                            }}
                            className="group flex shrink-0 items-center gap-3 rounded-2xl p-1.5 text-left transition-colors hover:bg-white/55"
                          >
                            <span className="size-10 shrink-0 overflow-hidden rounded-[10px] border border-white/70 shadow-xs">
                              <OrganicCoverArt track={track} />
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[13px] font-semibold text-[#1e201e] group-hover:text-[#3b5442]">
                                {track.title}
                              </p>
                              <p className="truncate text-[11.5px] text-[#6d726b]">{track.artist}</p>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : !isSearchingView && section === 'settings' ? (
              <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-[#1e201e]">Settings</h1>
                  <p className="mt-1 text-xs text-[#6c716a]">
                    Spotify account, playback engine, and playlist safeguards
                  </p>
                </div>

                <div className="flex flex-col divide-y divide-black/[0.06] rounded-[24px] border border-white/75 bg-white/55 px-6 shadow-[0_10px_30px_rgba(30,32,30,0.06)] backdrop-blur-xl">
                  <div className="flex items-center justify-between gap-4 py-5">
                    <div>
                      <p className="text-sm font-semibold text-[#1e201e]">Spotify Account</p>
                      <p className="text-xs text-[#6a6f68]">
                        {spotifyConnected
                          ? `Signed in as ${spotifyUser ?? 'Spotify User'}`
                          : 'Sign in for free — no Spotify Premium required'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {spotifyConnected ? (
                        <>
                          <GlassButton
                            size="sm"
                            material="clear"
                            tint={darkMode ? 0.06 : 0.35}
                            onClick={() => void syncSpotifyLibrary()}
                          >
                            Sync Now
                          </GlassButton>
                          <GlassButton
                            size="sm"
                            material="tinted"
                            className="bg-[#b86759] text-white"
                            onClick={() => void handleLogout()}
                          >
                            Sign Out
                          </GlassButton>
                        </>
                      ) : (
                        <GlassButton
                          size="sm"
                          material="tinted"
                          className={darkMode ? 'bg-[#e8edf5] text-[#111318]' : 'bg-[#5f7766] text-white'}
                          onClick={() => void handleConnectSpotify()}
                        >
                          Connect Spotify
                        </GlassButton>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-4 py-5">
                    <div>
                      <p className="text-sm font-semibold text-[#1e201e]">Streaming Audio Quality</p>
                      <p className="text-xs text-[#6a6f68]">Preferred bitrate when matching tracks</p>
                    </div>
                    <GlassSelect
                      label="Audio quality"
                      value={audioQuality}
                      onValueChange={(v) => {
                        if (v) setAudioQuality(v)
                      }}
                      className="w-56"
                      options={[
                        { value: 'low', label: 'Data Saver (96 kbps)' },
                        { value: 'standard', label: 'Standard (160 kbps)' },
                        { value: 'high', label: 'High (256 kbps Opus)' },
                      ]}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 py-5">
                    <div>
                      <p className="text-sm font-semibold text-[#1e201e]">Dark Mode (Tahoe Obsidian Glass)</p>
                      <p className="text-xs text-[#6a6f68]">Switch between calming Light Sage and dark Tahoe Obsidian glass</p>
                    </div>
                    <Switch
                      label="Dark Mode"
                      theme={uiTheme}
                      checked={darkMode}
                      onChange={setDarkMode}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 py-5">
                    <div>
                      <p className="text-sm font-semibold text-[#1e201e]">Instant Playback Prewarm</p>
                      <p className="text-xs text-[#6a6f68]">Pre-resolve next 2 queue tracks in Rust</p>
                    </div>
                    <Switch
                      label="Instant playback prewarm"
                      theme={uiTheme}
                      checked={prewarmEnabled}
                      onChange={setPrewarmEnabled}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 py-5">
                    <div>
                      <p className="text-sm font-semibold text-[#1e201e]">Zero-Duplicate Playlist Guard</p>
                      <p className="text-xs text-[#6a6f68]">Rust mutex + ID check prevents duplicate tracks</p>
                    </div>
                    <Switch
                      label="Zero-duplicate playlist guard"
                      theme={uiTheme}
                      checked={dedupeGuard}
                      onChange={setDedupeGuard}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 py-5">
                    <div>
                      <p className="text-sm font-semibold text-[#1e201e]">Windows Media Keys (SMTC)</p>
                      <p className="text-xs text-[#6a6f68]">Play, pause, and skip from keyboard keys</p>
                    </div>
                    <Checkbox
                      label="Windows Media Keys"
                      theme={uiTheme}
                      checked={hardwareMediaKeys}
                      onChange={setHardwareMediaKeys}
                    />
                  </div>
                </div>
              </div>
            ) : !isSearchingView && section === 'artist' && artistOverview ? (
              /* ARTIST DETAIL VIEW (Top Tracks + Discography Albums) */
              <div className="mx-auto flex w-full max-w-[920px] flex-col gap-6">
                <div className="flex flex-wrap items-center justify-between gap-5">
                  <div className="flex min-w-0 items-center gap-5">
                    <span className="size-24 shrink-0 overflow-hidden rounded-full border-2 border-white/80 shadow-md">
                      <OrganicCoverArt
                        track={{
                          id: artistOverview.artist.id,
                          title: artistOverview.artist.name,
                          artworkUrl: artistOverview.artist.artworkUrl ?? undefined,
                          palette: paletteForId(artistOverview.artist.id),
                        }}
                      />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-widest text-[#6e746d]">Artist</p>
                      <h1 className="truncate text-3xl font-bold tracking-tight text-[#1e201e]">
                        {artistOverview.artist.name}
                      </h1>
                      <p className="mt-1 text-xs text-[#686d66]">
                        {artistOverview.artist.followers.toLocaleString()} followers
                        {artistOverview.artist.genres.length > 0
                          ? ` · ${artistOverview.artist.genres.join(', ')}`
                          : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2.5">
                    {displayedTracks.length > 0 && (
                      <GlassButton
                        size="sm"
                        material="tinted"
                        className={darkMode ? 'bg-[#e8edf5] text-[#111318]' : 'bg-[#5f7766] text-white'}
                        icon={<HugeiconsIcon icon={PlayIcon} />}
                        iconPosition="start"
                        onClick={() => playTrackFromList(displayedTracks[0], displayedTracks.map((t) => t.id))}
                      >
                        Play
                      </GlassButton>
                    )}
                    <GlassButton
                      size="sm"
                      material={followedArtistIds.has(artistOverview.artist.id) ? 'tinted' : 'clear'}
                      tint={darkMode ? 0.06 : 0.35}
                      disabled={togglingFollowId === artistOverview.artist.id}
                      className={
                        followedArtistIds.has(artistOverview.artist.id)
                          ? 'bg-[#4f6956] text-white'
                          : ''
                      }
                      icon={<HugeiconsIcon icon={FavouriteIcon} />}
                      iconPosition="start"
                      onClick={() => void toggleFollowArtist(artistOverview.artist)}
                    >
                      {followedArtistIds.has(artistOverview.artist.id) ? 'Favorite ✓' : 'Add to Favorites'}
                    </GlassButton>
                  </div>
                </div>

                {renderTrackList(displayedTracks)}

                {artistOverview.albums.length > 0 && (
                  <div className="flex flex-col gap-3">
                    <h2 className="text-sm font-semibold text-[#4b514a]">Albums & Singles</h2>
                    <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4">
                      {artistOverview.albums.map((alb) => (
                        <button
                          key={alb.id}
                          type="button"
                          onClick={() => void openAlbum(alb.id)}
                          className="group flex flex-col gap-2 rounded-2xl border border-white/75 bg-white/48 p-3 text-left transition-all hover:bg-white/78"
                        >
                          <span className="aspect-square w-full overflow-hidden rounded-xl border border-white/70">
                            <OrganicCoverArt
                              track={{
                                id: alb.id,
                                title: alb.name,
                                artworkUrl: alb.artworkUrl ?? undefined,
                                palette: paletteForId(alb.id),
                              }}
                            />
                          </span>
                          <p className="truncate text-[13px] font-semibold text-[#1e201e]">{alb.name}</p>
                          <p className="truncate text-[11.5px] text-[#6c716a]">
                            {alb.releaseYear} · {alb.totalTracks} tracks
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : !isSearchingView && section === 'album' && albumDetail ? (
              /* ALBUM DETAIL VIEW */
              <div className="mx-auto flex w-full max-w-[920px] flex-col gap-6">
                <div className="flex items-end justify-between gap-5">
                  <div className="flex items-center gap-5">
                    <span className="size-24 shrink-0 overflow-hidden rounded-[18px] border border-white/80 shadow-md">
                      <OrganicCoverArt
                        track={{
                          id: albumDetail.album.id,
                          title: albumDetail.album.name,
                          artworkUrl: albumDetail.album.artworkUrl ?? undefined,
                          palette: paletteForId(albumDetail.album.id),
                        }}
                      />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-widest text-[#6e746d]">Album</p>
                      <h1 className="truncate text-2xl font-bold tracking-tight text-[#1e201e]">
                        {albumDetail.album.name}
                      </h1>
                      <p className="mt-1 text-xs text-[#686d66]">
                        {albumDetail.album.artist} · {albumDetail.album.releaseYear} · {albumDetail.tracks.length}{' '}
                        tracks
                      </p>
                    </div>
                  </div>
                  {displayedTracks.length > 0 && (
                    <GlassButton
                      size="sm"
                      material="tinted"
                      className={darkMode ? 'bg-[#e8edf5] text-[#111318]' : 'bg-[#5f7766] text-white'}
                      icon={<HugeiconsIcon icon={PlayIcon} />}
                      iconPosition="start"
                      onClick={() => playTrackFromList(displayedTracks[0], displayedTracks.map((t) => t.id))}
                    >
                      Play Album
                    </GlassButton>
                  )}
                </div>

                {renderTrackList(displayedTracks)}
              </div>
            ) : !isSearchingView && section === 'explore' ? (
              /* PERSONALIZED EXPLORE VIEW (Spotify Home-style Shortcuts + Horizontal Shelves in Light Frosted Glass) */
              <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-7 pb-6">
                {/* Clean Single Search Bar + Spotify/YouTube Source Switch */}
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex h-12 min-w-[260px] flex-1 items-center gap-3 rounded-2xl border border-white/80 bg-white/68 px-4 shadow-[0_6px_22px_rgba(30,32,30,0.06)] backdrop-blur-xl transition-all focus-within:border-[#6f8977]/60 focus-within:bg-white/90">
                    <HugeiconsIcon icon={Search01Icon} size={18} className="shrink-0 text-[#5e645d]" />
                    <input
                      ref={exploreSearchInputRef}
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && searchQuery.trim().length >= 2) {
                          if (searchTimerRef.current) window.clearTimeout(searchTimerRef.current)
                          if (isSpotifyPlaylistLink) void handleImportPlaylistLink(searchQuery)
                          else runGlobalSearch(searchQuery, searchSource)
                        } else if (e.key === 'Escape') {
                          setSearchQuery('')
                        }
                      }}
                      placeholder="Search any song, artist, album, or remix…"
                      aria-label="Global music search"
                      className="w-full bg-transparent text-[14.5px] text-[#1e201e] outline-none placeholder:text-[#7c8079]"
                    />
                  </label>

                  <LiquidSegmentedCapsule
                    aria-label="Search source"
                    height={44}
                    theme={uiTheme}
                    className="w-[196px] shrink-0"
                    value={searchSource}
                    onValueChange={(v) => setSearchSource(v as 'spotify' | 'youtube')}
                    options={[
                      { value: 'spotify', label: 'Spotify' },
                      { value: 'youtube', label: 'YouTube' },
                    ]}
                  />
                </div>

                {/* Top 2x4 Quick Shortcuts Grid (like Spotify's Quick Jump Pills) */}
                {exploreFeed && exploreFeed.shortcuts.length > 0 && (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                    {exploreFeed.shortcuts.map((item) => (
                      <div
                        key={item.uri}
                        onClick={() => openExploreItem(item)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            openExploreItem(item)
                          }
                        }}
                        className="group relative flex h-[58px] cursor-pointer items-center gap-3 overflow-hidden rounded-[16px] border border-white/75 bg-white/55 pr-3 shadow-[0_4px_16px_rgba(30,32,30,0.05)] backdrop-blur-xl transition-all hover:bg-white/85"
                      >
                        <span className="h-full w-[58px] shrink-0 overflow-hidden bg-black/[0.04]">
                          <OrganicCoverArt
                            track={{
                              id: item.id,
                              title: item.title,
                              artworkUrl: item.artworkUrl ?? undefined,
                              palette: paletteForId(item.id),
                            }}
                          />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-[#1e201e]">
                          {item.title}
                        </span>
                        <button
                          type="button"
                          aria-label={`Play ${item.title}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            void playExploreItemDirectly(item)
                          }}
                          className="flex size-9 shrink-0 scale-90 items-center justify-center rounded-full bg-[#5f7766] text-white opacity-0 shadow-md transition-all group-hover:scale-100 group-hover:opacity-100 hover:bg-[#4e6555]"
                        >
                          <HugeiconsIcon icon={PlayIcon} size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Loading Skeleton while Explore shelves load */}
                {loadingExplore && !exploreFeed && (
                  <div className="flex flex-col gap-6">
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {Array.from({ length: 8 }).map((_, i) => (
                        <div
                          key={i}
                          className="h-[58px] animate-pulse rounded-[16px] border border-white/60 bg-white/40"
                        />
                      ))}
                    </div>
                    <div className="flex gap-4 overflow-hidden">
                      {Array.from({ length: 5 }).map((_, i) => (
                        <div
                          key={i}
                          className="h-[224px] w-[166px] shrink-0 animate-pulse rounded-[20px] border border-white/60 bg-white/40"
                        />
                      ))}
                    </div>
                  </div>
                )}

                {/* Real Spotify Personalized Horizontal Shelves (Made For You, Jump back in, Recents, Favorite Artists...) */}
                {exploreFeed && exploreFeed.sections.length > 0 ? (
                  exploreFeed.sections.map((sec) => {
                    const expanded = expandedShelfIds.has(sec.id)
                    const isMadeFor = sec.title.toLowerCase().startsWith('made for ')
                    const eyebrow = isMadeFor ? 'Made For' : null
                    const heading = isMadeFor ? sec.title.slice(9) : sec.title

                    return (
                      <section key={sec.id} className="flex flex-col gap-3.5">
                        <div className="flex items-end justify-between gap-4 px-0.5">
                          <div>
                            {eyebrow && (
                              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6e746d]">
                                {eyebrow}
                              </p>
                            )}
                            <h2 className="text-[20px] font-bold tracking-tight text-[#1e201e]">{heading}</h2>
                          </div>
                          <div className="flex items-center gap-3">
                            {sec.title.toLowerCase().includes('favorite artist') && (
                              <button
                                type="button"
                                onClick={() => exploreSearchInputRef.current?.focus()}
                                className="inline-flex items-center gap-1 rounded-full border border-white/75 bg-white/55 px-3 py-1 text-[11.5px] font-semibold text-[#47614e] transition-colors hover:bg-white/85"
                              >
                                <HugeiconsIcon icon={PlusSignIcon} size={12} />
                                <span>Add artist</span>
                              </button>
                            )}
                            {sec.items.length > 5 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedShelfIds((prev) => {
                                    const next = new Set(prev)
                                    if (next.has(sec.id)) next.delete(sec.id)
                                    else next.add(sec.id)
                                    return next
                                  })
                                }
                                className="text-xs font-semibold text-[#5b665d] transition-colors hover:text-[#1e201e]"
                              >
                                {expanded ? 'Show less' : 'Show all'}
                              </button>
                            )}
                          </div>
                        </div>

                        <div
                          className={
                            expanded
                              ? 'grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'
                              : 'flex gap-4 overflow-x-auto pb-2 [scrollbar-width:thin]'
                          }
                        >
                          {sec.items.map((item) => {
                            const isArtist = item.kind === 'artist'
                            return (
                              <div
                                key={`${sec.id}-${item.uri}`}
                                onClick={() => openExploreItem(item)}
                                role="button"
                                tabIndex={0}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault()
                                    openExploreItem(item)
                                  }
                                }}
                                className={`group flex cursor-pointer flex-col gap-2.5 rounded-[20px] border border-white/75 bg-white/48 p-3 text-left shadow-[0_6px_20px_rgba(30,32,30,0.04)] backdrop-blur-xl transition-all hover:bg-white/82 ${
                                  expanded ? 'w-full' : 'w-[166px] shrink-0'
                                }`}
                              >
                                <div className="relative aspect-square w-full">
                                  <span
                                    className={`block size-full overflow-hidden border border-white/75 shadow-xs ${
                                      isArtist ? 'rounded-full' : 'rounded-[14px]'
                                    }`}
                                  >
                                    <OrganicCoverArt
                                      track={{
                                        id: item.id,
                                        title: item.title,
                                        artworkUrl: item.artworkUrl ?? undefined,
                                        palette: paletteForId(item.id),
                                      }}
                                    />
                                  </span>
                                  <button
                                    type="button"
                                    aria-label={`Play ${item.title}`}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      void playExploreItemDirectly(item)
                                    }}
                                    className="absolute right-2 bottom-2 flex size-10 translate-y-1.5 items-center justify-center rounded-full bg-[#5f7766] text-white opacity-0 shadow-[0_8px_20px_rgba(30,45,35,0.28)] transition-all group-hover:translate-y-0 group-hover:opacity-100 hover:scale-105 hover:bg-[#4e6555]"
                                  >
                                    <HugeiconsIcon icon={PlayIcon} size={17} />
                                  </button>
                                </div>

                                <div className={`min-w-0 ${isArtist ? 'text-center' : ''}`}>
                                  <p className="truncate text-[13.5px] font-semibold text-[#1e201e]">
                                    {item.title}
                                  </p>
                                  <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-[#6b7069]">
                                    {item.subtitle}
                                  </p>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      </section>
                    )
                  })
                ) : !loadingExplore ? (
                  <div className="flex flex-col items-center justify-center gap-3 rounded-[24px] border border-white/75 bg-white/50 py-14 text-center backdrop-blur-xl">
                    <HugeiconsIcon icon={SpotifyIcon} size={32} className="text-[#5f7766]" />
                    <p className="text-sm font-semibold text-[#1e201e]">
                      {spotifyConnected ? 'Loading your personalized mixes…' : 'Connect Spotify for Personalized Mixes'}
                    </p>
                    <p className="max-w-sm text-xs text-[#6a6f68]">
                      Search any song above on Spotify or YouTube, or refresh to load your Daily Mixes & Recommendations.
                    </p>
                    <div className="mt-1 flex items-center gap-2">
                      {spotifyConnected ? (
                        <GlassButton
                          size="sm"
                          material="tinted"
                          className={darkMode ? 'bg-[#e8edf5] text-[#111318]' : 'bg-[#5f7766] text-white'}
                          onClick={() => {
                            setExploreFeed(null)
                            setLoadingExplore(false)
                          }}
                        >
                          Refresh Explore
                        </GlassButton>
                      ) : (
                        <GlassButton
                          size="sm"
                          material="tinted"
                          className={darkMode ? 'bg-[#e8edf5] text-[#111318]' : 'bg-[#5f7766] text-white'}
                          onClick={() => void handleConnectSpotify()}
                        >
                          Connect Spotify
                        </GlassButton>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              /* LIST / GLOBAL SEARCH / LIBRARY (LIKED · ALBUMS · ARTISTS) / PLAYLISTS */
              <div className="mx-auto flex w-full max-w-[920px] flex-col gap-6">
                {/* Prominent Frosted Global Search Bar during Active Search */}
                {isSearchingView && (
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex h-12 min-w-[260px] flex-1 items-center gap-3 rounded-2xl border border-white/80 bg-white/68 px-4 shadow-[0_6px_22px_rgba(30,32,30,0.06)] backdrop-blur-xl transition-all focus-within:border-[#6f8977]/60 focus-within:bg-white/88">
                      <HugeiconsIcon icon={Search01Icon} size={18} className="shrink-0 text-[#5e645d]" />
                      <input
                        ref={exploreSearchInputRef}
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && searchQuery.trim().length >= 2) {
                            if (searchTimerRef.current) window.clearTimeout(searchTimerRef.current)
                            runGlobalSearch(searchQuery, searchSource)
                          } else if (e.key === 'Escape') {
                            setSearchQuery('')
                          }
                        }}
                        placeholder="Search any song, artist, album, or remix…"
                        aria-label="Global music search"
                        className="w-full bg-transparent text-[14.5px] text-[#1e201e] outline-none placeholder:text-[#7c8079]"
                      />
                      {searching && (
                        <span className="size-4 shrink-0 animate-spin rounded-full border-2 border-[#47614e]/25 border-t-[#47614e]" />
                      )}
                      {searchQuery && (
                        <button
                          type="button"
                          aria-label="Clear search"
                          onClick={() => setSearchQuery('')}
                          className="flex size-6 shrink-0 items-center justify-center rounded-full bg-black/[0.06] text-xs font-semibold text-[#555a54] hover:bg-black/[0.12] hover:text-[#1e201e]"
                        >
                          ×
                        </button>
                      )}
                    </label>

                    <LiquidSegmentedCapsule
                      aria-label="Search source"
                      height={44}
                      theme={uiTheme}
                      className="w-[196px] shrink-0"
                      value={searchSource}
                      onValueChange={(v) => setSearchSource(v as 'spotify' | 'youtube')}
                      options={[
                        { value: 'spotify', label: 'Spotify' },
                        { value: 'youtube', label: 'YouTube' },
                      ]}
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight text-[#1e201e]">
                      {isSpotifyPlaylistLink
                        ? 'Import Spotify Playlist'
                        : isSearchingView
                          ? `Results for "${searchQuery.trim()}"`
                          : section === 'playlists'
                            ? browsedPlaylist?.playlist.name ?? activePlaylist?.name ?? 'Playlists'
                            : section === 'library'
                              ? 'Library'
                              : section === 'explore'
                                ? 'Explore & Discover'
                                : homeTab === 'recommended'
                                  ? 'Recommended'
                                  : 'Recently Played'}
                    </h1>
                    <p className="mt-1 text-xs text-[#6a6f68]">
                      {isSpotifyPlaylistLink
                        ? 'Ready to save directly to your Spotify library'
                        : searching
                          ? `Searching ${searchSource === 'youtube' || !spotifyConnected ? 'YouTube' : 'Spotify'} catalog…`
                          : loadingDetail
                            ? 'Loading…'
                            : isSearchingView
                              ? `${displayedTracks.length} songs from ${searchSource === 'youtube' || !spotifyConnected ? 'YouTube' : 'Spotify'}`
                              : section === 'library' && librarySubTab === 'albums'
                                ? `${albums.length} saved albums`
                              : section === 'library' && librarySubTab === 'artists'
                                ? `${artists.length} followed artists`
                                : section === 'home' && homeTab === 'recent'
                                  ? `${displayedTracks.length} recently played songs`
                                  : section === 'home' && homeTab === 'recommended'
                                    ? `${displayedTracks.length} recommended songs`
                                    : `${displayedTracks.length} songs · Zero-duplicate guard`}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {section === 'playlists' && browsedPlaylist && !isSearchingView && spotifyConnected && (
                      <GlassButton
                        size="sm"
                        material="clear"
                        tint={darkMode ? 0.06 : 0.35}
                        disabled={importingPlaylist}
                        icon={<HugeiconsIcon icon={PlusSignIcon} />}
                        iconPosition="start"
                        onClick={() => void handleImportPlaylistLink(`spotify:playlist:${browsedPlaylist.playlist.id}`)}
                      >
                        {playlists.some((p) => p.id === browsedPlaylist.playlist.id)
                          ? 'In Library ✓'
                          : 'Save to Your Playlists'}
                      </GlassButton>
                    )}

                    {section === 'playlists' && !browsedPlaylist && !isSearchingView && activePlaylist && (
                      <GlassButton
                        size="sm"
                        material="clear"
                        tint={darkMode ? 0.06 : 0.35}
                        disabled={removingPlaylist}
                        onClick={() => void removePlaylistDialog.open()}
                      >
                        Remove
                      </GlassButton>
                    )}

                    {(section !== 'library' || librarySubTab === 'liked' || searchQuery.trim() !== '') &&
                      displayedTracks.length > 0 && (
                        <>
                          <GlassButton
                            size="sm"
                            material="tinted"
                            className={darkMode ? 'bg-[#e8edf5] text-[#111318]' : 'bg-[#5f7766] text-white'}
                            icon={<HugeiconsIcon icon={PlayIcon} />}
                            iconPosition="start"
                            onClick={() =>
                              playTrackFromList(
                                displayedTracks[0],
                                displayedTracks.map((t) => t.id),
                              )
                            }
                          >
                            Play All
                          </GlassButton>
                          <GlassButton
                            size="sm"
                            material="clear"
                            tint={darkMode ? 0.06 : 0.35}
                            icon={<HugeiconsIcon icon={ShuffleIcon} />}
                            iconPosition="start"
                            onClick={() => {
                              const shuffled = [...displayedTracks].sort(() => Math.random() - 0.5)
                              setShuffle(true)
                              playTrackFromList(
                                shuffled[0],
                                shuffled.map((t) => t.id),
                              )
                            }}
                          >
                            Shuffle
                          </GlassButton>
                        </>
                      )}

                    {section === 'library' && searchQuery.trim() === '' && (
                      <LiquidSegmentedCapsule
                        aria-label="Library sections"
                        height={40}
                        theme={uiTheme}
                        className="ml-1 w-[276px]"
                        value={librarySubTab}
                        onValueChange={(v) => setLibrarySubTab(v as LibrarySubTab)}
                        options={[
                          { value: 'liked', label: `Liked (${likedIds.size})` },
                          { value: 'albums', label: 'Albums' },
                          { value: 'artists', label: 'Artists' },
                        ]}
                      />
                    )}
                  </div>
                </div>

                {/* Auto-detect pasted Spotify Playlist Link in Search bar */}
                {isSearchingView && isSpotifyPlaylistLink ? (
                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-[22px] border border-white/80 bg-white/65 px-5 py-4 shadow-[0_8px_26px_rgba(30,32,30,0.06)] backdrop-blur-xl">
                    <div>
                      <p className="text-[15px] font-semibold text-[#1e201e]">Spotify Playlist Link Detected</p>
                      <p className="mt-0.5 text-xs text-[#6a6f68]">
                        Press Enter or click Add Playlist to save it to Your Playlists and load all songs.
                      </p>
                    </div>
                    <GlassButton
                      size="sm"
                      material="tinted"
                      disabled={importingPlaylist}
                      className={darkMode ? 'bg-[#e8edf5] text-[#111318]' : 'bg-[#5f7766] text-white'}
                      icon={<HugeiconsIcon icon={PlusSignIcon} />}
                      iconPosition="start"
                      onClick={() => void handleImportPlaylistLink(searchQuery)}
                    >
                      {importingPlaylist ? 'Importing…' : 'Add Playlist'}
                    </GlassButton>
                  </div>
                ) : (
                <>
                {/* Search Error Banner with instant Retry or YouTube switch */}
                {isSearchingView && searchError && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#c98b79]/40 bg-white/70 px-4 py-3 text-xs text-[#5d3328]">
                    <span>Search issue: {searchError}</span>
                    <div className="flex items-center gap-2">
                      <GlassButton
                        size="sm"
                        material="clear"
                        tint={darkMode ? 0.06 : 0.35}
                        onClick={() => runGlobalSearch(searchQuery, searchSource)}
                      >
                        Retry
                      </GlassButton>
                      {searchSource === 'spotify' && (
                        <GlassButton
                          size="sm"
                          material="tinted"
                          className={darkMode ? 'bg-[#e8edf5] text-[#111318]' : 'bg-[#5f7766] text-white'}
                          onClick={() => setSearchSource('youtube')}
                        >
                          Try YouTube
                        </GlassButton>
                      )}
                    </div>
                  </div>
                )}

                {/* Live Search Artists, Albums & Public Playlists Strip */}
                {isSearchingView &&
                  searchSource === 'spotify' &&
                  searchResult &&
                  (searchResult.artists.length > 0 ||
                    searchResult.albums.length > 0 ||
                    searchResult.playlists.length > 0) && (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                      {searchResult.artists.slice(0, 2).map((art) => {
                        const isFav = followedArtistIds.has(art.id)
                        return (
                          <div
                            key={art.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => void openArtist(art.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                void openArtist(art.id)
                              }
                            }}
                            className="flex cursor-pointer items-center gap-2.5 rounded-2xl border border-white/75 bg-white/52 p-2.5 text-left transition-colors hover:bg-white/80"
                          >
                            <span className="size-11 shrink-0 overflow-hidden rounded-full border border-white/80">
                              <OrganicCoverArt
                                track={{
                                  id: art.id,
                                  title: art.name,
                                  artworkUrl: art.artworkUrl ?? undefined,
                                  palette: paletteForId(art.id),
                                }}
                              />
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-[#1e201e]">{art.name}</p>
                              <p className="text-[11px] text-[#6e736c]">{isFav ? 'Favorite Artist' : 'Artist'}</p>
                            </div>
                            <button
                              type="button"
                              aria-label={isFav ? `Remove ${art.name} from favorites` : `Add ${art.name} to favorites`}
                              title={isFav ? 'Remove from Favorite Artists' : 'Add to Favorite Artists'}
                              onClick={(e) => {
                                e.stopPropagation()
                                void toggleFollowArtist(art)
                              }}
                              className={`flex size-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                                isFav
                                  ? 'bg-[#7d9583]/22 text-[#45634d]'
                                  : 'text-[#757a73] hover:bg-black/[0.06] hover:text-[#1e201e]'
                              }`}
                            >
                              <HugeiconsIcon icon={FavouriteIcon} size={15} />
                            </button>
                          </div>
                        )
                      })}
                      {searchResult.albums.slice(0, 1).map((alb) => (
                        <button
                          key={alb.id}
                          type="button"
                          onClick={() => void openAlbum(alb.id)}
                          className="flex items-center gap-3 rounded-2xl border border-white/75 bg-white/52 p-2.5 text-left transition-colors hover:bg-white/80"
                        >
                          <span className="size-11 shrink-0 overflow-hidden rounded-xl border border-white/80">
                            <OrganicCoverArt
                              track={{
                                id: alb.id,
                                title: alb.name,
                                artworkUrl: alb.artworkUrl ?? undefined,
                                palette: paletteForId(alb.id),
                              }}
                            />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-[#1e201e]">{alb.name}</p>
                            <p className="truncate text-[11px] text-[#6e736c]">Album · {alb.artist}</p>
                          </div>
                        </button>
                      ))}
                      {searchResult.playlists.slice(0, 1).map((pl) => (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => void openPublicPlaylist(pl)}
                          className="flex items-center gap-3 rounded-2xl border border-white/75 bg-white/52 p-2.5 text-left transition-colors hover:bg-white/80"
                        >
                          <span className="size-11 shrink-0 overflow-hidden rounded-xl border border-white/80">
                            <OrganicCoverArt
                              track={{
                                id: pl.id,
                                title: pl.name,
                                artworkUrl: pl.artworkUrl ?? undefined,
                                palette: paletteForId(pl.id),
                              }}
                            />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-[#1e201e]">{pl.name}</p>
                            <p className="truncate text-[11px] text-[#6e736c]">Playlist · {pl.owner}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                {/* Library -> Albums Grid */}
                {section === 'library' && librarySubTab === 'albums' && searchQuery.trim() === '' ? (
                  albums.length === 0 ? (
                    <div className="flex flex-col items-center justify-center gap-2.5 rounded-[24px] border border-white/75 bg-white/48 py-16 text-center">
                      <HugeiconsIcon icon={SpotifyIcon} size={30} className="text-[#697c6f]" />
                      <p className="text-sm font-semibold text-[#1e201e]">
                        {spotifyConnected ? 'No saved albums yet' : 'Connect Spotify to view your Albums'}
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                      {albums.map((alb) => (
                        <button
                          key={alb.id}
                          type="button"
                          onClick={() => void openAlbum(alb.id)}
                          className="group flex flex-col gap-2 rounded-2xl border border-white/75 bg-white/50 p-3 text-left transition-all hover:bg-white/82"
                        >
                          <span className="aspect-square w-full overflow-hidden rounded-xl border border-white/75">
                            <OrganicCoverArt
                              track={{
                                id: alb.id,
                                title: alb.name,
                                artworkUrl: alb.artworkUrl ?? undefined,
                                palette: paletteForId(alb.id),
                              }}
                            />
                          </span>
                          <p className="truncate text-[13.5px] font-semibold text-[#1e201e]">{alb.name}</p>
                          <p className="truncate text-xs text-[#6a6f68]">
                            {alb.artist} · {alb.releaseYear}
                          </p>
                        </button>
                      ))}
                    </div>
                  )
                ) : section === 'library' && librarySubTab === 'artists' && searchQuery.trim() === '' ? (
                  artists.length === 0 ? (
                    <div className="flex flex-col items-center justify-center gap-2.5 rounded-[24px] border border-white/75 bg-white/48 py-16 text-center">
                      <HugeiconsIcon icon={SpotifyIcon} size={30} className="text-[#697c6f]" />
                      <p className="text-sm font-semibold text-[#1e201e]">
                        {spotifyConnected ? 'No followed artists yet' : 'Connect Spotify to view your Artists'}
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                      {artists.map((art) => (
                        <button
                          key={art.id}
                          type="button"
                          onClick={() => void openArtist(art.id)}
                          className="group flex flex-col items-center gap-2.5 rounded-2xl border border-white/75 bg-white/50 p-4 text-center transition-all hover:bg-white/82"
                        >
                          <span className="size-24 overflow-hidden rounded-full border-2 border-white/80 shadow-xs">
                            <OrganicCoverArt
                              track={{
                                id: art.id,
                                title: art.name,
                                artworkUrl: art.artworkUrl ?? undefined,
                                palette: paletteForId(art.id),
                              }}
                            />
                          </span>
                          <p className="w-full truncate text-[13.5px] font-semibold text-[#1e201e]">{art.name}</p>
                          <p className="text-[11px] text-[#6c716a]">{art.followers.toLocaleString()} followers</p>
                        </button>
                      ))}
                    </div>
                  )
                ) : (
                  renderTrackList(displayedTracks, section === 'playlists')
                )}
                </>
                )}
              </div>
            )}
          </main>

          {/* Compact Frosted Bottom Mini-Player */}
          {!isNowPlayingHero && (
            <footer className="flex h-16 shrink-0 items-center justify-between gap-6 border-t border-black/[0.06] bg-white/50 px-6 backdrop-blur-xl">
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('')
                  setHomeTab('now_playing')
                  navigateTo('home')
                }}
                className="flex min-w-0 items-center gap-3 text-left"
              >
                <span className="size-10 shrink-0 overflow-hidden rounded-[10px] border border-white/75 shadow-xs">
                  <OrganicCoverArt track={currentTrack} />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-[#1e201e]">{currentTrack.title}</p>
                  <p className="truncate text-[11.5px] text-[#6a6f68]">{currentTrack.artist}</p>
                </div>
              </button>

              <div className="flex max-w-md flex-1 items-center gap-3">
                <button
                  type="button"
                  aria-label="Previous"
                  onClick={prevTrack}
                  className="text-[#454a44] hover:text-[#1e201e]"
                >
                  <HugeiconsIcon icon={PreviousIcon} size={16} />
                </button>
                <button
                  type="button"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  onClick={() => setIsPlaying((p) => !p)}
                  className="flex size-9 shrink-0 items-center justify-center rounded-full border border-white/80 bg-white/90 text-[#1e201e] shadow-xs"
                >
                  {audioLoading ? (
                    <span className="size-3.5 animate-spin rounded-full border-2 border-[#47614e]/25 border-t-[#47614e]" />
                  ) : (
                    <HugeiconsIcon icon={isPlaying ? PauseIcon : PlayIcon} size={16} />
                  )}
                </button>
                <button
                  type="button"
                  aria-label="Next"
                  onClick={nextTrack}
                  className="text-[#454a44] hover:text-[#1e201e]"
                >
                  <HugeiconsIcon icon={NextIcon} size={16} />
                </button>

                <div className="min-w-0 flex-1">
                  <RangeSlider
                    label=""
                    showValue={false}
                    size="sm"
                    theme={uiTheme}
                    restFrost={0}
                    color={darkMode ? '#b8c2cf' : '#76887a'}
                    value={progressPercent}
                    onChange={(pct) => seekTo((pct / 100) * effectiveDurationSec)}
                  />
                </div>
                <span className="w-10 text-right text-[11px] tabular-nums text-[#6d726b]">
                  {formatDuration(progressSec)}
                </span>
              </div>

              <div className="flex w-36 items-center justify-end gap-2">
                <button
                  type="button"
                  aria-label={muted ? 'Unmute' : 'Mute'}
                  onClick={() => setMuted((m) => !m)}
                  className="text-[#545953] hover:text-[#1e201e]"
                >
                  <HugeiconsIcon icon={muted || volume === 0 ? VolumeMute01Icon : VolumeHighIcon} size={16} />
                </button>
                <div className="min-w-0 flex-1">
                  <RangeSlider
                    label=""
                    showValue={false}
                    size="sm"
                    theme={uiTheme}
                    restFrost={0}
                    color={darkMode ? '#b8c2cf' : '#76887a'}
                    value={muted ? 0 : volume}
                    onChange={(v) => {
                      setMuted(false)
                      setVolume(v)
                    }}
                  />
                </div>
                <button
                  type="button"
                  aria-label="Cinema Fullscreen Mode (F)"
                  title="Cinema Fullscreen Lyrics (F)"
                  onClick={() => setCinemaMode(true)}
                  className="rounded-full p-1 text-[#545953] transition-colors hover:bg-black/[0.06] hover:text-[#1e201e]"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M8 3H5a2 2 0 0 0-2 2v3" />
                    <path d="M21 8V5a2 2 0 0 0-2-2h-3" />
                    <path d="M3 16v3a2 2 0 0 0 2 2h3" />
                    <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
                  </svg>
                </button>
              </div>
            </footer>
          )}
        </div>

        {/* Light-Mode Verbatim GlassDialog: Create Playlist */}
        <GlassDialog modal="trap-focus" controller={createPlaylistDialog}>
          <GlassDialogContent inline>
            <GlassDialogTitle>New Playlist</GlassDialogTitle>
            <GlassDialogDescription>
              {spotifyConnected
                ? 'Creates a private playlist on your Spotify account.'
                : 'Create a playlist stored in your library.'}
            </GlassDialogDescription>
            <form
              method="dialog"
              className="flex flex-col gap-4"
              onSubmit={(ev) => {
                const name = String(new FormData(ev.currentTarget).get('playlistName') ?? '')
                void handleCreatePlaylist(name)
              }}
            >
              <input
                name="playlistName"
                aria-label="Playlist name"
                placeholder="Playlist name"
                required
                autoComplete="off"
                className="-mx-2 h-12 rounded-full bg-current/8 px-5 outline-none placeholder:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6c8473]"
              />
              <GlassDialogFooter>
                <GlassDialogClose>Cancel</GlassDialogClose>
                <GlassDialogClose type="submit" variant="solid">
                  Create
                </GlassDialogClose>
              </GlassDialogFooter>
            </form>
          </GlassDialogContent>
        </GlassDialog>

        {/* Light-Mode Verbatim GlassDialog: Add to Playlist */}
        <GlassDialog modal="trap-focus" controller={addToPlaylistDialog}>
          <GlassDialogContent inline>
            <GlassDialogTitle>Add to Playlist</GlassDialogTitle>
            <GlassDialogDescription>
              {pendingTrackForPlaylist
                ? `Choose a playlist for "${pendingTrackForPlaylist.title}".`
                : 'Choose a playlist.'}
            </GlassDialogDescription>
            <div className="flex max-h-60 min-h-0 flex-col gap-1.5 overflow-y-auto">
              {playlists.map((pl) => {
                const alreadyIn = pendingTrackForPlaylist
                  ? pl.trackIds.includes(pendingTrackForPlaylist.id)
                  : false
                return (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => {
                      if (pendingTrackForPlaylist) void addTrackToPlaylist(pl.id, pendingTrackForPlaylist)
                    }}
                    className="flex items-center justify-between rounded-xl border border-black/[0.08] bg-white/60 px-3.5 py-2.5 text-left text-sm transition-colors hover:bg-white/90"
                  >
                    <span className="truncate font-medium text-[#1e201e]">{pl.name}</span>
                    <span className="text-xs text-[#6a6f68]">
                      {alreadyIn ? 'Already added' : `${pl.remoteCount ?? pl.trackIds.length} songs`}
                    </span>
                  </button>
                )
              })}
            </div>
            <GlassDialogFooter>
              <GlassDialogClose>Cancel</GlassDialogClose>
            </GlassDialogFooter>
          </GlassDialogContent>
        </GlassDialog>

        {/* Light-Mode Verbatim GlassDialog: Confirm Remove Playlist */}
        <GlassDialog modal="trap-focus" controller={removePlaylistDialog}>
          <GlassDialogContent inline>
            <GlassDialogTitle>Remove Playlist</GlassDialogTitle>
            <GlassDialogDescription>
              {activePlaylist
                ? `Remove "${activePlaylist.name}" from Your Playlists?`
                : 'Remove this playlist from your library?'}
            </GlassDialogDescription>
            <GlassDialogFooter>
              <GlassDialogClose>Cancel</GlassDialogClose>
              <GlassDialogClose
                variant="solid"
                onClick={() => {
                  if (activePlaylist) void handleRemovePlaylist(activePlaylist)
                }}
              >
                Remove
              </GlassDialogClose>
            </GlassDialogFooter>
          </GlassDialogContent>
        </GlassDialog>

        <GlassToaster title="Vybe SO" />

        {cinemaMode && (
          <CinemaMode
            track={{
              id: currentTrack.id,
              title: currentTrack.title,
              artist: currentTrack.artist,
              album: currentTrack.album,
              durationSec: currentTrack.durationSec,
              artworkUrl: currentTrack.artworkUrl,
              palette: [currentTrack.palette[0], currentTrack.palette[1], currentTrack.palette[2]],
            }}
            isPlaying={isPlaying}
            audioLoading={audioLoading}
            progressSec={progressSec}
            durationSec={effectiveDurationSec}
            isLiked={likedIds.has(currentTrack.id)}
            shuffle={shuffle}
            repeat={repeat}
            muted={muted}
            lyricsData={lyricsData}
            lyricsLoading={lyricsLoading}
            activeLyricIdx={activeLyricIdx}
            effectMode={cinemaEffect}
            lyricStyle={cinemaLyricStyle}
            onCycleEffect={cycleCinemaEffect}
            onCycleLyricStyle={cycleCinemaLyricStyle}
            onClose={() => setCinemaMode(false)}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            onPrev={prevTrack}
            onNext={nextTrack}
            onSeek={seekTo}
            onToggleLike={() => void toggleLike(currentTrack)}
            onToggleShuffle={() => setShuffle((s) => !s)}
            onToggleRepeat={() => setRepeat((r) => !r)}
            onToggleMute={() => setMuted((m) => !m)}
          />
        )}
      </div>
    </div>
  )
}
