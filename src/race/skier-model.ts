import * as T from 'three'
import { CONTACT, EFFECTS, FIGURE as f, VIEW } from './config'
import type { RacerState } from './types'

const { lerp, damp, smoothstep } = T.MathUtils
const suits = [0xf0201a, 0x0958d4, 0x388646, 0xf2b90c, 0x7135be, 0x07889c, 0x80542e, 0xce318e]
const navy = 0x142846, snow = 0xf5fcff, steel = 0xa3b5ce
const jacket = -1, trousers = -2, deck = -3, boot = -4

// Negative red values select a bib-specific colour before vertex interpolation.
function suitMaterial(id: number) {
  const suit = suits[id]!
  const palette = (id ? [suit, suit, navy, navy] : [suit, 0x1f2f5e, suit, snow]).map(hex => new T.Color(hex))
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: .64, fog: false })
  material.onBeforeCompile = shader => {
    shader.uniforms.kit = { value: palette }
    shader.vertexShader = 'uniform vec3 kit[4];\n' + shader.vertexShader.replace('#include <color_vertex>',
      '#include <color_vertex>\nif (color.r < 0.0) vColor.rgb = kit[int(-color.r) - 1];')
  }
  return material
}

type Ring = [height: number, radius: number, depth?: number, offset?: number]

// Join elliptical cross sections directly into one indexed mesh per moving part.
function builder() {
  const points: number[] = [], colors: number[] = [], indices: number[] = []
  const tint = new T.Color()
  function surface(rows: number, sides: number, point: (row: number, angle: number) => [number, number, number, number]) {
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < sides; j++) {
        const [x, y, z, color] = point(i, j * 2 * Math.PI / sides)
        const a = points.length / 3, b = a + (j + 1 === sides ? 1 - sides : 1)
        points.push(x, y, z)
        if (color < 0) colors.push(color, 0, 0)
        else tint.setHex(color).toArray(colors, colors.length)
        if (i) indices.push(a - sides, b - sides, a, a, b - sides, b)
      }
    }
  }
  function lathe(color: number, rings: Ring[], sides = 12, curve = 0) {
    surface(rings.length, sides, (i, angle) => {
      const [y, r, d = r, z = 0] = rings[i]!
      return [r * Math.sin(angle), y + curve * Math.sin(angle) ** 2, z + d * Math.cos(angle), color]
    })
  }
  function ball(color: number, x: number, y: number, z: number, w: number, h: number, d: number, sides = 10) {
    const steps = sides / 2
    surface(steps + 1, sides, (i, angle) => {
      const a = Math.PI * (i / steps - .5), r = Math.cos(a)
      return [x + w * r * Math.sin(angle), y + h * Math.sin(a), z + d * r * Math.cos(angle), color]
    })
  }
  return { lathe, ball, surface, points, colors, indices }
}

function shape(build: (tools: ReturnType<typeof builder>) => void) {
  const tools = builder()
  build(tools)
  const { points, colors, indices } = tools
  const geometry = new T.BufferGeometry()
  geometry.setIndex(indices)
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  return geometry
}

function limb(color: number, length: number, top: number, end: number) {
  return shape(({ lathe }) => {
    const rings: Ring[] = [[-length * .78, end * 1.04], [-length * .32, top * 1.03]]
    for (let i = 0; i <= 4; i++) {
      const angle = i * Math.PI / 8
      rings.unshift([-length - end * Math.sin(angle), end * Math.cos(angle)])
      rings.push([top * Math.sin(angle), top * Math.cos(angle)])
    }
    lathe(color, rings, 14)
  })
}

