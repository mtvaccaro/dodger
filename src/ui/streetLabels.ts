import type * as maplibregl from 'maplibre-gl'
import { INK, alpha } from './colors.ts'

/** Side streets' names: a step under white, so the avenues read first. Map only. */
const MINOR_LABEL = '#CFCFCF' // ds-allow: map-only label color

type Expr = maplibregl.ExpressionSpecification

/** The basemap's street-name layer (OpenFreeMap dark): 10 px dark-gray capitals that are hard to read on black. */
export const STREET_LABELS = 'highway_name_other'
const LAYER = STREET_LABELS

const NAME: Expr = ['coalesce', ['get', 'name_en'], ['get', 'name']]

// Short forms, as on NYC street signs, so a name fits along a short Park Slope block.
const SUFFIXES: [string, string][] = [
  [' Street', ' St'],
  [' Avenue', ' Ave'],
  [' Place', ' Pl'],
  [' Parkway', ' Pkwy'],
  [' Boulevard', ' Blvd'],
  [' Road', ' Rd'],
  [' Drive', ' Dr'],
]

function shorten(name: Expr): Expr {
  const len: Expr = ['length', name]
  const endsWith = (s: string): Expr => ['==', ['slice', name, ['max', 0, ['-', len, s.length]]], s]
  const cut = (s: string, to: string): Expr => ['concat', ['slice', name, 0, ['-', len, s.length]], to]
  return ['case', ...SUFFIXES.flatMap(([s, to]) => [endsWith(s), cut(s, to)]), name] as Expr
}

// "Saint Marks Place" reads as "St Marks Pl".
const SAINT: Expr = ['case', ['==', ['index-of', 'Saint ', NAME], 0], ['concat', 'St ', ['slice', NAME, 6]], NAME]

/** Avenues and through roads; side streets are drawn a little smaller and dimmer. */
const MAJOR: Expr = ['match', ['get', 'class'], ['trunk', 'primary', 'secondary', 'tertiary'], true, false]

/**
 * Restyles the basemap's street names so they read at a glance: larger, mixed case, light on a dark halo, avenues
 * brighter, and drawn above Dodger's curb and route lines. Call once the style has loaded and Dodger's layers are added.
 */
export function styleStreetLabels(map: maplibregl.Map) {
  if (!map.getLayer(LAYER)) return
  // Sidewalks are tagged with their street's name, which doubled every label; only roads you drive get one.
  map.setFilter(LAYER, [
    'all',
    ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false],
    ['match', ['get', 'class'], ['motorway', 'path', 'track', 'service', 'raceway', 'bridleway'], false, true],
  ])
  map.setLayoutProperty(LAYER, 'text-field', shorten(SAINT))
  map.setLayoutProperty(LAYER, 'text-transform', 'none')
  map.setLayoutProperty(LAYER, 'text-font', [
    'case',
    MAJOR,
    ['literal', ['Noto Sans Bold']],
    ['literal', ['Noto Sans Regular']],
  ])
  map.setLayoutProperty(LAYER, 'text-size', [
    'interpolate',
    ['linear'],
    ['zoom'],
    13,
    ['case', MAJOR, 11, 10],
    15,
    ['case', MAJOR, 14, 12],
    17,
    ['case', MAJOR, 18, 15],
    19,
    ['case', MAJOR, 21, 18],
  ])
  // Repeats of one name along a long avenue: at drive zooms the names are big, and under the drive's tilt the far ones
  // close up, so a fixed 250 px read as "8th Ave 8th Ave". The gap grows with the names.
  map.setLayoutProperty(LAYER, 'symbol-spacing', ['interpolate', ['linear'], ['zoom'], 14, 250, 16, 400, 18, 650])
  map.setLayoutProperty(LAYER, 'text-padding', 8)
  map.setLayoutProperty(LAYER, 'text-max-angle', 40)
  map.setPaintProperty(LAYER, 'text-color', ['case', MAJOR, INK.white, MINOR_LABEL])
  map.setPaintProperty(LAYER, 'text-halo-color', alpha(INK.black, 0.9))
  map.setPaintProperty(LAYER, 'text-halo-width', 2)
  map.setPaintProperty(LAYER, 'text-halo-blur', 0.5)
  map.moveLayer(LAYER)
}
