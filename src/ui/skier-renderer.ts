import * as T from 'three'
import type { EquipmentSlot, Skier } from '../skier'
import { gearLook } from '../race/gear-look'
import { skier } from '../race/skier-model'
import { SHOWCASE } from '../race/config'

export function createSkierRenderer(canvas: HTMLCanvasElement) {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, .1, 12)
  const light = new T.DirectionalLight(0xfff6ea, 2.15)
  light.position.set(-3, 5, -4)
  const disc = new T.Mesh(new T.CylinderGeometry(1.1, 1.07, .08, 64),
    new T.MeshStandardMaterial({ color: 0xe1f3ff }))
  disc.position.y = -.043
  scene.add(disc, light, new T.HemisphereLight(0xffffff, 0xabcaff, 1.9))
  const cache = new Map<string, T.BufferGeometry>()
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true })
  let model: ReturnType<typeof skier> | undefined
  let focus: EquipmentSlot | undefined
  let angle = 0

  function removeModel() {
    if (!model) return
    scene.remove(model.root, model.shadow)
    model.body.material.dispose()
    model.shadow.material.dispose()
    model.marker?.material.dispose()
    model.marker?.geometry.dispose()
  }
  function wear(ids: Skier['equipped'], slot?: EquipmentSlot) {
    removeModel()
    model = skier(0, gearLook(ids), cache)
    model.marker!.visible = false
    model.shadow.rotation.x = -Math.PI / 2
    model.shadow.scale.set(.46, .95, 1)
    scene.add(model.root, model.shadow)
    focus = slot
    angle = SHOWCASE[slot ?? 'full'].angle
  }
  function draw(turn: number) {
    const { height, span, pitch } = SHOWCASE[focus ?? 'full']
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!model || !w || !h) return
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    if (canvas.width !== Math.floor(w * ratio) || canvas.height !== Math.floor(h * ratio))
      renderer.setSize(Math.floor(w * ratio), Math.floor(h * ratio), false)
    angle += turn
    model.root.rotation.y = angle
    camera.position.set(0, height + pitch, -4)
    camera.lookAt(0, height, 0)
    camera.top = Math.max(span / 2, (focus && focus !== 'skis' ? span * .36 : 1.1) * h / w)
    camera.bottom = -camera.top
    camera.right = camera.top * w / h
    camera.left = -camera.right
    camera.updateProjectionMatrix()
    renderer.render(scene, camera)
  }
  function dispose() {
    removeModel()
    for (const part of cache.values()) part.dispose()
    disc.geometry.dispose()
    disc.material.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
  return { wear, draw, dispose }
}
