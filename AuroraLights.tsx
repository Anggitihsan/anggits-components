// Interactive aurora / gradient-lights background for Framer.
// Requested: replicate the "Gradient lights back" marketplace component —
// cursor-reactive vertical light rays, with controls for wave density, wave
// variation (top/bottom differ), glow, animation speed, grain, mouse
// sensitivity, four colors (core / mid / glow / background), and Core Position
// (bottom edge or vertical center).

import { useEffect, useRef } from "react"
import { addPropertyControls, ControlType, useIsStaticRenderer } from "framer"

interface AuroraLightsProps {
    origin: string
    colorCore: string
    colorMid: string
    colorGlow: string
    colorBg: string
    waveDensity: number
    waveVariation: number
    glowIntensity: number
    animationSpeed: number
    grainIntensity: number
    mouseSensitivity: number
    style?: React.CSSProperties
}

const VERT = `
attribute vec2 a_position;
varying vec2 v_uv;
void main() {
    v_uv = a_position * 0.5 + 0.5; // uv.y = 0 at the bottom
    gl_Position = vec4(a_position, 0.0, 1.0);
}
`

const FRAG = `
precision highp float;

uniform vec2  u_resolution;
uniform float u_time;
uniform float u_mouseX;
uniform float u_glow;
uniform float u_scale;
uniform float u_vary;       // vertical variation: 0 = straight columns, higher = top/bottom differ
uniform float u_grain;
uniform float u_mode;       // 0.0 = core at bottom, 1.0 = core at center
uniform vec3  u_core;
uniform vec3  u_mid;
uniform vec3  u_glowColor;
uniform vec3  u_bg;

varying vec2 v_uv;

// Trig-free hash -> seam-free value noise at any canvas size.
float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
    float v = 0.60 * vnoise(p);
    v += 0.30 * vnoise(p * 2.03 + vec2(23.1, 9.7));
    v += 0.15 * vnoise(p * 4.07 + vec2(8.3, 14.9));
    return v * 1.07;
}

void main() {
    vec2 uv = v_uv;
    float aspect = u_resolution.x / max(u_resolution.y, 1.0);
    float t = u_time;

    float scale = max(u_scale, 3.0);
    float x = (uv.x - 0.5) * aspect;

    // 1. Column field. The vertical sample coordinate runs with uv.y (scaled by
    //    u_vary) so the ray pattern changes up the height instead of repeating —
    //    this is what makes the top and bottom halves genuinely different.
    float sway = (vnoise(vec2(x * 0.7 + t * 0.06, uv.y * 1.2 - t * 0.22)) - 0.5)
                 * 0.05 * (0.4 + uv.y);
    float xs = x * (1.0 + uv.y * 0.04);
    float flow = uv.y * u_vary + t * 0.18;
    float columns = fbm(vec2(xs * scale + sway * scale, flow));

    // 2. Carve the noise into wide soft-edged rays with dark gaps.
    float ray = pow(smoothstep(0.36, 0.72, columns), 1.1);
    float streaks = vnoise(vec2(xs * scale * 3.0 + 7.0, uv.y * u_vary * 2.0 + t * 0.19));
    ray *= 0.85 + 0.20 * streaks;

    // 3. Distance from the bright core line, then vertical rise envelopes.
    //    Bottom mode: bright at the bottom edge. Center mode: bright at the
    //    vertical middle, fading symmetrically toward both edges.
    float distCore = mix(uv.y, abs(uv.y - 0.5) * 2.0, u_mode);
    float env = clamp(1.0 - distCore, 0.0, 1.0);

    float glow = max(u_glow, 0.05);
    float rise = pow(env, (1.5 + (1.0 - min(ray, 1.0)) * 0.6) / glow);
    float riseCursor = pow(env, 1.1 / glow);

    // 4. Accumulate light + the cursor beam (gaussian around mouse X only).
    float light = ray * rise * (0.55 + 0.45 * glow) + rise * rise * 0.30 * glow;
    float dx = (uv.x - u_mouseX) * aspect;
    float cursor = exp(-dx * dx * 8.0);
    light += cursor * riseCursor * (0.80 + 0.20 * ray) * 1.05 * glow;

    // 5. Color ramp: background -> glow -> mid -> white-hot core.
    vec3 col = mix(u_bg, u_glowColor, clamp(light, 0.0, 1.0));
    col = mix(col, u_mid, clamp(smoothstep(0.55, 1.10, light), 0.0, 1.0));
    float white = pow(rise, 5.0) * (0.50 + 0.40 * ray) * glow
                + cursor * pow(riseCursor, 3.0) * (0.70 + 0.30 * ray) * 0.9 * glow;
    col = mix(col, u_core, clamp(smoothstep(0.30, 0.90, white), 0.0, 1.0));

    // 6. Static film grain.
    col += (hash(gl_FragCoord.xy) - 0.5) * u_grain;

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

// Parse any CSS color string to normalized [r,g,b] via a cached 1x1 2d canvas.
let colorCanvas: HTMLCanvasElement | null = null
const colorCache: Record<string, [number, number, number]> = {}
function parseColor(input: string): [number, number, number] {
    if (colorCache[input]) return colorCache[input]
    if (typeof document === "undefined") return [0, 0, 0]
    if (!colorCanvas) colorCanvas = document.createElement("canvas")
    const ctx = colorCanvas.getContext("2d")
    if (!ctx) return [0, 0, 0]
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = "#000"
    ctx.fillStyle = input
    ctx.fillRect(0, 0, 1, 1)
    const d = ctx.getImageData(0, 0, 1, 1).data
    const rgb: [number, number, number] = [d[0] / 255, d[1] / 255, d[2] / 255]
    colorCache[input] = rgb
    return rgb
}

function compile(gl: WebGLRenderingContext, type: number, src: string) {
    const sh = gl.createShader(type)!
    gl.shaderSource(sh, src)
    gl.compileShader(sh)
    return sh
}

/**
 * @framerSupportedLayoutWidth fixed
 * @framerSupportedLayoutHeight fixed
 * @framerIntrinsicWidth 1200
 * @framerIntrinsicHeight 600
 */
export default function AuroraLights(props: AuroraLightsProps) {
    const {
        origin = "bottom",
        colorCore = "rgb(245, 237, 250)",
        colorMid = "rgb(173, 140, 248)",
        colorGlow = "rgb(96, 52, 217)",
        colorBg = "rgb(6, 3, 10)",
        waveDensity = 6.5,
        waveVariation = 1.6,
        glowIntensity = 1.25,
        animationSpeed = 3,
        grainIntensity = 0.08,
        mouseSensitivity = 0.05,
        style,
    } = props

    const isStatic = useIsStaticRenderer()
    const canvasRef = useRef<HTMLCanvasElement | null>(null)

    // Latest prop values, read inside the render loop without re-creating the GL program.
    const live = useRef(props)
    live.current = props

    useEffect(() => {
        const canvas = canvasRef.current
        const parent = canvas?.parentElement
        if (!canvas || !parent || typeof window === "undefined") return

        const gl = canvas.getContext("webgl", {
            alpha: false,
            antialias: false,
            premultipliedAlpha: false,
        })
        if (!gl) return

        const program = gl.createProgram()!
        gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERT))
        gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAG))
        gl.linkProgram(program)
        gl.useProgram(program)

        const buffer = gl.createBuffer()
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
        gl.bufferData(
            gl.ARRAY_BUFFER,
            new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
            gl.STATIC_DRAW
        )
        const aPos = gl.getAttribLocation(program, "a_position")
        gl.enableVertexAttribArray(aPos)
        gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)

        const u = (n: string) => gl.getUniformLocation(program, n)
        const loc = {
            resolution: u("u_resolution"),
            time: u("u_time"),
            mouseX: u("u_mouseX"),
            glow: u("u_glow"),
            scale: u("u_scale"),
            vary: u("u_vary"),
            grain: u("u_grain"),
            mode: u("u_mode"),
            core: u("u_core"),
            mid: u("u_mid"),
            glowColor: u("u_glowColor"),
            bg: u("u_bg"),
        }

        const resize = () => {
            const dpr = Math.min(window.devicePixelRatio || 1, 2)
            const w = Math.max(1, Math.round(parent.clientWidth * dpr))
            const h = Math.max(1, Math.round(parent.clientHeight * dpr))
            if (canvas.width !== w || canvas.height !== h) {
                canvas.width = w
                canvas.height = h
            }
        }
        resize()

        let targetX = 0.5
        let smoothX = 0.5
        let elapsed = 0
        let last = performance.now()
        let raf = 0

        const draw = (time: number) => {
            const p = live.current
            const core = parseColor(p.colorCore)
            const mid = parseColor(p.colorMid)
            const glowColor = parseColor(p.colorGlow)
            const bg = parseColor(p.colorBg)

            gl.viewport(0, 0, canvas.width, canvas.height)
            gl.uniform2f(loc.resolution, canvas.width, canvas.height)
            gl.uniform1f(loc.time, time)
            gl.uniform1f(loc.mouseX, smoothX)
            gl.uniform1f(loc.glow, p.glowIntensity)
            gl.uniform1f(loc.scale, p.waveDensity)
            gl.uniform1f(loc.vary, p.waveVariation)
            gl.uniform1f(loc.grain, p.grainIntensity)
            gl.uniform1f(loc.mode, p.origin === "center" ? 1 : 0)
            gl.uniform3f(loc.core, core[0], core[1], core[2])
            gl.uniform3f(loc.mid, mid[0], mid[1], mid[2])
            gl.uniform3f(
                loc.glowColor,
                glowColor[0],
                glowColor[1],
                glowColor[2]
            )
            gl.uniform3f(loc.bg, bg[0], bg[1], bg[2])
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
        }

        // Static (canvas / SSR) or reduced-motion: render one frozen frame, no loop.
        const reduced =
            window.matchMedia &&
            window.matchMedia("(prefers-reduced-motion: reduce)").matches

        if (isStatic || reduced) {
            draw(2.0)
            const ro = new ResizeObserver(() => {
                resize()
                draw(2.0)
            })
            ro.observe(parent)
            return () => ro.disconnect()
        }

        const onMove = (e: PointerEvent) => {
            const r = parent.getBoundingClientRect()
            if (!r.width || e.clientX < r.left || e.clientX > r.right) return
            targetX = (e.clientX - r.left) / r.width
        }
        window.addEventListener("pointermove", onMove, { passive: true })

        const ro = new ResizeObserver(resize)
        ro.observe(parent)

        const loop = (now: number) => {
            const dt = Math.min((now - last) / 1000, 1 / 15)
            last = now
            elapsed += dt * Math.max(live.current.animationSpeed ?? 1, 0)
            // Frame-rate-independent smoothing; sensitivity acts as stiffness.
            const s = Math.min(
                Math.max(live.current.mouseSensitivity ?? 0.1, 0.001),
                1
            )
            const k = 1 - Math.pow(1 - s, dt * 60)
            smoothX += (targetX - smoothX) * k
            draw(elapsed)
            raf = requestAnimationFrame(loop)
        }
        raf = requestAnimationFrame(loop)

        return () => {
            cancelAnimationFrame(raf)
            window.removeEventListener("pointermove", onMove)
            ro.disconnect()
        }
    }, [isStatic])

    return (
        <div
            style={{
                position: "relative",
                width: "100%",
                height: "100%",
                overflow: "hidden",
                ...style,
            }}
        >
            <canvas
                ref={canvasRef}
                style={{
                    position: "absolute",
                    inset: 0,
                    width: "100%",
                    height: "100%",
                    display: "block",
                }}
            />
        </div>
    )
}

addPropertyControls(AuroraLights, {
    origin: {
        type: ControlType.Enum,
        title: "Core Position",
        options: ["bottom", "center"],
        optionTitles: ["Bottom", "Center"],
        defaultValue: "bottom",
        displaySegmentedControl: true,
    },
    colorCore: {
        type: ControlType.Color,
        title: "Core",
        defaultValue: "rgb(245, 237, 250)",
    },
    colorMid: {
        type: ControlType.Color,
        title: "Mid",
        defaultValue: "rgb(173, 140, 248)",
    },
    colorGlow: {
        type: ControlType.Color,
        title: "Glow",
        defaultValue: "rgb(96, 52, 217)",
    },
    colorBg: {
        type: ControlType.Color,
        title: "Background",
        defaultValue: "rgb(6, 3, 10)",
    },
    waveDensity: {
        type: ControlType.Number,
        title: "Wave Density",
        min: 3,
        max: 16,
        step: 0.5,
        defaultValue: 6.5,
        displayStepper: false,
    },
    waveVariation: {
        type: ControlType.Number,
        title: "Wave Variation",
        min: 0,
        max: 4,
        step: 0.1,
        defaultValue: 1.6,
        displayStepper: false,
    },
    glowIntensity: {
        type: ControlType.Number,
        title: "Glow",
        min: 0.2,
        max: 3,
        step: 0.05,
        defaultValue: 1.25,
        displayStepper: false,
    },
    animationSpeed: {
        type: ControlType.Number,
        title: "Speed",
        min: 0,
        max: 8,
        step: 0.1,
        defaultValue: 3,
        displayStepper: false,
    },
    grainIntensity: {
        type: ControlType.Number,
        title: "Grain",
        min: 0,
        max: 0.3,
        step: 0.01,
        defaultValue: 0.08,
        displayStepper: false,
    },
    mouseSensitivity: {
        type: ControlType.Number,
        title: "Mouse Sensitivity",
        min: 0.001,
        max: 1,
        step: 0.005,
        defaultValue: 0.05,
        displayStepper: false,
    },
})
