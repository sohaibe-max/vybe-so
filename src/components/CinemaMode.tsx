import { useEffect, useMemo, useRef, useState } from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  Cancel01Icon,
  FavouriteIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PreviousIcon,
  RepeatIcon,
  ShuffleIcon,
  VolumeHighIcon,
  VolumeMute01Icon,
} from '@hugeicons/core-free-icons'
import { fetchArtworkDataUrl, setWindowFullscreen, type LyricsResponse } from '../lib/tauri'

export type CinemaEffectMode = 'fluid' | 'water' | 'ribbon'
export type CinemaLyricStyle = 'apple' | 'karaoke' | 'center' | 'editorial' | 'kinetic'

export const CINEMA_EFFECT_ORDER: CinemaEffectMode[] = ['fluid', 'water', 'ribbon']

export const CINEMA_EFFECT_LABELS: Record<CinemaEffectMode, string> = {
  fluid: 'GPU Fluid Smoke',
  water: 'Liquid Water Surface',
  ribbon: 'Fluid Ribbon',
}

export const CINEMA_LYRIC_STYLE_ORDER: CinemaLyricStyle[] = [
  'apple',
  'karaoke',
  'center',
  'editorial',
  'kinetic',
]

export const CINEMA_LYRIC_STYLE_LABELS: Record<CinemaLyricStyle, string> = {
  apple: 'Apple Classic',
  karaoke: 'Spicy Word-Fill',
  center: 'Cinema Center Stage',
  editorial: 'Editorial Serif',
  kinetic: 'Kinetic Word Pop',
}

export interface CinemaTrackInfo {
  id: string
  title: string
  artist: string
  album: string
  durationSec: number
  artworkUrl?: string
  palette: [string, string, string]
}

interface CinemaModeProps {
  track: CinemaTrackInfo
  isPlaying: boolean
  audioLoading: boolean
  progressSec: number
  durationSec: number
  isLiked: boolean
  shuffle: boolean
  repeat: boolean
  muted: boolean
  lyricsData: LyricsResponse | null
  lyricsLoading: boolean
  activeLyricIdx: number
  effectMode: CinemaEffectMode
  lyricStyle: CinemaLyricStyle
  onCycleEffect: () => void
  onCycleLyricStyle: () => void
  onClose: () => void
  onTogglePlay: () => void
  onPrev: () => void
  onNext: () => void
  onSeek: (sec: number) => void
  onToggleLike: () => void
  onToggleShuffle: () => void
  onToggleRepeat: () => void
  onToggleMute: () => void
}

interface PaletteRGB {
  c1: [number, number, number]
  c2: [number, number, number]
  c3: [number, number, number]
}

interface ArtworkPackage {
  canvas: HTMLCanvasElement
  palette: PaletteRGB
}

const artworkCache = new Map<string, ArtworkPackage>()

function hexToRgb01(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim()
  if (clean.length !== 6) return [0.62, 0.45, 0.85]
  const n = parseInt(clean, 16)
  if (Number.isNaN(n)) return [0.62, 0.45, 0.85]
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6
  else if (max === g) h = ((b - r) / d + 2) / 6
  else h = ((r - g) / d + 4) / 6
  return [h, s, l]
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 1) + 1) % 1
  if (s <= 0) return [l, l, l]
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const f = (t: number) => {
    let x = t
    if (x < 0) x += 1
    if (x > 1) x -= 1
    if (x < 1 / 6) return p + (q - p) * 6 * x
    if (x < 1 / 2) return q
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6
    return p
  }
  return [f(hue + 1 / 3), f(hue), f(hue - 1 / 3)]
}

function boostVibrant(rgb: [number, number, number], targetL = 0.58): [number, number, number] {
  const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2])
  const nextS = Math.max(0.55, Math.min(0.96, s * 1.35 + 0.16))
  const nextL = Math.max(0.42, Math.min(0.72, l * 0.4 + targetL * 0.6))
  return hslToRgb(h, nextS, nextL)
}

function buildFallbackArtwork(palette: [string, string, string]): ArtworkPackage {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 256
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#0a090d'
    ctx.fillRect(0, 0, 256, 256)
    const g1 = ctx.createRadialGradient(64, 72, 10, 64, 72, 170)
    g1.addColorStop(0, palette[0])
    g1.addColorStop(1, 'transparent')
    ctx.fillStyle = g1
    ctx.fillRect(0, 0, 256, 256)

    const g2 = ctx.createRadialGradient(196, 184, 10, 196, 184, 175)
    g2.addColorStop(0, palette[1])
    g2.addColorStop(1, 'transparent')
    ctx.fillStyle = g2
    ctx.fillRect(0, 0, 256, 256)

    const g3 = ctx.createRadialGradient(150, 74, 6, 150, 74, 130)
    g3.addColorStop(0, palette[2])
    g3.addColorStop(1, 'transparent')
    ctx.fillStyle = g3
    ctx.fillRect(0, 0, 256, 256)
  }
  return {
    canvas: c,
    palette: {
      c1: boostVibrant(hexToRgb01(palette[0]), 0.56),
      c2: boostVibrant(hexToRgb01(palette[1]), 0.52),
      c3: boostVibrant(hexToRgb01(palette[2]), 0.66),
    },
  }
}

async function loadArtworkPackage(
  url: string,
  fallback: [string, string, string],
): Promise<ArtworkPackage> {
  const cached = artworkCache.get(url)
  if (cached) return cached

  try {
    const dataUrl = await fetchArtworkDataUrl(url)
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Image decode failed'))
      el.src = dataUrl
    })

    const texCanvas = document.createElement('canvas')
    texCanvas.width = 256
    texCanvas.height = 256
    const tctx = texCanvas.getContext('2d')
    if (tctx) {
      tctx.fillStyle = '#08070b'
      tctx.fillRect(0, 0, 256, 256)
      tctx.filter = 'blur(20px) saturate(1.95) contrast(1.22)'
      tctx.drawImage(img, -28, -28, 312, 312)
      tctx.filter = 'none'
    }

    const sample = document.createElement('canvas')
    sample.width = 32
    sample.height = 32
    const sctx = sample.getContext('2d', { willReadFrequently: true })
    let palette: PaletteRGB = buildFallbackArtwork(fallback).palette

    if (sctx) {
      sctx.drawImage(img, 0, 0, 32, 32)
      const data = sctx.getImageData(0, 0, 32, 32).data
      const buckets = Array.from({ length: 12 }, () => ({ w: 0, r: 0, g: 0, b: 0 }))
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i] / 255
        const g = data[i + 1] / 255
        const b = data[i + 2] / 255
        const [h, s, l] = rgbToHsl(r, g, b)
        if (l < 0.08 || l > 0.92 || s < 0.14) continue
        const w = (0.1 + s * s * 3.0) * (1 - Math.abs(l - 0.5) * 1.1)
        const idx = Math.floor(h * 12) % 12
        buckets[idx].w += w
        buckets[idx].r += r * w
        buckets[idx].g += g * w
        buckets[idx].b += b * w
      }
      const ranked = buckets
        .map((b, idx) => ({
          idx,
          w: b.w,
          rgb: b.w > 0 ? ([b.r / b.w, b.g / b.w, b.b / b.w] as [number, number, number]) : null,
        }))
        .filter((x) => x.w > 0.15 && x.rgb !== null)
        .sort((a, b) => b.w - a.w)

      if (ranked.length > 0) {
        const c1 = boostVibrant(ranked[0].rgb!, 0.56)
        const [h1, s1] = rgbToHsl(c1[0], c1[1], c1[2])
        const second = ranked.find((b) => {
          const d = Math.abs(b.idx - ranked[0].idx)
          return Math.min(d, 12 - d) >= 2
        })
        const c2 = second ? boostVibrant(second.rgb!, 0.52) : hslToRgb(h1 + 0.14, s1, 0.5)
        const third = ranked.find((b) => {
          const d1 = Math.abs(b.idx - ranked[0].idx)
          const d2 = second ? Math.abs(b.idx - second.idx) : 9
          return Math.min(d1, 12 - d1) >= 2 && Math.min(d2, 12 - d2) >= 2
        })
        const c3 = third ? boostVibrant(third.rgb!, 0.66) : hslToRgb(h1 - 0.16, Math.min(0.95, s1 + 0.08), 0.65)
        palette = { c1, c2, c3 }
      }
    }

    const pkg: ArtworkPackage = { canvas: texCanvas, palette }
    if (artworkCache.size > 48) {
      const firstKey = artworkCache.keys().next().value
      if (firstKey) artworkCache.delete(firstKey)
    }
    artworkCache.set(url, pkg)
    return pkg
  } catch {
    return buildFallbackArtwork(fallback)
  }
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${m}:${r < 10 ? '0' : ''}${r}`
}

const FULLSCREEN_VS = `#version 300 es
  const vec2 P[3] = vec2[3](vec2(-1.0,-1.0), vec2(3.0,-1.0), vec2(-1.0,3.0));
  out vec2 v_uv;
  void main() {
    v_uv = P[gl_VertexID] * 0.5 + 0.5;
    gl_Position = vec4(P[gl_VertexID], 0.0, 1.0);
  }
`

const FLUID_STEP_FS = `#version 300 es
  precision highp float;
  in vec2 v_uv;
  out vec4 outColor;
  uniform sampler2D u_vel;
  uniform vec2 u_texel;
  uniform vec2 u_mouse;
  uniform vec2 u_velIn;
  uniform float u_aspect;
  uniform float u_time;

  vec2 decodeV(vec2 rg) { return (rg - 0.5) * 2.0; }
  vec2 encodeV(vec2 v) { return clamp(v * 0.5 + 0.5, 0.0, 1.0); }

  void main() {
    vec2 v = decodeV(texture(u_vel, v_uv).rg);
    vec2 prevUv = v_uv - v * 0.017;
    vec2 adv = decodeV(texture(u_vel, prevUv).rg);

    vec2 vL = decodeV(texture(u_vel, v_uv - vec2(u_texel.x, 0.0)).rg);
    vec2 vR = decodeV(texture(u_vel, v_uv + vec2(u_texel.x, 0.0)).rg);
    vec2 vD = decodeV(texture(u_vel, v_uv - vec2(0.0, u_texel.y)).rg);
    vec2 vU = decodeV(texture(u_vel, v_uv + vec2(0.0, u_texel.y)).rg);

    vec2 avg = (vL + vR + vD + vU) * 0.25;
    adv = mix(adv, avg, 0.14);
    float curl = (vR.y - vL.y) - (vU.x - vD.x);
    vec2 curlGrad = vec2(abs(vU.x) - abs(vD.x), abs(vL.y) - abs(vR.y));
    float len = length(curlGrad) + 1e-4;
    adv += (curlGrad / len) * curl * 0.19;

    adv += vec2(sin(v_uv.y * 4.5 + u_time * 0.55), cos(v_uv.x * 4.5 - u_time * 0.45)) * 0.0022;

    vec2 d = v_uv - u_mouse;
    d.x *= u_aspect;
    float splat = exp(-dot(d, d) / 0.0042);
    adv += u_velIn * splat * 19.0;

    adv *= 0.978;
    outColor = vec4(encodeV(adv), 0.5, 1.0);
  }