function shapes() {
  const pelvis = shape(({ ball }) => ball(trousers, 0, 0, .015, .207, .135, .157, 16))
  const torso = shape(({ lathe }) => {
    lathe(jacket, [[-.055, 0], [-.048, .175, .132], [-.01, .211, .16], [.085, .205, .15],
      [.17, .19, .14], [.29, .214, .16], [.39, .226, .166], [.46, .235, .146],
      [.505, .205, .119], [.54, .108, .088], [.54, 0]], 20)
    lathe(snow, [[.305, .213, .158], [.316, .227, .166], [.373, .237, .171], [.388, .224, .156]], 20, .048)
    lathe(trousers, [[-.05, .17, .13], [-.028, .211, .16], [-.005, .214, .162], [.004, .207, .15]], 16)
    lathe(navy, [[.48, .107], [.51, .136, .132], [.572, .123, .114], [.583, .099], [.57, 0]], 16)
  })
  const helmet = shape(({ lathe, ball, surface }) => {
    ball(0xe99b71, 0, .085, -.058, .087, .093, .082, 14)
    lathe(trousers, [[.025, 0], [.049, .072, .079, .041], [.07, .105, .115, .026], [.12, .117, .135, .009],
      [.166, .114, .13], [.207, .089, .105], [.233, .051, .06], [.244, 0]], 20)
    for (const side of [-1, 1]) ball(navy, side * .096, .078, .006, .025, .062, .056)
    lathe(deck, [[.092, .111, .128, .017], [.097, .12, .139, .017],
      [.13, .122, .14, .01], [.136, .116, .132, .01]], 20, .009)
    // A convex visor wraps from temple to temple, rising over the nose.
    const rim = [navy, 0x0474aa, 0x20cbff, 0xa0f9ff, navy]
    surface(rim.length, 24, (i, angle) => {
      const front = Math.max(0, -Math.cos(angle))
      const r = Math.sin(i * Math.PI / 4)
      return [(.114 + .014 * r) * Math.sin(angle), .075 + i * .019 + .018 * front ** 12,
        Math.cos(angle) * (.13 + r * .024) - .08 * Math.max(0, Math.cos(angle)), rim[i]!]
    })
  })
  const ski = shape(({ surface, lathe, ball }) => {
    // From shovel to tail: lengthwise station, half width, base lift.
    const sections = [
      [-1.04, 0, .148], [-1.032, .036, .115], [-1.01, .057, .079], [-.97, .068, .043],
      [-.92, .072, .018], [-.85, .071, .004], [-.76, .068, 0], [-.5, .058, 0],
      [-.2, .05, 0], [.08, .046, 0], [.38, .05, 0], [.67, .061, 0],
      [.75, .064, 0], [.81, .062, .004], [.84, .05, .014], [.85, 0, .021],
    ] as const
    surface(sections.length, 10, (i, angle) => {
      const [z, w, y] = sections[i]!
      const c = Math.cos(angle)
      const color = c > .5 ? navy : i === 3 || i === 12 ? snow : deck
      return [w * Math.sin(angle), y + .012 * (1 - Math.tanh(3 * c)), z, color]
    })
    ball(navy, 0, .039, -.026, .07, .024, .226)
    for (const z of [-.191, .134]) ball(steel, 0, .069, z, .068, .047, .052)
    lathe(navy, [[.041, 0], [.047, .072, .184, -.035], [.074, .076, .183, -.035], [.084, .063, .153, -.035]])
    lathe(boot, [[.063, .07, .17, -.038], [.102, .077, .167, -.04], [.122, .074, .153, -.047],
      [.158, .073, .103, -.008], [.21, .076, .094, -.013], [.27, .084, .095, -.031], [.28, .065, .072, -.031]])
    for (const y of [.173, .237]) lathe(steel, [[y - .012, .072, .087, -.02],
      [y, .086, .102, -.02], [y + .012, .073, .089, -.02]], 10)
  })
  const glove = shape(({ lathe, ball, surface }) => {
    lathe(steel, [[-f.pole, 0], [-f.pole + .036, .007], [-.052, .011]], 8)
    ball(jacket, 0, .081 - f.pole, 0, .049, .012, .049)
    lathe(navy, [[-.11, .013], [-.092, .023], [.09, .021], [.104, 0]], 8)
    ball(navy, 0, 0, .014, .065, .083, .068, 12)
    ball(steel, -.046, .023, -.019, .032, .046, .033, 8)
    surface(13, 6, (i, angle) => {
      const a = i * Math.PI / 6, r = .078 + .008 * Math.cos(angle)
      return [.008 * Math.sin(angle), r * Math.sin(a), .045 + r * Math.cos(a), navy]
    })
  })
  return {
    torso, helmet, pelvis, ski, glove,
    thigh: limb(trousers, f.thigh, .111, .088), shin: limb(trousers, f.shin, .09, .071),
    arm: limb(jacket, f.upperArm, .093, .073), sleeve: limb(jacket, f.forearm, .075, .054),
    shadow: new T.CircleGeometry(1, 16),
  }
}

type Shapes = ReturnType<typeof shapes>
let shared: Shapes | undefined

// Scene teardown visits shared resources once per mesh.
function disposeOnce(resource: T.BufferGeometry | T.Material) {
  const dispose = resource.dispose.bind(resource)
  resource.dispose = () => {
    resource.dispose = () => {}
    dispose()
  }
}

function geometry() {
  if (!shared) {
    shared = shapes()
    for (const part of Object.values(shared)) disposeOnce(part)
    shared.pelvis.addEventListener('dispose', () => { shared = undefined })
  }
  return shared
}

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

