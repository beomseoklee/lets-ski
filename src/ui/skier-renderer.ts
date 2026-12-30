import * as T from 'three'
import type { Look } from '../skier/look'
import type { EquipmentSlot, Skier } from '../skier'
import { gearLook } from '../race/gear-look'
import { skier } from '../race/skier-model'
import { SHOWCASE } from '../race/config'

const CARD = { height: .77, span: 2.34, pitch: 1.08, angle: .68 }
const PORTRAIT = { height: 1.56, span: .46, pitch: .12, angle: -.38 }

/** Draws racers side by side, left to right. Racer 0 wears the player's gear. */
export function createSkierRenderer(canvas: HTMLCanvasElement, racers = [0], faces: (Look | undefined)[] = []) {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, .1, 12)
  const light = new T.DirectionalLight(0xfff6ea, 2.15)
  light.position.set(-3, 5, -4)
  const disc = new T.Mesh(new T.CylinderGeometry(1.1, 1.07, .08, 64),
    new T.MeshStandardMaterial({ color: 0xe1f3ff }))
  disc.position.y = -.043
  const reach = (racers.length - 1) * SHOWCASE.spacing / 2
  // The camera looks along +z, so +x is on the left.
  const stands = racers.map((_, i) => {
    const stand = new T.Group()
    stand.position.x = reach - i * SHOWCASE.spacing
    stand.add(disc.clone())
    return stand
  })
  scene.add(...stands, light, new T.HemisphereLight(0xffffff, 0xabcaff, 1.9))
  const cache = new Map<string, T.BufferGeometry>()
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true })
  let models: ReturnType<typeof skier>[] = []
  let focus: EquipmentSlot | 'face' | undefined
  let angle = 0, gear = ''

  function removeModels() {
    for (const model of models) {
      model.root.removeFromParent()
      model.shadow.removeFromParent()
      model.body.material.dispose()
      model.shadow.material.dispose()
      model.marker?.material.dispose()
      model.marker?.geometry.dispose()
    }
    models = []
  }
  function wear(ids: Skier['equipped'], slot?: EquipmentSlot | 'face', face?: Look) {
    removeModels()
    models = racers.map((id, i) => {
      const model = skier(id, gearLook(ids), cache, id ? faces[i] : face, slot === 'face')
      if (model.marker) model.marker.visible = false
      model.shadow.rotation.x = -Math.PI / 2
      model.shadow.scale.set(.46, .95, 1)
      stands[i]!.add(model.root, model.shadow)
      return model
    })
    const next = [ids.suit, ids.helmet, ids.boots, ids.skis, ids.poles].join('/')
    const editing = slot === 'face' && (focus === 'face' || focus === 'helmet') ||
      slot === 'helmet' && focus === 'face'
    if (!editing || next !== gear) angle = SHOWCASE[slot ?? 'full'].angle
    gear = next
    focus = slot
  }
  /** Turns by radians. A positive turn moves the side facing the viewer to the right. */
  function draw(turn: number) {
    const { height, span, pitch } = SHOWCASE[focus ?? 'full']
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!models.length || !w || !h) return
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    if (canvas.width !== Math.floor(w * ratio) || canvas.height !== Math.floor(h * ratio))
      renderer.setSize(Math.floor(w * ratio), Math.floor(h * ratio), false)
    angle += turn
    render(angle, height, pitch, Math.max(span / 2, (focus && focus !== 'skis' ? span * .36 : 1.1 + reach) * h / w), w / h)
  }
  function render(turn: number, height: number, pitch: number, top: number, aspect: number, center = .5) {
    if (renderer.getContext().isContextLost()) throw Error('WebGL context lost')
    for (const model of models) model.root.rotation.y = turn
    camera.position.set(0, height + pitch, -4)
    camera.lookAt(0, height, 0)
    camera.top = top
    camera.bottom = -camera.top
    camera.left = -2 * top * aspect * center
    camera.right = camera.left + 2 * top * aspect
    camera.updateProjectionMatrix()
    renderer.render(scene, camera)
    if (renderer.getContext().isContextLost()) throw Error('WebGL context lost')
  }
  function still(w: number, h: number) {
    const face = focus === 'face'
    const { height, span, pitch, angle } = face ? PORTRAIT : CARD
    renderer.setSize(w, h, false)
    render(angle, height, pitch, span / 2, w / h, face ? .5 : .31)
    return canvas
  }
  function dispose() {
    removeModels()
    for (const part of cache.values()) part.dispose()
    disc.geometry.dispose()
    disc.material.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
  return { wear, draw, still, dispose }
}
