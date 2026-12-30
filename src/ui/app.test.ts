import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createSkierStore, EQUIPMENT, LEGACY_KEY, STORAGE_KEY, TRAINING_OPTIONS } from '../skier'
import { mountApp } from './app'
import { createSkierRenderer } from './skier-renderer'

vi.mock('./skier-renderer', () => ({ createSkierRenderer: vi.fn() }))

const root = document.createElement('div')
const store = createSkierStore(() => localStorage)
let unmount: () => void

beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn())
  history.replaceState(null, '', '/')
  document.body.replaceChildren(root)
  unmount = mountApp(root, store)
})
afterEach(() => {
  unmount()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  root.remove()
})

function reload() {
  unmount()
  unmount = mountApp(root, store)
}
function control(key: string) {
  return root.querySelector<HTMLButtonElement>(`[data-focus-key="${key}"]`)!
}
function create(name: string) {
  root.querySelector<HTMLButtonElement>('.slot [data-focus-key^="new-"]')?.click()
  const input = root.querySelector<HTMLInputElement>('.look-name input')!
  input.value = name
  input.form!.requestSubmit()
}
function navigate(hash: string) {
  history.pushState(null, '', hash)
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}

it('validates names, fills five slots and offers no sixth', () => {
  control('new-slot-1').click()
  const input = root.querySelector<HTMLInputElement>('.look-name input')!
  expect(input.maxLength).toBe(20)
  create(' ')
  expect(document.getElementById(input.getAttribute('aria-describedby')!)?.textContent).toBeTruthy()
  for (let i = 1; i <= 5; i++) {
    create('Skier ' + i)
    control('nav-select').click()
    expect(root.querySelectorAll('.slot [data-focus-key^="new-"]')).toHaveLength(5 - i)
  }
  expect(root.querySelectorAll('article')).toHaveLength(5)
  expect(root.textContent).toContain('All five slots')
})

it('renders names literally and manages focus through cancel and delete', () => {
  create('<b>Lee</b>')
  expect(root.querySelector('header strong')?.textContent).toBe('<b>Lee</b>')
  control('nav-select').click()
  const remove = control('slot-1')
  remove.click()
  expect(root.textContent).toContain('Delete <b>Lee</b>? This cannot be undone.')
  expect(root.querySelector('b')).toBeNull()
  expect(document.activeElement).toBe(control('slot-1-keep'))
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  expect(document.activeElement).toBe(remove)
  remove.click()
  control('slot-1-keep').click()
  remove.click()
  control('slot-1-confirm').click()
  expect(root.querySelectorAll('.slot [data-focus-key^="new-"]')).toHaveLength(5)
  expect(document.activeElement).toBe(root.querySelector('h2'))
})

it('reloads deep links, reads fresh data on navigation and rejects missing IDs', () => {
  create('Ava')
  const id = location.hash.split('/')[2]!
  control('home-train').click()
  expect(location.hash).toBe('#/train/' + id)
  reload()
  expect(root.querySelector('[aria-current]')?.textContent).toBe('Train')
  store.update(id, skier => ({ ok: true, skier: { ...skier, money: 1234 } }))
  control('nav-buy').click()
  expect(root.querySelector('header')?.textContent).toContain('$1,234')
  navigate('#/compete/' + id)
  expect(document.activeElement?.textContent).toBe('Compete')
  navigate('#/home/missing')
  expect(location.hash).toBe('#/select')
})

it('preserves scroll when a purchase removes the button and starts navigation at the top', () => {
  create('Kim')
  const id = location.hash.split('/')[2]!
  expect(store.recordRaceResult(id, { raceId: 'win', prizeMoney: 450, xp: 0 }).ok).toBe(true)
  control('nav-buy').click()
  const buy = control('equipment-skis-2')
  buy.focus()
  vi.stubGlobal('scrollY', 720)
  const focus = vi.spyOn(HTMLElement.prototype, 'focus')
  buy.click()
  expect(root.querySelector('skier-view')?.getAttribute('aria-label')).toContain('Sport skis')
  expect(root.querySelector('.fitting strong')?.textContent).toBe('Wearing Sport skis')
  expect(document.activeElement).toBe(root.querySelector('h2'))
  expect(focus).toHaveBeenLastCalledWith({ preventScroll: true })
  expect(window.scrollTo).toHaveBeenLastCalledWith(0, 720)

  control('nav-home').click()
  expect(document.activeElement).toBe(root.querySelector('h2'))
  expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0)
})

