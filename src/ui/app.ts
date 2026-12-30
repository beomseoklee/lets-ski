import { getLevel, skierStore, type EquipmentSlot, type Skier } from '../skier'
import type { Screen, ScreenContext } from './context'
import { artImage, button, el, formatMoney } from './dom'
import { renderSelect } from './select'
import { renderHome } from './home'
import { renderTrain } from './train'
import { renderBuy } from './buy'
import { renderCompete } from './compete'
import { renderLook } from './look-editor'

const screens = { look: renderLook, home: renderHome, train: renderTrain, buy: renderBuy, compete: renderCompete }
const links: [Screen, string][] = [
  ['home', 'Home'], ['train', 'Train'], ['buy', 'Buy'], ['compete', 'Compete'], ['select', 'Change skier'],
]

export function mountApp(root: HTMLElement, store = skierStore) {
  const header = el('header')
  const name = el('strong')
  const level = document.createTextNode('')
  const money = el('span', { class: 'price' })
  const identity = el('div', { class: 'identity' }, name, level, money)
  const main = el('main')
  const status = el('div', { attrs: { role: 'status', 'aria-live': 'polite' } })
  root.replaceChildren(header, status, main)
  let active: Skier | undefined
  let screen: Screen = 'select'

  function announce(message: string, error = true) {
    status.className = error ? 'error' : 'delta-up'
    status.textContent = message
  }

  function go(target: Screen, id = active?.id) {
    const hash = target === 'select' || !id ? '#/select' : '#/' + target + '/' + encodeURIComponent(id)
    if (location.hash !== hash) history.pushState(null, '', hash)
    route()
  }

  const commit: ScreenContext['commit'] = (result, message, slot) => {
    if (!result.ok) {
      announce(result.message)
      return false
    }
    if (screen === 'look') {
      go('home')
      announce(message, false)
      return true
    }
    const scrollY = window.scrollY
    const key = (document.activeElement as HTMLElement | null)?.dataset.focusKey
    active = result.skier
    render(key, slot)
    announce(message, false)
    window.scrollTo(0, scrollY)
    return true
  }

  function renderIdentity(skier: Skier) {
    name.textContent = skier.name
    level.data = 'Level ' + getLevel(skier)
    money.textContent = formatMoney(skier.money)
  }

  const title = el('h1', { text: "Let's Ski" })
  let banner: HTMLElement | undefined

  function showBanner() {
    if (banner && header.firstChild === banner) return
    banner ??= el('div', { class: 'hero' },
      artImage('title.jpg', '', 'hero-art', { width: 1600, height: 900 }))
    banner.append(title)
    header.replaceChildren(banner)
  }

  function render(key?: string, slot?: EquipmentSlot) {
    if (active && screen !== 'select') {
      const nav = el('nav', { attrs: { 'aria-label': 'Game' } })
      for (const [target, label] of links) {
        const link = button(label, () => go(target))
        link.dataset.focusKey = 'nav-' + target
        if (target === screen) link.setAttribute('aria-current', 'page')
        nav.append(link)
      }
      renderIdentity(active)
      header.replaceChildren(title, identity, nav)
      main.replaceChildren(screens[screen]({ skier: active, store, go, commit }, slot))
    } else {
      showBanner()
      main.replaceChildren(renderSelect(store, id => go('home', id), route, announce))
    }
    const restored = key && Array.from(root.querySelectorAll<HTMLElement>('[data-focus-key]'))
      .find(node => node.dataset.focusKey === key && !node.matches(':disabled'))
    const focusTarget = restored || main.querySelector('h2')
    focusTarget?.focus({ preventScroll: true })
  }

  function route() {
    const leavingLook = screen === 'look'
    active = undefined
    screen = 'select'
    announce('')
    const match = /^#\/(home|train|buy|compete|look)\/([^/]+)$/.exec(location.hash)
    let id: string | undefined
    if (match) {
      try { id = decodeURIComponent(match[2]!) }
      catch { announce('Invalid skier link.') }
    }
    try {
      if (match && id) {
        const result = store.get(id)
        if (result.ok) {
          active = result.skier
          screen = match[1] as Screen
        } else announce(result.message)
      }
      if (!active && location.hash !== '#/select') history.replaceState(null, '', '#/select')
      if (!active) render()
    } catch (error) {
      active = undefined
      screen = 'select'
      showBanner()
      announce(error instanceof Error ? error.message : String(error))
      const retry = button('Try again', route)
      retry.dataset.focusKey = 'retry'
      const heading = el('h2', { text: 'Choose a skier', attrs: { tabindex: '-1' } })
      main.replaceChildren(el('section', {}, heading, retry))
      heading.focus({ preventScroll: true })
    }
    if (active) render(leavingLook && screen === 'home' ? 'edit-look' : undefined)
    window.scrollTo(0, 0)
  }

  const unsubscribe = store.subscribe(skier => {
    if (screen === 'select' || active?.id !== skier.id) return
    active = skier
    renderIdentity(skier)
  })
  function escape(event: KeyboardEvent) {
    if (event.key === 'Escape' && !event.isComposing)
      main.querySelector<HTMLButtonElement>('.look-cancel')?.click()
  }
  window.addEventListener('keydown', escape)
  window.addEventListener('hashchange', route)
  // If this fails, older saves still play and the next change retries.
  store.upgrade()
  route()
  return () => {
    main.replaceChildren()
    unsubscribe()
    window.removeEventListener('keydown', escape)
    window.removeEventListener('hashchange', route)
  }
}
