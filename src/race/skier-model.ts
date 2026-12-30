import * as T from 'three'
import { CONTACT, EFFECTS, FIGURE as f, START_PUSH, VIEW } from './config'
import type { RacerState } from './types'
import { DEFAULT_LOOK, type Look } from '../skier/look'
import { gearLook, navy, rivalGear, type GearLook } from './gear-look'
import { disposeOnce, geometry, suitMaterial } from './skier-geometry'

const { lerp, damp, smoothstep } = T.MathUtils
const down = new T.Vector3(0, -1, 0)
const across = new T.Vector3(1, 0, 0)
const axis = new T.Vector3(), delta = new T.Vector3()

// The bend guide selects one side of the circle where the two bone spheres meet.
function solve(upper: T.Mesh, lower: T.Mesh, end: T.Vector3, guide: T.Vector3, a: number, b: number) {
  axis.subVectors(end, upper.position)
  const distance = Math.max(axis.length(), 1e-6)
  axis.normalize()
  const along = (a * a - b * b + distance * distance) / (2 * distance)
  const radius = Math.sqrt(Math.max(0, a * a - along * along))
  guide.addScaledVector(axis, -guide.dot(axis)).normalize()
  lower.position.copy(upper.position).addScaledVector(axis, along).addScaledVector(guide, radius)
  upper.quaternion.setFromUnitVectors(down, delta.subVectors(lower.position, upper.position).normalize())
  lower.quaternion.setFromUnitVectors(down, delta.subVectors(end, lower.position).normalize())
}

// Two soft arcs leave the ski tracks visible through the middle.
function playerMarker(shadow: T.Mesh) {
  const radius = f.markerRadius
  const ring = new T.RingGeometry(radius - f.markerWidth / 2, radius + f.markerWidth / 2, 48, 2)
  const positions = ring.getAttribute('position')
  const rgba = []
  for (let i = 0; i < positions.count; i++) {
    const x = Math.abs(positions.getX(i)), y = positions.getY(i)
    const middle = Math.abs(Math.hypot(x, y) - radius) < .001
    rgba.push(1, 1, 1, middle ? smoothstep(x, EFFECTS.tracks.skiOffset + EFFECTS.tracks.width, radius * .7) : 0)
  }
  ring.setAttribute('color', new T.Float32BufferAttribute(rgba, 4))
  const marker = new T.Mesh(ring, new T.MeshBasicMaterial({ color: 0xff914d, vertexColors: true,
    transparent: true, fog: false, depthWrite: false }))
  marker.name = 'player-marker'
  marker.scale.divide(shadow.scale)
  shadow.add(marker)
  return marker
}