it('keeps failed edits intact and restores focus after successful edits', () => {
  create('Kim')
  const id = location.hash.split('/')[2]!
  expect(store.recordRaceResult(id, { raceId: 'win', prizeMoney: 450, xp: 0 }).ok).toBe(true)
  control('nav-train').click()
  const key = 'train-speed-2'
  const original = control(key)
  original.focus()
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw Error() })
  original.click()
  expect(root.querySelector('[role=status]')?.textContent).toContain('Cannot access')
  expect(control(key)).toBe(original)
  expect(root.querySelector('header')?.textContent).toContain('$450')
  write.mockRestore()
  original.click()
  expect(document.activeElement).toBe(control(key))
  expect(control(key)).not.toBe(original)
  expect(root.querySelector('header')?.textContent).toContain('$300')
  control(key).click()
  control(key).click()
  expect(control(key).disabled).toBe(true)
  expect(document.activeElement).toBe(root.querySelector('h2'))
})

it.each(['broken', '{"version":6}'])('backs up %s only after confirmation', raw => {
  localStorage.setItem(STORAGE_KEY, raw)
  reload()
  control('reset').click()
  expect(Object.keys(localStorage)).toEqual([STORAGE_KEY])
  control('reset-confirm').click()
  expect(Object.values(localStorage)).toContain(raw)
  expect(Object.keys(localStorage).sort()).toEqual(
    [STORAGE_KEY, expect.stringContaining(STORAGE_KEY + '.backup.')])
  expect(root.querySelectorAll('.slot [data-focus-key^="new-"]')).toHaveLength(5)
})

it('backs up damaged entries and retries failed reads', () => {
  localStorage.setItem(LEGACY_KEY, '{"version":1,"skiers":[null]}')
  // Startup reads once to upgrade and once to list.
  const fail = () => { throw Error() }
  vi.spyOn(Storage.prototype, 'getItem').mockImplementationOnce(fail).mockImplementationOnce(fail)
  reload()
  control('retry').click()
  expect(root.querySelector('.slot img, skier-picture')).toBeNull()
  control('slot-1').click()
  expect(root.textContent).toContain('backup copy')
  control('slot-1-confirm').click()
  expect(Object.values(localStorage)).toContain('null')
  expect(root.querySelectorAll('.slot [data-focus-key^="new-"]')).toHaveLength(5)
})

it('returns to the previous screen with browser Back', async () => {
  create('Sam')
  const home = location.hash
  control('nav-compete').click()
  const changed = new Promise<void>(resolve => {
    window.addEventListener('hashchange', () => resolve(), { once: true })
  })
  history.back()
  await changed
  expect(location.hash).toBe(home)
  expect(document.activeElement?.textContent).toBe('Home')
})

it('refreshes only the active identity while compete stays mounted', () => {
  create('Ada')
  const id = location.hash.split('/')[2]!
  const other = store.create('Bea')
  if (!other.ok) throw Error(other.message)
  control('nav-compete').click()
  const child = root.querySelector('main')!.firstElementChild!
  const buttons = Array.from(root.querySelectorAll('nav button'))
  const focused = document.activeElement!
  const identity = root.querySelector('.identity')!
  const price = identity.querySelector('.price')!
  expect(identity.textContent).toContain('Level 1')
  expect(price.textContent).toBe('$0')
  const race = { raceId: 'run', xp: 100, prizeMoney: 200 }
  vi.mocked(window.scrollTo).mockClear()
  expect(store.recordRaceResult(id, race)).toMatchObject({ applied: true })
  expect(identity.textContent).toContain('Level 2')
  expect(price.textContent).toBe('$200')
  const header = root.querySelector('header')!
  const observer = new MutationObserver(() => {})
  observer.observe(header, { subtree: true, childList: true, characterData: true })
  expect(store.recordRaceResult(id, race)).toMatchObject({ applied: false })
  expect(store.recordRaceResult(other.skier.id, race)).toMatchObject({ applied: true })
  expect(observer.takeRecords()).toHaveLength(0)
  observer.disconnect()
  expect(root.querySelector('main')!.firstElementChild).toBe(child)
  expect(child.isConnected).toBe(true)
  expect(buttons.length).toBeGreaterThan(0)
  buttons.forEach((button, i) => {
    expect(root.querySelectorAll('nav button')[i]).toBe(button)
    expect(button.isConnected).toBe(true)
  })
  expect(document.activeElement).toBe(focused)
  expect(focused.isConnected).toBe(true)
  expect(window.scrollTo).not.toHaveBeenCalled()
})

it('keeps only the app and connected preview subscribed and removes both on unmount', () => {
  const subscribe = store.subscribe
  const unsubscribe = vi.fn()
  const spy = vi.spyOn(store, 'subscribe').mockImplementation(listener => {
    const stop = subscribe(listener)
    return () => { unsubscribe(); stop() }
  })
  reload()
  create('Ada')
  for (let i = 0; i < 5; i++) {
    control('nav-compete').click()
    expect(unsubscribe).toHaveBeenCalledTimes(2 * i + 2)
    control('nav-home').click()
    expect(spy).toHaveBeenCalledTimes(2 * i + 5)
  }
  unmount()
  expect(unsubscribe).toHaveBeenCalledTimes(13)
})

