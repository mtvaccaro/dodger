import * as THREE from 'three'
import { tune } from './tuning.ts'

/** Park Slope, for the sun and the weather. A fixed point: the user's own location is never sent anywhere. */
const LAT = 40.672
const LNG = -73.977

export type Weather = 'clear' | 'cloudy' | 'fog' | 'rain' | 'snow'
/** Now, plus the mean of the last 14 days' daily means (°F), which sets where the season is for the trees. */
export type Conditions = { weather: Weather; tempF: number | null; mean14F: number | null }

/** Sun elevation (degrees above the horizon) and azimuth (radians clockwise from north). Good to a fraction of a degree. */
export function sunPosition(date: Date, lat = LAT, lng = LNG) {
  const rad = Math.PI / 180
  const d = date.getTime() / 864e5 - 10957.5 // days since J2000
  const g = (357.529 + 0.98560028 * d) * rad
  const q = 280.459 + 0.98564736 * d
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad
  const e = (23.439 - 3.6e-7 * d) * rad
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L))
  const dec = Math.asin(Math.sin(e) * Math.sin(L))
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24
  const H = gmst * 15 * rad + lng * rad - ra
  const la = lat * rad
  const el = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(H))
  const az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(H))
  return { elevation: el / rad, azimuth: az }
}

/** WMO weather codes, as Open-Meteo reports them, down to what we draw. */
function fromWmo(code: number, cloud: number): Weather {
  if (code === 45 || code === 48) return 'fog'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow'
  if (code >= 51) return 'rain'
  return code === 3 || cloud > 75 ? 'cloudy' : 'clear'
}

const CACHE_KEY = 'dodger.drive3d.weather.v2'
const CACHE_MS = 15 * 60_000