export function skier(id: number) {
  const root = new T.Group(), hips = new T.Group()
  root.add(hips)
  hips.name = 'hips'
  const parts = geometry()
  const material = suitMaterial(id)
  disposeOnce(material)
  function mesh(key: keyof Shapes, parent: T.Object3D = hips) {
    const part = new T.Mesh(parts[key], material)
    part.name = key
    parent.add(part)
    return part
  }
  const pelvis = mesh('pelvis'), body = mesh('torso')
  const head = mesh('helmet', body)
  head.position.y = f.neck
  const limbs = [-1, 1].map(side => {
    const glove = mesh('glove')
    glove.scale.x = side
    return { side, glove, arm: mesh('arm'), sleeve: mesh('sleeve'), ski: mesh('ski'),
      thigh: mesh('thigh'), shin: mesh('shin') }
  })
  const shadow = new T.Mesh(parts.shadow,
    new T.MeshBasicMaterial({ color: navy, fog: false, transparent: true, opacity: .22, depthWrite: false }))
  disposeOnce(shadow.material)
  shadow.scale.set(.58, 1.13, 1)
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
    shake = blend(shake, Math.min(1, Math.max(b.stumble / f.stumble, b.missSlow)))

    const time = b.fall ? lerp(a.fall?.time ?? 0, b.fall.time, alpha) : 0
    const rise = b.fall ? smoothstep(time, b.fall.duration - CONTACT.rise, b.fall.duration) : 0
    articulate(time, rise, lerp(a.elapsed, b.elapsed, alpha), reduced)
  }

  function articulate(time: number, rise: number, elapsed: number, reduced: boolean) {
    const roll = smoothstep(time, 0, CONTACT.tumble)
    const plant = smoothstep(rise, f.plant[0], f.plant[1]) * (1 - smoothstep(rise, f.plant[2], f.plant[3]))
    const prone = roll * (1 - rise), push = Math.sin(Math.PI * rise)
    const kick = reduced ? 0 : Math.sin(Math.PI * roll)
    const spin = reduced ? 0 : 2 * Math.PI * roll
    const sway = reduced ? 0 : shake * Math.sin(elapsed * f.windmill)
    const brake = wedge * (1 - flight), tuck = crouch * (1 - flight) * (1 - brake)
    const edge = edging * (1 - flight) * (1 - brake)
    const glide = Math.max(motion, flight, brake, crouch, Math.abs(edge))
    const height = lerp(f.stand, f.glide, glide) - Math.max((f.glide - f.tuck) * tuck,
      VIEW.airCrouch * flight, bump, VIEW.bumpCrouch * shake) - f.hipDrop * Math.abs(edge)
    const back = lerp(lerp(f.setback * glide, f.tuckBack, tuck), f.brakeBack, brake)
    const pitch = lerp(lerp(f.glidePitch * glide, f.tuckPitch, tuck), f.airPitch, flight)

    hips.rotation.set(-spin - Math.PI / 2 * prone, kick * VIEW.twist, 0, 'YXZ')
    hips.position.set(f.lean * edge * (1 - prone), lerp(height, f.prone, prone) + kick * VIEW.tumbleLift,
      back * (1 - prone))
    inverse.copy(hips.quaternion).invert()
    up.set(0, 1, 0).applyQuaternion(inverse)
    pelvis.rotation.z = -edge * f.hipDrop / f.hip * (1 - prone)
    body.rotation.set(-pitch * (1 - prone) - push * f.glidePitch, f.sideRoll * push * prone,
      (edge * f.counter + sway * VIEW.wobble) * (1 - prone), 'ZXY')
    head.rotation.x = -body.rotation.x * f.headLift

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
      glove.position.fromArray(f.glideHand).lerp(target.fromArray(f.tuckHand), tuck)
        .lerp(target.fromArray(f.airHand), flight)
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
      guide.set(side * .65, -lerp(.45, 1, tuck), 1)
        .lerp(target.set(side * .3, -1, .25), prone).applyAxisAngle(across, swing)
      solve(arm, sleeve, glove.position, guide, f.upperArm, f.forearm)
      const reach = T.MathUtils.clamp((hips.position.y + glove.position.dot(up) - f.basket) / f.pole, 0, 1)
      const angle = Math.max(lerp(f.polePitch, f.tuckPolePitch, tuck), Math.acos(reach))
      glove.rotation.set(-angle, side * lerp(f.poleYaw, f.tuckPoleYaw, tuck), 0, 'YXZ')
      glove.quaternion.premultiply(inverse)

      if (prone) hips.position.y = Math.max(hips.position.y, f.glove - glove.position.dot(up),
        f.glove - sleeve.position.dot(up))
    }
  }
  articulate(0, 0, 0, false)
  return { root, body, shadow, pose, setOverlap }
}
