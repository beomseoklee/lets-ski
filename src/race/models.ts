import * as T from 'three'
import type { SkierClass } from '../skier'
import type { RaceTextures } from './art'
import { EFFECTS, MOUNTAIN as m, NATURE, TERRAIN, VIEW } from './config'
import { createNature, distantTree, treeHeight } from './nature'
import { iciness } from './ice'
import { createRng } from './rng'
import { SLOPE_CONFIG } from './slopes'
import { createTown, mist as distanceMist } from './town'
import { bump } from './terrain'
import type { Course } from './types'

const navy = 0x142846
const snow = 0xf5fcff
const gold = 0xffbe18

const valley = EFFECTS.valley
// GUESS cool skylight in shade, neutral illumination on the sunward faces.
const slopeTints = {
  forest: { snow: 0xeffff9, air: 0xa7dfce, mix: .28 },
  glacier: { snow: 0xd5f3ff, air: 0x63baff, mix: .52 },
  face: { snow: 0xf9fcff, air: 0xeffaff, mix: .55 },
  bumps: { snow: 0xffffff, air: 0xffffff, mix: 0 },
}
const palettes = {
  beginner: { fog: 0xd8efff, sky: 0xbadfff, sun: 0xfffaf3 },
  intermediate: { fog: 0xe2eff9, sky: 0xc1e5ff, sun: 0xfffcf8 },
  advanced: { fog: 0xe3e5f1, sky: 0xbad9ff, sun: 0xfff2e9 },
  expert: { fog: 0xd3e2ef, sky: 0xc8e4ff, sun: 0xf5fbff },
  master: { fog: 0xc6dcf6, sky: 0xa4cdff, sun: 0xebf6ff },
  olympic: { fog: 0xc6dcf6, sky: 0xa4cdff, sun: 0xebf6ff },
}

function skyline(map: T.Texture, level: SkierClass) {
  const treeLine = VIEW.treeLine[level]
  const radius = VIEW.skyDistance
  const height = radius * VIEW.skyHeight
  const haze = new T.Color(palettes[level].fog)
  const foot = haze.clone().lerp(new T.Color(palettes[level].sky), .32)
  const geometry = grid(97, 5, (i, j) => {
    const angle = Math.PI * (i / 96 - .5)
    const v = [valley.crop, valley.crop, valley.crop, valley.crop + .14, 2][j]!
    const y = j === 0 ? -radius * 2 : j === 1 ? -radius * .32 : height * (v - treeLine)
    const u = .5 + angle * radius / (height * 2048 / 683)
    const c = j < 2 ? haze : foot
    return [radius * Math.sin(angle), y, -radius * Math.cos(angle), u, v, c.r, c.g, c.b]
  })
  const material = new T.MeshBasicMaterial({
    map, vertexColors: true, fog: false, depthWrite: false, side: T.DoubleSide,
  })
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>',
      `diffuseColor.rgb = mix(vColor.rgb, diffuseColor.rgb, smoothstep(${valley.crop}, ${valley.crop + .14}, vMapUv.y));`)
  }
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'skyline'
  mesh.renderOrder = -2
  return mesh
}

