import { EQUIPMENT, EQUIPMENT_SLOTS, LOOK_PARTS, type Look, type EquipmentItem, type EquipmentSlot } from '../skier'
import { SHOWCASE } from '../race/config'
import type { ScreenContext } from './context'
import { artImage, el } from './dom'
import type { createSkierRenderer } from './skier-renderer'

class SkierView extends HTMLElement {
  start!: () => () => void
  stop?: () => void
  connectedCallback() { this.stop = this.start() }
  disconnectedCallback() { this.stop?.() }
}
customElements.define('skier-view', SkierView)

/**
 * With a lineup, shows those racers side by side from the front, without spinning.
 * It hides if 3D fails, so name the racers beside it.
 */
export function skierView({ skier, store }: Pick<ScreenContext, 'skier' | 'store'>, focus?: EquipmentSlot | 'face',
  lineup?: { id: number, name: string, look?: Look }[]) {
  const element = new SkierView()
  element.setAttribute('role', 'img')
  let draft: Look | undefined
  function previewLook(look: Look, helmet: boolean, description: string) {
    draft = look
    focus = helmet ? 'helmet' : 'face'
    ids = skier.equipped
    element.setAttribute('aria-label', description)
    refresh?.()
  }
  let ids = skier.equipped
  let refresh: (() => void) | undefined

  function preview(item?: EquipmentItem, slot: EquipmentSlot | 'face' | undefined = item?.slot) {
    focus = slot
    ids = item ? { ...skier.equipped, [item.slot]: item.id } : skier.equipped
    const names = EQUIPMENT.filter(entry => ids[entry.slot] === entry.id).map(entry => entry.name)
    element.setAttribute('aria-label', (lineup ? lineup.map(racer => racer.name) : [skier.name, ...names]).join(', '))
    refresh?.()
  }
  preview(undefined, focus)

  element.start = () => {
    const unsubscribe = store.subscribe(saved => {
      if (saved.id !== skier.id) return
      const changed = EQUIPMENT_SLOTS.find(slot => saved.equipped[slot] !== skier.equipped[slot])
      const changedLook = LOOK_PARTS.some(part => saved.look[part] !== skier.look[part])
      skier = saved
      if (changed && draft) {
        ids = saved.equipped
        refresh?.()
      } else if (changed) preview(undefined, changed)
      else if (changedLook && !draft) refresh?.()
    })
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    let canvas: HTMLCanvasElement | undefined
    const events = new AbortController()
    const { signal } = events
    let renderer: ReturnType<typeof createSkierRenderer> | undefined
    let loading = false, visible = !window.IntersectionObserver
    let frame = 0, last: number | undefined, drag: number | undefined

    function release() {
      cancelAnimationFrame(frame)
      frame = 0
      canvas?.removeEventListener('webglcontextlost', fail)
      canvas?.remove()
      canvas = undefined
      element.classList.remove('ready')
      element.removeAttribute('tabindex')
      element.removeAttribute('title')
      element.removeAttribute('aria-keyshortcuts')
      renderer?.dispose()
      renderer = undefined
    }
    function fail() {
      if (signal.aborted) return
      release()
      if (lineup) element.hidden = true
      else element.replaceChildren(artImage('skiers/player.png', skier.name, 'home-player', { width: 512, height: 768 }))
    }
    function draw(turn = 0) {
      if (!renderer || !visible || document.hidden || signal.aborted) return
      try {
        renderer.draw(turn)
        if (!element.classList.contains('ready')) {
          element.querySelector('.home-player')?.remove()
          element.classList.add('ready')
        }
        if (!lineup && !draft && !reduced?.matches && !frame) frame = requestAnimationFrame(animate)
      } catch { fail() }
    }
    function animate(now: number) {
      frame = 0
      draw(drag === undefined ? SHOWCASE.speed * (now - (last ?? now)) / 1000 : 0)
      last = now
    }
    refresh = () => {
      if (!renderer) return
      try {
        renderer.wear(ids, focus, draft ?? skier.look)
        draw()
      } catch { fail() }
    }
    function resume() {
      cancelAnimationFrame(frame)
      frame = 0
      last = undefined
      if (!visible || document.hidden || signal.aborted) return
      if (renderer) return draw()
      if (loading) return
      if (!window.WebGL2RenderingContext) return fail()
      loading = true
      import('./skier-renderer').then(({ createSkierRenderer }) => {
        if (signal.aborted || !element.isConnected) return
        canvas = el('canvas')
        canvas.addEventListener('webglcontextlost', fail)
        renderer = createSkierRenderer(canvas, lineup?.map(racer => racer.id), lineup?.map(racer => racer.look))
        element.hidden = false
        element.append(canvas)
        element.tabIndex = 0
        element.title = 'Drag or use the left and right arrow keys to turn'
        element.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight')
        refresh?.()
      }).catch(fail).finally(() => { loading = false })
    }
    const observer = window.IntersectionObserver && new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting
      resume()
    })
    const size = window.ResizeObserver && new ResizeObserver(() => draw())
    observer?.observe(element)
    size?.observe(element)
    element.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      e.preventDefault()
      draw(e.key === 'ArrowLeft' ? -SHOWCASE.step : SHOWCASE.step)
    }, { signal })
    element.addEventListener('pointerdown', e => {
      if (!renderer) return
      e.preventDefault()
      element.setPointerCapture(e.pointerId)
      drag = e.clientX
    }, { signal })
    element.addEventListener('pointermove', e => {
      if (drag === undefined) return
      draw((e.clientX - drag) * Math.PI / element.clientWidth)
      drag = e.clientX
    }, { signal })
    element.addEventListener('lostpointercapture', () => { drag = undefined }, { signal })
    document.addEventListener('visibilitychange', resume, { signal })
    reduced?.addEventListener?.('change', resume, { signal })
    element.hidden = false
    element.replaceChildren()
    if (!window.WebGL2RenderingContext) fail()
    else resume()
    return () => {
      events.abort()
      unsubscribe()
      observer?.disconnect()
      size?.disconnect()
      refresh = undefined
      release()
    }
  }
  return { element, preview, previewLook }
}
