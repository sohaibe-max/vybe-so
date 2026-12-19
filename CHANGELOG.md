# Changelog

All notable changes to Vybe SO are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] - 2026-12-19

First public release.

### Added

- **Desktop shell**: Tauri 2 desktop app for Windows with a frameless, draggable window, custom window controls, transparent background, and a single-instance guard that focuses the existing window.
- **Liquid Glass UI**: WebGL2 liquid-glass component kit (vertical navigation, segmented tabs, buttons, sliders, dialog, select, popover, dropdown menu, toast), light Sage theme, and dark Tahoe Obsidian theme with album-art-reactive background glow.
- **Spotify integration**:
  - Sign in through an embedded Spotify web view; no developer API keys needed.
  - Home views: Now Playing, Recommended, and Recently Played.
  - Explore shelves, shortcuts, favorite artists, and related-artist suggestions.
  - Library: Liked songs, saved albums, and followed artists.
  - Artist and album detail views.
  - Search for tracks, albums, artists, and public playlists.
  - Playlist create (private on Spotify), import from a public link, save public playlists, add and remove tracks, remove playlists, like/unlike tracks, and follow/unfollow artists.
  - Zero-Duplicate Playlist Guard.
- **Rust audio engine**:
  - Pure-Rust YouTube Music and InnerTube stream resolver with YouTube web search fallback.
  - Local streaming proxy on `127.0.0.1` on a random port with a random per-run access token.
  - In-memory stream cache (160 entries, 3-hour TTL) and persistent track-to-video map (1500 entries).
  - Background prewarm of upcoming queue tracks, plus hover prewarm.
  - Audio quality presets: Data Saver (96 kbps), Standard (160 kbps), High (256 kbps Opus).
  - Playback speed modes: Normal, Slowed, and Sped Up.
- **Lyrics**: LRCLib exact lookup with search fallback, synced LRC and plain lyrics, 80-entry cache, click-to-seek lines, and an Up Next queue panel.
- **Cinema Mode**: fullscreen lyrics view with three background effects (GPU Fluid Smoke, Liquid Water Surface, Fluid Ribbon) and five lyric styles (Apple Classic, Spicy Word-Fill, Cinema Center Stage, Editorial Serif, Kinetic Word Pop).
- **Keyboard shortcuts**: Space, arrow keys, M, F, Esc, Ctrl+B, Ctrl+K, Ctrl+S, and Ctrl+L.
- **Browser preview mode**: built-in demo library when the app runs outside the Tauri runtime.
- **Project documentation**: README, MIT License, changelog, contributing guide, and GitHub issue templates.

### Security

- No API keys, tokens, or credentials are stored in the repository; no `.env` file is needed.
- The Spotify session is stored only on the local computer and is deleted on sign out.
- The local audio proxy accepts requests only from `127.0.0.1` and requires a random per-run token.
- Artwork fetching accepts `https://` URLs only and enforces a size limit.

[Unreleased]: https://github.com/sohaibe-max/vybe-so/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/sohaibe-max/vybe-so/releases/tag/v1.0.0
