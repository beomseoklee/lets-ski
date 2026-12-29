import * as T from 'three'
import type { RaceTextures } from './art'
import { OPPONENTS, START_SPACING, VIEW as v } from './config'
import { createEffects } from './effects'
import { landscape, skier } from './models'
import type { Race } from './types'

export interface RaceScene {
  step?(previous: Race, current: Race, brake: boolean): void
  resize(): void
  draw(previous: Race, current: Race, alpha: number, dt: number): void
  dispose(): void
}

export function createScene(host: HTMLElement, race: Race, textures?: RaceTextures): RaceScene {
  const renderer = new T.WebGLRenderer({ antialias: true })
  const scene = new T.Scene()
  function dispose() {
    scene.traverse(object => {
      if (!(object instanceof T.Mesh || object instanceof T.Points || object instanceof T.Line)) return
      if (object instanceof T.InstancedMesh) object.dispose()
      object.geometry.dispose()
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        // Texture lifetime belongs to mountRace, including maps shared by meshes.
        material.dispose()
      }
    })
    renderer.domElement.remove()
    renderer.dispose()
    renderer.forceContextLoss()
  }

  try {
    host.prepend(renderer.domElement)
    const { markGate, horizon, drawDistance } = landscape(scene, race.course, textures)
    const effects = createEffects(scene, race)
    const { course } = race
    const camera = new T.PerspectiveCamera(undefined, 1, .1, v.far)
    scene.add(camera)
    camera.position.x = race.racers[0]!.state.x
    camera.rotation.order = 'YXZ'
    let boost = 0
    const models = race.racers.map(({ id }) => {
      const model = skier(id)
      model.shadow.name = 'shadow-' + id
      model.root.name = 'skier-' + id
      scene.add(model.root, model.shadow)
      return { ...model, bounds: new T.Box3() }
    })
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const projection = new T.Matrix4()
    // Project the skier silhouettes in world coordinates, ignoring depth for overlap.
    function updateOverlap(current: Race) {
      camera.updateMatrix()
      projection.copy(camera.matrix).invert().premultiply(camera.projectionMatrix)
      for (let i = 0; i < models.length; i++) {
        const { root, bounds, setOverlap } = models[i]!
        const { x, y, z } = root.position
        bounds.min.set(x - .55, y, z - .55)
        bounds.max.set(x + .55, y + 2, z + .55)
        bounds.applyMatrix4(projection)
        bounds.min.z = bounds.max.z = 0
        const protectedSkier = current.racers[i]!.state.protection > 0
        setOverlap(protectedSkier || i > 0 && z < camera.position.z && bounds.intersectsBox(models[0]!.bounds))
      }
    }
    const lerp = T.MathUtils.lerp
    function resize() {
      const width = Math.max(1, host.clientWidth)
      const height = Math.max(1, host.clientHeight)
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    }

    const normal = new T.Vector3(), right = new T.Vector3(), back = new T.Vector3()
    const basis = new T.Matrix4()
    const face = new T.Vector3(0, 0, 1)
    const { damp, degToRad, smoothstep } = T.MathUtils

    function draw(previous: Race, current: Race, alpha: number, dt: number) {
      const player = models[0]!.root.position
      for (let i = 0; i < models.length; i++) {
        const { root, body, shadow, crouch, pose } = models[i]!
        const a = previous.racers[i]!.state
        const b = current.racers[i]!.state
        const edge = lerp(a.edge, b.edge, alpha)
        const tuck = lerp(+a.tucking, +b.tucking, alpha)
        root.visible = shadow.visible = b.finishTime === null && !b.dnf
        const shake = Math.min(1, lerp(a.stumble, b.stumble, alpha) * 5)
        const s = lerp(a.s, b.s, alpha)
        const x = lerp(a.x, b.x, alpha)
        const heading = lerp(a.heading, b.heading, alpha)
        const { y, ds, dx } = course.surface(s, x)
        const air = a.airborne || b.airborne
        root.position.set(x, air ? Math.max(y, lerp(a.y, b.y, alpha)) : y, -s)
        normal.set(-dx, 1, ds).normalize()
        shadow.position.set(x, y + .035, -s)
        shadow.quaternion.setFromUnitVectors(face, normal)
        const sin = Math.sin(heading), cos = Math.cos(heading)
        const grade = air ? b.vy / Math.max(1, Math.hypot(b.vs, b.vx)) : ds * cos + dx * sin
        back.set(-sin, -grade, cos).normalize()
        right.crossVectors(normal, back).normalize()
        normal.crossVectors(back, right)
        root.quaternion.setFromRotationMatrix(basis.makeBasis(right, normal, back))
        const wobble = reducedMotion?.matches ? 0 : v.wobble * Math.max(shake, b.missSlow) * Math.sin(b.elapsed * v.flail)
        const lean = edge * Math.min(v.lean, b.speed / v.fast)
        body.rotation.z = wobble - lean - right.y
        body.rotation.x = -Math.atan(grade) * .75 - .23 - tuck * .84 - (air ? .42 : 0)
        const flex = air ? v.airCrouch : Math.min(v.bumpCrouch, Math.abs(a.vy - b.vy) * .2)
        crouch(damp(body.position.y, .78 - tuck * .13 - shake * .24 - flex, v.flex, dt))
        const fall = b.fall && { ...b.fall, time: lerp(a.fall?.time ?? 0, b.fall.time, alpha) }
        pose(fall, wobble, !!reducedMotion?.matches)
      }
      const state = current.racers[0]!.state
      markGate(state.nextGate)

      const s = -player.z
      drawDistance(s)
      const start = 1 - smoothstep(s, 0, v.launch)
      // Aim down the long profile, ignoring individual bumps and landings.
      const grade = (course.elevation(s) - course.elevation(s + v.pitchLook)) / v.pitchLook
      // Shift the lens down on steep faces so verticals converge less at the edges.
      const slope = T.MathUtils.radToDeg(Math.atan(grade))
      const steep = T.MathUtils.inverseLerp(v.shallow, v.steep, slope)
      const shift = steep * v.shift
      const pitch = degToRad(slope + v.tilt - steep * v.correction)
      const speed = Math.min(1, state.speed / v.fast)
      boost = reducedMotion?.matches ? 0 : damp(boost, v.boost * speed, v.viewResponse, dt)
      const halfFov = Math.atan(Math.tan(pitch) / (1 - 2 * (v.horizon + shift))) + degToRad(boost / 2)
      camera.rotation.x = -pitch
      camera.fov = T.MathUtils.radToDeg(2 * halfFov)
      camera.setViewOffset(camera.aspect, 1, 0, shift, camera.aspect, 1)

      // Back-project the ski contact point so zoom and pitch keep the same framing.
      const lanes = (OPPONENTS * START_SPACING + v.startMargin) / camera.aspect
      const height = v.halfHeight + Math.max(0, lanes - v.halfHeight) * start
      const depth = height / Math.tan(halfFov)
      const lift = height * (2 * (v.feet + shift) - 1)
      const distance = depth * Math.cos(pitch) - lift * Math.sin(pitch)
      const bend = (course.center(s + v.look) - course.center(s)) / v.look * (1 - start)
      const pos = camera.position
      const trail = player.x - bend * distance
      pos.x = trail + T.MathUtils.clamp(damp(pos.x - trail, 0, v.follow, dt), -v.lateralLag, v.lateralLag)
      pos.z = player.z + distance
      pos.y = player.y + depth * Math.sin(pitch) + lift * Math.cos(pitch)
      camera.rotation.y = damp(camera.rotation.y, -Math.atan(bend), v.follow, dt)
      camera.rotation.z = reducedMotion?.matches ? 0 :
        damp(camera.rotation.z, -state.edge * speed * degToRad(v.roll), v.viewResponse, dt)
      horizon.position.copy(pos)
      horizon.rotation.y = camera.rotation.y * (textures?.backdrop ? .5 : 1)
      effects.draw(pos, state, !!reducedMotion?.matches)
      updateOverlap(current)
      renderer.render(scene, camera)
    }
    return { resize, draw, step: effects.step, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}
