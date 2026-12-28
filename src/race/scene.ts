import * as T from 'three'
import type { RaceTextures } from './art'
import { OPPONENTS, START_SPACING } from './config'
import { landscape, skier } from './models'
import type { Race } from './types'

export interface RaceScene {
  resize(): void
  draw(previous: Race, current: Race, alpha: number, dt: number): void
  dispose(): void
}

export function createScene(host: HTMLElement, race: Race, textures?: RaceTextures): RaceScene {
  const renderer = new T.WebGLRenderer({ antialias: true })
  const scene = new T.Scene()
  function dispose() {
    scene.traverse(object => {
      if (!(object instanceof T.Mesh)) return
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
    const { slope, highlight, horizon } = landscape(scene, race.course, textures)
    const camera = new T.PerspectiveCamera(55, 1, .1, race.course.length + 300)
    // The entire piste, including the camera, pitches downhill. In its
    // local frame forward is -Z, so +X (positive steer) is screen right.
    slope.add(camera)
    camera.position.set(race.racers[0]!.state.x, 4.3, 7.5)
    camera.rotation.x = -.235
    const models = race.racers.map(({ id }) => {
      const model = skier(id)
      model.root.name = 'skier-' + id
      slope.add(model.root)
      return { ...model, bounds: new T.Box3() }
    })
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const projection = new T.Matrix4()
    // Project the skier silhouettes in slope coordinates, ignoring depth for overlap.
    function updateOverlap() {
      camera.updateMatrix()
      projection.copy(camera.matrix).invert().premultiply(camera.projectionMatrix)
      for (let i = 0; i < models.length; i++) {
        const { root, bounds, setOverlap } = models[i]!
        const { x, z } = root.position
        bounds.min.set(x - .55, 0, z - .55)
        bounds.max.set(x + .55, 2, z + .55)
        bounds.applyMatrix4(projection)
        bounds.min.z = bounds.max.z = 0
        if (i) setOverlap(z < camera.position.z && bounds.intersectsBox(models[0]!.bounds))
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

    function draw(previous: Race, current: Race, alpha: number, dt: number) {
      const player = models[0]!.root.position
      for (let i = 0; i < models.length; i++) {
        const { root, body } = models[i]!
        const a = previous.racers[i]!.state
        const b = current.racers[i]!.state
        const edge = lerp(a.edge, b.edge, alpha)
        const tuck = lerp(+a.tucking, +b.tucking, alpha)
        const fall = Math.min(1, lerp(a.stumble, b.stumble, alpha) * 5)
        const s = lerp(a.s, b.s, alpha)
        root.position.set(lerp(a.x, b.x, alpha), 0, -s)
        const wobble = b.missSlow && !reducedMotion?.matches ? .38 * Math.sin(b.elapsed * 22) : 0
        root.rotation.y = -edge * .44
        body.rotation.z = wobble - edge * .52 + fall * (1 + .35 * Math.sin(b.elapsed * 28))
        body.rotation.x = -.23 - tuck * .84
        body.position.y = .78 - tuck * .13 - fall * .24
      }
      const state = current.racers[0]!.state
      const gate = race.course.gates[state.nextGate]
      highlight.visible = !!gate
      if (gate) highlight.position.set(gate.x, 0, -gate.s)
      horizon.position.z = player.z
      camera.position.x = T.MathUtils.damp(camera.position.x, player.x, 6, dt)
      // Leave room for the opposite outer lane even when the player starts at an edge.
      const startDistance = (OPPONENTS * START_SPACING + 2) / (camera.aspect * Math.tan(T.MathUtils.degToRad(55 / 2)))
      const back = Math.max(0, startDistance - 7.5) * (1 - T.MathUtils.smoothstep(state.s, 0, 24))
      camera.position.z = player.z + 7.5 + back
      camera.position.y = 4.3 + back * .45
      if (textures?.backdrop) horizon.position.copy(camera.position)
      const fov = T.MathUtils.damp(camera.fov, 55 + state.speed * .22, 4, dt)
      if (Math.abs(fov - camera.fov) > .001) {
        camera.fov = fov
        camera.updateProjectionMatrix()
      }
      updateOverlap()
      renderer.render(scene, camera)
    }
    return { resize, draw, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}