/** Current weather from Open-Meteo (free, no key), cached 15 minutes. Clear if it can't be reached in 3 s. */
export async function currentConditions(): Promise<Conditions> {
  try {
    const hit = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as { at: number; c: Conditions } | null
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.c
  } catch {
    // A bad cache entry is just a miss.
  }
  try {
    const q = new URLSearchParams({
      latitude: String(LAT),
      longitude: String(LNG),
      current: 'temperature_2m,weather_code,cloud_cover',
      daily: 'temperature_2m_mean',
      past_days: '14',
      forecast_days: '1',
      timezone: 'America/New_York',
      temperature_unit: 'fahrenheit',
    })
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`, { signal: AbortSignal.timeout(3000) })
    if (!r.ok) throw new Error(`weather ${r.status}`)
    const body = await r.json()
    const cur = body.current as { temperature_2m: number; weather_code: number; cloud_cover: number }
    const days = ((body.daily?.temperature_2m_mean ?? []) as (number | null)[]).filter((x): x is number => x !== null)
    const c: Conditions = {
      weather: fromWmo(cur.weather_code, cur.cloud_cover),
      tempF: Math.round(cur.temperature_2m),
      mean14F: days.length ? days.reduce((a, b) => a + b, 0) / days.length : null,
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), c }))
    return c
  } catch {
    return { weather: 'clear', tempF: null, mean14F: null }
  }
}

const NY_HM = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: 'numeric',
  hourCycle: 'h23',
  timeZone: 'America/New_York',
})
/** Sunrise and sunset in New York on a day, found by stepping the sun a minute at a time. */
function sunCrossing(day: Date, rising: boolean): Date {
  const [h, m] = NY_HM.format(day).split(':').map(Number)
  const midnight = day.getTime() - (h * 60 + m) * 60_000
  const from = rising ? 4 * 60 : 12 * 60
  for (let t = from; t < from + 9 * 60; t++) {
    const at = new Date(midnight + t * 60_000)
    if (sunPosition(at).elevation > -0.83 === rising) return at
  }
  return new Date(midnight + (rising ? 7 : 17) * 3_600_000)
}

/**
 * `?sky=` and the tuning panel: dawn and dusk follow today's real sunrise and sunset (just after the sun comes up,
 * just before it goes down, when the color is strongest), day is midday, night is 9 pm, or a New York time like 18:15.
 * Moves today's clock to that time.
 */
export function skyTime(param: string | null, now = new Date()): Date {
  if (param === 'dawn') return new Date(sunCrossing(now, true).getTime() + 6 * 60_000)
  if (param === 'dusk') return new Date(sunCrossing(now, false).getTime() - 8 * 60_000)
  const hm = param === 'day' ? '12:30' : param === 'night' ? '21:00' : param
  const want = hm?.match(/^(\d{1,2}):(\d{2})$/)
  if (!want) return now
  const [h, m] = NY_HM.format(now).split(':').map(Number)
  const deltaMin = Number(want[1]) * 60 + Number(want[2]) - (h * 60 + m)
  return new Date(now.getTime() + deltaMin * 60_000)
}

const mix = (a: string, b: string, k: number) => new THREE.Color(a).lerp(new THREE.Color(b), k)
const smooth = (lo: number, hi: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)))
  return t * t * (3 - 2 * t)
}

type Look = {
  sky: [THREE.Color, THREE.Color, THREE.Color] // top, middle, horizon
  hemiSky: THREE.Color
  hemiGround: THREE.Color
  hemi: number
  sun: THREE.Color
  sunI: number
  rimI: number
  exposure: number
  glow: THREE.Color
  glowK: number
  fog: [number, number]
  /** 0 by day, 1 at night: lit windows, the car's light pools. */
  night: number
}

/** Sky colors by sun elevation: [elevation, top, middle, horizon, glow toward the sun]. */
const SKY: [number, string, string, string, string][] = [
  [-14, '#04060a', '#0b0f18', '#141a26', '#141a26'],
  [-7, '#0f1834', '#1f2a4c', '#3a3654', '#5a3e52'],
  [-3, '#1a2a58', '#3a4a7c', '#8a6478', '#d0705a'],
  [0, '#2a4684', '#5f78ac', '#e0906a', '#ff8848'],
  [4, '#3a64aa', '#7f9cc8', '#f0b080', '#ffa860'],
  [10, '#3f79c4', '#8aaed8', '#d8d4cc', '#ffe0b0'],
  [20, '#3f79c4', '#7fa6d6', '#c3d2df', '#fff3e2'],
]

function skyAt(elev: number) {
  const i = SKY.findIndex((k) => k[0] > elev)
  // Below the first key: night. Past the last (findIndex gives -1): full day.
  const last = SKY[SKY.length - 1]
  const [a, b] = i === 0 ? [SKY[0], SKY[0]] : i < 0 ? [last, last] : [SKY[i - 1], SKY[i]]
  const k = a === b ? 0 : (elev - a[0]) / (b[0] - a[0])
  return [1, 2, 3, 4].map((j) => mix(a[j] as string, b[j] as string, k)) as [
    THREE.Color,
    THREE.Color,
    THREE.Color,
    THREE.Color,
  ]
}

/** The light for a sun elevation and the weather. Night is the blue hour the view was designed in. */
function look(elev: number, weather: Weather): Look {
  const day = smooth(-7, 12, elev)
  // Golden hour through the end of civil twilight: the sky glows toward the sun.
  const golden = smooth(-8, 0, elev) * (1 - smooth(5, 16, elev))
  const grey = weather === 'clear' ? 0 : weather === 'cloudy' ? 0.75 : 0.95
  const [t0, m0, h0, g0] = skyAt(elev)
  const top = t0.lerp(new THREE.Color(day > 0.5 ? '#6b737d' : '#0d0f12'), grey)
  const mid = m0.lerp(new THREE.Color(day > 0.5 ? '#868d96' : '#15181c'), grey)
  const hor = h0.lerp(new THREE.Color(day > 0.5 ? '#9ba1a8' : '#1c1f24'), grey)
  const wet = weather === 'rain' || weather === 'snow' || weather === 'fog'
  const fog: [number, number] =
    weather === 'fog'
      ? [20, 150]
      : weather === 'snow'
        ? [35, 220]
        : weather === 'rain'
          ? [45, 260]
          : weather === 'cloudy'
            ? [100, 380]
            : [120, 420]
  return {
    sky: [top, mid, hor],
    glow: g0,
    glowK: golden * (1 - grey * 0.85),
    hemiSky: mix('#c8d2ee', '#e4ecff', day),
    hemiGround: mix('#2a2520', weather === 'snow' ? '#b8bcc2' : '#6b6258', day),
    hemi: 2.4 + day * (1.6 + grey * 1.2),
    sun: mix('#ffd9b0', '#fff3e2', day).lerp(new THREE.Color('#ff9a52'), golden),
    sunI: (1.3 * (1 - day) + 4.5 * day) * (1 - grey * 0.8),
    rimI: 0.6 * (1 - day) + (wet ? 0.2 : 0),
    exposure: 1.25 - day * 0.15,
    fog,
    night: 1 - day,
  }
}

/**
 * The sky: a dome around the camera, so the horizon is where the horizon is (a screen-sized gradient put it behind
 * the street). Brighter and warmer toward the sun near the horizon, with a faint pink band opposite it at twilight.
 */
const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz);
  vec4 p = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}
`
const SKY_FRAG = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uMid;
uniform vec3 uHor;
uniform vec3 uGlow;
uniform float uGlowK;
uniform vec3 uSun;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(uHor, uMid, smoothstep(0.0, 0.22, h));
  col = mix(col, uTop, smoothstep(0.22, 0.75, h));
  // Toward the sun, in the horizontal: the glow, strongest low in the sky.
  vec2 a = normalize(d.xz + 1e-5);
  vec2 b = normalize(uSun.xz + 1e-5);
  float toward = dot(a, b) * 0.5 + 0.5;
  float low = 1.0 - smoothstep(0.0, 0.45, h);
  col = mix(col, uGlow, uGlowK * low * (0.25 + 0.75 * pow(toward, 3.0)));
  // The belt of Venus: pink just above the horizon opposite the sun.
  float belt = smoothstep(0.02, 0.08, h) * (1.0 - smoothstep(0.1, 0.25, h));
  col = mix(col, vec3(0.62, 0.42, 0.52), uGlowK * belt * pow(1.0 - toward, 2.0) * 0.45);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`

/** Sky, sun, fog and falling rain or snow, kept in step with the clock and the weather. */
export class Atmosphere {
  readonly hemi = new THREE.HemisphereLight()
  readonly sun = new THREE.DirectionalLight()
  readonly rim = new THREE.DirectionalLight('#8ea6d8')
  private dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>
  private scene: THREE.Scene
  private renderer: THREE.WebGLRenderer
  private onNight: (k: number) => void
  private precip: Precip | null = null
  /** The sun's disc, where it really is in the sky; buildings hide it. */
  private disc: THREE.Sprite
  private discDir = new THREE.Vector3()
  weather: Weather = 'clear'
  private precipDensity = 1
  elevation = 0

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, onNight: (k: number) => void) {
    this.scene = scene
    this.renderer = renderer
    this.onNight = onNight
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(500, 32, 16),
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uTop: { value: new THREE.Color() },
          uMid: { value: new THREE.Color() },
          uHor: { value: new THREE.Color() },
          uGlow: { value: new THREE.Color() },
          uGlowK: { value: 0 },
          uSun: { value: new THREE.Vector3(0, 1, 0) },
        },
      }),
    )
    this.dome.renderOrder = -2
    this.dome.frustumCulled = false
    scene.add(this.dome)
    scene.fog = new THREE.Fog('#000', 120, 400)
    this.rim.position.set(120, 80, -100)
    scene.add(this.hemi, this.sun, this.sun.target, this.rim)
    const c = document.createElement('canvas')
    c.width = c.height = 128
    const g = c.getContext('2d')!
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64)
    grad.addColorStop(0, 'rgba(255,255,245,1)')
    grad.addColorStop(0.18, 'rgba(255,245,215,1)')
    grad.addColorStop(0.24, 'rgba(255,220,160,0.55)')
    grad.addColorStop(1, 'rgba(255,190,120,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, 128, 128)
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    this.disc = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: tex, fog: false, depthWrite: false, transparent: true, toneMapped: false }),
    )
    this.disc.scale.setScalar(70)
    this.disc.renderOrder = -1
    scene.add(this.disc)
  }

  set(at: Date, weather: Weather) {
    const { elevation, azimuth } = sunPosition(at)
    this.elevation = elevation
    const L = look(elevation, weather)
    const u = this.dome.material.uniforms
    u.uTop.value.copy(L.sky[0])
    u.uMid.value.copy(L.sky[1])
    u.uHor.value.copy(L.sky[2])
    u.uGlow.value.copy(L.glow)
    u.uGlowK.value = L.glowK
    // Fog takes the low sky's color, but not all of a sunset's orange, which would tint the whole street.
    ;(this.scene.fog as THREE.Fog).color.copy(L.sky[2]).lerp(L.sky[1], 0.5)
    ;(this.scene.fog as THREE.Fog).near = L.fog[0] * tune.fogDistance
    ;(this.scene.fog as THREE.Fog).far = L.fog[1] * tune.fogDistance
    this.hemi.color.copy(L.hemiSky)
    this.hemi.groundColor.copy(L.hemiGround)
    this.hemi.intensity = L.hemi
    this.sun.color.copy(L.sun)
    this.sun.intensity = L.sunI
    // Below the horizon the "sun" is the city's glow, from high up so roofs still read.
    const el = Math.max(elevation, 25) * (Math.PI / 180)
    this.sun.userData.dir = new THREE.Vector3(
      Math.sin(azimuth) * Math.cos(el),
      Math.sin(el),
      -Math.cos(azimuth) * Math.cos(el),
    )
    this.rim.intensity = L.rimI
    // The disc: its true direction, warmer and larger near the horizon, gone below it or behind clouds.
    const elR = elevation * (Math.PI / 180)
    this.discDir.set(Math.sin(azimuth) * Math.cos(elR), Math.sin(elR), -Math.cos(azimuth) * Math.cos(elR))
    u.uSun.value.copy(this.discDir)
    const low = Math.min(1, Math.max(0, 1 - elevation / 12))
    this.disc.visible = elevation > -1.5 && (weather === 'clear' || weather === 'cloudy')
    ;(this.disc.material as THREE.SpriteMaterial).color.setRGB(1, 1 - 0.25 * low, 1 - 0.55 * low)
    ;(this.disc.material as THREE.SpriteMaterial).opacity = weather === 'cloudy' ? 0.35 : 1
    this.disc.scale.setScalar(60 + 40 * low)
    this.renderer.toneMappingExposure = L.exposure * tune.exposure
    this.onNight(L.night)
    if (weather !== this.weather || this.precipDensity !== tune.precipDensity) {
      this.precipDensity = tune.precipDensity
      if (this.precip) {
        this.scene.remove(this.precip.mesh)
        this.precip.dispose()
      }
      this.precip = weather === 'rain' || weather === 'snow' ? new Precip(weather) : null
      if (this.precip) this.scene.add(this.precip.mesh)
    }
    this.weather = weather
  }

  /** Keep the sun's light on the area around the car, and move the rain with the camera. */
  frame(dt: number, t: number, focus: THREE.Vector3, camera: THREE.Camera) {
    const dir = this.sun.userData.dir as THREE.Vector3 | undefined
    if (dir) {
      this.sun.target.position.copy(focus)
      this.sun.position.copy(focus).addScaledVector(dir, 200)
    }
    this.precip?.frame(dt, t, camera.position)
    this.disc.position.copy(camera.position).addScaledVector(this.discDir, 480)
    this.dome.position.copy(camera.position)
  }
}

/** Rain streaks or snowflakes in a box that follows the camera; each drop wraps around it, so nothing pops. */
class Precip {
  readonly mesh: THREE.LineSegments | THREE.Points
  private base: Float32Array
  private pos: Float32Array
  private snow: boolean
  private static BOX = [40, 24, 40] as const

  constructor(kind: 'rain' | 'snow') {
    this.snow = kind === 'snow'
    const n = Math.round((this.snow ? 2600 : 2200) * tune.precipDensity)
    const [bx, by, bz] = Precip.BOX
    this.base = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) this.base.set([Math.random() * bx, Math.random() * by, Math.random() * bz], i * 3)
    const g = new THREE.BufferGeometry()
    if (this.snow) {
      this.pos = new Float32Array(n * 3)
      g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3))
      const c = document.createElement('canvas')
      c.width = c.height = 32
      const x = c.getContext('2d')!
      const r = x.createRadialGradient(16, 16, 0, 16, 16, 16)
      r.addColorStop(0, 'rgba(255,255,255,1)')
      r.addColorStop(1, 'rgba(255,255,255,0)')
      x.fillStyle = r
      x.fillRect(0, 0, 32, 32)
      this.mesh = new THREE.Points(
        g,
        new THREE.PointsMaterial({
          size: 0.3,
          map: new THREE.CanvasTexture(c),
          transparent: true,
          depthWrite: false,
          opacity: 0.9,
        }),
      )
    } else {
      this.pos = new Float32Array(n * 6)
      g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3))
      this.mesh = new THREE.LineSegments(
        g,
        new THREE.LineBasicMaterial({ color: '#a9b6c8', transparent: true, opacity: 0.42, depthWrite: false }),
      )
    }
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 4
  }

  frame(dt: number, t: number, cam: THREE.Vector3) {
    const [bx, by, bz] = Precip.BOX
    const fall = this.snow ? 1.3 : 16
    const wrap = (v: number, c: number, size: number) => c + ((((v - c + size / 2) % size) + size) % size) - size / 2
    const n = this.base.length / 3
    for (let i = 0; i < n; i++) {
      const k = i * 3
      this.base[k + 1] -= fall * dt
      if (this.snow) this.base[k] += Math.sin(t * 0.8 + i) * 0.5 * dt
      const x = wrap(this.base[k], cam.x, bx)
      const y = wrap(this.base[k + 1], cam.y - 4, by)
      const z = wrap(this.base[k + 2], cam.z, bz)
      if (this.snow) this.pos.set([x, y, z], k)
      // Streaks lean a little, as if into the wind.
      else this.pos.set([x, y, z, x + 0.12, y + 0.9, z], i * 6)
    }
    this.mesh.geometry.attributes.position.needsUpdate = true
  }

  dispose() {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
  }
}
