# Vybe SO

**A liquid-glass desktop music player for Windows, built with Tauri v2, Rust, React, and TypeScript.**

[![License: MIT](https://img.shields.io/badge/License-MIT-5f7766?style=flat-square)](LICENSE)
[![Version](https://img.shields.io/badge/version-v1.0.0-5f7766?style=flat-square)](https://github.com/sohaibe-max/vybe-so/releases/tag/v1.0.0)
![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8D8?style=flat-square)
![Rust](https://img.shields.io/badge/Rust-2021-B7410E?style=flat-square&logo=rust&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?style=flat-square&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)

---

## Overview

Vybe SO is a Windows desktop music player. It signs in to your Spotify account through an embedded web view, shows your library and playlists, and plays audio through a pure-Rust engine that resolves streams from YouTube Music. The interface uses a custom WebGL2 "liquid glass" component kit with a light sage theme and a dark Tahoe Obsidian theme.

You do not need Spotify developer API keys or environment files. The app reads your Spotify session from the sign-in web view and keeps it on your own computer.

## Features

### Liquid Glass interface

- Custom frameless window with draggable title bar and window controls (minimize, maximize, close).
- Light "Sage" theme and dark "Tahoe Obsidian" theme. In dark mode, the background glow follows the current album artwork.
- WebGL2 liquid-glass controls: navigation, segmented tabs, buttons, sliders, dialog, select, popover, dropdown menu, toast, and more (`src/components/liquid-glass/`).
- Organic generated cover art when a release has no artwork.
- Sidebar with Home, Explore, Library, Playlists, your playlists, Spotify account, and Settings.

### Spotify library

- Sign in with a free or Premium Spotify account from an in-app web view. Sign out from Settings.
- Home tabs: **Now Playing**, **Recommended**, and **Recently Played**.
- **Explore**: personalized shelves, shortcuts, "Your favorite artists", and "Artists you might like". Falls back to curated shelves from search when the live feed is empty.
- **Library**: Liked songs, saved albums, and followed artists.
- Open artist pages (top tracks and albums) and album pages.
- Search Spotify for tracks, albums, artists, and public playlists.
- Playlists: create a private Spotify playlist, browse and save public playlists, and paste a Spotify playlist link into the search bar to import it.
- Like and unlike tracks, follow and unfollow artists, add and remove tracks, and remove playlists.
- **Zero-Duplicate Playlist Guard**: prevents the same track from being added twice to a playlist.

### Rust audio engine

- Resolves each track to a YouTube Music stream with a pure-Rust InnerTube client (`src-tauri/src/audio.rs`). No Python and no external downloader binaries.
- Streams through a small local HTTP proxy bound to `127.0.0.1` on a random port. Each run uses a random access token.
- In-memory stream cache (up to 160 entries, 3-hour lifetime) and a persistent track-to-video map (up to 1500 entries).
- **Instant Playback Prewarm**: resolves upcoming queue tracks in the background, and prewarms tracks on hover.
- Audio quality presets: Data Saver (96 kbps), Standard (160 kbps), High (256 kbps Opus).
- Playback speed modes: Normal, Slowed, and Sped Up.
- Shuffle, repeat, volume, mute, click-to-seek waveform, and queue ("Up Next").
- YouTube search source for tracks that are not in the Spotify catalog.

### Synced lyrics and Cinema Mode

- Lyrics come from [LRCLib](https://lrclib.net): exact lookup first, then search fallback. Synced LRC lines and plain lyrics are supported, with an 80-entry cache.
- Click a lyric line to seek to that time.
- **Cinema Mode** is a fullscreen view with three background effects (GPU Fluid Smoke, Liquid Water Surface, Fluid Ribbon) and five lyric styles (Apple Classic, Spicy Word-Fill, Cinema Center Stage, Editorial Serif, Kinetic Word Pop).

### Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Space` | Play / Pause |
| `←` / `→` | Seek 5 seconds backward / forward |
| `↑` / `↓` | Volume up / down |
| `M` | Mute / Unmute |
| `F` | Open / close Cinema Mode |
| `Esc` | Close Cinema Mode |
| `Ctrl+B` | Show / hide sidebar |
| `Ctrl+K` | Focus search |
| `Ctrl+S` | Cycle Cinema Mode background effect |
| `Ctrl+L` | Cycle Cinema Mode lyric style |

### Other

- Windows single-instance guard: launching the app twice focuses the existing window.
- "Windows Media Keys" setting registers play, pause, and skip handlers through the browser Media Session API.
- Browser preview mode: when the app runs in a normal browser (outside Tauri), it uses a built-in demo library (`src/data/demoLibrary.ts`) so you can review the interface.

## Screenshots

| Home — Now Playing (light Sage theme) | Home — Now Playing (dark Tahoe Obsidian theme) |
| --- | --- |
| ![Home view in the light Sage theme](assets/screenshots/home-light.png) | ![Home view in the dark Tahoe Obsidian theme](assets/screenshots/home-dark.png) |

| Explore (light theme) | Cinema Mode |
| --- | --- |
| ![Explore view with shelves, shortcuts, and favorite artists](assets/screenshots/explore-light.png) | ![Cinema Mode with synced lyrics over the Liquid Water Surface effect](assets/screenshots/cinema-water.png) |

![Cinema Mode with synced lyrics and dark artwork](assets/screenshots/cinema-dark.png)

*Captured from the desktop app with a Spotify account connected.*

## Tech Stack

| Layer | Tools |
| --- | --- |
| Frontend | React 19, TypeScript 5.8, Vite 6, Tailwind CSS 4 |
| UI | Custom `liquid-glass` component kit (WebGL2/Canvas), `@hugeicons/react`, `@ui-sdk/react` |
| Desktop shell | Tauri 2 (Rust, edition 2021) |
| Rust backend | Tokio, reqwest 0.12 (rustls, no OpenSSL), serde / serde_json |
| External data | Spotify web-player endpoints (Pathfinder / spclient), YouTube Music InnerTube, LRCLib lyrics API |

## Architecture

```
React UI (src/App.tsx, src/components)
        │  typed invoke wrappers (src/lib/tauri.ts)
        ▼
Tauri commands (src-tauri/src/lib.rs)
        ├── spotify.rs  ── Spotify sign-in web view, library, playlists, search
        ├── audio.rs    ── YouTube Music resolver, local 127.0.0.1 stream proxy, caches
        └── lyrics.rs   ── LRCLib lookup, LRC parser, lyrics cache
```

The frontend never calls Spotify, YouTube, or LRCLib directly. All network calls run in Rust, and the web view only receives plain data objects.

### How a track plays

1. The UI calls `audio_resolve` with the track id, title, artist, and quality preset.
2. `audio.rs` finds a YouTube video id: it checks the persisted map, then searches YouTube Music, then falls back to YouTube web search.
3. It requests stream formats from YouTube InnerTube (VISIONOS client) and picks an audio format for the chosen quality.
4. The UI receives a local URL such as `http://127.0.0.1:<port>/stream/<track_id>?tok=<token>` and plays it with an HTML audio element.
5. The proxy streams bytes from YouTube to the local audio element and caches the resolved stream metadata in memory.

### Project structure

```
neonmusic-rust/
├── .github/ISSUE_TEMPLATE/      # Bug report and feature request templates
├── assets/screenshots/          # README screenshots
├── src/                         # React + TypeScript frontend
│   ├── App.tsx                  # Main app shell, views, and player logic
│   ├── main.tsx                 # React entry point
│   ├── index.css                # Tailwind entry and global styles
│   ├── components/
│   │   ├── CinemaMode.tsx       # Fullscreen lyrics and visual effects
│   │   ├── LiquidVerticalNav.tsx
│   │   ├── LiquidSegmentedCapsule.tsx
│   │   └── liquid-glass/        # WebGL2 liquid-glass UI kit and controls
│   ├── data/demoLibrary.ts      # Demo tracks and playlists for browser preview
│   └── lib/tauri.ts             # Typed wrappers for every Tauri command
├── src-tauri/                   # Rust backend (Tauri v2)
│   ├── src/main.rs              # Entry point and Windows single-instance guard
│   ├── src/lib.rs               # Tauri command handlers and app setup
│   ├── src/spotify.rs           # Spotify sign-in, library, playlist, and search calls
│   ├── src/audio.rs             # YouTube Music resolver and local stream proxy
│   ├── src/lyrics.rs            # LRCLib client and LRC parser
│   ├── capabilities/default.json
│   ├── tauri.conf.json
│   └── Cargo.toml
├── CHANGELOG.md
├── CONTRIBUTING.md
├── LICENSE
└── README.md
```

### Local data and privacy

Vybe SO has no telemetry and no analytics. It stores these files on your computer:

| Path | Content |
| --- | --- |
| `%LOCALAPPDATA%\NeonMusicRust\session.json` | Spotify session token and profile. Deleted when you sign out. |
| `%LOCALAPPDATA%\NeonMusicRust\video_map.json` | Cached track-id to YouTube video-id map. |
| `%LOCALAPPDATA%\NeonMusicRust\auth.log`, `audio.log` | Local diagnostic logs (capped at 64 KB). |
| Browser `localStorage` (web view) | UI preferences such as theme, volume, quality, and speed mode. |

## Prerequisites

- **Windows 10 or 11** (the desktop build is Windows-focused).
- **Node.js 20 or newer** and npm.
- **Rust stable** with Cargo, plus the Tauri 2 Windows prerequisites from the [Tauri documentation](https://v2.tauri.app/start/prerequisites/):
  - Microsoft C++ Build Tools (MSVC toolchain),
  - WebView2 Runtime (included with Windows 11 and current Windows 10).
- **Tauri CLI 2** (not listed in `package.json`): install it once with:
  ```bash
  cargo install tauri-cli --version "^2"
  ```
  Use it with `cargo tauri ...`.

## Getting Started

### 1. Install dependencies

```bash
git clone https://github.com/sohaibe-max/vybe-so.git
cd vybe-so
npm install
```

### 2. Browser preview (fast UI check)

```bash
npm run dev
```

Open <http://localhost:1420>. In a browser, the app runs with the demo library and does not sign in to Spotify.

### 3. Desktop development

```bash
cargo tauri dev
```

This starts the Vite dev server (`npm.cmd run dev`) on `http://localhost:1420` and opens the Vybe SO desktop window.

### 4. Production build

```bash
npm run build          # type-check with tsc, then build the frontend into dist/
cargo tauri build      # compile the Rust backend and the desktop executable
```

The release executable is written to `src-tauri/target/release/VybeSO.exe`. Installer bundling is disabled in `src-tauri/tauri.conf.json` (`"bundle": { "active": false }`), so this build produces the executable only, not an `.msi` or installer.

## Configuration

No environment variables, API keys, or `.env` files are required.

Runtime settings are available in the app under **Settings**:

- Spotify account: connect, sign out, and sync the library.
- Streaming Audio Quality: Data Saver (96 kbps), Standard (160 kbps), or High (256 kbps Opus).
- Dark Mode (Tahoe Obsidian Glass).
- Instant Playback Prewarm.
- Zero-Duplicate Playlist Guard.
- Windows Media Keys.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before you open an issue or send a pull request.

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.

---

### Disclaimer

Vybe SO is an independent project and is not affiliated with, endorsed by, or sponsored by Spotify, YouTube, or Google. Spotify, YouTube Music, and LRCLib are third-party services with their own terms of service. The app uses unofficial Spotify web-player endpoints that can change without notice. Use the app only in ways that respect the terms of those services and your local laws.