function checkArt(selector: string, path: string, width: number, height: number) {
  const image = root.querySelector<HTMLImageElement>(selector)!
  expect(image.getAttribute('src')).toBe(import.meta.env.BASE_URL + 'art/' + path)
  expect(image.getAttribute('alt')).toBe('')
  expect(image.getAttribute('width')).toBe(String(width))
  expect(image.getAttribute('height')).toBe(String(height))
  return image
}

function checkFallback(image: HTMLImageElement) {
  const parent = image.parentElement!
  image.dispatchEvent(new Event('error'))
  const fallback = parent.querySelector('span.' + image.className)!
  expect(fallback.getAttribute('aria-hidden')).toBe('true')
  expect(fallback.textContent).toBeTruthy()
}

it('keeps the select banner through refreshes and removes only the missing picture', () => {
  const hero = checkArt('header img', 'title.jpg', 1600, 900)
  navigate('#/select')
  expect(root.querySelector('header img')).toBe(hero)
  create('Sam')
  expect(root.querySelector('header .hero')).toBeNull()
  control('nav-select').click()
  expect(root.querySelector('header img')).toBe(hero)
  hero.dispatchEvent(new Event('error'))
  expect(root.querySelector('header .hero-art')).toBeNull()
  expect(root.querySelector('header h1')?.textContent).toBe("Let's Ski")
})

it('shows the player on home and only in occupied slots', () => {
  create('Sam')
  checkFallback(checkArt('.home-player', 'skiers/player.png', 512, 768))
  checkFallback(checkArt('.worn img[src$="skis-1.png"]', 'equipment/skis-1.png', 512, 512))
  control('nav-select').click()
  expect(root.querySelectorAll('.slot img')).toHaveLength(1)
  checkFallback(checkArt('.slot-player', 'skiers/player.png', 512, 768))
})

it('reserves shop and training art and defers later groups', () => {
  create('Sam')
  control('nav-buy').click()
  expect(root.querySelector('header .hero')).toBeNull()
  for (const { id } of EQUIPMENT) {
    checkArt(`img[src$="/${id}.png"]`, `equipment/${id}.png`, 512, 512)
  }
  expect(root.querySelector('.buy-art')?.hasAttribute('loading')).toBe(false)
  expect(root.querySelectorAll('.buy-art[loading=lazy]').length).toBeGreaterThan(0)
  checkFallback(root.querySelector('.buy-art')!)
  control('nav-train').click()
  expect(root.querySelector('header .hero')).toBeNull()
  for (const { id, tier } of TRAINING_OPTIONS) {
    const image = checkArt(`img[src$="/${id}.jpg"]`, `training/${id}.jpg`, 768, 512)
    expect(image.getAttribute('loading')).toBe(tier === 1 ? null : 'lazy')
  }
  checkFallback(root.querySelector('.train-art')!)
})

it('has equipment and training art or a named strength placeholder', () => {
  const files = import.meta.glob(['/public/art/equipment/*.png', '/public/art/training/*.jpg'],
    { eager: true, query: '?url' })
  for (const { id } of EQUIPMENT) expect(files).toHaveProperty([`/public/art/equipment/${id}.png`])
  create('Sam')
  control('home-train').click()
  for (const { id, name } of TRAINING_OPTIONS) {
    const file = `/public/art/training/${id}.jpg`
    if (id.startsWith('strength-') && !(file in files)) {
      const card = control('train-' + id).closest('article')!
      checkFallback(card.querySelector('img')!)
      expect(card.querySelector('.train-art')?.textContent).toBe(name)
    } else expect(files).toHaveProperty([file])
  }
})

it('guides a new skier from free training to racing and shows full shortfalls', () => {
  create('Sam')
  expect(root.textContent).toContain('strength · 10')
  expect(root.textContent).toContain('Try free practice')
  expect(control('home-compete').classList.contains('btn-primary')).toBe(true)
  control('home-train').click()
  expect(root.textContent).toContain('Available $0')
  expect(root.querySelector('.train-options')?.children).toHaveLength(5)
  expect(control('train-strength-2').disabled).toBe(true)
  expect(control('train-strength-2').closest('article')?.textContent).toContain('Need $150 more')
  for (let i = 0; i < 3; i++) control('train-strength-1').click()
  control('nav-home').click()
  expect(root.textContent).toContain('strength · 10.6')
  expect(root.textContent).toContain('Finish a race in Compete')
  control('home-buy').click()
  expect(root.textContent).toContain('Available $0')
  const poles = control('equipment-poles-2').closest('article')!
  expect(poles.textContent).toContain('Need $400 more')
  expect(poles.textContent).toContain('Strength 10.6 to 13.6')
  expect(poles.textContent).toContain('Stamina 10 to 13')
})

