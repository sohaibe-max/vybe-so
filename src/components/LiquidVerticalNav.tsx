import { useEffect, useRef } from 'react'

export type SidebarIconKind = 'home' | 'explore' | 'library' | 'playlists' | 'playlist-item'

export interface LiquidVerticalOption {
  value: string
  label: string
  icon: SidebarIconKind
  badge?: string | number
  subtitle?: string
  artworkUrl?: string | null
  richCard?: boolean
}

export interface LiquidVerticalNavProps {
  options: LiquidVerticalOption[]
  value: string | null
  onValueChange: (value: string) => void
  itemHeight?: number
  theme?: 'light' | 'dark'
  className?: string
  'aria-label'?: string
}

const SANS_FONT =
  "'Inter', 'Segoe UI Variable', -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', sans-serif"

const FULLSCREEN_VS = `#version 300 es
  const vec2 POS[3] = vec2[3](
    vec2(-1.0, -1.0),
    vec2( 3.0, -1.0),
    vec2(-1.0,  3.0)
  );
  out vec2 v_uv;
  void main() {
    vec2 p = POS[gl_VertexID];
    v_uv = p * 0.5 + 0.5;
    gl_Position = vec4(p, 0.0, 1.0);
  }
`

// Vertical Dinggao WebGL2 Liquid Glass Sidebar Lens shader:
// Glides smoothly up & down with vertical elastic stretch, 1.12 / 1.00 / 0.88 RGB dispersion,
// convex rim refraction, dual Fresnel highlights & seamless transparency over the frosted sidebar.
const VERTICAL_CAPSULE_FS = `#version 300 es
  precision highp float;
  in vec2 v_uv;
  out vec4 outColor;

  uniform sampler2D u_tex;
  uniform vec2 u_res;
  uniform vec2 u_center;
  uniform vec2 u_halfSize;
  uniform float u_radius;
  uniform float u_vel;
  uniform float u_scale;
  uniform float u_opacity;
  uniform float u_dark;

  float sdRoundedBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + vec2(r);
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
  }

  vec2 gradRoundedBox(vec2 p, vec2 b, float r) {
    vec2 inner = max(vec2(0.0), b - vec2(r));
    vec2 q = p - clamp(p, -inner, inner);
    float len = length(q);
    if (len > 1e-4) return q / len;
    vec2 dEdge = b - abs(p);
    if (dEdge.x < dEdge.y) return vec2(p.x >= 0.0 ? 1.0 : -1.0, 0.0);
    return vec2(0.0, p.y >= 0.0 ? 1.0 : -1.0);
  }

  vec3 sampleWithAura(vec2 uv) {
    vec4 raw = texture(u_tex, uv);
    vec3 surf = mix(vec3(0.962, 0.955, 0.942), vec3(0.095, 0.104, 0.122), u_dark);
    vec3 base = mix(surf, raw.rgb, raw.a);
    vec2 px = uv * u_res;
    vec2 rel = (px - u_center) / vec2(u_halfSize.x * 1.45, u_halfSize.y * 2.2);
    float aura = exp(-dot(rel, rel) * 1.2);
    vec3 lightTint = mix(vec3(0.62, 0.77, 0.72), vec3(0.56, 0.78, 0.92), 0.45);
    vec3 darkTint = vec3(0.28, 0.31, 0.36);
    float lum = dot(base, vec3(0.299, 0.587, 0.114));
    vec3 lightOut = mix(base, mix(base, lightTint, 0.18), aura * smoothstep(0.24, 0.88, lum));
    vec3 darkOut = mix(base, mix(base, darkTint, 0.30), aura * (1.0 - smoothstep(0.62, 0.96, lum)));
    return mix(lightOut, darkOut, u_dark);
  }

  void main() {
    vec2 px = v_uv * u_res;
    vec4 rawBg = texture(u_tex, v_uv);

    if (u_opacity <= 0.002) {
      outColor = rawBg;
      return;
    }

    vec2 p = px - u_center;
    float r = min(u_radius, min(u_halfSize.x, u_halfSize.y));
    float d = sdRoundedBox(p, u_halfSize, r);

    float speedAmt = clamp(abs(u_vel), 0.0, 1.0);
    vec2 shadowShift = vec2(0.6, -2.8 - speedAmt * 1.6) * u_scale;
    float dShadow = sdRoundedBox(p - shadowShift, u_halfSize * vec2(0.985, 0.93), r * 0.93);
    float softShadow = 1.0 - smoothstep(-2.0 * u_scale, (9.5 + speedAmt * 3.5) * u_scale, dShadow);
    float contactShadow = 1.0 - smoothstep(-1.0 * u_scale, 3.8 * u_scale, dShadow + 1.4 * u_scale);
    float shadowBoost = mix(1.0, 1.65, u_dark);
    float shadowMask = clamp((softShadow * 0.12 + contactShadow * 0.07) * shadowBoost * u_opacity, 0.0, 0.40);

    vec3 shadowCol = mix(vec3(0.18, 0.22, 0.20), vec3(0.01, 0.012, 0.018), u_dark);
    vec4 outsideCol = vec4(
      mix(shadowCol, rawBg.rgb * (1.0 - shadowMask * 0.35), rawBg.a),
      clamp(max(rawBg.a, shadowMask), 0.0, 1.0)
    );

    float aa = max(1.0, 1.1 * u_scale);
    float inside = (1.0 - smoothstep(-aa, aa, d)) * u_opacity;
    if (inside <= 0.001) {
      outColor = outsideCol;
      return;
    }

    vec2 grad = gradRoundedBox(p, u_halfSize, r);
    float bezelW = max(2.0, r * 0.56);
    float edgeT = clamp(1.0 + d / bezelW, 0.0, 1.0);

    float rimProfile = pow(edgeT, 2.3);
    vec2 rimRefract = -grad * rimProfile * (r * 0.32) / u_res;
    vec2 coreMag = -p * 0.025 / u_res;
    vec2 baseDisp = rimRefract + coreMag;

    vec2 uvR = clamp(v_uv + baseDisp * 1.12, 0.001, 0.999);
    vec2 uvG = clamp(v_uv + baseDisp * 1.00, 0.001, 0.999);
    vec2 uvB = clamp(v_uv + baseDisp * 0.88, 0.001, 0.999);

    vec3 refracted;
    refracted.r = sampleWithAura(uvR).r;
    refracted.g = sampleWithAura(uvG).g;
    refracted.b = sampleWithAura(uvB).b;

    vec3 lightGlass = mix(refracted, refracted * vec3(0.975, 0.995, 1.015) + vec3(0.022, 0.032, 0.036), 0.22);
    vec3 darkGlass = mix(refracted, refracted * vec3(1.10, 1.12, 1.16) + vec3(0.068, 0.075, 0.088), 0.40);
    vec3 glass = mix(lightGlass, darkGlass, u_dark);

    vec2 normP = p / max(u_halfSize, vec2(1.0));
    float topSheen = smoothstep(0.85, -0.55, normP.x * 0.22 - normP.y * 0.95) * (1.0 - edgeT * 0.45);
    glass = mix(glass, vec3(1.0), topSheen * mix(0.26, 0.13, u_dark));

    float rimBand = pow(edgeT, 3.0);
    vec2 dirA = normalize(vec2(-0.55, 0.84));
    vec2 dirB = normalize(vec2( 0.55, -0.84));
    float fresnelA = pow(max(0.0, dot(grad, dirA)), 1.45) * rimBand;
    float fresnelB = pow(max(0.0, dot(grad, dirB)), 1.75) * rimBand;

    glass = mix(glass, vec3(1.0), clamp(fresnelA * mix(0.95, 0.68, u_dark), 0.0, 1.0));
    vec3 bounceCol = mix(vec3(0.50, 0.76, 0.82), vec3(0.62, 0.69, 0.78), u_dark);
    glass += bounceCol * fresnelB * mix(0.34, 0.30, u_dark);

    float strokeBand = smoothstep(0.86, 0.99, edgeT);
    float lightBias = clamp(dot(grad, dirA) * 0.5 + 0.5, 0.0, 1.0);
    vec3 lightContour = mix(vec3(0.70, 0.78, 0.77), vec3(1.0), lightBias);
    vec3 darkContour = mix(vec3(0.26, 0.29, 0.34), vec3(0.84, 0.88, 0.95), lightBias);
    glass = mix(glass, mix(lightContour, darkContour, u_dark), strokeBand * mix(0.62, 0.56, u_dark));

    vec4 glassOut = vec4(clamp(glass, 0.0, 1.0), mix(0.95, 0.93, u_dark));
    outColor = mix(outsideCol, glassOut, inside);
  }
`

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function dampFactor(k: number, dt: number): number {
  return 1 - Math.exp(-k * Math.min(dt, 0.05))
}

function createShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const s = gl.createShader(type)
  if (!s) return null
  gl.shaderSource(s, src)
  gl.compileShader(s)
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s)
    return null
  }
  return s
}

function createProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram | null {
  const vs = createShader(gl, gl.VERTEX_SHADER, vsSrc)
  const fs = createShader(gl, gl.FRAGMENT_SHADER, fsSrc)
  if (!vs || !fs) return null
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

/** Crisp minimalist 17px stroke icons baked directly into HiDPI canvas so WebGL2 refracts them smoothly */
function drawSidebarIcon(
  ctx: CanvasRenderingContext2D,
  kind: SidebarIconKind,
  cx: number,
  cy: number,
  dpr: number,
  color: string,
) {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(dpr, dpr)
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = 1.55
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  if (kind === 'home') {
    ctx.beginPath()
    ctx.moveTo(-6.2, -1.2)
    ctx.lineTo(0, -6.4)
    ctx.lineTo(6.2, -1.2)
    ctx.lineTo(6.2, 5.2)
    ctx.quadraticCurveTo(6.2, 6.4, 5.0, 6.4)
    ctx.lineTo(-5.0, 6.4)
    ctx.quadraticCurveTo(-6.2, 6.4, -6.2, 5.2)
    ctx.closePath()
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(-2.0, 3.2)
    ctx.lineTo(2.0, 3.2)
    ctx.stroke()
  } else if (kind === 'explore') {
    ctx.beginPath()
    ctx.arc(0, 0, 6.6, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(2.6, -2.6)
    ctx.lineTo(0.9, 1.3)
    ctx.lineTo(-2.6, 2.6)
    ctx.lineTo(-0.9, -1.3)
    ctx.closePath()
    ctx.stroke()
  } else if (kind === 'library') {
    ctx.beginPath()
    ctx.roundRect(-6.4, -5.8, 3.4, 11.6, 1)
    ctx.stroke()
    ctx.beginPath()
    ctx.roundRect(-1.8, -5.8, 3.4, 11.6, 1)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(3.4, -5.4)
    ctx.lineTo(6.4, 5.4)
    ctx.stroke()
  } else if (kind === 'playlists') {
    ctx.beginPath()
    ctx.moveTo(-6.2, -4.4)
    ctx.lineTo(2.0, -4.4)
    ctx.moveTo(-6.2, -0.4)
    ctx.lineTo(1.2, -0.4)
    ctx.moveTo(-6.2, 3.6)
    ctx.lineTo(-1.2, 3.6)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(4.0, 4.0)
    ctx.lineTo(4.0, -3.2)
    ctx.lineTo(6.8, -2.2)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(2.5, 4.4, 1.6, 0, Math.PI * 2)
    ctx.stroke()
  } else {
    // playlist-item
    ctx.beginPath()
    ctx.roundRect(-5.8, -5.2, 11.6, 10.4, 2.5)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(-1.4, 2.2)
    ctx.lineTo(-1.4, -2.4)
    ctx.lineTo(2.6, -1.4)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(-2.5, 2.3, 1.2, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.restore()
}

export function LiquidVerticalNav({
  options,
  value,
  onValueChange,
  itemHeight = 42,
  theme = 'light',
  className = '',
  'aria-label': ariaLabel = 'Sidebar navigation',
}: LiquidVerticalNavProps) {
  const isDark = theme === 'dark'
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const optionsRef = useRef(options)
  optionsRef.current = options

  const onChangeRef = useRef(onValueChange)
  onChangeRef.current = onValueChange

  const activeIndex = value !== null ? options.findIndex((o) => o.value === value) : -1
  const hasActive = activeIndex >= 0

  const targetIdxRef = useRef(hasActive ? activeIndex : 0)
  const targetOpacityRef = useRef(hasActive ? 1 : 0)
  const wakeRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    if (activeIndex >= 0) {
      targetIdxRef.current = activeIndex
      targetOpacityRef.current = 1
    } else {
      targetOpacityRef.current = 0
    }
    wakeRef.current?.()
  }, [activeIndex])

  const totalHeight = Math.max(itemHeight, options.length * itemHeight + 8)
  const optionsSignature = options
    .map((o) => `${o.value}:${o.label}:${o.badge ?? ''}:${o.subtitle ?? ''}:${o.artworkUrl ?? ''}`)
    .join('|')
  const imgCacheRef = useRef<Map<string, HTMLImageElement | 'error'>>(new Map())

  useEffect(() => {
    const container = containerRef.current
    const canvas = canvasRef.current
    if (!container || !canvas) return

    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: false,
    })
    if (!gl) return

    const program = createProgram(gl, FULLSCREEN_VS, VERTICAL_CAPSULE_FS)
    if (!program) return

    const uTex = gl.getUniformLocation(program, 'u_tex')
    const uRes = gl.getUniformLocation(program, 'u_res')
    const uCenter = gl.getUniformLocation(program, 'u_center')
    const uHalfSize = gl.getUniformLocation(program, 'u_halfSize')
    const uRadius = gl.getUniformLocation(program, 'u_radius')
    const uVel = gl.getUniformLocation(program, 'u_vel')
    const uScale = gl.getUniformLocation(program, 'u_scale')
    const uOpacity = gl.getUniformLocation(program, 'u_opacity')
    const uDark = gl.getUniformLocation(program, 'u_dark')
    const vao = gl.createVertexArray()

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    let width = 2
    let heightPx = 2
    let bgTex: WebGLTexture | null = null

    const PAD_Y_CSS = 4
    const PAD_X_CSS = 4

    const drawRoundedClip = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
      const rad = Math.min(r, w * 0.5, h * 0.5)
      ctx.beginPath()
      ctx.moveTo(x + rad, y)
      ctx.arcTo(x + w, y, x + w, y + h, rad)
      ctx.arcTo(x + w, y + h, x, y + h, rad)
      ctx.arcTo(x, y + h, x, y, rad)
      ctx.arcTo(x, y, x + w, y, rad)
      ctx.closePath()
    }

    const truncateText = (ctx: CanvasRenderingContext2D, raw: string, maxW: number) => {
      let label = raw
      if (ctx.measureText(label).width > maxW) {
        while (label.length > 1 && ctx.measureText(`${label}…`).width > maxW) {
          label = label.slice(0, -1)
        }
        label = `${label}…`
      }
      return label
    }

    const buildBackdrop = (w: number, h: number) => {
      const off = document.createElement('canvas')
      off.width = Math.max(2, Math.round(w))
      off.height = Math.max(2, Math.round(h))
      const ctx = off.getContext('2d')
      if (!ctx) return off

      ctx.clearRect(0, 0, off.width, off.height)

      const opts = optionsRef.current
      const rowH = itemHeight * dpr
      const padY = PAD_Y_CSS * dpr
      const iconX = (PAD_X_CSS + 20) * dpr
      const textX = (PAD_X_CSS + 38) * dpr
      const badgeRightX = off.width - (PAD_X_CSS + 14) * dpr

      const fontSz = Math.round(13.5 * dpr)
      const subFontSz = Math.round(11.3 * dpr)
      const badgeFontSz = Math.round(11.2 * dpr)

      for (let i = 0; i < opts.length; i++) {
        const opt = opts[i]
        const cy = padY + rowH * (i + 0.5)

        if (opt.richCard) {
          const thumbSz = Math.round(38 * dpr)
          const thumbX = (PAD_X_CSS + 10) * dpr
          const thumbY = cy - thumbSz * 0.5
          const thumbR = 10 * dpr

          ctx.save()
          drawRoundedClip(ctx, thumbX, thumbY, thumbSz, thumbSz, thumbR)
          ctx.clip()

          const cachedImg = opt.artworkUrl ? imgCacheRef.current.get(opt.artworkUrl) : undefined
          if (cachedImg && cachedImg !== 'error' && cachedImg.complete && cachedImg.naturalWidth > 0) {
            // Center-crop object-cover draw
            const iw = cachedImg.naturalWidth
            const ih = cachedImg.naturalHeight
            const side = Math.min(iw, ih)
            const sx = (iw - side) * 0.5
            const sy = (ih - side) * 0.5
            ctx.drawImage(cachedImg, sx, sy, side, side, thumbX, thumbY, thumbSz, thumbSz)
          } else {
            // Serene gradient fallback when playlist has no artwork yet
            const grad = ctx.createLinearGradient(thumbX, thumbY, thumbX + thumbSz, thumbY + thumbSz)
            grad.addColorStop(0, isDark ? '#2d333d' : '#8ba191')
            grad.addColorStop(1, isDark ? '#181c22' : '#c3a488')
            ctx.fillStyle = grad
            ctx.fillRect(thumbX, thumbY, thumbSz, thumbSz)
            drawSidebarIcon(ctx, 'playlist-item', thumbX + thumbSz * 0.5, thumbY + thumbSz * 0.5, dpr * 0.95, '#f7f4ee')
          }
          ctx.restore()

          // Subtle luminous 1px glass rim around cover thumbnail
          ctx.save()
          drawRoundedClip(ctx, thumbX + 0.5 * dpr, thumbY + 0.5 * dpr, thumbSz - dpr, thumbSz - dpr, thumbR)
          ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.72)'
          ctx.lineWidth = Math.max(1, dpr)
          ctx.stroke()
          ctx.restore()

          const richTextX = thumbX + thumbSz + 11 * dpr
          const maxRichW = Math.max(40 * dpr, off.width - (PAD_X_CSS + 12) * dpr - richTextX)

          ctx.font = `600 ${fontSz}px ${SANS_FONT}`
          ctx.fillStyle = isDark ? '#f2f5fa' : '#1d211e'
          ctx.textAlign = 'left'
          ctx.textBaseline = 'middle'
          ctx.fillText(truncateText(ctx, opt.label, maxRichW), richTextX, cy - 8.2 * dpr)

          if (opt.subtitle) {
            ctx.font = `500 ${subFontSz}px ${SANS_FONT}`
            ctx.fillStyle = isDark ? 'rgba(205, 214, 226, 0.62)' : '#6f7771'
            ctx.fillText(truncateText(ctx, opt.subtitle, maxRichW), richTextX, cy + 9.0 * dpr)
          }
          continue
        }

        drawSidebarIcon(ctx, opt.icon, iconX, cy, dpr, isDark ? '#cfd6e0' : '#3b403a')

        ctx.font = `600 ${fontSz}px ${SANS_FONT}`
        ctx.fillStyle = isDark ? '#f2f5fa' : '#1f221f'
        ctx.textAlign = 'left'
        ctx.textBaseline = 'middle'

        const maxTextW = Math.max(40 * dpr, (opt.badge !== undefined ? badgeRightX - 24 * dpr : badgeRightX) - textX)
        ctx.fillText(truncateText(ctx, opt.label, maxTextW), textX, cy + 0.4 * dpr)

        if (opt.badge !== undefined) {
          ctx.font = `500 ${badgeFontSz}px ${SANS_FONT}`
          ctx.fillStyle = isDark ? 'rgba(205, 214, 226, 0.58)' : '#7c817a'
          ctx.textAlign = 'right'
          ctx.fillText(String(opt.badge), badgeRightX, cy + 0.4 * dpr)
        }
      }

      return off
    }

    const uploadBackdrop = () => {
      if (bgTex) gl.deleteTexture(bgTex)
      const tex = gl.createTexture()
      if (!tex) return
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, buildBackdrop(width, heightPx))
      } catch {
        // Fallback if any remote artwork blocks CORS canvas readback
        for (const opt of optionsRef.current) {
          if (opt.artworkUrl) imgCacheRef.current.set(opt.artworkUrl, 'error')
        }
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, buildBackdrop(width, heightPx))
      }
      bgTex = tex
    }

    let curNorm = targetIdxRef.current
    let curVel = 0
    let curOpacity = targetOpacityRef.current
    let pointerDown = false
    let dragging = false
    let downClientY = 0
    let dragNorm = targetIdxRef.current
    let rafId = 0
    let lastMs = performance.now()

    const renderFrame = (dt: number) => {
      const target = dragging ? dragNorm : targetIdxRef.current
      const targetOp = dragging ? 1 : targetOpacityRef.current
      const prev = curNorm
      curNorm = lerp(curNorm, target, dampFactor(15.0, dt))
      curOpacity = lerp(curOpacity, targetOp, dampFactor(14.0, dt))
      const instVel = clamp(((curNorm - prev) / Math.max(dt, 0.004)) * 0.28, -1.0, 1.0)
      curVel = lerp(curVel, instVel, dampFactor(14.0, dt))

      const padX = PAD_X_CSS * dpr
      const padY = PAD_Y_CSS * dpr
      const rowH = itemHeight * dpr

      // Velocity-coupled vertical elastic deformation: +16% vertical stretch, -4% horizontal squeeze!
      const absV = clamp(Math.abs(curVel), 0, 1.0)
      const baseHalfW = (width - padX * 2) * 0.5
      const baseHalfH = (rowH - 4 * dpr) * 0.5
      const halfW = baseHalfW * (1.0 - 0.04 * absV)
      const halfH = baseHalfH * (1.0 + 0.16 * absV)

      const lensX = width * 0.5
      // WebGL Y=0 is at bottom, canvas top is Y=heightPx
      const cssCenterY = padY + rowH * (curNorm + 0.5)
      const lensY = heightPx - cssCenterY

      gl.viewport(0, 0, width, heightPx)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.useProgram(program)
      gl.bindVertexArray(vao)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, bgTex)
      gl.uniform1i(uTex, 0)
      gl.uniform2f(uRes, width, heightPx)
      gl.uniform2f(uCenter, lensX, lensY)
      gl.uniform2f(uHalfSize, Math.max(2, halfW), Math.max(2, halfH))
      gl.uniform1f(uRadius, (itemHeight >= 50 ? 16 : 13.5) * dpr)
      gl.uniform1f(uVel, curVel)
      gl.uniform1f(uScale, dpr)
      gl.uniform1f(uOpacity, curOpacity)
      gl.uniform1f(uDark, isDark ? 1.0 : 0.0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)

      const settled =
        !dragging &&
        Math.abs(target - curNorm) < 0.0008 &&
        Math.abs(curVel) < 0.002 &&
        Math.abs(targetOp - curOpacity) < 0.002
      if (settled) {
        curNorm = target
        curVel = 0
        curOpacity = targetOp
        rafId = 0
      } else {
        rafId = window.requestAnimationFrame(tick)
      }
    }

    const tick = (now: number) => {
      const dt = clamp((now - lastMs) / 1000, 0.001, 0.05)
      lastMs = now
      renderFrame(dt)
    }

    const wake = () => {
      if (!rafId) {
        lastMs = performance.now()
        rafId = window.requestAnimationFrame(tick)
      }
    }
    wakeRef.current = wake

    const resize = () => {
      const rect = container.getBoundingClientRect()
      width = Math.max(2, Math.round(rect.width * dpr))
      heightPx = Math.max(2, Math.round(rect.height * dpr))
      canvas.width = width
      canvas.height = heightPx
      uploadBackdrop()
      renderFrame(0.016)
    }

    const ro = new ResizeObserver(resize)
    ro.observe(container)
    resize()

    let disposed = false
    for (const opt of optionsRef.current) {
      if (!opt.richCard || !opt.artworkUrl) continue
      const url = opt.artworkUrl
      if (imgCacheRef.current.has(url)) continue
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => {
        if (disposed) return
        imgCacheRef.current.set(url, img)
        uploadBackdrop()
        renderFrame(0.016)
      }
      img.onerror = () => {
        if (disposed) return
        imgCacheRef.current.set(url, 'error')
      }
      img.src = url
    }

    if (document.fonts && document.fonts.ready) {
      void document.fonts.ready.then(() => {
        if (disposed) return
        uploadBackdrop()
        renderFrame(0.016)
      })
    }

    const normFromClientY = (clientY: number) => {
      const rect = container.getBoundingClientRect()
      const n = Math.max(1, optionsRef.current.length)
      const relY = clientY - rect.top - PAD_Y_CSS
      return clamp(relY / itemHeight - 0.5, 0, n - 1)
    }

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || optionsRef.current.length === 0) return
      e.stopPropagation()
      pointerDown = true
      dragging = false
      downClientY = e.clientY
      const downNorm = normFromClientY(e.clientY)
      dragNorm = downNorm
      const snapped = clamp(Math.round(downNorm), 0, optionsRef.current.length - 1)
      targetIdxRef.current = snapped
      targetOpacityRef.current = 1
      const opt = optionsRef.current[snapped]
      if (opt) onChangeRef.current(opt.value)
      try {
        container.setPointerCapture(e.pointerId)
      } catch {
        // ignore
      }
      wake()
    }

    const onPointerMove = (e: PointerEvent) => {
      if (!pointerDown) return
      if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
        pointerDown = false
        dragging = false
        wake()
        return
      }
      if (!dragging && Math.abs(e.clientY - downClientY) > 6) {
        dragging = true
      }
      if (dragging) {
        dragNorm = normFromClientY(e.clientY)
        wake()
      }
    }

    const finishDrag = (clientY?: number, pointerId?: number) => {
      if (!pointerDown) return
      if (dragging && clientY !== undefined && optionsRef.current.length > 0) {
        const snapped = clamp(Math.round(normFromClientY(clientY)), 0, optionsRef.current.length - 1)
        targetIdxRef.current = snapped
        const opt = optionsRef.current[snapped]
        if (opt) onChangeRef.current(opt.value)
      }
      pointerDown = false
      dragging = false
      if (pointerId !== undefined && container.hasPointerCapture(pointerId)) {
        try {
          container.releasePointerCapture(pointerId)
        } catch {
          // ignore
        }
      }
      wake()
    }

    const onPointerUp = (e: PointerEvent) => finishDrag(e.clientY, e.pointerId)
    const onPointerCancel = (e: PointerEvent) => finishDrag(undefined, e.pointerId)
    const onLostCapture = () => finishDrag()

    container.addEventListener('pointerdown', onPointerDown)
    container.addEventListener('pointermove', onPointerMove)
    container.addEventListener('pointerup', onPointerUp)
    container.addEventListener('pointercancel', onPointerCancel)
    container.addEventListener('lostpointercapture', onLostCapture)

    return () => {
      disposed = true
      wakeRef.current = null
      if (rafId) window.cancelAnimationFrame(rafId)
      ro.disconnect()
      container.removeEventListener('pointerdown', onPointerDown)
      container.removeEventListener('pointermove', onPointerMove)
      container.removeEventListener('pointerup', onPointerUp)
      container.removeEventListener('pointercancel', onPointerCancel)
      container.removeEventListener('lostpointercapture', onLostCapture)
      if (bgTex) gl.deleteTexture(bgTex)
      if (vao) gl.deleteVertexArray(vao)
      gl.deleteProgram(program)
    }
  }, [optionsSignature, itemHeight, isDark])

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-orientation="vertical"
      aria-label={ariaLabel}
      onMouseDown={(e) => e.stopPropagation()}
      style={{ height: `${totalHeight}px` }}
      className={`relative w-full shrink-0 cursor-pointer touch-none select-none overflow-visible ${className}`}
    >
      <canvas ref={canvasRef} className="block size-full" />
      <div className="sr-only">
        {options.map((opt) => (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={opt.value === value}
            onClick={() => onValueChange(opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  )
}
