import * as T from 'three'

export type Point = [number, number, number]
export type Ring = [height: number, radius: number, depth?: number, offset?: number, rise?: number, curve?: number]
type Paint = number | ((row: number, column: number) => number)
const { sin, cos, PI } = Math

export function shape(build: (tools: Tools) => void) {
  const points: number[] = [], colors: number[] = [], indices: number[] = []
  const tint = new T.Color()
  const smooth: number[][] = []
  let shade = 1
  function vertex(p: Point, color: number) {
    points.push(...p)
    if (color < 0) colors.push(color, shade, 0)
    else tint.setHex(color).multiplyScalar(shade).toArray(colors, colors.length)
    return points.length / 3 - 1
  }
  function face(color: number, ...corners: Point[]) {
    const same = (a: Point, b: Point) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 1e-9
    for (let i = 2; i < corners.length; i++) {
      const a = corners[0]!, b = corners[i - 1]!, c = corners[i]!
      if (!same(a, b) && !same(b, c) && !same(c, a)) indices.push(vertex(a, color), vertex(b, color), vertex(c, color))
    }
  }
  // Each cell owns its colour. Average normals across colour boundaries only on soft goods.
  function grid(rows: number, sides: number, point: (i: number, j: number, angle: number) => Point,
    paint: Paint, soft = false, closed = true) {
    const count = closed ? sides : sides + 1
    const nodes = Array.from({ length: rows * count }, (_, k) => {
      const j = k % count
      return { p: point(Math.floor(k / count), j, j * 2 * PI / sides), copies: [] as number[] }
    })
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < sides; j++) {
      const a = i * count + j, b = i * count + (j + 1) % count
      const color = typeof paint === 'number' ? paint : paint(i, j)
      const corners = [nodes[a]!, nodes[b]!, nodes[b + count]!, nodes[a + count]!]
      if (!soft) face(color, ...corners.map(v => v.p))
      else {
        const k = points.length / 3
        for (const v of corners) v.copies.push(vertex(v.p, color))
        if (corners[0]!.p.some((v, n) => Math.abs(v - corners[1]!.p[n]!) > 1e-9)) indices.push(k, k + 1, k + 2)
        if (corners[2]!.p.some((v, n) => Math.abs(v - corners[3]!.p[n]!) > 1e-9)) indices.push(k, k + 2, k + 3)
      }
    }
    if (soft) for (const node of nodes) smooth.push(node.copies)
  }
  function lathe(color: Paint, rings: Ring[], sides = 12, soft = false, x = 0) {
    grid(rings.length, sides, (i, _, a) => {
      const [y, r, d = r, z = 0, rise = 0, bend = 0] = rings[i]!
      return [x + r * sin(a), y + bend * sin(a) ** 2 + rise * Math.abs(sin(a)), z + d * cos(a)]
    }, color, soft)
  }
  function ball(color: number, x: number, y: number, z: number, w: number, h: number, d: number,
    sides = 8, soft = true) {
    grid(sides / 2 + 1, sides, (i, _, a) => {
      const b = PI * (2 * i / sides - .5)
      return [x + w * cos(b) * sin(a), y + h * sin(b), z + d * cos(b) * cos(a)]
    }, color, soft)
  }
  build({ shade: value => { shade = value }, lathe, grid, face, ball })
  const geometry = new T.BufferGeometry()
  geometry.setIndex(indices)
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  const normal = geometry.getAttribute('normal'), n = new T.Vector3(), v = new T.Vector3()
  for (const copies of smooth) {
    n.setScalar(0)
    for (const i of copies) n.add(v.fromBufferAttribute(normal, i))
    n.normalize()
    for (const i of copies) normal.setXYZ(i, n.x, n.y, n.z)
  }
  return geometry
}

export interface Tools {
  shade(value: number): void
  face(color: number, ...corners: Point[]): void
  grid(rows: number, sides: number, point: (i: number, j: number, angle: number) => Point,
    paint: Paint, soft?: boolean, closed?: boolean): void
  lathe(color: Paint, rings: Ring[], sides?: number, soft?: boolean, x?: number): void
  ball(color: number, x: number, y: number, z: number, w: number, h: number, d: number, sides?: number, soft?: boolean): void
}
