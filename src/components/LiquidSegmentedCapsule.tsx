import { useEffect, useRef } from 'react'

export interface LiquidSegmentOption {
  value: string
  label: string
}

export interface LiquidSegmentedCapsuleProps {
  options: LiquidSegmentOption[]
  value: string
  onValueChange: (value: string) => void
  height?: number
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

// Light-mode calibrated Dinggao WebGL2 Liquid Glass Segmented Capsule shader:
// Exact 1.12 / 1.00 / 0.88 three-channel optical dispersion, convex rim refraction,
// subtle interior magnification, elastic velocity deformation, dual Fresnel specular rims,
// and seamless transparent alpha outside the pill track so it floats cleanly on frosted glass.
const CAPSULE_FS = `#version 300 es
  precision highp float;
  in vec2 v_uv;
  out vec4 outColor;

  uniform sampler2D u_tex;
  uniform vec2 u_res;
  uniform vec2 u_center;
  uniform vec2 u_halfSize;
  uniform vec2 u_trackHalf;
  uniform float u_vel;
  uniform float u_scale;
  uniform float u_dark;

  float sdRoundedBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + vec2(r);
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
  }

  vec2 gradCapsule(vec2 p, float halfLen) {
    vec2 q = p;
    q.x -= clamp(q.x, -halfLen, halfLen);
    float len = length(q);
    return len > 1e-4 ? (q / len) : vec2(0.0, 1.0);
  }

  // Composite HiDPI transparent track+text texture over calibrated Light Alabaster OR Tahoe Obsidian surface
  vec3 sampleWithAura(vec2 uv) {
    vec4 raw = texture(u_tex, uv);
    vec3 surf = mix(vec3(0.955, 0.945, 0.925), vec3(0.092, 0.100, 0.118), u_dark);
    vec3 base = mix(surf, raw.rgb, raw.a);
    vec2 px = uv * u_res;
    vec2 rel = (px - u_center) / vec2(u_halfSize.x * 1.9, u_halfSize.y * 2.4);
    float aura = exp(-dot(rel, rel) * 1.15);
    vec3 lightTint = mix(vec3(0.62, 0.77, 0.72), vec3(0.56, 0.78, 0.92), 0.45);
    vec3 darkTint = vec3(0.28, 0.31, 0.36);
    float lum = dot(base, vec3(0.299, 0.587, 0.114));
    vec3 lightOut = mix(base, mix(base, lightTint, 0.22), aura * smoothstep(0.22, 0.88, lum));
    vec3 darkOut = mix(base, mix(base, darkTint, 0.34), aura * (1.0 - smoothstep(0.60, 0.96, lum)));
    return mix(lightOut, darkOut, u_dark);
  }

  void main() {
    vec2 px = v_uv * u_res;
    vec2 trackP = px - (u_res * 0.5);
    float trackR = min(u_trackHalf.x, u_trackHalf.y);
    float dTrack = sdRoundedBox(trackP, u_trackHalf, trackR);

    vec2 p = px - u_center;
    float r = min(u_halfSize.x, u_halfSize.y);
    float halfLen = max(0.0, u_halfSize.x - r);
    float d = sdRoundedBox(p, u_halfSize, r);

    vec4 rawBg = texture(u_tex, v_uv);

    // Soft diffused floating drop shadow under gliding glass capsule
    float speedAmt = clamp(abs(u_vel), 0.0, 1.0);
    vec2 shadowShift = vec2(0.8, -3.0 - speedAmt * 1.8) * u_scale;
    float dShadow = sdRoundedBox(p - shadowShift, u_halfSize * vec2(0.97, 0.93), r * 0.93);
    float softShadow = 1.0 - smoothstep(-2.0 * u_scale, (10.0 + speedAmt * 4.0) * u_scale, dShadow);
    float contactShadow = 1.0 - smoothstep(-1.0 * u_scale, 4.0 * u_scale, dShadow + 1.5 * u_scale);
    float shadowBoost = mix(1.0, 1.55, u_dark);
    float shadowMask = clamp((softShadow * 0.14 + contactShadow * 0.08) * shadowBoost, 0.0, 0.42);

    // Transparent outside track (showing only the subtle soft drop shadow of the pill!)
    float aa = max(1.0, 1.1 * u_scale);
    float inTrack = 1.0 - smoothstep(-aa, aa, dTrack);
    vec3 shadowCol = mix(vec3(0.18, 0.22, 0.20), vec3(0.01, 0.012, 0.018), u_dark);
    // In Dark Mode, softly mute inactive labels outside the glass lens so active text inside the lens pops!
    vec3 outsideRgb = mix(
      rawBg.rgb * (1.0 - shadowMask * 0.45),
      mix(vec3(0.08, 0.09, 0.11), rawBg.rgb, 0.56) * (1.0 - shadowMask * 0.35),
      u_dark
    );
    vec4 outsideCol = vec4(
      mix(shadowCol, outsideRgb, rawBg.a),
      clamp(max(rawBg.a, shadowMask * inTrack + shadowMask * 0.45), 0.0, 1.0)
    );

    float inside = 1.0 - smoothstep(-aa, aa, d);
    if (inside <= 0.001) {
      outColor = outsideCol;
      return;
    }

    vec2 grad = gradCapsule(p, halfLen);
    float bezelW = max(2.0, r * 0.52);
    float edgeT = clamp(1.0 + d / bezelW, 0.0, 1.0);

    float rimProfile = pow(edgeT, 2.25);
    vec2 rimRefract = -grad * rimProfile * (r * 0.34) / u_res;
    vec2 coreMag = -p * 0.055 / u_res;
    vec2 baseDisp = rimRefract + coreMag;

    // Exact Dinggao RGB chromatic dispersion: 1.12 / 1.00 / 0.88
    vec2 uvR = clamp(v_uv + baseDisp * 1.12, 0.001, 0.999);
    vec2 uvG = clamp(v_uv + baseDisp * 1.00, 0.001, 0.999);
    vec2 uvB = clamp(v_uv + baseDisp * 0.88, 0.001, 0.999);

    vec3 refracted;
    refracted.r = sampleWithAura(uvR).r;
    refracted.g = sampleWithAura(uvG).g;
    refracted.b = sampleWithAura(uvB).b;

    // Light crystalline body vs. Tahoe Obsidian smoked silver crystal body
    vec3 lightGlass = mix(refracted, refracted * vec3(0.97, 0.995, 1.02) + vec3(0.025, 0.038, 0.042), 0.24);
    vec3 darkGlass = mix(refracted, refracted * vec3(1.12, 1.14, 1.18) + vec3(0.075, 0.082, 0.095), 0.42);
    vec3 glass = mix(lightGlass, darkGlass, u_dark);

    vec2 normP = p / max(u_halfSize, vec2(1.0));
    float topSheen = smoothstep(0.85, -0.55, normP.x * 0.35 - normP.y * 0.95) * (1.0 - edgeT * 0.45);
    glass = mix(glass, vec3(1.0), topSheen * mix(0.28, 0.14, u_dark));

    // Dual-direction Fresnel rim highlights (pure silver-white top-left + subtle cool silver bounce)
    float rimBand = pow(edgeT, 3.0);
    vec2 dirA = normalize(vec2(-0.60, 0.80));
    vec2 dirB = normalize(vec2( 0.60, -0.80));
    float fresnelA = pow(max(0.0, dot(grad, dirA)), 1.45) * rimBand;
    float fresnelB = pow(max(0.0, dot(grad, dirB)), 1.75) * rimBand;

    glass = mix(glass, vec3(1.0), clamp(fresnelA * mix(0.95, 0.72, u_dark), 0.0, 1.0));
    vec3 bounceCol = mix(vec3(0.50, 0.76, 0.82), vec3(0.62, 0.69, 0.78), u_dark);
    glass += bounceCol * fresnelB * mix(0.38, 0.34, u_dark);

    // Crisp optical contour bevel (silver specular rim in Dark Mode)
    float strokeBand = smoothstep(0.87, 0.99, edgeT);
    float lightBias = clamp(dot(grad, dirA) * 0.5 + 0.5, 0.0, 1.0);
    vec3 lightContour = mix(vec3(0.68, 0.77, 0.76), vec3(1.0), lightBias);
    vec3 darkContour = mix(vec3(0.28, 0.31, 0.36), vec3(0.86, 0.90, 0.96), lightBias);
    glass = mix(glass, mix(lightContour, darkContour, u_dark), strokeBand * mix(0.65, 0.58, u_dark));

    vec4 glassOut = vec4(clamp(glass, 0.0, 1.0), mix(0.96, 0.94, u_dark));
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

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w * 0.5, h * 0.5)
  ctx.beginPath()
  ctx.moveTo(x + rad, y)
  ctx.arcTo(x + w, y, x + w, y + h, rad)
  ctx.arcTo(x + w, y + h, x, y + h, rad)
  ctx.arcTo(x, y + h, x, y, rad)
  ctx.arcTo(x, y, x + w, y, rad)
  ctx.closePath()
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

export function LiquidSegmentedCapsule({
  options,
  value,
  onValueChange,
  height = 42,
  theme = 'light',
  className = '',
  'aria-label': ariaLabel = 'Segmented control',
}: LiquidSegmentedCapsuleProps) {
  const isDark = theme === 'dark'
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const optionsRef = useRef(options)
  optionsRef.current = options

  const onChangeRef = useRef(onValueChange)
  onChangeRef.current = onValueChange

  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  )
  const targetIdxRef = useRef(selectedIndex)
  const wakeRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    targetIdxRef.current = selectedIndex
    wakeRef.current?.()
  }, [selectedIndex])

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

    const program = createProgram(gl, FULLSCREEN_VS, CAPSULE_FS)
    if (!program) return

    const uTex = gl.getUniformLocation(program, 'u_tex')
    const uRes = gl.getUniformLocation(program, 'u_res')
    const uCenter = gl.getUniformLocation(program, 'u_center')
    const uHalfSize = gl.getUniformLocation(program, 'u_halfSize')
    const uTrackHalf = gl.getUniformLocation(program, 'u_trackHalf')
    const uVel = gl.getUniformLocation(program, 'u_vel')
    const uScale = gl.getUniformLocation(program, 'u_scale')
    const uDark = gl.getUniformLocation(program, 'u_dark')
    const vao = gl.createVertexArray()

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    let width = 2
    let heightPx = 2
    let bgTex: WebGLTexture | null = null

    const PAD_X_CSS = 5
    const PAD_Y_CSS = 4

    const getSegCenterPx = (idx: number, w: number, padX: number) => {
      const n = Math.max(1, optionsRef.current.length)
      const trackW = Math.max(2, w - padX * 2)
      const segW = trackW / n
      return padX + segW * (idx + 0.5)
    }

    const buildBackdrop = (w: number, h: number) => {
      const off = document.createElement('canvas')
      off.width = Math.max(2, Math.round(w))
      off.height = Math.max(2, Math.round(h))
      const ctx = off.getContext('2d')
      if (!ctx) return off

      ctx.clearRect(0, 0, off.width, off.height)

      const padX = Math.round(PAD_X_CSS * dpr)
      const padY = Math.round(PAD_Y_CSS * dpr)
      const trackW = Math.max(2, off.width - padX * 2)
      const trackH = Math.max(2, off.height - padY * 2)
      const trackR = trackH * 0.5

      drawRoundedRect(ctx, padX, padY, trackW, trackH, trackR)
      ctx.fillStyle = isDark ? 'rgba(18, 20, 26, 0.62)' : 'rgba(255, 255, 255, 0.42)'
      ctx.fill()
      ctx.lineWidth = Math.max(1, 1.0 * dpr)
      ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(30, 32, 30, 0.085)'
      ctx.stroke()

      const opts = optionsRef.current
      const fontSz = Math.round(Math.min(13.0 * dpr, trackH * 0.41))
      ctx.font = `600 ${fontSz}px ${SANS_FONT}`
      ctx.fillStyle = isDark ? '#f2f5fa' : '#1e201e'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'

      const cy = off.height * 0.5 + 0.4 * dpr
      for (let i = 0; i < opts.length; i++) {
        const cx = getSegCenterPx(i, off.width, padX)
        ctx.fillText(opts[i].label, cx, cy)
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
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, buildBackdrop(width, heightPx))
      bgTex = tex
    }

    let curNorm = targetIdxRef.current
    let curVel = 0
    let pointerDown = false
    let dragging = false
    let downClientX = 0
    let dragNorm = targetIdxRef.current
    let rafId = 0
    let lastMs = performance.now()

    const renderFrame = (dt: number) => {
      const n = Math.max(1, optionsRef.current.length)
      const target = dragging ? dragNorm : targetIdxRef.current
      const prev = curNorm
      curNorm = lerp(curNorm, target, dampFactor(14.5, dt))
      const instVel = clamp(((curNorm - prev) / Math.max(dt, 0.004)) * 0.32, -1.0, 1.0)
      curVel = lerp(curVel, instVel, dampFactor(14.0, dt))

      const padX = Math.round(PAD_X_CSS * dpr)
      const padY = Math.round(PAD_Y_CSS * dpr)
      const trackW = Math.max(2, width - padX * 2)
      const trackH = Math.max(2, heightPx - padY * 2)
      const segW = trackW / n

      // Velocity-coupled elastic deformation with crisp ~3.2px inset gutter inside the outer track
      const absV = clamp(Math.abs(curVel), 0, 1.0)
      const halfW = (segW * 0.5 - 3.6 * dpr) * (1.0 + 0.18 * absV)
      const halfH = (trackH * 0.5 - 3.2 * dpr) * (1.0 - 0.05 * absV)
      const lensX = padX + segW * (curNorm + 0.5)
      const lensY = heightPx * 0.5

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
      gl.uniform2f(uTrackHalf, trackW * 0.5, trackH * 0.5)
      gl.uniform1f(uVel, curVel)
      gl.uniform1f(uScale, dpr)
      gl.uniform1f(uDark, isDark ? 1.0 : 0.0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)

      const settled = !dragging && Math.abs(target - curNorm) < 0.0008 && Math.abs(curVel) < 0.002
      if (settled) {
        curNorm = target
        curVel = 0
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

    if (document.fonts && document.fonts.ready) {
      void document.fonts.ready.then(() => {
        uploadBackdrop()
        renderFrame(0.016)
      })
    }

    const normFromClientX = (clientX: number) => {
      const rect = container.getBoundingClientRect()
      const n = Math.max(1, optionsRef.current.length)
      const trackW = Math.max(1, rect.width - PAD_X_CSS * 2)
      const rel = clamp((clientX - rect.left - PAD_X_CSS) / trackW, 0, 1)
      return clamp(rel * n - 0.5, 0, n - 1)
    }

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || optionsRef.current.length === 0) return
      e.stopPropagation()
      pointerDown = true
      dragging = false
      downClientX = e.clientX
      const downNorm = normFromClientX(e.clientX)
      dragNorm = downNorm
      const snapped = clamp(Math.round(downNorm), 0, optionsRef.current.length - 1)
      targetIdxRef.current = snapped
      const opt = optionsRef.current[snapped]
      if (opt) onChangeRef.current(opt.value)
      try {
        container.setPointerCapture(e.pointerId)
      } catch {
        // ignore if pointer capture is unavailable
      }
      wake()
    }

    const onPointerMove = (e: PointerEvent) => {
      if (!pointerDown) return
      // Guarantee we NEVER follow the cursor unless primary mouse button is physically held down!
      if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
        pointerDown = false
        dragging = false
        wake()
        return
      }
      if (!dragging && Math.abs(e.clientX - downClientX) > 6) {
        dragging = true
      }
      if (dragging) {
        dragNorm = normFromClientX(e.clientX)
        wake()
      }
    }

    const finishDrag = (clientX?: number, pointerId?: number) => {
      if (!pointerDown) return
      if (dragging && clientX !== undefined && optionsRef.current.length > 0) {
        const snapped = clamp(Math.round(normFromClientX(clientX)), 0, optionsRef.current.length - 1)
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

    const onPointerUp = (e: PointerEvent) => finishDrag(e.clientX, e.pointerId)
    const onPointerCancel = (e: PointerEvent) => finishDrag(undefined, e.pointerId)
    const onLostCapture = () => finishDrag()

    container.addEventListener('pointerdown', onPointerDown)
    container.addEventListener('pointermove', onPointerMove)
    container.addEventListener('pointerup', onPointerUp)
    container.addEventListener('pointercancel', onPointerCancel)
    container.addEventListener('lostpointercapture', onLostCapture)

    return () => {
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
  }, [options.map((o) => o.label).join('|'), isDark])

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      onMouseDown={(e) => e.stopPropagation()}
      style={{ height: `${height}px` }}
      className={`relative shrink-0 cursor-pointer touch-none select-none overflow-visible ${className}`}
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