export function skier(id: number, look: GearLook = gearLook(), cache?: Map<string, T.BufferGeometry>,
  face: Look = DEFAULT_LOOK, bare = false) {
  if (id) look = rivalGear
  const root = new T.Group(), hips = new T.Group()
  root.add(hips)
  hips.name = 'hips'
  const parts = geometry(look, cache, face, bare)
  const material = suitMaterial(id, look)
  disposeOnce(material)
  function mesh(key: keyof typeof parts, parent: T.Object3D = hips) {
    const part = new T.Mesh(parts[key], material)
    part.name = key
    parent.add(part)
    return part
  }
  const pelvis = mesh('pelvis'), body = mesh('torso')
  const head = mesh('head', body), helmet = bare ? undefined : mesh('helmet', body)
  if (helmet) helmet.position.y = f.neck
  head.position.y = f.neck
  const limbs = [-1, 1].map(side => {
    const glove = mesh('glove')
    glove.scale.x = side
    const arm = mesh('arm'), sleeve = mesh('sleeve'), thigh = mesh('thigh'), shin = mesh('shin')
    for (const part of [arm, sleeve, thigh, shin]) part.scale.x = side
    return { side, glove, arm, sleeve, ski: mesh('ski'), thigh, shin }
  })
  const shadow = new T.Mesh(parts.shadow,
    new T.MeshBasicMaterial({ color: navy, fog: false, transparent: true, opacity: .22, depthWrite: false }))
  disposeOnce(shadow.material)
  shadow.scale.set(.58, 1.13, 1)
  const marker = id ? undefined : playerMarker(shadow)
  function setOverlap(overlap: boolean) {
    if (material.transparent === overlap) return
    material.transparent = overlap
    material.opacity = overlap ? .32 : 1
    material.depthWrite = !overlap
    material.needsUpdate = true
    shadow.material.opacity = overlap ? .07 : .22
  }

  const guide = new T.Vector3(), ankle = new T.Vector3(), target = new T.Vector3()
  const inverse = new T.Quaternion(), up = new T.Vector3()
  let motion = 0, edging = 0, crouch = 0, wedge = 0, flight = 0, bump = 0, shake = 0
  function pose(a: RacerState, b: RacerState, alpha: number, dt: number, reduced: boolean) {
    const speed = lerp(a.speed, b.speed, alpha)
    const blend = (value: number, goal: number) => damp(value, goal, VIEW.flex, dt)
    motion = blend(motion, smoothstep(speed, 0, f.glideSpeed))
    edging = blend(edging, lerp(a.edge, b.edge, alpha) * smoothstep(speed, 0, f.edgeSpeed))
    flight = blend(flight, lerp(+a.airborne, +b.airborne, alpha))
    wedge = blend(wedge, b.fall || b.stumble ? 0 : lerp(+a.lastInput.brake, +b.lastInput.brake, alpha))
    crouch = blend(crouch, lerp(+a.tucking, +b.tucking, alpha))
    bump = blend(bump, Math.min(VIEW.bumpCrouch, Math.abs(a.vy - b.vy) * f.bump))
    shake = blend(shake, Math.min(1, b.stumble / f.stumble))

    const time = b.fall ? lerp(a.fall?.time ?? 0, b.fall.time, alpha) : 0
    const rise = b.fall ? smoothstep(time, b.fall.duration - CONTACT.rise, b.fall.duration) : 0
    articulate(time, rise, lerp(a.elapsed, b.elapsed, alpha), reduced, !b.fall)
  }

  // Double-pole off the line while the start push lasts.
  function launch(elapsed: number, reduced: boolean) {
    const { duration, strokes } = START_PUSH
    const weight = smoothstep(elapsed, 0, duration / 10) * (1 - smoothstep(elapsed, duration * .85, duration))
    return { drive: weight * (reduced ? f.driveCalm : 1),
      stroke: (1 - Math.cos(2 * Math.PI * strokes * elapsed / duration)) / 2 }
  }

  function articulate(time: number, rise: number, elapsed: number, reduced: boolean, upright = false) {
    const { drive, stroke } = upright ? launch(elapsed, reduced) : { drive: 0, stroke: 0 }
    const roll = smoothstep(time, 0, CONTACT.tumble)
    const plant = smoothstep(rise, f.plant[0], f.plant[1]) * (1 - smoothstep(rise, f.plant[2], f.plant[3]))
    const prone = roll * (1 - rise), push = Math.sin(Math.PI * rise)
    if (marker) marker.material.opacity = f.markerOpacity * (1 - prone)
    const kick = reduced ? 0 : Math.sin(Math.PI * roll)
    const spin = reduced ? 0 : 2 * Math.PI * roll
    const sway = reduced ? 0 : shake * Math.sin(elapsed * f.windmill)
    const brake = wedge * (1 - flight), tuck = crouch * (1 - flight) * (1 - brake) * (1 - drive)
    const edge = edging * (1 - flight) * (1 - brake)
    const glide = Math.max(motion, flight, brake, crouch, Math.abs(edge))
    const height = lerp(f.stand, f.glide, glide) - Math.max((f.glide - f.tuck) * tuck,
      VIEW.airCrouch * flight, bump, VIEW.bumpCrouch * shake) - f.hipDrop * Math.abs(edge) - f.driveDip * drive * stroke
    const back = lerp(lerp(f.setback * glide, f.tuckBack, tuck), f.brakeBack, brake)
    const pitch = lerp(lerp(f.glidePitch * glide, f.tuckPitch, tuck), f.airPitch, flight) + f.drivePitch * drive * stroke

    hips.rotation.set(-spin - Math.PI / 2 * prone, kick * VIEW.twist, 0, 'YXZ')
    hips.position.set(f.lean * edge * (1 - prone), lerp(height, f.prone, prone) + kick * VIEW.tumbleLift,
      back * (1 - prone))
    inverse.copy(hips.quaternion).invert()
    up.set(0, 1, 0).applyQuaternion(inverse)
    pelvis.rotation.z = -edge * f.hipDrop / f.hip * (1 - prone)
    body.rotation.set(-pitch * (1 - prone) - push * f.glidePitch, f.sideRoll * push * prone,
      (edge * f.counter + sway * VIEW.wobble) * (1 - prone), 'ZXY')
    head.rotation.x = -body.rotation.x * f.headLift
    if (helmet) helmet.rotation.x = head.rotation.x

    const tilt = -kick * Math.sin(spin) * VIEW.twist * (1 - roll)
    for (const { side, ski, thigh, shin } of limbs) {
      const bank = (side * f.brakeRoll * brake - edge * VIEW.lean) * (1 - prone)
      const yaw = side * lerp(f.wedge * brake, VIEW.splay, prone)
      const width = EFFECTS.tracks.skiOffset + f.spread * brake
      const lift = f.skiEdge * Math.abs(Math.sin(bank))
      ski.rotation.set(tilt, yaw, bank, 'YXZ')
      ankle.set(0, f.ankle, 0).applyQuaternion(ski.quaternion)
      ankle.x += side * width - f.lean * edge
      ankle.y += lift - height
      ankle.z -= back
      target.fromArray(f.proneAnkle)
      target.x *= side
      ankle.lerp(target, prone)
      ankle.y += f.push * push * (side > 0 ? 1 : .5)
      ski.quaternion.premultiply(inverse)
      ski.position.set(0, -f.ankle, 0).applyQuaternion(ski.quaternion).add(ankle)
      thigh.position.set(side * f.hip, 0, 0).applyQuaternion(pelvis.quaternion)
      solve(thigh, shin, ankle, guide.set(edge * f.kneeDrive, 0, -1), f.thigh, f.shin)

      // Lift the whole chain when a ski end or knee reaches the snow.
      if (prone) hips.position.y = Math.max(hips.position.y, f.knee - shin.position.dot(up),
        lift + f.skiReach * Math.abs(Math.sin(tilt)) - ski.position.dot(up))
    }

    for (const { side, arm, sleeve, glove } of limbs) {
      arm.position.set(side * f.shoulder, f.shoulderHeight, 0).applyQuaternion(body.quaternion)
      const swing = side * f.swing * (sway + kick * Math.cos(time * VIEW.flail)) * (1 - prone)
      glove.position.fromArray(f.standHand).lerp(target.fromArray(f.glideHand), glide)
        .lerp(target.fromArray(f.tuckHand), tuck)
        .lerp(target.fromArray(f.airHand), flight)
        .lerp(target.fromArray(f.reachHand).lerp(delta.fromArray(f.driveHand), stroke), drive)
      glove.position.x *= side
      target.fromArray(f.proneHand)
      target.x *= side
      glove.position.lerp(target.sub(arm.position), prone).applyAxisAngle(across, swing).add(arm.position)
      if (plant) {
        target.fromArray(f.plantHand)
        target.x *= side
        target.y -= hips.position.y
        glove.position.lerp(target.applyQuaternion(inverse), plant)
      }
      delta.subVectors(glove.position, arm.position).clampLength(0, f.upperArm + f.forearm - .002)
      glove.position.copy(arm.position).add(delta)
      guide.set(side * lerp(.65, .15, tuck), -lerp(.45, 1, tuck), 1 - tuck)
        .lerp(target.set(side * .3, -1, .25), prone).applyAxisAngle(across, swing)
      solve(arm, sleeve, glove.position, guide, f.upperArm, f.forearm)
      const reach = T.MathUtils.clamp((hips.position.y + glove.position.dot(up) - f.basket) / f.pole, 0, 1)
      const angle = Math.max(lerp(lerp(f.polePitch * glide, f.tuckPolePitch, tuck),
        lerp(f.reachPole, f.drivePole, stroke), drive), Math.acos(reach))
      glove.rotation.set(-angle, side * lerp(f.poleYaw, f.tuckPoleYaw, tuck), 0, 'YXZ')
      glove.quaternion.premultiply(inverse)

      if (prone) hips.position.y = Math.max(hips.position.y, f.glove - glove.position.dot(up),
        f.glove - sleeve.position.dot(up))
    }
  }
  articulate(0, 0, 0, false)
  return { root, body, shadow, marker, pose, setOverlap }
}
