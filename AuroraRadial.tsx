// Interactive aurora background for Framer — radial wave-height variant.
// Requested (from the user's Figma mockup): like AuroraLights but the wave
// height is a smooth OVAL side — short at the center, rising continuously (no
// flat stretch at the center, none at the edges) to its tallest only at the very
// edges. The top silhouette is clean (waves read as brightness texture INSIDE the
// oval, not jagged fingers poking through the top). The cursor hover beam follows
// the same height map. Bottom core only.
// Edge height is capped below the top so tall waves never get cropped.
// Core Floor folds a divider base INTO the light field near the bottom so it
// merges with the waves as one layer and rises to pure core at the very bottom —
// for a seamless join above a core-colored section.
// Adjustable radial settings: Radial Strength, Curvature, Center Min Height.
// Four colors (core / mid / glow / background). Pure WebGL.

import { useEffect, useRef } from "react"
import { addPropertyControls, ControlType, useIsStaticRenderer } from "framer"

interface AuroraRadialProps {
    colorCore: string
    colorMid: string
    colorGlow: string
    colorBg: string
    waveDensity: number
    waveVariation: number
    radialStrength: number
    curvature: number
    centerMinHeight: number
    coreFloor: number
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
uniform float u_vary;        // vertical variation: 0 = straight columns, higher = top/bottom differ
uniform float u_grain;

// Radial wave-height controls.
uniform float u_strength;    // peak extra height, reached only at the very edges
uniform float u_curve;       // curvature: 0 = straight cone sides, 1 = fully rounded oval
uniform float u_minHeight;   // shortest wave height, at the center
uniform float u_coreFloor;   // divider base height at the bottom (0 = off)

uniform vec3  u_core;
uniform vec3  u_mid;
uniform vec3  u_glowColor;
uniform vec3  u_bg;

varying vec2 v_uv;

// Tallest the waves may climb. Kept below 1.0 so light always fades out before
// the top edge and never gets cropped, whatever the radial settings are.
const float MAX_HEIGHT = 0.94;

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
    //    u_vary) so the ray pattern changes up the height instead of repeating.
    float sway = (vnoise(vec2(x * 0.7 + t * 0.06, uv.y * 1.2 - t * 0.22)) - 0.5)
                 * 0.05 * (0.4 + uv.y);
    float xs = x * (1.0 + uv.y * 0.04);
    float flow = uv.y * u_vary + t * 0.18;
    float columns = fbm(vec2(xs * scale + sway * scale, flow));

    // 2. Carve the noise into wide soft-edged rays with dark gaps (brightness only).
    float ray = pow(smoothstep(0.36, 0.72, columns), 1.1);
    float streaks = vnoise(vec2(xs * scale * 3.0 + 7.0, uv.y * u_vary * 2.0 + t * 0.19));
    ray *= 0.85 + 0.20 * streaks;

    // 3. Radial wave-height map — a smooth oval side. Linear base (rises immediately
    //    from the center, so NO flat stretch there) blended with a quadratic for
    //    curvature; steepest and tallest only at the very edges, no flat edge either.
    // Elliptical profile: dark area is a half-oval hanging from the top. Round and
    // flat-bottomed at the center, curving continuously up to vertical at the edges
    // (no straight cone sides, no flat clamp at the edges).
    float rx = clamp(abs(uv.x - 0.5) * 2.0, 0.0, 1.0); // 0 center -> 1 edge
    float k = clamp(u_curve, 0.0, 1.0);
    float minH = min(u_minHeight, MAX_HEIGHT);
    float edgeH = clamp(u_minHeight + u_strength, minH, MAX_HEIGHT);
    float ell = pow(max(1.0 - rx * rx, 0.0), mix(1.0, 0.5, k)); // k=1 -> true ellipse
    float rh = edgeH - (edgeH - minH) * ell;
    float env = clamp(1.0 - uv.y / max(rh, 0.02), 0.0, 1.0);

    // 4. Vertical rise envelope. Ray-INDEPENDENT, so every column reaches the same
    //    oval boundary and the top silhouette stays a clean curve; the rays only
    //    modulate brightness below it (step 5), not the silhouette.
    float glow = max(u_glow, 0.05);
    float rise = pow(env, 1.5 / glow);
    float riseCursor = pow(env, 1.1 / glow);

