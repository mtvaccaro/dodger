import { describe, expect, it } from 'vitest'
import { chaseLens } from '../src/drive3d/chaseCam.ts'
import { MAP_FOV, applyCam, camFromChase, isFiniteCam, lerpCam, type MapCam } from '../src/ui/mapCamera.ts'

const M_PER_DEG_LAT = 40_075_016.686 / 360

describe('camFromChase', () => {
  // 9 m up, looking north at a point 35.5 m ahead on the ground.
  const eye: [number, number] = [-73.98, 40.67]
  const at: [number, number] = [-73.98, 40.67 + 35.5 / M_PER_DEG_LAT]
  const g = { eye, alt: 9, at, focal: 500, cy: 406, ready: true }

  it('matches heading, tilt and lens', () => {
    const c = camFromChase(g, 812)
    expect(c.center).toEqual(at)
    expect(c.bearing).toBeCloseTo(0, 6)
    expect(c.pitch).toBeCloseTo((Math.atan2(35.5, 9) * 180) / Math.PI, 3)
    expect(c.fov).toBeCloseTo((2 * Math.atan(406 / 500) * 180) / Math.PI, 6)
    expect(c.padding).toEqual({ top: 0, bottom: 0, left: 0, right: 0 })
  })

  it('puts the camera the street camera’s distance away', () => {
    const c = camFromChase(g, 812)
    // MapLibre: the camera is `focal` pixels from the center; 512 × 2^zoom pixels around the world at the equator.
    const pxPerM = (512 * 2 ** c.zoom) / (40_075_016.686 * Math.cos((at[1] * Math.PI) / 180))
    expect(500 / pxPerM).toBeCloseTo(Math.hypot(35.5, 9), 3)
  })

  it('moves the map center to the line of sight with padding', () => {
    expect(camFromChase({ ...g, cy: 500 }, 812).padding.top).toBeCloseTo(188)
    expect(camFromChase({ ...g, cy: 300 }, 812).padding.bottom).toBeCloseTo(212)
  })
})

describe('lerpCam', () => {
  const pad = { top: 0, bottom: 0, left: 0, right: 0 }
  const a: MapCam = { center: [-73.98, 40.67], zoom: 15, pitch: 0, bearing: 350, padding: pad, fov: MAP_FOV }
  const b: MapCam = { center: [-73.97, 40.68], zoom: 19, pitch: 75, bearing: 10, padding: { ...pad, top: 40 }, fov: 79 }

  it('starts and ends on each camera', () => {
    const s = lerpCam(a, b, 0)
    const e = lerpCam(a, b, 1)
    expect(s.center[0]).toBeCloseTo(a.center[0], 9)
    expect(s.center[1]).toBeCloseTo(a.center[1], 9)
    expect(e.center[0]).toBeCloseTo(b.center[0], 9)
    expect(e.center[1]).toBeCloseTo(b.center[1], 9)
    expect(e.zoom).toBe(19)
    expect(e.padding.top).toBe(40)
  })

  it('turns the short way round', () => {
    expect(lerpCam(a, b, 0.5).bearing).toBeCloseTo(360, 6)
  })

  it('moves the center mostly while still zoomed out', () => {
    const half = lerpCam(a, b, 0.5)
    const share = (half.center[0] - a.center[0]) / (b.center[0] - a.center[0])
    expect(share).toBeGreaterThan(0.5)
  })
})

// A reroute replaces the 3D street. React takes the old canvas out of the page before the old street's loop stops, and
// a frame in between measured it 0×0: its lens was NaN, the hidden map took a NaN padding from it, and MapLibre threw
// on its next camera read, which took the drive down mid-route.
describe('a camera with NaN in it never reaches the map', () => {
  const eye: [number, number] = [-73.98, 40.67]
  const at: [number, number] = [-73.98, 40.6703]
  const fakeMap = () => {
    const jumps: unknown[] = []
    return {
      jumps,
      getVerticalFieldOfView: () => MAP_FOV,
      setVerticalFieldOfView: () => undefined,
      jumpTo: (o: unknown) => jumps.push(o),
    } as unknown as Parameters<typeof applyCam>[0] & { jumps: unknown[] }
  }

  it('a 0×0 canvas gives a lens with no numbers, and the camera from it isn’t finite', () => {
    const lens = chaseLens(0, 0, 306)
    expect(Number.isFinite(lens.fullH)).toBe(false)
    const cam = camFromChase({ eye, alt: 9, at, focal: lens.focal, cy: lens.fullH / 2, ready: true }, 664)
    expect(isFiniteCam(cam)).toBe(false)
  })

  it('applyCam leaves such a camera out, and moves the map for a good one', () => {
    const m = fakeMap()
    const lens = chaseLens(390, 358, 306)
    const good = camFromChase({ eye, alt: 9, at, focal: lens.focal, cy: lens.fullH / 2, ready: true }, 664)
    expect(isFiniteCam(good)).toBe(true)
    applyCam(m, { ...good, padding: { ...good.padding, top: NaN } })
    applyCam(m, { ...good, center: [NaN, 40.67] })
    expect(m.jumps).toHaveLength(0)
    applyCam(m, good)
    expect(m.jumps).toHaveLength(1)
  })
})