const escape = () => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
const choice = (value: string) => root.querySelector<HTMLInputElement>(`[value="${value}"]`)!

it('discards create drafts and returns focus to the selected slot without WebGL', () => {
  vi.stubGlobal('WebGL2RenderingContext', undefined)
  const open = control('new-slot-4')
  for (const cancel of [escape, () => root.querySelector<HTMLButtonElement>('.look-cancel')!.click()]) {
    open.click()
    expect(document.activeElement).toBe(root.querySelector('.look-name input'))
    expect(root.querySelectorAll('.slot')).toHaveLength(0)
    expect(root.querySelectorAll('skier-view')).toHaveLength(1)
    expect(root.querySelector('skier-view img')).toBeTruthy()
    expect(root.querySelector('canvas')).toBeNull()
    expect([...root.querySelectorAll('fieldset legend')].map(node => node.textContent)).toEqual([
      'Skin tone', 'Eyes', 'Eye color', 'Nose', 'Mouth', 'Hair style', 'Hair color',
    ])
    expect(root.querySelectorAll('input:checked')).toHaveLength(7)
    expect(choice('hair-short').checked).toBe(true)
    choice('hair-curly').focus()
    choice('hair-curly').click()
    expect(root.querySelector('skier-view')?.getAttribute('aria-label')).toContain('Curly')
    cancel()
    expect(document.activeElement).toBe(open)
    expect(root.querySelector('skier-view')).toBeNull()
    expect(localStorage.length).toBe(0)
  }
})

it('creates by form submission and discards edits on Cancel, Escape and Back before saving', async () => {
  control('new-slot-1').click()
  choice('hair-curly').click()
  create('Ava')
  const home = location.hash
  const id = home.split('/')[2]!
  const before = localStorage.getItem(STORAGE_KEY)
  for (const cancel of [escape, () => root.querySelector<HTMLButtonElement>('.look-cancel')!.click(), async () => {
    const changed = new Promise<void>(resolve => window.addEventListener('hashchange', () => resolve(), { once: true }))
    history.back()
    await changed
  }]) {
    control('edit-look').click()
    expect(location.hash).toBe('#/look/' + id)
    expect(root.querySelectorAll('skier-view')).toHaveLength(1)
    expect(choice('hair-curly').checked).toBe(true)
    choice('hair-long').click()
    await cancel()
    expect(location.hash).toBe(home)
    expect(document.activeElement).toBe(control('edit-look'))
    expect(localStorage.getItem(STORAGE_KEY)).toBe(before)
  }
  control('edit-look').click()
  reload()
  choice('eyes-wide').click()
  root.querySelector('form')!.requestSubmit()
  expect(location.hash).toBe(home)
  expect(document.activeElement).toBe(control('edit-look'))
  expect(root.querySelector('[role=status]')?.textContent).toBe('Look saved.')
  expect(store.get(id)).toMatchObject({ skier: { look: { hair: 'hair-curly', eyes: 'eyes-wide' } } })
})

it('uses one renderer through option and helmet changes and releases it before Home', async () => {
  vi.stubGlobal('WebGL2RenderingContext', class {})
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: true }))
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const factory = vi.mocked(createSkierRenderer)
  const wear = vi.fn(), dispose = vi.fn()
  factory.mockImplementation(() => ({ draw: vi.fn(), still: vi.fn(), wear, dispose }))
  control('new-slot-2').click()
  await vi.dynamicImportSettled()
  const helmet = root.querySelector<HTMLInputElement>('input[type=checkbox]')!
  expect(helmet.checked).toBe(false)
  expect(wear).toHaveBeenLastCalledWith(expect.anything(), 'face', expect.objectContaining({ hair: 'hair-short' }))
  choice('hair-bob').click()
  helmet.click()
  expect(wear).toHaveBeenLastCalledWith(expect.objectContaining({ helmet: 'helmet-1' }), 'helmet', expect.objectContaining({ hair: 'hair-bob' }))
  expect(factory).toHaveBeenCalledOnce()
  expect(dispose).not.toHaveBeenCalled()
  create('Sue')
  expect(dispose).toHaveBeenCalledOnce()
  await vi.dynamicImportSettled()
  expect(factory).toHaveBeenCalledTimes(2)
  expect(wear).toHaveBeenLastCalledWith(expect.anything(), undefined, expect.objectContaining({ hair: 'hair-bob' }))
})
