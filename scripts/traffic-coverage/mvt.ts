// Minimal Mapbox Vector Tile decoder: layers, feature properties and line geometry. No dependencies.
// Spec: https://github.com/mapbox/vector-tile-spec/tree/master/2.1

export type TileFeature = {
  layer: string
  props: Record<string, string | number | boolean>
  /** Lines in tile coordinates (0..extent). Points and polygons are kept as rings/points too. */
  lines: [number, number][][]
  extent: number
}

class Reader {
  pos = 0
  buf: Uint8Array
  constructor(buf: Uint8Array) {
    this.buf = buf
  }
  get done() {
    return this.pos >= this.buf.length
  }
  varint(): number {
    let result = 0
    let shift = 0
    for (;;) {
      const b = this.buf[this.pos++]
      result += (b & 0x7f) * 2 ** shift
      if (b < 0x80) return result
      shift += 7
    }
  }
  tag() {
    const v = this.varint()
    return { field: v >>> 3, type: v & 7 }
  }
  bytes() {
    const len = this.varint()
    const out = this.buf.subarray(this.pos, this.pos + len)
    this.pos += len
    return out
  }
  skip(type: number) {
    if (type === 0) this.varint()
    else if (type === 1) this.pos += 8
    else if (type === 2) this.pos += this.varint()
    else if (type === 5) this.pos += 4
    else throw new Error(`unknown wire type ${type}`)
  }
  double() {
    const v = new DataView(this.buf.buffer, this.buf.byteOffset + this.pos, 8).getFloat64(0, true)
    this.pos += 8
    return v
  }
  float() {
    const v = new DataView(this.buf.buffer, this.buf.byteOffset + this.pos, 4).getFloat32(0, true)
    this.pos += 4
    return v
  }
}

const zigzag = (n: number) => (n % 2 === 1 ? -(n + 1) / 2 : n / 2)
const text = new TextDecoder()

function packed(buf: Uint8Array): number[] {
  const r = new Reader(buf)
  const out: number[] = []
  while (!r.done) out.push(r.varint())
  return out
}

function value(buf: Uint8Array): string | number | boolean {
  const r = new Reader(buf)
  let v: string | number | boolean = ''
  while (!r.done) {
    const { field, type } = r.tag()
    if (field === 1) v = text.decode(r.bytes())
    else if (field === 2) v = r.float()
    else if (field === 3) v = r.double()
    else if (field === 4 || field === 5) v = r.varint()
    else if (field === 6) v = zigzag(r.varint())
    else if (field === 7) v = r.varint() === 1
    else r.skip(type)
  }
  return v
}

function geometry(cmds: number[]): [number, number][][] {
  const lines: [number, number][][] = []
  let x = 0
  let y = 0
  let line: [number, number][] = []
  for (let i = 0; i < cmds.length;) {
    const c = cmds[i++]
    const id = c & 7
    const count = c >>> 3
    if (id === 1 || id === 2) {
      for (let k = 0; k < count; k++) {
        x += zigzag(cmds[i++])
        y += zigzag(cmds[i++])
        if (id === 1) {
          if (line.length) lines.push(line)
          line = []
        }
        line.push([x, y])
      }
    } else if (id === 7 && line.length) line.push(line[0])
  }
  if (line.length) lines.push(line)
  return lines
}

export function decodeTile(buf: Uint8Array): TileFeature[] {
  const out: TileFeature[] = []
  const r = new Reader(buf)
  while (!r.done) {
    const { field, type } = r.tag()
    if (field !== 3) {
      r.skip(type)
      continue
    }
    const lr = new Reader(r.bytes())
    let name = ''
    let extent = 4096
    const keys: string[] = []
    const values: (string | number | boolean)[] = []
    const raw: { tags: number[]; geom: number[] }[] = []
    while (!lr.done) {
      const t = lr.tag()
      if (t.field === 1) name = text.decode(lr.bytes())
      else if (t.field === 2) {
        const fr = new Reader(lr.bytes())
        const f = { tags: [] as number[], geom: [] as number[] }
        while (!fr.done) {
          const ft = fr.tag()
          if (ft.field === 2) f.tags = packed(fr.bytes())
          else if (ft.field === 4) f.geom = packed(fr.bytes())
          else fr.skip(ft.type)
        }
        raw.push(f)
      } else if (t.field === 3) keys.push(text.decode(lr.bytes()))
      else if (t.field === 4) values.push(value(lr.bytes()))
      else if (t.field === 5) extent = lr.varint()
      else lr.skip(t.type)
    }
    for (const f of raw) {
      const props: TileFeature['props'] = {}
      for (let i = 0; i + 1 < f.tags.length; i += 2) props[keys[f.tags[i]]] = values[f.tags[i + 1]]
      out.push({ layer: name, props, lines: geometry(f.geom), extent })
    }
  }
  return out
}
