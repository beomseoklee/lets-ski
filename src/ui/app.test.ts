import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createSkierStore, STORAGE_KEY } from '../skier'
import { mountApp } from './app'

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
  const input = root.querySelector('input')!
  input.value = name
  input.form!.requestSubmit()
}
function navigate(hash: string) {
  history.pushState(null, '', hash)
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}

it('validates names, fills five slots and offers no sixth', () => {
  const input = root.querySelector('input')!
  expect(input.maxLength).toBe(20)
  create(' ')
  expect(document.getElementById(input.getAttribute('aria-describedby')!)?.textContent).toBeTruthy()
  for (let i = 1; i <= 5; i++) {
    create('Skier ' + i)
    control('nav-select').click()
    expect(root.querySelectorAll('input')).toHaveLength(5 - i)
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
  expect(root.querySelectorAll('input')).toHaveLength(5)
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
  control('nav-buy').click()
  const buy = control('equipment-skis-2')
  buy.focus()
  vi.stubGlobal('scrollY', 720)
  const focus = vi.spyOn(HTMLElement.prototype, 'focus')
  buy.click()
  expect(document.activeElement).toBe(root.querySelector('h2'))
  expect(focus).toHaveBeenLastCalledWith({ preventScroll: true })
  expect(window.scrollTo).toHaveBeenLastCalledWith(0, 720)

  control('nav-home').click()
  expect(document.activeElement).toBe(root.querySelector('h2'))
  expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0)
})

it('keeps failed edits intact and restores focus after successful edits', () => {
  create('Kim')
  control('nav-train').click()
  const key = 'train-speed-2'
  const original = control(key)
  original.focus()
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw Error() })
  original.click()
  expect(root.querySelector('[role=status]')?.textContent).toContain('Cannot access')
  expect(control(key)).toBe(original)
  expect(root.querySelector('header')?.textContent).toContain('$500')
  write.mockRestore()
  original.click()
  expect(document.activeElement).toBe(control(key))
  expect(control(key)).not.toBe(original)
  expect(root.querySelector('header')?.textContent).toContain('$350')
  control(key).click()
  control(key).click()
  expect(control(key).disabled).toBe(true)
  expect(document.activeElement).toBe(root.querySelector('h2'))
})

it.each(['broken', '{"version":2}'])('backs up %s only after confirmation', raw => {
  localStorage.setItem(STORAGE_KEY, raw)
  reload()
  control('reset').click()
  expect(localStorage.length).toBe(1)
  control('reset-confirm').click()
  expect(Object.values(localStorage)).toContain(raw)
  expect(root.querySelectorAll('input')).toHaveLength(5)
})

it('backs up damaged entries and retries failed reads', () => {
  localStorage.setItem(STORAGE_KEY, '{"version":1,"skiers":[null]}')
  vi.spyOn(Storage.prototype, 'getItem').mockImplementationOnce(() => { throw Error() })
  reload()
  control('retry').click()
  control('slot-1').click()
  expect(root.textContent).toContain('backup copy')
  control('slot-1-confirm').click()
  expect(Object.values(localStorage)).toContain('null')
  expect(root.querySelectorAll('input')).toHaveLength(5)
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