`

const FLUID_DYE_FS = `#version 300 es
  precision highp float;
  in vec2 v_uv;
  out vec4 outColor;
  uniform sampler2D u_vel;
  uniform sampler2D u_dye;
  uniform sampler2D u_artCurr;
  uniform vec2 u_texel;
  uniform vec2 u_mouse;
  uniform float u_speed;
  uniform float u_aspect;
  uniform vec3 u_splatCol;

  void main() {
    vec2 v = (texture(u_vel, v_uv).rg - 0.5) * 2.0;
    vec2 prevUv = v_uv - v * 0.016;
    vec3 c = texture(u_dye, prevUv).rgb;
    vec3 cL = texture(u_dye, prevUv - vec2(u_texel.x, 0.0)).rgb;
    vec3 cR = texture(u_dye, prevUv + vec2(u_texel.x, 0.0)).rgb;
    vec3 cD = texture(u_dye, prevUv - vec2(0.0, u_texel.y)).rgb;
    vec3 cU = texture(u_dye, prevUv + vec2(0.0, u_texel.y)).rgb;
    c = mix(c, (cL + cR + cD + cU) * 0.25, 0.08);
    c *= 0.986;

    vec3 artLocal = texture(u_artCurr, clamp(u_mouse, 0.05, 0.95)).rgb;
    float maxC = max(artLocal.r, max(artLocal.g, artLocal.b));
    vec3 boostedLocal = maxC > 0.08 ? normalize(artLocal + 0.02) * 0.95 : u_splatCol;
    vec3 dyeCol = mix(u_splatCol, boostedLocal, 0.62);

    vec2 d = v_uv - u_mouse;
    d.x *= u_aspect;
    float splat = exp(-dot(d, d) / 0.0028) * clamp(u_speed * 28.0, 0.0, 0.95);
    c = min(vec3(1.0), c + dyeCol * splat * 0.56);
    outColor = vec4(c, 1.0);
  }
`

const APPLE_ART_MESH_GLSL = `
  mat2 rot2(float a) {
    float s = sin(a), c = cos(a);
    return mat2(c, -s, s, c);
  }

  vec3 sampleArtDual(vec2 uv) {
    vec2 cUv = clamp(uv, 0.02, 0.98);
    vec3 aPrev = texture(u_artPrev, cUv).rgb;
    vec3 aCurr = texture(u_artCurr, cUv).rgb;
    return mix(aPrev, aCurr, u_artMix);
  }

  vec3 sampleLivingAlbumMesh(vec2 uv, float t) {
    vec2 centered = uv - 0.5;
    vec2 drift1 = vec2(sin(t * 0.14) * 0.11, cos(t * 0.11) * 0.09);
    vec2 drift2 = vec2(cos(t * 0.12) * 0.13, sin(t * 0.16) * 0.11);

    vec2 uvA = rot2(t * 0.09) * (centered * 0.72) + 0.5 + drift1;
    vec2 uvB = rot2(-t * 0.075 + 1.4) * (centered * 0.85) + 0.5 + drift2;
    vec2 uvC = rot2(t * 0.055 - 2.1) * (centered * 0.58) + 0.5 - drift1 * 0.7;

    vec3 layA = sampleArtDual(uvA);
    vec3 layB = sampleArtDual(uvB);
    vec3 layC = sampleArtDual(uvC);

    vec3 base = mix(layA, layB, 0.45 + 0.18 * sin(t * 0.22 + uv.x * 2.5));
    base = mix(base, max(base, layC * 1.15), 0.38);

    float lum = dot(base, vec3(0.299, 0.587, 0.114));
    vec3 sat = mix(vec3(lum), base, 1.38);
    sat = pow(max(sat, vec3(0.0)), vec3(1.22));

    vec3 cinema = sat * 0.66;
    float edgeDark = smoothstep(0.18, 0.95, length(centered * vec2(1.15, 1.05)));
    cinema *= mix(1.06, 0.48, edgeDark);
    return cinema;
  }