function grid(columns: number, rows: number, vertex: (i: number, j: number) => number[]) {
  const points: number[] = [], uv: number[] = [], colors: number[] = [], ice: number[] = [], indices: number[] = []
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      const data = vertex(i, j)
      points.push(data[0]!, data[1]!, data[2]!)
      uv.push(data[3]!, data[4]!)
      if (data.length > 5) colors.push(data[5]!, data[6]!, data[7]!)
      if (data.length > 8) ice.push(data[8]!)
      const k = j * columns + i
      if (i && j) indices.push(k - columns - 1, k - columns, k - 1, k - 1, k - columns, k)
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  if (colors.length) geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  if (ice.length) geometry.setAttribute('ice', new T.Float32BufferAttribute(ice, 1))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function piste(parent: T.Group, course: Course, map: T.Texture | null, floor: number) {
  const edge = course.halfWidth
  const sides = [edge + 1, edge + 2, edge + 3, edge + 8, edge + 14, edge + 22, 55, 85, m.width, 160, m.ridge, valley.flank]
  const bands = [...sides.map(x => -x).reverse(), ...Array.from({ length: 4 * edge + 1 }, (_, i) => i / 2 - edge), ...sides]
  const material = new T.MeshLambertMaterial({ map, color: slopeTints[course.slope].snow, vertexColors: true })
  material.defines = { USE_UV: true, PISTE_EDGE: edge.toFixed(1), SNOW_TILE: m.snowTile.toFixed(1),
    RIBS: (m.snowTile / m.corduroy).toFixed(2) }
  if (course.slope === 'glacier') material.defines.GLACIER = 1
  // Ice is part of the snow surface, so it can't float or flicker. Fade the fine comb marks before they alias. The wider groomer passes carry on into the distance.
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute float ice;\nvarying float vIce;\nvarying vec2 at;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvIce = ice;\nat = position.xz;')
    shader.fragmentShader = `
      varying float vIce;
      varying vec2 at;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float value(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f *= f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
    ` + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      float rib = vUv.x * RIBS;
      float detail = 1.0 - smoothstep(0.15, 0.5, fwidth(rib));
      float groomed = 1.0 - smoothstep(PISTE_EDGE - 1.0, PISTE_EDGE, abs(vUv.x) * SNOW_TILE);
      diffuseColor.rgb *= 1.0 - vec3(0.085, 0.065, 0.04) * groomed * detail * (1.0 + cos(rib * 6.283185));
      #ifdef GLACIER
        float bank = abs(vUv.x) * SNOW_TILE - PISTE_EDGE;
        if (bank > 1.0 && bank < 16.0) {
          float seam = mod(-at.y + vUv.x * SNOW_TILE * 0.8 + value(at * 0.5) * 1.6, 137.0);
          float cut = smoothstep(1.0, 5.0, bank) * (1.0 - smoothstep(10.0, 16.0, bank));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.36, 0.68), cut * (1.0 - smoothstep(0.1, 0.8, abs(seam - 70.0))));
        }
      #endif
      // Slick blue ice with frosty veins, breaking up into the snow at its edge.
      float slick = 0.0, frost = 0.0;
      if (vIce > 0.0) {
        float broad = value(at * vec2(0.55, 0.22)), small = value(at * vec2(2.3, 0.9)), close = 1.0 - smoothstep(0.1, 0.5, fwidth(at.y));
        slick = smoothstep(0.3, 0.7, vIce + (small - 0.5) * 0.3 * (1.0 - vIce));
        frost = smoothstep(0.42, 0.9, broad * 0.75 + small * 0.4) * 0.6;
        frost += close * 0.5 * smoothstep(0.045, 0.0, abs(value(at * 0.9 + 17.0) - 0.5));
        vec3 sheet = mix(vec3(0.06, 0.33, 0.66), vec3(0.42, 0.76, 0.95), min(1.0, frost));
        diffuseColor.rgb = mix(diffuseColor.rgb, sheet, slick * 0.92);
      }
    `).replace('#include <opaque_fragment>', `
      if (slick > 0.0) {
        // Reflect the sky at a glance and the low sun ahead.
        vec3 toEye = normalize(vViewPosition);
        vec3 bent = normalize(normal + 0.05 * vec3(value(at * 3.0) - 0.5, 0.0, value(at * 3.0 + 9.0) - 0.5));
        float glance = pow(1.0 - max(0.0, dot(bent, toEye)), 3.0);
        outgoingLight = mix(outgoingLight, vec3(0.62, 0.86, 1.0), slick * glance * 0.28);
        #if NUM_DIR_LIGHTS > 0
          float gleam = max(0.0, dot(reflect(-toEye, bent), directionalLights[0].direction));
          outgoingLight += slick * (0.35 * pow(gleam, 12.0) + 0.9 * pow(gleam, 90.0));
        #endif
      }
      #include <opaque_fragment>
    `)
  }
  const trees = course.obstacles.filter(o => o.kind === 'tree')
  const end = course.length + valley.toe
  for (let start = -32; start < end; start += m.chunk) {
    const patches = course.features.filter(p => p.height && Math.abs(p.s - start - m.chunk / 2) < (m.chunk + p.length) / 2)
    const shadows = trees.filter(t => {
      const width = t.radius * TERRAIN.crown * 1.6 + m.shadowSoftness
      return t.s >= start - width && t.s <= start + m.chunk + t.height * m.shadowReach * m.shadowSkew + width
    })
    const geometry = grid(bands.length, Math.min(m.chunk, end - start) + 1, (i, j) => {
      const s = start + j, offset = bands[i]!, x = course.center(s) + offset
      const outside = Math.abs(offset) > edge
      const flank = T.MathUtils.smoothstep(Math.abs(offset), m.width, valley.flank)
      const runout = T.MathUtils.smoothstep(s, course.length + valley.apron, end)
      const lip = course.height(s, flank ? course.center(s) + Math.sign(offset) * m.width : x)
      const y = T.MathUtils.lerp(lip, floor - .5, Math.max(flank, runout))
      const p = patches.find(p => Math.abs(x - p.x) < p.width / 2 && Math.abs(s - p.s) < p.length / 2)
      // Tint the bumps themselves, so rough snow has no square outline.
      const rough = p ? bump(p, s, x) : 0
      // Bake tapered blue shadows into the snow, including over bumps and banks.
      let shade = 0
      for (const tree of shadows) {
        const travel = x - tree.x
        const u = travel / (tree.height * m.shadowReach)
        if (u < 0 || u > 1) continue
        const gap = Math.abs(s - tree.s + travel * m.shadowSkew)
        const width = tree.radius * TERRAIN.crown * (1.6 - u)
        shade = Math.max(shade, (1 - T.MathUtils.smoothstep(gap, 0, width + m.shadowSoftness)) * (1 - u * u))
      }
      const light = outside || offset % m.grooming === 0 ? .86 : 1
      return [x, y, -s, offset / m.snowTile, s / m.snowTile,
        light * (1.06 - .49 * shade - .2 * rough),
        light * (1.08 - .34 * shade - .14 * rough), light * (1.12 - .16 * shade), iciness(course.ice, s, x)]
    })
    const mesh = new T.Mesh(geometry, material)
    mesh.name = 'piste'
    mesh.userData.start = start
    parent.add(mesh)
  }
}

// Conform markings to the same surface as the skis, including across a crest.
function patch(course: Course, x: number, s: number, width: number, length: number, material: T.Material) {
  const cols = Math.ceil(width), rows = Math.ceil(length)
  const mesh = new T.Mesh(grid(cols + 1, rows + 1, (i, j) => {
    const a = x + width * (i / cols - .5), b = s + length * (j / rows - .5)
    return [a, course.height(b, a) + .025, -b, i / cols, j / rows]
  }), material)
  return mesh
}

export function landscape(scene: T.Scene, course: Course, textures?: RaceTextures, seed = course.length) {
  const random = createRng(course.length)
  const palette = palettes[course.skierClass]
  const tint = slopeTints[course.slope]
  const air = (color: number) => new T.Color(color).lerp(new T.Color(tint.air), tint.mix)
  scene.background = air(palette.fog)
  scene.fog = new T.FogExp2(air(palette.fog), m.fog * valley.haze)
  const sun = new T.DirectionalLight(palette.sun, m.sun)
  sun.position.set(-60, 43, -32)
  scene.add(sun, new T.HemisphereLight(air(palette.sky), 0x80b5ff, m.sky))
  const slope = new T.Group()
  scene.add(slope)
  const finish = course.center(course.length)
  const floor = course.height(course.length, finish) - m.valleyDepth
  piste(slope, course, textures?.snow ?? null, floor)
  const distant = new T.Group()
  slope.add(distant)
  const haze = new T.Color(palette.fog)
  const color = new T.Color()
  const lakeS = course.length + valley.lakeDistance
  const surface = distanceMist(new T.MeshBasicMaterial({ vertexColors: true }), haze, true)
  // The outlet runs across the basin before disappearing behind the eastern spur.
  const river = (x: number) => lakeS + 83 * Math.sin(x / 126) + 29 * Math.sin(x / 55)
  const farms = [[-515, 385], [-720, 833], [575, 480], [880, 305]] as const
  const woods = Array.from({ length: 34 }, () => ({
    x: (random() - .5) * 2500, s: 125 + random() * 1040, r: 95 + random() * 180,
  }))
  const fir = new T.Color(0x2b6474), shadow = new T.Color(0x5f97cc), field = new T.Color(0xf8fcff)
  function cover(x: number, ds: number) {
    const town = Math.max(Math.abs(x - finish) - 305, ds - 555)
    const lake = Math.hypot(x / valley.lakeWidth, (ds - valley.lakeDistance) / valley.lakeDepth)
    const bank = x > 0 ? Math.abs(course.length + ds - river(x)) : Infinity
    return T.MathUtils.smoothstep(Math.min(ds - 92, town, (lake - 1.27) * 170, bank - 33), 0, 85)
  }
  function clearing(x: number, ds: number) {
    let strength = 0
    for (const [u, v] of farms) {
      const a = (x - u + .35 * (ds - v)) / 159, b = (ds - v - .25 * (x - u)) / 96
      strength = Math.max(strength, 1 - T.MathUtils.smoothstep(a ** 4 + b ** 4, .18, 2))
    }
    return strength
  }
  const spacing = 65
  const basin = new T.Mesh(grid(161, 161, (i, j) => {
    const x = (i - 80) * spacing, s = course.length + (j - 80) * spacing
    const wave = Math.sin(x / 143 + s / 90) + Math.cos(s / 125 - x / 84)
    color.setHex(0xdcecf9).multiplyScalar(1 + wave * .037)
    const ds = s - course.length
    if (ds > 90 && ds < 1500 && Math.abs(x) < 1600) {
      let density = 0
      for (const grove of woods) {
        const r = Math.hypot(x - grove.x, (ds - grove.s) * 1.38) / grove.r
        density = Math.max(density, 1 - T.MathUtils.smoothstep(r + wave * .09, .42, 1.12))
      }
      color.lerp(fir, density * cover(x, ds) * .88).lerp(field, clearing(x, ds) * .94)
    }
    const rise = T.MathUtils.smoothstep(Math.hypot(x, s - course.length - 450), 700, 1150)
    const banks = x < 0 ? 1 : T.MathUtils.smoothstep(Math.abs(s - river(x)), 140, 260)
    return [x, rise * wave * 3 * banks, -s, 0, 0, color.r, color.g, color.b]
  }), surface)
  basin.name = 'valley'
  basin.position.y = floor
  distant.add(basin)
  // Interpolate the same triangle as grid(), including on hummocks.
  function ground(x: number, s: number) {
    const u = x / spacing + 80, v = (s - course.length) / spacing + 80
    const i = Math.floor(u), j = Math.floor(v)
    const k = j * 161 + i
    const dx = u - i, ds = v - j
    const p = basin.geometry.getAttribute('position')
    if (dx + ds <= 1) return p.getY(k) * (1 - dx - ds) + p.getY(k + 1) * dx + p.getY(k + 161) * ds
    return p.getY(k + 162) * (dx + ds - 1) + p.getY(k + 1) * (1 - ds) + p.getY(k + 161) * (1 - dx)
  }
  const shore = new T.Color(0xdcecf9)
  const ice = grid(129, 6, (i, j) => {
    const a = Math.PI * i / 64
    const r = [0, .5, .87, .95, 1, 1.12][j]! *
      (1 + .09 * Math.sin(3 * a) + .05 * Math.cos(5 * a) + .03 * Math.sin(8 * a))
    const x = r * valley.lakeWidth * Math.cos(a), s = lakeS + r * valley.lakeDepth * Math.sin(a)
    color.setHex(0x99cee4).lerp(shore, [0, .08, .18, .47, .9, 1][j]!)
    return [x, floor + .15, -s, 0, 0, color.r, color.g, color.b]
  })
  const water = new T.Mesh(ice, distanceMist(new T.MeshBasicMaterial({
    vertexColors: true, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  }), haze, true))
  water.name = 'lake'
  distant.add(water)
  const outlet = new T.Mesh(grid(241, 2, (i, j) => {
    const x = 220 + i * 6
    const slope = (river(x + 1) - river(x - 1)) / 2
    const width = (15 + 3 * Math.sin(x / 71) + 2 * Math.cos(x / 39)) * Math.hypot(1, slope)
    const s = river(x) + (2 * j - 1) * width
    color.setHex(0x9bcde3)
    return [x, floor + ground(x, s) + .55, -s, 0, 0, color.r, color.g, color.b]
  }), surface)
  outlet.name = 'river'
  distant.add(outlet)
  createTown(distant, course, floor, seed, haze, course.skierClass === 'olympic')

  const shade = new T.CircleGeometry(1, 16)
  const fade = new T.BufferAttribute(new Float32Array(shade.getAttribute('position').count * 4), 4)
  for (let i = 0; i < fade.count; i++) fade.setXYZW(i, 1, 1, 1, i ? 0 : 1)
  shade.setAttribute('color', fade)
  const shapes = {
    shade, woods: distantTree(seed), box: new T.BoxGeometry(),
    post: new T.CapsuleGeometry(.5, 1, 4, 10).scale(1, .5, 1), peak: new T.ConeGeometry(1, 1, 5),
  }
  const horizon = new T.Group()
  slope.add(horizon)
  type Shape = keyof typeof shapes
  const batches = new Map<Shape, { matrix: T.Matrix4, color: T.Color }[]>()
  function stamp(shape: Shape, color: number, x: number, y: number, s: number, w: number, h: number, d: number) {
    let batch = batches.get(shape)
    if (!batch) {
      batch = []
      batches.set(shape, batch)
    }
    const matrix = new T.Matrix4().makeScale(w, h, d).setPosition(x, y, -s)
    batch.push({ matrix, color: new T.Color(color) })
    return matrix
  }
  if (textures?.backdrop) horizon.add(skyline(textures.backdrop, course.skierClass))
  for (let i = -9; i <= 9; i++) {
    const height = 27 + random() * 23
    const distance = 192 + random() * 25
    if (textures?.backdrop) continue
    stamp('peak', 0x96b7d9, i * 24, height / 2 - m.peakBase, distance, 54, height, 34)
    stamp('peak', snow, i * 24, height * .85 - m.peakBase, distance, 16.5, height * .3, 10.5)
  }
  // Keep the central skyline below the lowest painted summit (v=.43).
  const skylineSlope = (.39 - VIEW.treeLine[course.skierClass]) * VIEW.skyHeight
  valley.ranges.forEach((range, layer) => {
    const step = range / 48
    const flank = Math.ceil((course.length + 100) / step)
    const columns = 2 * flank + 193
    const groves: number[] = []
    const height = valley.relief[layer]!
    const geometry = grid(columns, 7, (i, j) => {
      // Long transverse spurs, returning up each side outside the valley.
      const u = (i - flank) / 48 - 2
      const fold = Math.sin(i * .14 + layer * 4) + .5 * Math.sin(i * .39 + layer)
      const radius = range * (.84 + .052 * j + .065 * fold + .022 * random())
      const x = radius * T.MathUtils.clamp(u, -1, 1)
      const s = course.length + radius - range * Math.max(0, Math.abs(u) - 1)
      const crest = 1 - Math.abs(j - 3) / 3
      const shoulder = T.MathUtils.smoothstep(Math.abs(u), .65, .96)
      const ceiling = 37 + Math.hypot(x - finish, s - course.length) * skylineSlope
      const relief = T.MathUtils.lerp(Math.min(height, ceiling), height, shoulder) *
        (.68 + .19 * fold + .08 * random())
      const y = floor - 2 + crest * relief
      const cover = T.MathUtils.smoothstep(Math.sin(i * .37 + j * .6 + layer) + fold * .3, -.5, 1)
      const forest = j > 0 && j < 3 && cover > .55
      color.setHex(j === 3 ? 0xf3faff : 0xb4d0e5)
        .lerp(shadow, j === 3 ? 0 : .25 + cover * .5)
        .multiplyScalar(.95 + .05 * Math.sin(i * .39 + layer))
      if (forest && i) groves.push(j * columns + i)
      return [x, y, -s, 0, 0, color.r, color.g, color.b]
    })
    // Anchor each grove to its triangle, including on the steep valley walls.
    const vertices = geometry.getAttribute('position')
    const tree = new T.Vector3(), along = new T.Vector3(), down = new T.Vector3()
    for (const i of groves) {
      color.fromBufferAttribute(geometry.getAttribute('color'), i)
      along.fromBufferAttribute(vertices, i - 1)
      down.fromBufferAttribute(vertices, i - columns)
      for (let k = 0; k < 3; k++) {
        const h = (9 + random() * 10) * (1 + layer * .18)
        tree.fromBufferAttribute(vertices, i).lerp(along, random() * .65).lerp(down, random() * .45)
        stamp('woods', 0x3a7c93, tree.x, tree.y - h * .07, -tree.z, h * .9, h, h * .9)
      }
    }
    const ridge = new T.Mesh(geometry, distanceMist(new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }), haze, true))
    ridge.name = 'foothills'
    distant.add(ridge)
  })
  for (const grove of woods) {
    for (let j = 0; j < 60; j++) {
      const a = random() * Math.PI * 2, r = grove.r * Math.sqrt(random())
      const x = grove.x + r * Math.cos(a), ds = grove.s + r * .7 * Math.sin(a)
      if (random() >= cover(x, ds) * (1 - clearing(x, ds))) continue
      const h = 7 + random() * 13
      const s = course.length + ds
      stamp('woods', 0x438083, x, floor + ground(x, s), s, h, h, h)
    }
  }
  // A simple barn silhouette with two snowy roof faces, shared by all farms.
  const shell = grid(6, 2, (i, j) => {
    const x = [-1, -1, 0, 1, 1, -1][i]!, y = [0, .7, 1, .7, 0, 0][i]!
    color.setHex(0x804433)
    return [x, y, j - .5, 0, 0, color.r, color.g, color.b]
  })
  const indices = Array.from(shell.index!.array)
  for (const k of [0, 6]) indices.push(k, k + 1, k + 3, k, k + 3, k + 4, k + 1, k + 2, k + 3)
  const barn = shell.setIndex(indices).toNonIndexed()
  shell.dispose()
  color.setHex(snow)
  // The second and third strips run from eave to ridge and back.
  for (let i = 6; i < 18; i++) barn.getAttribute('color').setXYZ(i, color.r, color.g, color.b)
  const barns = new T.InstancedMesh(barn, distanceMist(new T.MeshBasicMaterial({
    vertexColors: true, side: T.DoubleSide,
  }), haze, true), farms.length * 3)
  barns.name = 'farms'
  farms.forEach(([u, v], i) => {
    for (let j = 0; j < 3; j++) {
      const x = u + (j - 1) * 30, s = course.length + v + random() * 33
      const size = j === 1 ? 10 : 7
      barns.setMatrixAt(i * 3 + j, new T.Matrix4().makeRotationY(random() - .5)
        .scale(new T.Vector3(size, size, size * 2.3)).setPosition(x, floor + ground(x, s) - .6, -s))
    }
  })
  distant.add(barns)
  const nature = createNature(slope, seed)
  /** Stands a tree on the snow with its trunk `r` wide, turned and leaning a little. */
  function tree(x: number, s: number, r: number, index = nature.choose('tree')) {
    const { random } = nature
    const turn = new T.Quaternion().setFromEuler(new T.Euler(
      (random() - .5) * 2 * NATURE.lean, random() * 2 * Math.PI, (random() - .5) * 2 * NATURE.lean))
    const stretch = 1 + NATURE.stretch * (2 * random() - 1)
    nature.add('tree', index, new T.Matrix4().compose(new T.Vector3(x, course.height(s, x), -s), turn,
      new T.Vector3(r, r * stretch, r)), x - course.center(s))
  }
  const edge = course.halfWidth + TERRAIN.forestGap + TERRAIN.forestDepth + TERRAIN.clearing + valley.forestBuffer
  for (const side of [-1, 1]) {
    for (let s = 0; s < course.length + valley.apron; s += valley.forestSpacing / SLOPE_CONFIG[course.slope].trees) {
      const offset = T.MathUtils.lerp(edge, m.width, Math.sqrt(random()))
      const h = T.MathUtils.lerp(valley.minPine, valley.maxPine, random())
      const index = nature.choose('tree')
      tree(course.center(s) + side * offset, s, h / treeHeight(index), index)
    }
  }
  for (const side of [-1, 1]) {
    for (let s = -m.markerSpacing; s < course.length + valley.apron; s += m.markerSpacing) {
      const x = course.center(s) + side * course.halfWidth
      const y = course.height(s, x)
      const h = m.markerHeight, w = m.markerWidth
      stamp('post', navy, x, y + h * .35, s, w, h * .7, w)
      stamp('post', 0xff5618, x, y + h * .85, s, w * 1.7, h * .3, w * 1.7)
    }
  }
  for (const { kind, s, x, radius: r, axis } of course.obstacles) {
    const { y, ds, dx } = course.surface(s, x)
    const spread = kind === 'tree' ? TERRAIN.crown * r : 2 * r
    const along = new T.Vector3(axis?.x ?? 1, 0, -(axis?.s ?? 0))
    along.y = along.x * dx - along.z * ds
    const normal = new T.Vector3(-dx, 1, ds).normalize()
    const width = axis ? along.length() + spread : spread
    along.normalize()
    const plane = new T.Matrix4().makeBasis(along, normal.clone().cross(along), normal).setPosition(x, y + .045, -s)
    stamp('shade', navy, 0, 0, 0, width, spread, 1).premultiply(plane)
    if (kind === 'tree') {
      tree(x, s, r)
      continue
    }
    const pose = new T.Matrix4()
    if (axis) {
      // Lay the log along its solid axis, snow side up, either end first.
      const flip = nature.random() < .5 ? -1 : 1
      const end = (side: number) => {
        const a = s + side * axis.s, b = x + side * axis.x
        return new T.Vector3(b, course.height(a, b) + r, -a)
      }
      const a = end(-flip), b = end(flip)
      const length = a.distanceTo(b)
      const y = b.clone().sub(a).normalize()
      const z = normal.clone().addScaledVector(y, -normal.dot(y)).normalize()
      pose.makeBasis(new T.Vector3().crossVectors(y, z), y, z).setPosition(a.lerp(b, .5))
        .scale(new T.Vector3(r, length / 2 / NATURE.log, r))
    } else {
      pose.makeRotationY(nature.random() * 2 * Math.PI).setPosition(x, y, -s).scale(new T.Vector3(r, r, r))
    }
    const index = course.slope === 'glacier' && kind === 'rock' && nature.random() < .14 ? -1 : nature.choose(kind)
    nature.add(kind, index, pose, x - course.center(s))
  }
  nature.finish()
  for (const p of course.features) {
    if (p.kind !== 'drop') continue
    const lip = patch(course, p.x, p.s - p.length / 2, p.width, m.lipStripe, new T.MeshBasicMaterial({ color: 0x1676bb }))
    lip.name = 'drop'
    slope.add(lip)
  }
  course.gates.forEach(({ x, s, width }, i) => {
    const color = i % 2 ? 0x0757ed : 0xed180e
    for (const side of [-1, 1]) {
      const pole = x + side * (width + m.gatePole) / 2
      const flag = pole + side * m.flagWidth / 2
      const y = course.height(s, pole)
      stamp('box', color, pole, y + 1.5, s, m.gatePole, 3, m.gatePole)
      stamp('box', color, flag, y + 2.42, s, m.flagWidth, 1, .12)
      stamp('box', snow, flag, y + 2.23, s, m.flagWidth, .16, .13)
    }
  })
  const highlight = new T.Group()
  highlight.name = 'gate-arrows'
  slope.add(highlight)
  for (let i = 0; i < 2; i++) {
    const arrow = new T.Mesh(new T.ConeGeometry(.65, 1.3, 24), new T.MeshBasicMaterial({ color: gold }))
    arrow.rotation.z = Math.PI
    highlight.add(arrow)
  }
  const line = new T.Mesh(new T.BoxGeometry(1, .04, .3), new T.MeshBasicMaterial({ color: gold }))
  line.name = 'gate-line'
  slope.add(line)
  function markGate(index: number) {
    const gate = course.gates[index]
    highlight.visible = line.visible = !!gate
    if (!gate) return
    const { x, s, width } = gate
    const { y, dx, ds } = course.surface(s, x)
    highlight.position.set(x, y, -s)
    highlight.children.forEach((arrow, i) => {
      const edge = (i - .5) * width
      arrow.position.set(edge, m.arrowHeight + dx * edge, 0)
    })
    line.position.set(x, y + .04, -s)
    line.scale.x = width * Math.hypot(1, dx)
    line.rotation.set(Math.atan(ds), 0, Math.atan(dx), 'ZXY')
  }
  markGate(0)
  const lines = new T.MeshBasicMaterial({ color: navy })
  for (const s of [0, course.length])
    slope.add(patch(course, course.center(s), s, course.halfWidth * 2, .42, lines))
  const finishY = course.height(course.length, finish)
  for (const side of [-1, 1])
    stamp('box', navy, finish + side * course.halfWidth, finishY + 3, course.length, .8, 6, .8)
  for (let i = -course.halfWidth; i < course.halfWidth; i++)
    for (let j = 0; j < 2; j++)
      stamp('box', (i + j) % 2 ? navy : snow, finish + i + .5, finishY + 5.5 + j, course.length, 1, 1, .8)

  const ranges: { mesh: T.InstancedMesh, stations: number[] }[] = []
  for (const [shape, batch] of batches) {
    const material = shape === 'shade'
      ? new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: .45, depthWrite: false })
      : shape === 'woods' ? distanceMist(new T.MeshBasicMaterial({ vertexColors: true }), haze, true)
      : new T.MeshLambertMaterial({ fog: shape !== 'peak', depthWrite: shape !== 'peak', flatShading: shape !== 'post' })
    const mesh = new T.InstancedMesh(shapes[shape], material, batch.length)
    mesh.name = shape
    if (shape !== 'peak' && shape !== 'woods') {
      batch.sort((a, b) => b.matrix.elements[14] - a.matrix.elements[14])
      ranges.push({ mesh, stations: batch.map(item => -item.matrix.elements[14]) })
    }
    batch.forEach(({ matrix, color }, i) => {
      mesh.setMatrixAt(i, matrix)
      mesh.setColorAt(i, color)
    })
    mesh.computeBoundingSphere()
    // The decorative skyline must sit behind even the most distant racers.
    if (shape === 'peak') mesh.renderOrder = -1
    const parent = shape === 'peak' ? horizon : shape === 'woods' ? distant : slope
    parent.add(mesh)
  }
  for (const key of Object.keys(shapes) as Shape[]) if (!batches.has(key)) shapes[key].dispose()
  function drawDistance(s: number) {
    nature.move(s)
    for (const { mesh, stations } of ranges) {
      while (mesh.count && stations[mesh.count - 1]! > s + m.draw) mesh.count--
      while (mesh.count < stations.length && stations[mesh.count]! <= s + m.draw) mesh.count++
    }
    for (const child of slope.children) {
      if (child.name === 'piste') child.visible = child.userData.start < s + m.draw
    }
  }
  return { slope, markGate, horizon, drawDistance }
}
