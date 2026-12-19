export interface Track {
  id: string
  title: string
  artist: string
  album: string
  durationSec: number
  artworkUrl?: string
  /** Serene earthy / sage palette used for organic cover art when album cover is not yet synced */
  palette: [string, string, string, string]
}

export interface Playlist {
  id: string
  name: string
  owner: string
  trackIds: string[]
}

export const INITIAL_TRACKS: Track[] = [
  {
    id: 'trk-1',
    title: 'Fi Hwak',
    artist: 'Didine Canon 16, Djalil Palermo',
    album: 'Fi Hwak',
    durationSec: 215,
    palette: ['#8da393', '#c89b7e', '#e5d4c1', '#6e8173'],
  },
  {
    id: 'trk-2',
    title: 'Rosalinda',
    artist: 'Didine Canon 16, Flashy OTR',
    album: 'Rosalinda',
    durationSec: 207,
    palette: ['#b59e88', '#83988a', '#dfd6c9', '#9b775f'],
  },
  {
    id: 'trk-3',
    title: 'LILA',
    artist: 'ReD1',
    album: 'LILA',
    durationSec: 141,
    palette: ['#7e9587', '#d1bfa9', '#ece6dc', '#5f7367'],
  },
  {
    id: 'trk-4',
    title: 'Fi Aman',
    artist: 'ReD1',
    album: 'Fi Aman',
    durationSec: 223,
    palette: ['#a4866f', '#8ea292', '#e7dfd4', '#6c7c6f'],
  },
  {
    id: 'trk-5',
    title: 'habibi',
    artist: 'Saintemin',
    album: 'habibi',
    durationSec: 139,
    palette: ['#97a99b', '#c6a78c', '#ede8df', '#76867a'],
  },
  {
    id: 'trk-6',
    title: 'KILOWAT',
    artist: 'Stormy',
    album: 'DESPERADO',
    durationSec: 164,
    palette: ['#76887c', '#b7896d', '#e0d3c3', '#5a685e'],
  },
]

export const INITIAL_PLAYLISTS: Playlist[] = [
  {
    id: 'pl-rap',
    name: 'RAP',
    owner: 'You',
    trackIds: ['trk-1', 'trk-2', 'trk-3', 'trk-4', 'trk-5', 'trk-6'],
  },
  {
    id: 'pl-chill',
    name: 'Late Night',
    owner: 'You',
    trackIds: ['trk-4', 'trk-5'],
  },
  {
    id: 'pl-studio',
    name: 'Quiet Studio',
    owner: 'You',
    trackIds: ['trk-1', 'trk-3', 'trk-5'],
  },
]

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const m = Math.floor(s / 60)
  const rem = s % 60
  return `${m.toString().padStart(2, '0')}:${rem.toString().padStart(2, '0')}`
}