`

const FLUID_RENDER_FS = `#version 300 es
  precision highp float;
  in vec2 v_uv;
  out vec4 outColor;
  uniform sampler2D u_dye;
  uniform sampler2D u_vel;
  uniform sampler2D u_artPrev;
  uniform sampler2D u_artCurr;
  uniform float u_artMix;
  uniform float u_time;
  uniform float u_showDye;

  ${APPLE_ART_MESH_GLSL}

  void main() {
    vec2 vel = (texture(u_vel, v_uv).rg - 0.5) * 2.0 * u_showDye;
    vec2 warpedUv = v_uv - vel * 0.095;
    vec3 base = sampleLivingAlbumMesh(warpedUv, u_time);

    vec3 dye = texture(u_dye, v_uv).rgb * u_showDye;
    float mag = length(dye);
    vec3 col = 1.0 - (1.0 - base) * (1.0 - dye * 0.85);
    col += pow(clamp(mag, 0.0, 1.0), 2.4) * vec3(0.18, 0.18, 0.22);
    outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`

const WATER_STEP_FS = `#version 300 es
  precision highp float;
  in vec2 v_uv;
  out vec4 outColor;
  uniform sampler2D u_curr;
  uniform sampler2D u_prev;
  uniform vec2 u_texel;
  uniform vec2 u_mouse;
  uniform float u_speed;
  uniform float u_aspect;

  void main() {
    float prev = texture(u_prev, v_uv).r * 2.0 - 1.0;
    float l = texture(u_curr, v_uv - vec2(u_texel.x, 0.0)).r * 2.0 - 1.0;
    float r = texture(u_curr, v_uv + vec2(u_texel.x, 0.0)).r * 2.0 - 1.0;
    float d = texture(u_curr, v_uv - vec2(0.0, u_texel.y)).r * 2.0 - 1.0;
    float u = texture(u_curr, v_uv + vec2(0.0, u_texel.y)).r * 2.0 - 1.0;

    float next = ((l + r + d + u) * 0.5 - prev) * 0.982;

    vec2 dp = v_uv - u_mouse;
    dp.x *= u_aspect;
    float drop = exp(-dot(dp, dp) / 0.00085) * clamp(u_speed * 24.0, 0.0, 0.74);
    next = clamp(next + drop, -1.0, 1.0);
    outColor = vec4(next * 0.5 + 0.5, 0.5, 0.5, 1.0);
  }
`

const WATER_RENDER_FS = `#version 300 es
  precision highp float;
  in vec2 v_uv;
  out vec4 outColor;
  uniform sampler2D u_wave;
  uniform sampler2D u_artPrev;
  uniform sampler2D u_artCurr;
  uniform float u_artMix;
  uniform vec2 u_texel;
  uniform float u_time;
  uniform vec3 u_c1;
  uniform vec3 u_c3;

  ${APPLE_ART_MESH_GLSL}

  void main() {
    float hL = texture(u_wave, v_uv - vec2(u_texel.x * 1.5, 0.0)).r;
    float hR = texture(u_wave, v_uv + vec2(u_texel.x * 1.5, 0.0)).r;
    float hD = texture(u_wave, v_uv - vec2(0.0, u_texel.y * 1.5)).r;
    float hU = texture(u_wave, v_uv + vec2(0.0, u_texel.y * 1.5)).r;

    vec2 grad = vec2(hR - hL, hU - hD);
    vec3 normal = normalize(vec3(-grad.x * 5.6, -grad.y * 5.6, 1.0));

    vec2 refr = normal.xy * 0.16;
    vec3 col;
    col.r = sampleLivingAlbumMesh(v_uv + refr * 1.15, u_time).r;
    col.g = sampleLivingAlbumMesh(v_uv + refr * 1.00, u_time).g;
    col.b = sampleLivingAlbumMesh(v_uv + refr * 0.85, u_time).b;

    vec3 lightDir1 = normalize(vec3(-0.45, 0.65, 0.85));
    vec3 lightDir2 = normalize(vec3(0.55, -0.45, 0.80));
    float spec1 = pow(max(0.0, dot(normal, lightDir1)), 26.0);
    float spec2 = pow(max(0.0, dot(normal, lightDir2)), 16.0);
    float slope = clamp(length(grad) * 7.5, 0.0, 1.0);

    col += vec3(1.0, 0.99, 1.0) * spec1 * 0.82 * slope;
    col += mix(u_c1, u_c3, 0.5) * spec2 * 0.58 * slope;
    col += vec3(1.0) * slope * 0.08;
    outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`

const SERIF_FONT = "'Georgia', 'Palatino Linotype', 'Times New Roman', serif"

export function CinemaMode({
  track,
  isPlaying,
  audioLoading,
  progressSec,
  durationSec,
  isLiked,
  shuffle,
  repeat,
  muted,
  lyricsData,
  lyricsLoading,
  activeLyricIdx,
  effectMode,
  lyricStyle,
  onCycleEffect,
  onCycleLyricStyle,
  onClose,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onToggleLike,
  onToggleShuffle,
  onToggleRepeat,
  onToggleMute,
}: CinemaModeProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const ribbonCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const lyricsScrollRef = useRef<HTMLDivElement | null>(null)
  const activeLyricBtnRef = useRef<HTMLButtonElement | null>(null)
  const progressBarRef = useRef<HTMLDivElement | null>(null)

  const [chromeVisible, setChromeVisible] = useState(true)
  const [cursorHidden, setCursorHidden] = useState(false)
  const [switchBanner, setSwitchBanner] = useState<string | null>(null)
  const [seeking, setSeeking] = useState(false)
  const [smoothSec, setSmoothSec] = useState<number>(progressSec)
  const [isPortrait, setIsPortrait] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerHeight > window.innerWidth * 1.05,
  )

  const manualScrollUntilRef = useRef<number>(0)
  const dragScrollRef = useRef<{ active: boolean; moved: boolean; startY: number; startTop: number }>({
    active: false,
    moved: false,
    startY: 0,
    startTop: 0,
  })

  const effectModeRef = useRef<CinemaEffectMode>(effectMode)
  effectModeRef.current = effectMode

  const targetPaletteRef = useRef<PaletteRGB>(buildFallbackArtwork(track.palette).palette)
  const currentPaletteRef = useRef<PaletteRGB>(buildFallbackArtwork(track.palette).palette)
  const uploadArtFnRef = useRef<((canvas: HTMLCanvasElement) => void) | null>(null)
  const pendingArtCanvasRef = useRef<HTMLCanvasElement>(buildFallbackArtwork(track.palette).canvas)

  // Smooth 60 FPS playback clock for buttery Spicy Word-Fill & Kinetic Word Pop animations
  const anchorRef = useRef<{ sec: number; at: number }>({ sec: progressSec, at: performance.now() })
  useEffect(() => {
    anchorRef.current = { sec: progressSec, at: performance.now() }
    setSmoothSec(progressSec)
  }, [progressSec, track.id])

  useEffect(() => {
    if (!isPlaying || (lyricStyle !== 'karaoke' && lyricStyle !== 'kinetic')) return
    let raf = 0
    const step = (now: number) => {
      const dt = Math.max(0, Math.min(0.6, (now - anchorRef.current.at) / 1000))
      setSmoothSec(anchorRef.current.sec + dt)
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [isPlaying, lyricStyle])

  // Enter native OS fullscreen cleanly on mount and restore on unmount
  useEffect(() => {
    void setWindowFullscreen(true).catch(() => {})
    return () => {
      void setWindowFullscreen(false).catch(() => {})
    }
  }, [])

  // Load real CORS-free album artwork texture + multi-color palette on every track change
  useEffect(() => {
    let cancelled = false
    if (!track.artworkUrl) {
      const fb = buildFallbackArtwork(track.palette)
      targetPaletteRef.current = fb.palette
      pendingArtCanvasRef.current = fb.canvas
      uploadArtFnRef.current?.(fb.canvas)
      return
    }
    void loadArtworkPackage(track.artworkUrl, track.palette).then((pkg) => {
      if (cancelled) return
      targetPaletteRef.current = pkg.palette
      pendingArtCanvasRef.current = pkg.canvas
      uploadArtFnRef.current?.(pkg.canvas)
    })
    return () => {
      cancelled = true
    }
  }, [track.id, track.artworkUrl, track.palette])

  // Transient top-center pill on Ctrl+S or Ctrl+L switch
  const mountedEffectRef = useRef(false)
  useEffect(() => {
    if (!mountedEffectRef.current) {
      mountedEffectRef.current = true
      return
    }
    setSwitchBanner(`Background · ${CINEMA_EFFECT_LABELS[effectMode]}`)
    const timer = window.setTimeout(() => setSwitchBanner(null), 1600)
    return () => window.clearTimeout(timer)
  }, [effectMode])

  const mountedLyricRef = useRef(false)
  useEffect(() => {
    if (!mountedLyricRef.current) {
      mountedLyricRef.current = true
      return
    }
    setSwitchBanner(`Lyrics · ${CINEMA_LYRIC_STYLE_LABELS[lyricStyle]}`)
    const timer = window.setTimeout(() => setSwitchBanner(null), 1600)
    return () => window.clearTimeout(timer)
  }, [lyricStyle])

  // Auto-hide top controls & cursor for spotless filming when mouse stays still
  useEffect(() => {
    let chromeTimer = window.setTimeout(() => setChromeVisible(false), 2800)
    let cursorTimer = window.setTimeout(() => setCursorHidden(true), 3400)

    const bump = () => {
      setChromeVisible(true)
      setCursorHidden(false)
      window.clearTimeout(chromeTimer)
      window.clearTimeout(cursorTimer)
      chromeTimer = window.setTimeout(() => setChromeVisible(false), 2800)
      cursorTimer = window.setTimeout(() => setCursorHidden(true), 3400)
    }

    window.addEventListener('pointermove', bump, { passive: true })
    window.addEventListener('pointerdown', bump, { passive: true })
    return () => {
      window.removeEventListener('pointermove', bump)
      window.removeEventListener('pointerdown', bump)
      window.clearTimeout(chromeTimer)
      window.clearTimeout(cursorTimer)
    }
  }, [])

  // Smoothly keep the active synced lyric line centered unless user is manually scrolling
  useEffect(() => {
    if (activeLyricIdx < 0 || !activeLyricBtnRef.current) return
    if (performance.now() < manualScrollUntilRef.current) return
    activeLyricBtnRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [activeLyricIdx, track.id, lyricStyle])

  // 60 FPS WebGL2 Living Album-Art GPU Engine (Fluid Smoke + Liquid Water Surface) + Fluid Ribbon
  useEffect(() => {
    const container = containerRef.current
    const glCanvas = glCanvasRef.current
    const ribbonCanvas = ribbonCanvasRef.current
    if (!container || !glCanvas || !ribbonCanvas) return

    const gl = glCanvas.getContext('webgl2', { alpha: false, antialias: false })
    const rctx = ribbonCanvas.getContext('2d')
    const SIM_W = 256
    const SIM_H = 144

    const ptr = {
      x: 0.5,
      y: 0.5,
      vx: 0,
      vy: 0,
      px: 0,
      py: 0,
      moved: false,
      inside: false,
    }

    let W = window.innerWidth
    let H = window.innerHeight
    let dpr = Math.min(window.devicePixelRatio || 1, 2)

    const syncCanvasSize = () => {
      const r = container.getBoundingClientRect()
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2)
      const nextW = Math.max(10, Math.round(r.width))
      const nextH = Math.max(10, Math.round(r.height))
      const targetPxW = Math.round(nextW * nextDpr)
      const targetPxH = Math.round(nextH * nextDpr)
      if (
        glCanvas.width !== targetPxW ||
        glCanvas.height !== targetPxH ||
        ribbonCanvas.width !== targetPxW ||
        ribbonCanvas.height !== targetPxH
      ) {
        dpr = nextDpr
        W = nextW
        H = nextH
        glCanvas.width = targetPxW
        glCanvas.height = targetPxH
        ribbonCanvas.width = targetPxW
        ribbonCanvas.height = targetPxH
        if (rctx) rctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        setIsPortrait(nextH > nextW * 1.05)
      }
    }
    const ro = new ResizeObserver(syncCanvasSize)
    ro.observe(container)
    window.addEventListener('resize', syncCanvasSize)
    syncCanvasSize()

    const onPointerMove = (e: PointerEvent) => {
      const r = container.getBoundingClientRect()
      const cx = e.clientX - r.left
      const cy = e.clientY - r.top
      const nx = Math.max(0, Math.min(1, cx / Math.max(1, r.width)))
      const ny = Math.max(0, Math.min(1, 1 - cy / Math.max(1, r.height)))
      if (!ptr.inside) {
        ptr.x = nx
        ptr.y = ny
        ptr.vx = 0
        ptr.vy = 0
        ptr.inside = true
      } else {
        ptr.vx = nx - ptr.x
        ptr.vy = ny - ptr.y
        ptr.x = nx
        ptr.y = ny
      }
      ptr.px = cx
      ptr.py = cy
      ptr.moved = true
    }
    const onPointerLeave = () => {
      ptr.inside = false
      ptr.vx = 0
      ptr.vy = 0
    }
    container.addEventListener('pointermove', onPointerMove, { passive: true })
    container.addEventListener('pointerleave', onPointerLeave, { passive: true })

    const ribbonPoints: { x: number; y: number; age: number }[] = []

    let vao: WebGLVertexArrayObject | null = null
    let progFluidStep: WebGLProgram | null = null
    let progFluidDye: WebGLProgram | null = null
    let progFluidRender: WebGLProgram | null = null
    let progWaterStep: WebGLProgram | null = null
    let progWaterRender: WebGLProgram | null = null
    const textures: WebGLTexture[] = []
    const fbos: WebGLFramebuffer[] = []

    const compile = (fsSrc: string): WebGLProgram | null => {
      if (!gl) return null
      const vs = gl.createShader(gl.VERTEX_SHADER)
      const fs = gl.createShader(gl.FRAGMENT_SHADER)
      if (!vs || !fs) return null
      gl.shaderSource(vs, FULLSCREEN_VS)
      gl.compileShader(vs)
      gl.shaderSource(fs, fsSrc)
      gl.compileShader(fs)
      const p = gl.createProgram()
      if (!p) return null
      gl.attachShader(p, vs)
      gl.attachShader(p, fs)
      gl.linkProgram(p)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        gl.deleteProgram(p)
        return null
      }
      return p
    }

    const makeFbo = (r: number, g: number, b: number) => {
      if (!gl) return null
      const tex = gl.createTexture()
      const fbo = gl.createFramebuffer()
      if (!tex || !fbo) return null
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, SIM_W, SIM_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
      gl.viewport(0, 0, SIM_W, SIM_H)
      gl.clearColor(r, g, b, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
      textures.push(tex)
      fbos.push(fbo)
      return { tex, fbo }
    }

    const makeArtTexture = (srcCanvas: HTMLCanvasElement): WebGLTexture | null => {
      if (!gl) return null
      const tex = gl.createTexture()
      if (!tex) return null
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, srcCanvas)
      textures.push(tex)
      return tex
    }

    let velA: { tex: WebGLTexture; fbo: WebGLFramebuffer } | null = null
    let velB: { tex: WebGLTexture; fbo: WebGLFramebuffer } | null = null
    let dyeA: { tex: WebGLTexture; fbo: WebGLFramebuffer } | null = null
    let dyeB: { tex: WebGLTexture; fbo: WebGLFramebuffer } | null = null
    let wav0: { tex: WebGLTexture; fbo: WebGLFramebuffer } | null = null
    let wav1: { tex: WebGLTexture; fbo: WebGLFramebuffer } | null = null
    let wav2: { tex: WebGLTexture; fbo: WebGLFramebuffer } | null = null
    let artPrevTex: WebGLTexture | null = null
    let artCurrTex: WebGLTexture | null = null
    let artMix = 1.0

    if (gl) {
      vao = gl.createVertexArray()
      velA = makeFbo(0.5, 0.5, 0.5)
      velB = makeFbo(0.5, 0.5, 0.5)
      dyeA = makeFbo(0, 0, 0)
      dyeB = makeFbo(0, 0, 0)
      wav0 = makeFbo(0.5, 0.5, 0.5)
      wav1 = makeFbo(0.5, 0.5, 0.5)
      wav2 = makeFbo(0.5, 0.5, 0.5)
      artPrevTex = makeArtTexture(pendingArtCanvasRef.current)
      artCurrTex = makeArtTexture(pendingArtCanvasRef.current)
      progFluidStep = compile(FLUID_STEP_FS)
      progFluidDye = compile(FLUID_DYE_FS)
      progFluidRender = compile(FLUID_RENDER_FS)
      progWaterStep = compile(WATER_STEP_FS)
      progWaterRender = compile(WATER_RENDER_FS)

      uploadArtFnRef.current = (srcCanvas: HTMLCanvasElement) => {
        if (!gl || !artPrevTex || !artCurrTex) return
        const tmp = artPrevTex
        artPrevTex = artCurrTex
        artCurrTex = tmp
        gl.bindTexture(gl.TEXTURE_2D, artCurrTex)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, srcCanvas)
        artMix = 0.0
      }
    }

    let rafId = 0
    let lastTs = performance.now()
    let elapsed = 0
    let lastRibbonX = 0
    let lastRibbonY = 0
    let ribbonInit = false

    const lerp3 = (a: [number, number, number], b: [number, number, number], k: number) => {
      a[0] += (b[0] - a[0]) * k
      a[1] += (b[1] - a[1]) * k
      a[2] += (b[2] - a[2]) * k
    }

    const rgba01 = (c: [number, number, number], a: number) =>
      `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a.toFixed(3)})`

    const tick = (now: number) => {
      if (document.hidden) {
        rafId = 0
        return
      }
      syncCanvasSize()
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000))
      lastTs = now
      elapsed += dt
      if (artMix < 1.0) artMix = Math.min(1.0, artMix + dt * 0.95)

      const kCol = 1 - Math.exp(-3.0 * dt)
      const curP = currentPaletteRef.current
      const tgtP = targetPaletteRef.current
      lerp3(curP.c1, tgtP.c1, kCol)
      lerp3(curP.c2, tgtP.c2, kCol)
      lerp3(curP.c3, tgtP.c3, kCol)

      if (!ptr.moved) {
        ptr.vx *= 0.65
        ptr.vy *= 0.65
      }
      ptr.moved = false

      const speed = Math.hypot(ptr.vx, ptr.vy)
      const aspect = W / Math.max(1, H)
      const mode = effectModeRef.current

      if (gl && vao && velA && velB && dyeA && dyeB && wav0 && wav1 && wav2 && artPrevTex && artCurrTex) {
        gl.bindVertexArray(vao)

        if ((mode === 'fluid' || mode === 'ribbon') && progFluidStep && progFluidDye && progFluidRender) {
          if (mode === 'fluid') {
            gl.bindFramebuffer(gl.FRAMEBUFFER, velB.fbo)
            gl.viewport(0, 0, SIM_W, SIM_H)
            gl.useProgram(progFluidStep)
            gl.activeTexture(gl.TEXTURE0)
            gl.bindTexture(gl.TEXTURE_2D, velA.tex)
            gl.uniform1i(gl.getUniformLocation(progFluidStep, 'u_vel'), 0)
            gl.uniform2f(gl.getUniformLocation(progFluidStep, 'u_texel'), 1 / SIM_W, 1 / SIM_H)
            gl.uniform2f(gl.getUniformLocation(progFluidStep, 'u_mouse'), ptr.x, ptr.y)
            gl.uniform2f(gl.getUniformLocation(progFluidStep, 'u_velIn'), ptr.vx, ptr.vy)
            gl.uniform1f(gl.getUniformLocation(progFluidStep, 'u_aspect'), aspect)
            gl.uniform1f(gl.getUniformLocation(progFluidStep, 'u_time'), elapsed)
            gl.drawArrays(gl.TRIANGLES, 0, 3)
            ;[velA, velB] = [velB, velA]

            const mixT = Math.sin(elapsed * 1.1) * 0.5 + 0.5
            const sc: [number, number, number] = [
              curP.c1[0] * (1 - mixT) + curP.c2[0] * mixT,
              curP.c1[1] * (1 - mixT) + curP.c2[1] * mixT,
              curP.c1[2] * (1 - mixT) + curP.c2[2] * mixT,
            ]
            gl.bindFramebuffer(gl.FRAMEBUFFER, dyeB.fbo)
            gl.viewport(0, 0, SIM_W, SIM_H)
            gl.useProgram(progFluidDye)
            gl.activeTexture(gl.TEXTURE0)
            gl.bindTexture(gl.TEXTURE_2D, velA.tex)
            gl.activeTexture(gl.TEXTURE1)
            gl.bindTexture(gl.TEXTURE_2D, dyeA.tex)
            gl.activeTexture(gl.TEXTURE2)
            gl.bindTexture(gl.TEXTURE_2D, artCurrTex)
            gl.uniform1i(gl.getUniformLocation(progFluidDye, 'u_vel'), 0)
            gl.uniform1i(gl.getUniformLocation(progFluidDye, 'u_dye'), 1)
            gl.uniform1i(gl.getUniformLocation(progFluidDye, 'u_artCurr'), 2)
            gl.uniform2f(gl.getUniformLocation(progFluidDye, 'u_texel'), 1 / SIM_W, 1 / SIM_H)
            gl.uniform2f(gl.getUniformLocation(progFluidDye, 'u_mouse'), ptr.x, ptr.y)
            gl.uniform1f(gl.getUniformLocation(progFluidDye, 'u_speed'), speed)
            gl.uniform1f(gl.getUniformLocation(progFluidDye, 'u_aspect'), aspect)
            gl.uniform3fv(gl.getUniformLocation(progFluidDye, 'u_splatCol'), sc)
            gl.drawArrays(gl.TRIANGLES, 0, 3)
            ;[dyeA, dyeB] = [dyeB, dyeA]
          }

          gl.bindFramebuffer(gl.FRAMEBUFFER, null)
          gl.viewport(0, 0, glCanvas.width, glCanvas.height)
          gl.useProgram(progFluidRender)
          gl.activeTexture(gl.TEXTURE0)
          gl.bindTexture(gl.TEXTURE_2D, dyeA.tex)
          gl.activeTexture(gl.TEXTURE1)
          gl.bindTexture(gl.TEXTURE_2D, velA.tex)
          gl.activeTexture(gl.TEXTURE2)
          gl.bindTexture(gl.TEXTURE_2D, artPrevTex)
          gl.activeTexture(gl.TEXTURE3)
          gl.bindTexture(gl.TEXTURE_2D, artCurrTex)
          gl.uniform1i(gl.getUniformLocation(progFluidRender, 'u_dye'), 0)
          gl.uniform1i(gl.getUniformLocation(progFluidRender, 'u_vel'), 1)
          gl.uniform1i(gl.getUniformLocation(progFluidRender, 'u_artPrev'), 2)
          gl.uniform1i(gl.getUniformLocation(progFluidRender, 'u_artCurr'), 3)
          gl.uniform1f(gl.getUniformLocation(progFluidRender, 'u_artMix'), artMix)
          gl.uniform1f(gl.getUniformLocation(progFluidRender, 'u_time'), elapsed)
          gl.uniform1f(gl.getUniformLocation(progFluidRender, 'u_showDye'), mode === 'fluid' ? 1.0 : 0.0)
          gl.drawArrays(gl.TRIANGLES, 0, 3)
        } else if (mode === 'water' && progWaterStep && progWaterRender) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, wav2.fbo)
          gl.viewport(0, 0, SIM_W, SIM_H)
          gl.useProgram(progWaterStep)
          gl.activeTexture(gl.TEXTURE0)
          gl.bindTexture(gl.TEXTURE_2D, wav1.tex)
          gl.activeTexture(gl.TEXTURE1)
          gl.bindTexture(gl.TEXTURE_2D, wav0.tex)
          gl.uniform1i(gl.getUniformLocation(progWaterStep, 'u_curr'), 0)
          gl.uniform1i(gl.getUniformLocation(progWaterStep, 'u_prev'), 1)
          gl.uniform2f(gl.getUniformLocation(progWaterStep, 'u_texel'), 1 / SIM_W, 1 / SIM_H)
          gl.uniform2f(gl.getUniformLocation(progWaterStep, 'u_mouse'), ptr.x, ptr.y)
          gl.uniform1f(gl.getUniformLocation(progWaterStep, 'u_speed'), speed)
          gl.uniform1f(gl.getUniformLocation(progWaterStep, 'u_aspect'), aspect)
          gl.drawArrays(gl.TRIANGLES, 0, 3)
          const tmp = wav0
          wav0 = wav1
          wav1 = wav2
          wav2 = tmp

          gl.bindFramebuffer(gl.FRAMEBUFFER, null)
          gl.viewport(0, 0, glCanvas.width, glCanvas.height)
          gl.useProgram(progWaterRender)
          gl.activeTexture(gl.TEXTURE0)
          gl.bindTexture(gl.TEXTURE_2D, wav1.tex)
          gl.activeTexture(gl.TEXTURE1)
          gl.bindTexture(gl.TEXTURE_2D, artPrevTex)
          gl.activeTexture(gl.TEXTURE2)
          gl.bindTexture(gl.TEXTURE_2D, artCurrTex)
          gl.uniform1i(gl.getUniformLocation(progWaterRender, 'u_wave'), 0)
          gl.uniform1i(gl.getUniformLocation(progWaterRender, 'u_artPrev'), 1)
          gl.uniform1i(gl.getUniformLocation(progWaterRender, 'u_artCurr'), 2)
          gl.uniform1f(gl.getUniformLocation(progWaterRender, 'u_artMix'), artMix)
          gl.uniform2f(gl.getUniformLocation(progWaterRender, 'u_texel'), 1 / SIM_W, 1 / SIM_H)
          gl.uniform1f(gl.getUniformLocation(progWaterRender, 'u_time'), elapsed)
          gl.uniform3fv(gl.getUniformLocation(progWaterRender, 'u_c1'), curP.c1)
          gl.uniform3fv(gl.getUniformLocation(progWaterRender, 'u_c3'), curP.c3)
          gl.drawArrays(gl.TRIANGLES, 0, 3)
        }
      }

      if (rctx) {
        rctx.clearRect(0, 0, W, H)
        if (mode === 'ribbon') {
          if (ptr.inside) {
            const smooth = 1 - Math.exp(-16 * dt)
            if (!ribbonInit) {
              lastRibbonX = ptr.px
              lastRibbonY = ptr.py
              ribbonInit = true
            } else {
              const nx = lastRibbonX + (ptr.px - lastRibbonX) * smooth
              const ny = lastRibbonY + (ptr.py - lastRibbonY) * smooth
              if (Math.hypot(nx - lastRibbonX, ny - lastRibbonY) > 1.2) {
                ribbonPoints.push({ x: nx, y: ny, age: 0 })
                if (ribbonPoints.length > 56) ribbonPoints.shift()
              }
              lastRibbonX = nx
              lastRibbonY = ny
            }
          } else {
            ribbonInit = false
          }

          for (let i = ribbonPoints.length - 1; i >= 0; i--) {
            ribbonPoints[i].age += dt
            if (ribbonPoints[i].age > 0.92) ribbonPoints.splice(i, 1)
          }

          if (ribbonPoints.length > 2) {
            rctx.save()
            rctx.globalCompositeOperation = 'lighter'
            const core: [number, number, number] = [
              Math.min(1, curP.c3[0] * 0.55 + 0.45),
              Math.min(1, curP.c3[1] * 0.55 + 0.45),
              Math.min(1, curP.c3[2] * 0.55 + 0.45),
            ]
            for (let i = 1; i < ribbonPoints.length; i++) {
              const p0 = ribbonPoints[i - 1]
              const p1 = ribbonPoints[i]
              const life = Math.max(0, 1 - p1.age / 0.9)
              const t = i / ribbonPoints.length
              const col = t > 0.52 ? curP.c1 : curP.c2

              rctx.beginPath()
              rctx.moveTo(p0.x, p0.y)
              rctx.lineTo(p1.x, p1.y)
              rctx.lineCap = 'round'
              rctx.lineWidth = 58 * life * t + 6
              rctx.strokeStyle = rgba01(col, 0.095 * life * life)
              rctx.stroke()

              rctx.beginPath()
              rctx.moveTo(p0.x, p0.y)
              rctx.lineTo(p1.x, p1.y)
              rctx.lineWidth = 15 * life * t + 1.8
              rctx.strokeStyle = rgba01(core, 0.25 * life * t)
              rctx.stroke()
            }
            rctx.restore()
          }
        } else if (ribbonPoints.length > 0) {
          ribbonPoints.length = 0
          ribbonInit = false
        }
      }

      rafId = requestAnimationFrame(tick)
    }

    const onVisibilityChange = () => {
      if (!document.hidden && !rafId) {
        lastTs = performance.now()
        rafId = requestAnimationFrame(tick)
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    rafId = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(rafId)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      uploadArtFnRef.current = null
      ro.disconnect()
      window.removeEventListener('resize', syncCanvasSize)
      container.removeEventListener('pointermove', onPointerMove)
      container.removeEventListener('pointerleave', onPointerLeave)
      if (gl) {
        for (const t of textures) gl.deleteTexture(t)
        for (const f of fbos) gl.deleteFramebuffer(f)
        if (vao) gl.deleteVertexArray(vao)
        if (progFluidStep) gl.deleteProgram(progFluidStep)
        if (progFluidDye) gl.deleteProgram(progFluidDye)
        if (progFluidRender) gl.deleteProgram(progFluidRender)
        if (progWaterStep) gl.deleteProgram(progWaterStep)
        if (progWaterRender) gl.deleteProgram(progWaterRender)
      }
    }
  }, [])

  const effectiveDuration = Math.max(1, durationSec)
  const progressPct = Math.max(0, Math.min(100, (progressSec / effectiveDuration) * 100))
  const remainingSec = Math.max(0, effectiveDuration - progressSec)

  const hasSyncedLyrics =
    Boolean(lyricsData && lyricsData.trackId === track.id && lyricsData.synced.length > 0)
  const hasPlainLyrics =
    Boolean(lyricsData && lyricsData.trackId === track.id && lyricsData.plain && lyricsData.plain.trim().length > 0)
  const showLyricsColumn = lyricsLoading || hasSyncedLyrics || hasPlainLyrics
  const isCenterStage = lyricStyle === 'center' && showLyricsColumn

  // Active line fraction 0..1 for silky 60fps Spicy Word-Fill & Kinetic Word Pop
  const activeLineFraction = useMemo(() => {
    if (!hasSyncedLyrics || !lyricsData || activeLyricIdx < 0) return 0
    const cur = lyricsData.synced[activeLyricIdx]
    const next = lyricsData.synced[activeLyricIdx + 1]
    const span = Math.max(0.8, Math.min(9.0, next ? next.timeSec - cur.timeSec : 4.2))
    return Math.max(0, Math.min(1, (smoothSec - cur.timeSec) / span))
  }, [hasSyncedLyrics, lyricsData, activeLyricIdx, smoothSec])

  const plainLines = useMemo(() => {
    if (!hasPlainLyrics || !lyricsData?.plain) return []
    return lyricsData.plain
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
  }, [hasPlainLyrics, lyricsData?.plain])

  const seekFromPointer = (clientX: number) => {
    const bar = progressBarRef.current
    if (!bar) return
    const rect = bar.getBoundingClientRect()
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)))
    onSeek(pct * effectiveDuration)
  }

  const handleLyricsPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const scroller = lyricsScrollRef.current
    if (!scroller) return
    dragScrollRef.current = {
      active: true,
      moved: false,
      startY: e.clientY,
      startTop: scroller.scrollTop,
    }
  }

  const handleLyricsPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragScrollRef.current
    const scroller = lyricsScrollRef.current
    if (!d.active || !scroller) return
    const dy = e.clientY - d.startY
    if (Math.abs(dy) > 6) {
      d.moved = true
      manualScrollUntilRef.current = performance.now() + 3500
      scroller.scrollTop = d.startTop - dy
    }
  }

  const handleLyricsPointerEnd = () => {
    dragScrollRef.current.active = false
  }

  // Render a single synced lyric row according to the chosen CinemaLyricStyle
  const renderSyncedLine = (line: { timeSec: number; text: string }, idx: number) => {
    const isActive = idx === activeLyricIdx
    const dist = activeLyricIdx >= 0 ? Math.abs(idx - activeLyricIdx) : idx
    const isPast = activeLyricIdx >= 0 && idx < activeLyricIdx
    const blurPx = isActive ? 0 : dist === 1 ? 0.65 : dist === 2 ? 1.5 : 2.5

    const handleClick = () => {
      if (dragScrollRef.current.moved) return
      manualScrollUntilRef.current = 0
      onSeek(line.timeSec)
    }

    // STYLE 1: Spicy Word-Fill Karaoke (luminous sweep across the active line)
    if (lyricStyle === 'karaoke') {
      const sweepPct = Math.min(108, activeLineFraction * 108)
      return (
        <button
          key={`${line.timeSec}-${idx}`}
          ref={isActive ? activeLyricBtnRef : null}
          type="button"
          onClick={handleClick}
          className={`group block origin-left cursor-pointer text-left text-[30px] leading-[1.22] font-extrabold tracking-[-0.022em] transition-transform duration-500 ease-out hover:!blur-0 lg:text-[38px] xl:text-[44px] ${
            isActive ? 'scale-[1.03]' : 'scale-100 hover:text-white/90'
          } ${
            !isActive
              ? isPast
                ? 'text-white/24'
                : dist === 1
                  ? 'text-white/44'
                  : dist === 2
                    ? 'text-white/26'
                    : 'text-white/15'
              : ''
          }`}
          style={
            isActive
              ? {
                  backgroundImage: `linear-gradient(90deg, #ffffff 0%, #ffffff ${Math.max(0, sweepPct - 7)}%, rgba(255,255,255,0.28) ${Math.min(100, sweepPct + 6)}%, rgba(255,255,255,0.28) 100%)`,
                  WebkitBackgroundClip: 'text',
                  backgroundClip: 'text',
                  color: 'transparent',
                  WebkitTextFillColor: 'transparent',
                  filter: 'drop-shadow(0 0 26px rgba(255,255,255,0.24))',
                }
              : { filter: `blur(${blurPx}px)` }
          }
        >
          {line.text}
        </button>
      )
    }

    // STYLE 2: Cinema Center Stage (giant centered typography)
    if (lyricStyle === 'center') {
      const opacityClass = isActive
        ? 'text-white'
        : dist === 1
          ? 'text-white/40'
          : dist === 2
            ? 'text-white/22'
            : 'text-white/12'
      return (
        <button
          key={`${line.timeSec}-${idx}`}
          ref={isActive ? activeLyricBtnRef : null}
          type="button"
          onClick={handleClick}
          className={`group mx-auto block max-w-[1120px] cursor-pointer text-center text-[34px] leading-[1.2] font-extrabold tracking-[-0.026em] transition-all duration-500 ease-out hover:text-white/92 hover:!blur-0 lg:text-[46px] xl:text-[54px] ${opacityClass} ${
            isActive ? 'scale-[1.04]' : 'scale-95'
          }`}
          style={{
            filter: `blur(${isActive ? 0 : dist === 1 ? 0.9 : dist === 2 ? 2.0 : 3.2}px)`,
            textShadow: isActive ? '0 0 44px rgba(255, 255, 255, 0.30)' : 'none',
          }}
        >
          {line.text}
        </button>
      )
    }

    // STYLE 3: Editorial Serif Poetry (luxury A24 / Vinyl italic serif + hairline accent bar)
    if (lyricStyle === 'editorial') {
      const opacityClass = isActive
        ? 'text-[#fffaf2]'
        : dist === 1
          ? 'text-white/44'
          : dist === 2
            ? 'text-white/24'
            : 'text-white/14'
      return (
        <button
          key={`${line.timeSec}-${idx}`}
          ref={isActive ? activeLyricBtnRef : null}
          type="button"
          onClick={handleClick}
          style={{
            fontFamily: SERIF_FONT,
            filter: `blur(${isActive ? 0 : dist === 1 ? 0.45 : dist === 2 ? 1.2 : 2.1}px)`,
            textShadow: isActive ? '0 0 32px rgba(255, 244, 226, 0.28)' : 'none',
          }}
          className={`group flex w-full origin-left cursor-pointer items-stretch gap-5 text-left italic transition-all duration-500 ease-out hover:text-white/92 hover:!blur-0 ${opacityClass} ${
            isActive ? 'scale-[1.02]' : 'scale-100'
          }`}
        >
          <span
            className={`w-[3px] shrink-0 rounded-full transition-all duration-500 ${
              isActive
                ? 'bg-gradient-to-b from-white via-white/80 to-white/20 opacity-100'
                : 'bg-white/0 opacity-0'
            }`}
          />
          <span className="text-[31px] leading-[1.24] font-normal tracking-[0.006em] lg:text-[40px] xl:text-[46px]">
            {line.text}
          </span>
        </button>
      )
    }

    // STYLE 4: Kinetic Word Pop (words rise & illuminate one-by-one along the active line)
    if (lyricStyle === 'kinetic') {
      if (isActive) {
        const words = line.text.split(/\s+/).filter(Boolean)
        return (
          <button
            key={`${line.timeSec}-${idx}`}
            ref={activeLyricBtnRef}
            type="button"
            onClick={handleClick}
            className="block origin-left cursor-pointer text-left text-[30px] leading-[1.22] font-extrabold tracking-[-0.022em] text-white lg:text-[38px] xl:text-[44px]"
          >
            {words.map((word, wi) => {
              const threshold = wi / Math.max(1, words.length)
              const lit = activeLineFraction >= threshold * 0.88
              return (
                <span
                  key={wi}
                  className="mr-[0.26em] inline-block transition-all duration-300 ease-out"
                  style={{
                    opacity: lit ? 1 : 0.26,
                    transform: lit ? 'translateY(0px) scale(1.02)' : 'translateY(7px) scale(0.97)',
                    filter: lit ? 'blur(0px)' : 'blur(1px)',
                    textShadow: lit ? '0 0 28px rgba(255,255,255,0.28)' : 'none',
                  }}
                >
                  {word}
                </span>
              )
            })}
          </button>
        )
      }
      const opacityClass = dist === 1 ? 'text-white/42' : dist === 2 ? 'text-white/24' : 'text-white/14'
      return (
        <button
          key={`${line.timeSec}-${idx}`}
          type="button"
          onClick={handleClick}
          className={`block origin-left cursor-pointer text-left text-[30px] leading-[1.22] font-extrabold tracking-[-0.022em] transition-all duration-500 ease-out hover:text-white/90 hover:!blur-0 lg:text-[38px] xl:text-[44px] ${opacityClass}`}
          style={{ filter: `blur(${blurPx}px)` }}
        >
          {line.text}
        </button>
      )
    }

    // DEFAULT: Apple Classic (bold crisp active line + progressive blur)
    const opacityClass = isActive
      ? 'text-white'
      : dist === 1
        ? 'text-white/48'
        : dist === 2
          ? 'text-white/28'
          : 'text-white/15'
    return (
      <button
        key={`${line.timeSec}-${idx}`}
        ref={isActive ? activeLyricBtnRef : null}
        type="button"
        onClick={handleClick}
        className={`group block origin-left cursor-pointer text-left text-[30px] leading-[1.22] font-bold tracking-[-0.022em] transition-all duration-500 ease-out hover:text-white/92 hover:!blur-0 lg:text-[38px] xl:text-[44px] ${opacityClass} ${
          isActive ? 'scale-[1.02]' : 'scale-100'
        }`}
        style={{
          filter: `blur(${blurPx}px)`,
          textShadow: isActive ? '0 0 36px rgba(255, 255, 255, 0.26)' : 'none',
        }}
      >
        {line.text}
      </button>
    )
  }

  return (
    <div
      ref={containerRef}
      className={`fixed inset-0 z-[90] overflow-hidden bg-[#060609] select-none ${cursorHidden ? 'cursor-none' : 'cursor-default'}`}
    >
      {/* Layer 0: WebGL2 Living Multi-Color Album-Art Mesh + Fluid Smoke / Liquid Water Surface */}
      <canvas ref={glCanvasRef} className="pointer-events-none absolute inset-0 z-0 h-full w-full" />

      {/* Layer 1: Background Fluid Ribbon Trail (behind album cover & lyrics) */}
      <canvas ref={ribbonCanvasRef} className="pointer-events-none absolute inset-0 z-[5] h-full w-full" />

      {/* Layer 2: Subtle depth vignette */}
      <div
        className="pointer-events-none absolute inset-0 z-10"
        style={{
          background:
            'radial-gradient(circle at 50% 48%, rgba(0,0,0,0.0) 0%, rgba(3,3,6,0.34) 100%)',
        }}
      />

      {/* Top-Right Auto-Hiding Controls (Effect Ctrl+S · Lyrics Ctrl+L · Exit Esc) */}
      <div
        className={`absolute top-6 right-7 z-30 flex items-center gap-2 transition-opacity duration-500 ${
          chromeVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <button
          type="button"
          onClick={onCycleLyricStyle}
          title="Switch lyrics style (Ctrl+L)"
          className="flex items-center gap-2 rounded-full border border-white/15 bg-black/30 px-3.5 py-1.5 text-[12px] font-medium text-white/85 backdrop-blur-xl transition-colors hover:bg-white/15 hover:text-white"
        >
          <span>{CINEMA_LYRIC_STYLE_LABELS[lyricStyle]}</span>
          <span className="rounded bg-white/12 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-white/70">
            Ctrl+L
          </span>
        </button>
        <button
          type="button"
          onClick={onCycleEffect}
          title="Switch background effect (Ctrl+S)"
          className="flex items-center gap-2 rounded-full border border-white/15 bg-black/30 px-3.5 py-1.5 text-[12px] font-medium text-white/85 backdrop-blur-xl transition-colors hover:bg-white/15 hover:text-white"
        >
          <span>{CINEMA_EFFECT_LABELS[effectMode]}</span>
          <span className="rounded bg-white/12 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-white/70">
            Ctrl+S
          </span>
        </button>
        <button
          type="button"
          onClick={onClose}
          title="Exit Fullscreen (Esc)"
          className="flex size-8 items-center justify-center rounded-full border border-white/15 bg-black/30 text-white/80 backdrop-blur-xl transition-colors hover:bg-white/15 hover:text-white"
        >
          <HugeiconsIcon icon={Cancel01Icon} size={15} />
        </button>
      </div>

      {/* Transient Top-Center Switch Pill (1.6s on Ctrl+S or Ctrl+L) */}
      <div
        className={`pointer-events-none absolute top-7 left-1/2 z-30 -translate-x-1/2 transition-all duration-300 ${
          switchBanner ? 'translate-y-0 opacity-100' : '-translate-y-2 opacity-0'
        }`}
      >
        <div className="flex items-center gap-2 rounded-full border border-white/18 bg-black/45 px-4 py-1.5 text-[12.5px] font-medium text-white/95 shadow-2xl backdrop-blur-xl">
          <span className="size-1.5 rounded-full bg-white/85" />
          <span>{switchBanner ?? CINEMA_EFFECT_LABELS[effectMode]}</span>
        </div>
      </div>

      {/* STAGE LAYOUT */}
      {isCenterStage ? (
        /* === STYLE 2: CINEMA CENTER STAGE (Full-Width Centered Lyrics + Compact Floating Pill) === */
        <div className="relative z-20 mx-auto flex h-full w-full max-w-[1440px] flex-col items-center justify-between px-10 py-10">
          {/* Top Compact Floating Album Pill */}
          <div className="flex items-center gap-3.5 rounded-full border border-white/14 bg-black/28 py-2 pr-5 pl-2.5 shadow-2xl backdrop-blur-xl">
            <div
              className="size-11 shrink-0 overflow-hidden rounded-full border border-white/20"
              style={{
                background: `linear-gradient(145deg, ${track.palette[0]}, ${track.palette[1]})`,
              }}
            >
              {track.artworkUrl ? (
                <img src={track.artworkUrl} alt={track.title} draggable={false} className="h-full w-full object-cover" />
              ) : null}
            </div>
            <div className="max-w-[320px] min-w-0 text-left">
              <p className="truncate text-[14px] font-semibold text-white/95">{track.title}</p>
              <p className="truncate text-[12px] text-white/55">{track.artist}</p>
            </div>
            <button
              type="button"
              aria-label={isLiked ? 'Unlike' : 'Like'}
              onClick={onToggleLike}
              className={`ml-1 shrink-0 rounded-full p-1.5 transition-colors ${
                isLiked ? 'text-white' : 'text-white/45 hover:text-white/85'
              }`}
            >
              <HugeiconsIcon icon={FavouriteIcon} size={16} fill={isLiked ? 'currentColor' : 'none'} />
            </button>
          </div>

          {/* Giant Centered Synced Lyrics */}
          <div className="my-4 flex min-h-0 w-full flex-1 flex-col justify-center">
            {lyricsLoading ? (
              <div className="flex items-center justify-center gap-3 text-[24px] font-semibold text-white/55">
                <span className="size-5 animate-spin rounded-full border-2 border-white/25 border-t-white/80" />
                <span>Loading synced lyrics…</span>
              </div>
            ) : hasSyncedLyrics && lyricsData ? (
              <div
                ref={lyricsScrollRef}
                onWheel={() => {
                  manualScrollUntilRef.current = performance.now() + 3500
                }}
                onPointerDown={handleLyricsPointerDown}
                onPointerMove={handleLyricsPointerMove}
                onPointerUp={handleLyricsPointerEnd}
                onPointerCancel={handleLyricsPointerEnd}
                onPointerLeave={handleLyricsPointerEnd}
                className="cinema-no-scrollbar h-full cursor-grab overflow-y-auto py-[26vh] active:cursor-grabbing"
                style={{
                  maskImage:
                    'linear-gradient(to bottom, transparent 0%, black 18%, black 80%, transparent 100%)',
                  WebkitMaskImage:
                    'linear-gradient(to bottom, transparent 0%, black 18%, black 80%, transparent 100%)',
                }}
              >
                <div className="flex flex-col gap-9">{lyricsData.synced.map(renderSyncedLine)}</div>
              </div>
            ) : (
              <div
                ref={lyricsScrollRef}
                onPointerDown={handleLyricsPointerDown}
                onPointerMove={handleLyricsPointerMove}
                onPointerUp={handleLyricsPointerEnd}
                onPointerCancel={handleLyricsPointerEnd}
                onPointerLeave={handleLyricsPointerEnd}
                className="cinema-no-scrollbar h-full cursor-grab overflow-y-auto py-16 text-center active:cursor-grabbing"
                style={{
                  maskImage:
                    'linear-gradient(to bottom, transparent 0%, black 14%, black 86%, transparent 100%)',
                  WebkitMaskImage:
                    'linear-gradient(to bottom, transparent 0%, black 14%, black 86%, transparent 100%)',
                }}
              >
                <div className="flex flex-col gap-5">
                  {plainLines.map((line, i) => (
                    <p key={i} className="text-[32px] leading-[1.28] font-bold text-white/80 lg:text-[40px]">
                      {line}
                    </p>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Minimal Scrubber + Transport */}
          <div className="flex w-full max-w-[460px] flex-col items-center">
            <div className="w-full">
              <div
                ref={progressBarRef}
                role="slider"
                aria-label="Seek"
                aria-valuemin={0}
                aria-valuemax={Math.round(effectiveDuration)}
                aria-valuenow={Math.round(progressSec)}
                tabIndex={0}
                onPointerDown={(e) => {
                  setSeeking(true)
                  seekFromPointer(e.clientX)
                  e.currentTarget.setPointerCapture(e.pointerId)
                }}
                onPointerMove={(e) => {
                  if (seeking) seekFromPointer(e.clientX)
                }}
                onPointerUp={() => setSeeking(false)}
                onPointerCancel={() => setSeeking(false)}
                className="group relative flex h-4 cursor-pointer items-center"
              >
                <div className="h-[5px] w-full overflow-hidden rounded-full bg-white/22 transition-all group-hover:h-[7px]">
                  <div
                    className="h-full rounded-full bg-white/90 transition-[width] duration-100"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
              <div className="mt-0.5 flex items-center justify-between text-[11.5px] font-medium tabular-nums text-white/48">
                <span>{formatClock(progressSec)}</span>
                <span>-{formatClock(remainingSec)}</span>
              </div>
            </div>
            <div className="mt-2 flex items-center gap-6 text-white/80">
              <button
                type="button"
                aria-label="Shuffle"
                onClick={onToggleShuffle}
                className={`rounded-full p-1.5 transition-colors ${shuffle ? 'text-white' : 'text-white/42 hover:text-white/85'}`}
              >
                <HugeiconsIcon icon={ShuffleIcon} size={16} />
              </button>
              <button
                type="button"
                aria-label="Previous"
                onClick={onPrev}
                className="rounded-full p-1.5 transition-transform hover:scale-105 hover:text-white"
              >
                <HugeiconsIcon icon={PreviousIcon} size={22} />
              </button>
              <button
                type="button"
                aria-label={isPlaying ? 'Pause' : 'Play'}
                onClick={onTogglePlay}
                className="flex size-11 items-center justify-center rounded-full bg-white/16 text-white backdrop-blur-md transition-all hover:scale-105 hover:bg-white/25"
              >
                {audioLoading ? (
                  <span className="size-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                ) : (
                  <HugeiconsIcon icon={isPlaying ? PauseIcon : PlayIcon} size={20} />
                )}
              </button>
              <button
                type="button"
                aria-label="Next"
                onClick={onNext}
                className="rounded-full p-1.5 transition-transform hover:scale-105 hover:text-white"
              >
                <HugeiconsIcon icon={NextIcon} size={22} />
              </button>
              <button
                type="button"
                aria-label="Repeat"
                onClick={onToggleRepeat}
                className={`rounded-full p-1.5 transition-colors ${repeat ? 'text-white' : 'text-white/42 hover:text-white/85'}`}
              >
                <HugeiconsIcon icon={RepeatIcon} size={16} />
              </button>
            </div>
          </div>
        </div>
      ) : isPortrait ? (
        /* === PORTRAIT / VERTICAL SECOND-MONITOR LAYOUT (Top Cover + Full-Width Vertical Synced Lyrics) === */
        <div className="relative z-20 mx-auto flex h-full w-full max-w-[920px] flex-col items-center justify-center px-8 pt-14 pb-8">
          {/* Top Block: Crisp Centered Album Cover + Metadata + Scrubber + Transport */}
          <div
            className={`flex w-full shrink-0 flex-col items-center ${
              showLyricsColumn ? 'max-w-[420px]' : 'max-w-[520px]'
            }`}
          >
            <div
              className={`relative aspect-square overflow-hidden rounded-[22px] border border-white/15 transition-transform duration-500 ease-out ${
                showLyricsColumn ? 'w-[min(56vw,26vh,320px)]' : 'w-[min(74vw,42vh,480px)]'
              } ${isPlaying ? 'scale-100' : 'scale-[0.95]'}`}
              style={{
                boxShadow: '0 32px 84px rgba(0, 0, 0, 0.68), 0 8px 24px rgba(0, 0, 0, 0.36)',
                background: `linear-gradient(145deg, ${track.palette[0]}, ${track.palette[1]}, ${track.palette[2]})`,
              }}
            >
              {track.artworkUrl ? (
                <img
                  src={track.artworkUrl}
                  alt={track.title}
                  draggable={false}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-white/75">
                  <span className="text-4xl font-bold tracking-tight">{track.title.slice(0, 2)}</span>
                </div>
              )}
            </div>

            <div className="mt-5 w-full">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h1 className="truncate text-[20px] font-semibold tracking-tight text-white/95">
                    {track.title}
                  </h1>
                  <p className="mt-0.5 truncate text-[14px] text-white/58">
                    {track.artist}
                    {track.album ? ` — ${track.album}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={isLiked ? 'Unlike' : 'Like'}
                  onClick={onToggleLike}
                  className={`mt-0.5 shrink-0 rounded-full p-2 transition-colors ${
                    isLiked ? 'text-white' : 'text-white/45 hover:text-white/85'
                  }`}
                >
                  <HugeiconsIcon
                    icon={FavouriteIcon}
                    size={19}
                    fill={isLiked ? 'currentColor' : 'none'}
                  />
                </button>
              </div>

              <div className="mt-3.5">
                <div
                  ref={progressBarRef}
                  role="slider"
                  aria-label="Seek"
                  aria-valuemin={0}
                  aria-valuemax={Math.round(effectiveDuration)}
                  aria-valuenow={Math.round(progressSec)}
                  tabIndex={0}
                  onPointerDown={(e) => {
                    setSeeking(true)
                    seekFromPointer(e.clientX)
                    e.currentTarget.setPointerCapture(e.pointerId)
                  }}
                  onPointerMove={(e) => {
                    if (seeking) seekFromPointer(e.clientX)
                  }}
                  onPointerUp={() => setSeeking(false)}
                  onPointerCancel={() => setSeeking(false)}
                  className="group relative flex h-4 cursor-pointer items-center"
                >
                  <div className="h-[5px] w-full overflow-hidden rounded-full bg-white/22 transition-all group-hover:h-[7px]">
                    <div
                      className="h-full rounded-full bg-white/90 transition-[width] duration-100"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
                <div className="mt-0.5 flex items-center justify-between text-[11.5px] font-medium tabular-nums text-white/48">
                  <span>{formatClock(progressSec)}</span>
                  <span>-{formatClock(remainingSec)}</span>
                </div>
              </div>

              <div className="mt-2.5 flex items-center justify-between px-1 text-white/75">
                <button
                  type="button"
                  aria-label="Shuffle"
                  onClick={onToggleShuffle}
                  className={`rounded-full p-1.5 transition-colors ${
                    shuffle ? 'text-white' : 'text-white/42 hover:text-white/85'
                  }`}
                >
                  <HugeiconsIcon icon={ShuffleIcon} size={17} />
                </button>

                <div className="flex items-center gap-6">
                  <button
                    type="button"
                    aria-label="Previous"
                    onClick={onPrev}
                    className="rounded-full p-2 text-white/85 transition-transform hover:scale-105 hover:text-white active:scale-95"
                  >
                    <HugeiconsIcon icon={PreviousIcon} size={23} />
                  </button>
                  <button
                    type="button"
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    onClick={onTogglePlay}
                    className="flex size-12 items-center justify-center rounded-full bg-white/16 text-white backdrop-blur-md transition-all hover:scale-105 hover:bg-white/25 active:scale-95"
                  >
                    {audioLoading ? (
                      <span className="size-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                    ) : (
                      <HugeiconsIcon icon={isPlaying ? PauseIcon : PlayIcon} size={23} />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label="Next"
                    onClick={onNext}
                    className="rounded-full p-2 text-white/85 transition-transform hover:scale-105 hover:text-white active:scale-95"
                  >
                    <HugeiconsIcon icon={NextIcon} size={23} />
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Repeat"
                    onClick={onToggleRepeat}
                    className={`rounded-full p-1.5 transition-colors ${
                      repeat ? 'text-white' : 'text-white/42 hover:text-white/85'
                    }`}
                  >
                    <HugeiconsIcon icon={RepeatIcon} size={17} />
                  </button>
                  <button
                    type="button"
                    aria-label={muted ? 'Unmute' : 'Mute'}
                    onClick={onToggleMute}
                    className="rounded-full p-1.5 text-white/55 transition-colors hover:text-white/90"
                  >
                    <HugeiconsIcon icon={muted ? VolumeMute01Icon : VolumeHighIcon} size={17} />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Block: Tall Full-Width Synced Lyrics (fills remaining vertical screen!) */}
          {showLyricsColumn && (
            <div className="mt-6 flex min-h-0 w-full flex-1 flex-col justify-center px-2">
              {lyricsLoading ? (
                <div className="flex items-center justify-center gap-3 text-[22px] font-semibold text-white/55">
                  <span className="size-5 animate-spin rounded-full border-2 border-white/25 border-t-white/80" />
                  <span>Loading synced lyrics…</span>
                </div>
              ) : hasSyncedLyrics && lyricsData ? (
                <div
                  ref={lyricsScrollRef}
                  onWheel={() => {
                    manualScrollUntilRef.current = performance.now() + 3500
                  }}
                  onPointerDown={handleLyricsPointerDown}
                  onPointerMove={handleLyricsPointerMove}
                  onPointerUp={handleLyricsPointerEnd}
                  onPointerCancel={handleLyricsPointerEnd}
                  onPointerLeave={handleLyricsPointerEnd}
                  className="cinema-no-scrollbar h-full cursor-grab overflow-y-auto py-[18vh] pr-1 active:cursor-grabbing"
                  style={{
                    maskImage:
                      'linear-gradient(to bottom, transparent 0%, black 16%, black 80%, transparent 100%)',
                    WebkitMaskImage:
                      'linear-gradient(to bottom, transparent 0%, black 16%, black 80%, transparent 100%)',
                  }}
                >
                  <div className="flex flex-col gap-6">{lyricsData.synced.map(renderSyncedLine)}</div>
                </div>
              ) : (
                <div
                  ref={lyricsScrollRef}
                  onPointerDown={handleLyricsPointerDown}
                  onPointerMove={handleLyricsPointerMove}
                  onPointerUp={handleLyricsPointerEnd}
                  onPointerCancel={handleLyricsPointerEnd}
                  onPointerLeave={handleLyricsPointerEnd}
                  className="cinema-no-scrollbar h-full cursor-grab overflow-y-auto py-10 pr-1 active:cursor-grabbing"
                  style={{
                    maskImage:
                      'linear-gradient(to bottom, transparent 0%, black 12%, black 86%, transparent 100%)',
                    WebkitMaskImage:
                      'linear-gradient(to bottom, transparent 0%, black 12%, black 86%, transparent 100%)',
                  }}
                >
                  <div className="flex flex-col gap-5">
                    {plainLines.map((line, i) => (
                      <p
                        key={i}
                        style={lyricStyle === 'editorial' ? { fontFamily: SERIF_FONT } : undefined}
                        className={`text-[26px] leading-[1.28] tracking-[-0.018em] text-white/78 ${
                          lyricStyle === 'editorial' ? 'font-normal italic' : 'font-bold'
                        }`}
                      >
                        {line}
                      </p>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* === SPLIT CINEMA LAYOUT (Landscape Monitor: Poster Left · Lyrics Right) === */
        <div className="relative z-20 mx-auto flex h-full w-full max-w-[1780px] items-center justify-center px-[6vw] lg:px-[7.5vw]">
          <div
            className={`w-full items-center ${
              showLyricsColumn
                ? 'grid grid-cols-12 gap-20 lg:gap-28 xl:gap-36'
                : 'flex flex-col items-center justify-center'
            }`}
          >
            {/* Left Column: Poster pushed cleanly toward left with gallery breathing space from lyrics */}
            <div
              className={`flex flex-col justify-center ${
                showLyricsColumn ? 'col-span-5 items-start' : 'w-full items-center'
              }`}
            >
              <div className="flex w-[min(33vw,52vh,500px)] flex-col">
                <div
                  className={`relative aspect-square w-full overflow-hidden rounded-[24px] border border-white/15 transition-transform duration-500 ease-out ${
                    isPlaying ? 'scale-100' : 'scale-[0.95]'
                  }`}
                  style={{
                    boxShadow: '0 38px 100px rgba(0, 0, 0, 0.68), 0 10px 28px rgba(0, 0, 0, 0.36)',
                    background: `linear-gradient(145deg, ${track.palette[0]}, ${track.palette[1]}, ${track.palette[2]})`,
                  }}
                >
                  {track.artworkUrl ? (
                    <img
                      src={track.artworkUrl}
                      alt={track.title}
                      draggable={false}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-white/75">
                      <span className="text-5xl font-bold tracking-tight">{track.title.slice(0, 2)}</span>
                    </div>
                  )}
                </div>

                <div className="mt-7 w-full">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h1 className="truncate text-[22px] font-semibold tracking-tight text-white/95">
                        {track.title}
                      </h1>
                      <p className="mt-0.5 truncate text-[15px] text-white/58">
                        {track.artist}
                        {track.album ? ` — ${track.album}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={isLiked ? 'Unlike' : 'Like'}
                      onClick={onToggleLike}
                      className={`mt-1 shrink-0 rounded-full p-2 transition-colors ${
                        isLiked ? 'text-white' : 'text-white/45 hover:text-white/85'
                      }`}
                    >
                      <HugeiconsIcon
                        icon={FavouriteIcon}
                        size={20}
                        fill={isLiked ? 'currentColor' : 'none'}
                      />
                    </button>
                  </div>

                  <div className="mt-5">
                    <div
                      ref={progressBarRef}
                      role="slider"
                      aria-label="Seek"
                      aria-valuemin={0}
                      aria-valuemax={Math.round(effectiveDuration)}
                      aria-valuenow={Math.round(progressSec)}
                      tabIndex={0}
                      onPointerDown={(e) => {
                        setSeeking(true)
                        seekFromPointer(e.clientX)
                        e.currentTarget.setPointerCapture(e.pointerId)
                      }}
                      onPointerMove={(e) => {
                        if (seeking) seekFromPointer(e.clientX)
                      }}
                      onPointerUp={() => setSeeking(false)}
                      onPointerCancel={() => setSeeking(false)}
                      className="group relative flex h-5 cursor-pointer items-center"
                    >
                      <div className="h-[6px] w-full overflow-hidden rounded-full bg-white/22 transition-all group-hover:h-[8px]">
                        <div
                          className="h-full rounded-full bg-white/90 transition-[width] duration-100"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between text-[12px] font-medium tabular-nums text-white/48">
                      <span>{formatClock(progressSec)}</span>
                      <span>-{formatClock(remainingSec)}</span>
                    </div>
                  </div>

                  <div className="mt-3.5 flex items-center justify-between px-1 text-white/75">
                    <button
                      type="button"
                      aria-label="Shuffle"
                      onClick={onToggleShuffle}
                      className={`rounded-full p-2 transition-colors ${
                        shuffle ? 'text-white' : 'text-white/42 hover:text-white/85'
                      }`}
                    >
                      <HugeiconsIcon icon={ShuffleIcon} size={18} />
                    </button>

                    <div className="flex items-center gap-6">
                      <button
                        type="button"
                        aria-label="Previous"
                        onClick={onPrev}
                        className="rounded-full p-2 text-white/85 transition-transform hover:scale-105 hover:text-white active:scale-95"
                      >
                        <HugeiconsIcon icon={PreviousIcon} size={25} />
                      </button>
                      <button
                        type="button"
                        aria-label={isPlaying ? 'Pause' : 'Play'}
                        onClick={onTogglePlay}
                        className="flex size-14 items-center justify-center rounded-full bg-white/16 text-white backdrop-blur-md transition-all hover:scale-105 hover:bg-white/25 active:scale-95"
                      >
                        {audioLoading ? (
                          <span className="size-5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                        ) : (
                          <HugeiconsIcon icon={isPlaying ? PauseIcon : PlayIcon} size={25} />
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label="Next"
                        onClick={onNext}
                        className="rounded-full p-2 text-white/85 transition-transform hover:scale-105 hover:text-white active:scale-95"
                      >
                        <HugeiconsIcon icon={NextIcon} size={25} />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label="Repeat"
                        onClick={onToggleRepeat}
                        className={`rounded-full p-2 transition-colors ${
                          repeat ? 'text-white' : 'text-white/42 hover:text-white/85'
                        }`}
                      >
                        <HugeiconsIcon icon={RepeatIcon} size={18} />
                      </button>
                      <button
                        type="button"
                        aria-label={muted ? 'Unmute' : 'Mute'}
                        onClick={onToggleMute}
                        className="rounded-full p-2 text-white/55 transition-colors hover:text-white/90"
                      >
                        <HugeiconsIcon icon={muted ? VolumeMute01Icon : VolumeHighIcon} size={18} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: Full-Scale Lyrics with chosen typography style */}
            {showLyricsColumn && (
              <div className="col-span-7 flex h-[86vh] flex-col justify-center">
                {lyricsLoading ? (
                  <div className="flex items-center gap-3 text-[24px] font-semibold text-white/55">
                    <span className="size-5 animate-spin rounded-full border-2 border-white/25 border-t-white/80" />
                    <span>Loading synced lyrics…</span>
                  </div>
                ) : hasSyncedLyrics && lyricsData ? (
                  <div
                    ref={lyricsScrollRef}
                    onWheel={() => {
                      manualScrollUntilRef.current = performance.now() + 3500
                    }}
                    onPointerDown={handleLyricsPointerDown}
                    onPointerMove={handleLyricsPointerMove}
                    onPointerUp={handleLyricsPointerEnd}
                    onPointerCancel={handleLyricsPointerEnd}
                    onPointerLeave={handleLyricsPointerEnd}
                    className="cinema-no-scrollbar h-full cursor-grab overflow-y-auto py-[32vh] pr-2 active:cursor-grabbing"
                    style={{
                      maskImage:
                        'linear-gradient(to bottom, transparent 0%, black 15%, black 80%, transparent 100%)',
                      WebkitMaskImage:
                        'linear-gradient(to bottom, transparent 0%, black 15%, black 80%, transparent 100%)',
                    }}
                  >
                    <div className="flex flex-col gap-7">{lyricsData.synced.map(renderSyncedLine)}</div>
                  </div>
                ) : (
                  <div
                    ref={lyricsScrollRef}
                    onPointerDown={handleLyricsPointerDown}
                    onPointerMove={handleLyricsPointerMove}
                    onPointerUp={handleLyricsPointerEnd}
                    onPointerCancel={handleLyricsPointerEnd}
                    onPointerLeave={handleLyricsPointerEnd}
                    className="cinema-no-scrollbar h-full cursor-grab overflow-y-auto py-16 pr-2 active:cursor-grabbing"
                    style={{
                      maskImage:
                        'linear-gradient(to bottom, transparent 0%, black 12%, black 86%, transparent 100%)',
                      WebkitMaskImage:
                        'linear-gradient(to bottom, transparent 0%, black 12%, black 86%, transparent 100%)',
                    }}
                  >
                    <div className="flex flex-col gap-5">
                      {plainLines.map((line, i) => (
                        <p
                          key={i}
                          style={lyricStyle === 'editorial' ? { fontFamily: SERIF_FONT } : undefined}
                          className={`text-[28px] leading-[1.28] tracking-[-0.018em] text-white/78 lg:text-[34px] ${
                            lyricStyle === 'editorial' ? 'font-normal italic' : 'font-bold'
                          }`}
                        >
                          {line}
                        </p>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