    // 5. Light: a smooth base glow up to the oval, plus ray brightness texture
    //    inside it, plus the cursor beam (gaussian around mouse X only).
    float light = rise * (0.30 + 0.25 * glow) + ray * rise * (0.45 + 0.45 * glow);
    float dx = (uv.x - u_mouseX) * aspect;
    float cursor = exp(-dx * dx * 8.0);
    light += cursor * riseCursor * (0.80 + 0.20 * ray) * 1.05 * glow;

    // 6. Core floor: fold a divider base INTO the light field near the bottom, so
    //    it merges with the waves as one layer (rays still read through) instead
    //    of overlaying a flat band. It raises the baseline light in the gaps, and
    //    at the very bottom also drives the white-hot term so it reaches pure core.
    float cf = (1.0 - smoothstep(0.0, max(u_coreFloor, 0.001), uv.y))
               * step(0.001, u_coreFloor);
    light = max(light, cf * 1.15);

    // 7. Color ramp: background -> glow -> mid -> white-hot core.
    vec3 col = mix(u_bg, u_glowColor, clamp(light, 0.0, 1.0));
    col = mix(col, u_mid, clamp(smoothstep(0.55, 1.10, light), 0.0, 1.0));
    float white = pow(rise, 5.0) * (0.45 + 0.45 * ray) * glow
                + cursor * pow(riseCursor, 3.0) * (0.70 + 0.30 * ray) * 0.9 * glow;
    white = max(white, smoothstep(0.55, 1.0, cf));
    col = mix(col, u_core, clamp(smoothstep(0.30, 0.90, white), 0.0, 1.0));

    // 8. Static film grain, faded out across the core floor so the base stays clean.
    col += (hash(gl_FragCoord.xy) - 0.5) * u_grain * (1.0 - cf);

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
export default function AuroraRadial(props: AuroraRadialProps) {
    const {
        colorCore = "#B3E1F2",
        colorMid = "#1F77DB",
        colorGlow = "#0A2F7E",
        colorBg = "#06030A",
        waveDensity = 6.5,
        waveVariation = 1.6,
        radialStrength = 0.6,
        curvature = 0.6,
        centerMinHeight = 0.3,
        coreFloor = 0,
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
            strength: u("u_strength"),
            curve: u("u_curve"),
            minHeight: u("u_minHeight"),
            coreFloor: u("u_coreFloor"),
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
            gl.uniform1f(loc.strength, p.radialStrength)
            gl.uniform1f(loc.curve, p.curvature)
            gl.uniform1f(loc.minHeight, p.centerMinHeight)
            gl.uniform1f(loc.coreFloor, p.coreFloor)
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

addPropertyControls(AuroraRadial, {
    colorCore: {
        type: ControlType.Color,
        title: "Core",
        defaultValue: "#B3E1F2",
    },
    colorMid: {
        type: ControlType.Color,
        title: "Mid",
        defaultValue: "#1F77DB",
    },
    colorGlow: {
        type: ControlType.Color,
        title: "Glow",
        defaultValue: "#0A2F7E",
    },
    colorBg: {
        type: ControlType.Color,
        title: "Background",
        defaultValue: "#06030A",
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
    radialStrength: {
        type: ControlType.Number,
        title: "Radial Strength",
        min: 0,
        max: 1.5,
        step: 0.05,
        defaultValue: 0.6,
        displayStepper: false,
    },
    curvature: {
        type: ControlType.Number,
        title: "Curvature",
        min: 0,
        max: 1,
        step: 0.05,
        defaultValue: 0.6,
        displayStepper: false,
    },
    centerMinHeight: {
        type: ControlType.Number,
        title: "Center Min Height",
        min: 0,
        max: 0.9,
        step: 0.05,
        defaultValue: 0.3,
        displayStepper: false,
    },
    coreFloor: {
        type: ControlType.Number,
        title: "Core Floor",
        min: 0,
        max: 0.5,
        step: 0.01,
        defaultValue: 0,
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
