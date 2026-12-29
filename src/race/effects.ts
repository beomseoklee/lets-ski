import * as T from 'three'
import { EFFECTS as e, MOTION, STEP, VIEW } from './config'
import { iciness } from './ice'
import { createRng } from './rng'
import type { Course, Race, RacerState } from './types'

const { lerp, smoothstep, euclideanModulo: wrap } = T.MathUtils
const { tracks, spray, snow, detail } = e

export function edgeLoad(r: RacerState, braking: boolean) {
  if (r.airborne || r.finishTime !== null) return 0
  if (r.fall) return Math.sqrt(Math.min(1, r.speed / VIEW.fast))
  const slip = Math.abs(r.vx * Math.cos(r.heading) - r.vs * Math.sin(r.heading))
  return Math.min(1, r.speed / VIEW.fast) * (braking ? 1 : .6 * Math.abs(r.edge) + .4 * Math.min(1, slip / spray.skid))
}

function positions(count: number) {
  return new T.BufferAttribute(new Float32Array(count * 3), 3).setUsage(T.DynamicDrawUsage)
}

function grooves(race: Race) {
  const { course } = race
  let count = 0
  const rings = race.racers.map(({ id }) => {
    const start = count
    count += Math.ceil((id ? tracks.rival : tracks.player) / tracks.spacing)
    return { start, end: count, slot: start, carry: 0, x: 0, s: 0, heading: 0, joined: false }
  })
  const points = positions(count * 8)
  const geometry = new T.BufferGeometry().setAttribute('position', points)
  const indices = []
  for (let i = 0; i < points.count; i += 4) indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3)
  geometry.setIndex(indices)
  const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({
    color: 0x638fb9, opacity: .5, transparent: true, depthWrite: false, side: T.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -1,
  }))

  function pair(i: number, x: number, s: number, heading: number) {
    const sin = Math.sin(heading), cos = Math.cos(heading)
    for (let j = 0; j < 4; j++) {
      const d = (j < 2 ? -1 : 1) * tracks.skiOffset + (j % 2 - .5) * tracks.width
      const px = x + d * cos, ps = s - d * sin
      points.setXYZ(i + (j < 2 ? j : j + 2), px, course.height(ps, px) + tracks.lift, -ps)
    }
  }

  function lay(id: number, a: RacerState, b: RacerState) {
    const r = rings[id]!
    if (a.fall || b.fall || a.airborne || b.airborne || b.stumble > a.stumble) {
      r.joined = false
      r.carry = 0
      return
    }
    if (!r.joined) {
      r.x = a.x
      r.s = a.s
      r.heading = a.heading
      r.joined = true
    }
    const distance = Math.hypot(b.x - a.x, b.s - a.s)
    r.carry += distance
    while (r.carry >= tracks.spacing) {
      r.carry -= tracks.spacing
      const t = 1 - r.carry / distance
      pair(r.slot * 8, r.x, r.s, r.heading)
      r.x = lerp(a.x, b.x, t)
      r.s = lerp(a.s, b.s, t)
      r.heading = lerp(a.heading, b.heading, t)
      pair(r.slot * 8 + 2, r.x, r.s, r.heading)
      if (++r.slot === r.end) r.slot = r.start
      points.needsUpdate = true
    }
  }
  return { mesh, lay }
}

