import * as T from 'three'
import { EFFECTS as e, MOTION, STEP, VIEW } from './config'
import { createRng } from './rng'
import type { Course, Race, RacerState } from './types'

const { lerp, smoothstep, euclideanModulo: wrap } = T.MathUtils
const { tracks, spray, snow, streak, detail } = e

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

function flakes(count: number, size: number) {
  const points = positions(count)
  const color = new T.BufferAttribute(new Float32Array(count * 4), 4).setUsage(T.DynamicDrawUsage)
  const geometry = new T.BufferGeometry().setAttribute('position', points).setAttribute('color', color)
  const mesh = new T.Points(geometry, new T.PointsMaterial({ size, vertexColors: true, transparent: true, depthWrite: false }))
  return { mesh, points, color }
}

function powder(race: Race) {
  const { mesh, points, color } = flakes(spray.count, spray.size)
  const velocity = positions(spray.count)
  const life = new Float32Array(spray.count)
  const emitters = race.racers.map(() => ({ fraction: 0, braking: false }))
  const random = createRng(race.course.length)
  const seeds = Float32Array.from({ length: spray.count * 4 }, random)
  let next = 0
  function advance() {
    for (let i = 0; i < life.length; i++) {
      if (life[i]! <= 0) continue
      const remaining = life[i]! - STEP
      life[i] = remaining
      velocity.setY(i, velocity.getY(i) - MOTION.gravity * STEP)
      points.setXYZ(i, points.getX(i) + velocity.getX(i) * STEP,
        points.getY(i) + velocity.getY(i) * STEP, points.getZ(i) + velocity.getZ(i) * STEP)
      color.setW(i, Math.max(0, remaining / spray.life))
    }
    points.needsUpdate = color.needsUpdate = true
  }
  function emit(id: number, a: RacerState, b: RacerState, brake: boolean) {
    const emitter = emitters[id]!
    const braking = !b.fall && !b.airborne && !b.stumble && b.speed > 1 &&
      (id ? a.speed - b.speed > STEP * spray.brake && a.missed === b.missed : brake)
    const fell = b.falls > a.falls
    const burst = fell || b.stumble > a.stumble || b.landingImpact > 0 || (braking && !emitter.braking)
    emitter.braking = braking
    if (b.airborne || b.finishTime !== null) return
    const load = edgeLoad(b, braking)
    const kick = spray.kick * (burst ? 1 : .22 + .78 * load)
    emitter.fraction += fell ? spray.fallBurst : burst ? spray.burst : spray.rate * STEP * (load + .08 * b.speed / VIEW.fast)
    const sin = Math.sin(b.heading), cos = Math.cos(b.heading)
    while (emitter.fraction >= 1) {
      emitter.fraction--
      const i = next
      next = (next + 1) % spray.count
      const side = seeds[i * 4]! < .5 + .4 * b.edge ? -1 : 1
      const lateral = side * kick * (.35 + seeds[i * 4 + 1]!)
      const tail = seeds[i * 4 + 2]! * .8
      const rise = seeds[i * 4 + 3]!
      const x = b.x + side * .25 * cos - tail * sin
      const s = b.s - side * .25 * sin - tail * cos
      points.setXYZ(i, x, race.course.height(s, x) + .08, -s)
      velocity.setXYZ(i, b.vx * .36 + lateral * cos, b.vy * .36 + kick * (.25 + .75 * rise),
        -b.vs * .36 + lateral * sin)
      color.setXYZW(i, .39 + .61 * rise, .64 + .36 * rise, 1, 1)
      life[i] = spray.life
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
  const snowfall = flakes(e.flakes[race.course.skierClass], snow.size)
  const random = createRng(~race.course.length)
  const seeds = Float32Array.from({ length: snowfall.points.count * 3 }, random)
  const lines = positions(streak.count * 2)
  const wind = new T.LineSegments(new T.BufferGeometry().setAttribute('position', lines),
    new T.LineBasicMaterial({ transparent: true, depthWrite: false }))
  function add(name: string, object: T.Object3D) {
    object.name = name
    object.frustumCulled = false
    scene.add(object)
  }
  add('tracks', ribbons.mesh)
  add('spray', sprayPool.mesh)
  add('detail', details.mesh)
  add('snowfall', snowfall.mesh)
  add('streaks', wind)

  let time = 0
  function step(previous: Race, current: Race, brake: boolean) {
    time += STEP
    if (current.phase !== 'racing') return
    sprayPool.advance()
    for (let i = 0; i < current.racers.length; i++) {
      const a = previous.racers[i]!.state, b = current.racers[i]!.state
      if (a === b) continue
      ribbons.lay(i, a, b)
      sprayPool.emit(i, a, b, brake)
    }
    details.move(current.racers[0]!.state.s)
  }

  function draw(camera: T.Vector3, player: RacerState, reduced: boolean) {
    const { mesh, points, color } = snowfall
    mesh.visible = !reduced
    wind.visible = !reduced && player.speed > streak.threshold
    if (reduced) return
    for (let i = 0; i < points.count; i++) {
      const x = wrap(seeds[i * 3]! * snow.width + time * snow.drift - camera.x, snow.width) - snow.width / 2
      const y = wrap(seeds[i * 3 + 1]! * snow.height - time * snow.fall - camera.y, snow.height) - snow.height / 2
      const d = wrap(seeds[i * 3 + 2]! * snow.depth + camera.z, snow.depth)
      const fade = smoothstep(d, 1, 6) * (1 - smoothstep(d, snow.depth * .7, snow.depth))
      points.setXYZ(i, camera.x + x, camera.y + y, camera.z - d)
      color.setXYZW(i, .9, .97, 1, .75 * fade)
      if (wind.visible && i < streak.count) {
        const length = streak.length * fade / player.speed
        const px = camera.x + x * .55, py = camera.y + y * .48, pz = camera.z - d * .5
        lines.setXYZ(i * 2, px, py, pz)
        lines.setXYZ(i * 2 + 1, px - player.vx * length, py - player.vy * length, pz + player.vs * length)
      }
    }
    points.needsUpdate = color.needsUpdate = true
    if (wind.visible) {
      wind.material.opacity = streak.opacity * smoothstep(player.speed, streak.threshold, VIEW.fast)
      lines.needsUpdate = true
    }
  }
  return { step, draw }
}