/** Soft round flakes with their own size in metres. */
function flakes(count: number) {
  const points = positions(count)
  const color = new T.BufferAttribute(new Float32Array(count * 4), 4).setUsage(T.DynamicDrawUsage)
  const size = new T.BufferAttribute(new Float32Array(count), 1).setUsage(T.DynamicDrawUsage)
  const geometry = new T.BufferGeometry().setAttribute('position', points).setAttribute('color', color).setAttribute('grain', size)
  const material = new T.PointsMaterial({ size: 1, vertexColors: true, transparent: true, depthWrite: false })
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute float grain;\nvarying float near;\n' + shader.vertexShader
      .replace('gl_PointSize = size;', 'gl_PointSize = grain * projectionMatrix[1][1];')
      // Thin out just before the lens, so powder never covers the line ahead.
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nnear = smoothstep(1.5, 5.0, -mvPosition.z);')
    shader.fragmentShader = 'varying float near;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        vec2 disc = gl_PointCoord * 2.0 - 1.0;
        diffuseColor.a *= near * smoothstep(1.0, 0.1, length(disc));
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.42, 0.65, 0.90), smoothstep(-0.5, 0.8, disc.y));
      `)
  }
  return { mesh: new T.Points(geometry, material), points, color, size }
}

/** Sideways bias of thrown snow: 1 sends it all left, the outside of a right turn. */
function outside(r: RacerState) {
  const slip = r.vx * Math.cos(r.heading) - r.vs * Math.sin(r.heading)
  return T.MathUtils.clamp(1.2 * r.edge - .5 * slip / spray.skid, -1, 1)
}

function powder(race: Race) {
  const { course } = race
  const { mesh, points, color, size } = flakes(spray.count)
  const at = points.array, rgba = color.array, sizes = size.array
  const velocity = new Float32Array(spray.count * 3)
  const age = new Float32Array(spray.count).fill(1) // share of life spent
  const cloudy = new Uint8Array(spray.count), base = new Float32Array(spray.count * 2) // size, opacity
  const emitters = race.racers.map(() => ({ fraction: 0, braking: false }))
  const random = createRng(course.length)
  let next = 0

  function advance() {
    for (let i = 0; i < spray.count; i++) {
      if (age[i]! >= 1) continue
      const kind = cloudy[i] ? spray.cloud : spray.grain
      const spent = age[i] = Math.min(1, age[i]! + STEP / kind.life)
      const slow = 1 - kind.drag * STEP
      velocity[i * 3 + 1]! -= MOTION.gravity * kind.weight * STEP
      for (let j = i * 3; j < i * 3 + 3; j++) at[j]! += (velocity[j]! *= slow) * STEP
      sizes[i] = base[i * 2]! * (1 + kind.grow * Math.sqrt(spent))
      rgba[i * 4 + 3] = base[i * 2 + 1]! * (1 - spent) ** (cloudy[i] ? 1.3 : .5)
    }
    points.needsUpdate = color.needsUpdate = size.needsUpdate = true
  }

  function emit(id: number, a: RacerState, b: RacerState, brake: boolean, lead: number, calm: boolean) {
    const emitter = emitters[id]!
    const braking = !b.fall && !b.airborne && !b.stumble && b.speed > 1 &&
      (id ? a.speed - b.speed > STEP * spray.brake : brake)
    const fell = b.falls > a.falls, landed = b.landingImpact > 0
    const burst = fell || b.stumble > a.stumble || landed || (braking && !emitter.braking)
    emitter.braking = braking
    if (b.airborne || b.finishTime !== null || lead > spray.ahead || lead < -spray.behind) return
    const speed = Math.min(1, b.speed / VIEW.fast)
    const load = edgeLoad(b, braking) * (1 - spray.ice * iciness(course.ice, b.s, b.x))
    const share = (id ? spray.rival : 1) * (calm ? spray.calm : 1)
    // A clean edge barely lifts snow. A hard, fast one throws a plume.
    const drift = calm ? 0 : spray.drift * speed * speed
    emitter.fraction += share * (fell ? spray.fallBurst : burst ? spray.burst : STEP * (spray.rate * load ** .8 + drift))
    const wake = burst ? 0 : drift / (spray.rate * load ** .8 + drift || 1)
    const lean = landed || fell ? 0 : outside(b)
    const power = burst ? 1 : .3 + .7 * Math.sqrt(load)
    const sin = Math.sin(b.heading), cos = Math.cos(b.heading)
    while (emitter.fraction >= 1) {
      emitter.fraction--
      const i = next
      next = (next + 1) % spray.count
      const drifting = random() < wake
      const cloud = drifting || random() < spray.cloudShare
      const kind = cloud ? spray.cloud : spray.grain
      const side = random() < .5 + .48 * lean ? -1 : 1
      const force = random(), rise = random()
      // Snow leaves the edges between the boots and the tails.
      const out = side * (.2 + .15 * random()), along = -.9 * random()
      // Spread each tick's snow over the ground covered, or it falls in stripes.
      const lag = random() * STEP
      const x = b.x + out * cos + along * sin - b.vx * lag, s = b.s - out * sin + along * cos - b.vs * lag
      const kick = drifting ? .5 : spray.kick * power
      const lateral = side * kick * (.3 + .9 * force), carry = drifting ? .4 : .68 + .24 * force
      at[i * 3] = x
      at[i * 3 + 1] = course.height(s, x) + (cloud ? .16 : .07)
      at[i * 3 + 2] = -s
      velocity[i * 3] = b.vx * carry + lateral * cos
      velocity[i * 3 + 1] = b.vy * carry + kick * (landed ? .12 + .3 * rise : .18 + .6 * rise)
      velocity[i * 3 + 2] = -b.vs * carry + lateral * sin
      cloudy[i] = cloud ? 1 : 0
      age[i] = .001
      sizes[i] = base[i * 2] = kind.size * (.6 + .8 * random()) * (id ? .8 : 1)
      rgba[i * 4 + 3] = base[i * 2 + 1] = kind.alpha * (drifting ? .5 : .65 + .35 * power)
      // Shaded blue snow under bright snow, so the plume shows against a white piste.
      const light = cloud ? .4 + .6 * rise : rise
      rgba[i * 4] = .42 + .58 * light
      rgba[i * 4 + 1] = .66 + .34 * light
      rgba[i * 4 + 2] = .95 + .05 * light
    }
  }
  return { mesh, advance, emit }
}

// Recycle whole metre rows. Hash the world row so backtracking restores the same details.
function ground(course: Course) {
  const mesh = new T.InstancedMesh(new T.OctahedronGeometry(), new T.MeshLambertMaterial({ flatShading: true }),
    detail.rows * detail.perRow)
  const matrix = new T.Matrix4(), tint = new T.Color()
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  let last = -Infinity
  function move(s: number) {
    const end = Math.floor(s) + detail.rows - 12
    if (last === end) return
    const start = Math.max(end - detail.rows, end > last ? last : -Infinity)
    for (let row = start; row < end; row++) {
      let hash = Math.imul(row + 1, 0x9e3779b1)
      for (let j = 0; j < detail.perRow; j++) {
        hash = (Math.imul(hash, 1664525) + 1013904223) >>> 0
        const i = wrap(row, detail.rows) * detail.perRow + j
        const ps = row + (hash & 255) / 256
        const x = course.center(ps) + (hash / 2 ** 31 - 1) * (course.halfWidth + 3)
        const radius = detail.radius * (.55 + .45 * ((hash >> 8) & 255) / 255)
        matrix.makeScale(radius, radius * .45, radius)
        matrix.setPosition(x, course.height(ps, x) + .012, -ps)
        mesh.setMatrixAt(i, matrix)
        mesh.setColorAt(i, tint.setHex(hash & 1 ? 0xd7eafa : 0xeaf5ff))
      }
    }
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true
    last = end
  }
  move(0)
  return { mesh, move }
}

export function createEffects(scene: T.Scene, race: Race) {
  const ribbons = grooves(race), sprayPool = powder(race), details = ground(race.course)
  const snowfall = flakes(e.flakes[race.course.skierClass])
  snowfall.size.array.fill(snow.size)
  const random = createRng(~race.course.length)
  const seeds = Float32Array.from({ length: snowfall.points.count * 3 }, random)
  function add(name: string, object: T.Object3D) {
    object.name = name
    object.frustumCulled = false
    scene.add(object)
  }
  add('tracks', ribbons.mesh)
  add('spray', sprayPool.mesh)
  add('detail', details.mesh)
  add('snowfall', snowfall.mesh)

  let time = 0, calm = false
  function step(previous: Race, current: Race, brake: boolean) {
    time += STEP
    if (current.phase !== 'racing') return
    sprayPool.advance()
    for (let i = 0; i < current.racers.length; i++) {
      const a = previous.racers[i]!.state, b = current.racers[i]!.state
      if (a === b) continue
      ribbons.lay(i, a, b)
      sprayPool.emit(i, a, b, brake, b.s - current.racers[0]!.state.s, calm)
    }
    details.move(current.racers[0]!.state.s)
  }

  function draw(camera: T.Vector3, reduced: boolean) {
    const { mesh, points, color } = snowfall
    calm = reduced
    mesh.visible = !reduced
    if (reduced) return
    for (let i = 0; i < points.count; i++) {
      const x = wrap(seeds[i * 3]! * snow.width + time * snow.drift - camera.x, snow.width) - snow.width / 2
      const y = wrap(seeds[i * 3 + 1]! * snow.height - time * snow.fall - camera.y, snow.height) - snow.height / 2
      const d = wrap(seeds[i * 3 + 2]! * snow.depth + camera.z, snow.depth)
      const fade = smoothstep(d, 1, 6) * (1 - smoothstep(d, snow.depth * .7, snow.depth))
      points.setXYZ(i, camera.x + x, camera.y + y, camera.z - d)
      color.setXYZW(i, .9, .97, 1, .75 * fade)
    }
    points.needsUpdate = color.needsUpdate = true
  }
  return { step, draw }
}
