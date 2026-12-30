import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createSkierStore, LEGACY_KEY, MAX_IMPORT_BYTES, STORAGE_KEY, type Result, type Skier } from '../skier'
import { mountApp } from './app'

const root = document.createElement('div')
const store = createSkierStore(() => localStorage)
let unmount: () => void
function ok<T>(result: Result<T>) {
  if (!result.ok) throw Error(result.message)
  return result
}
const make = (name: string, money = 500) => ok(store.save({ ...ok(store.create(name)).skier, money })).skier
function open() {
  unmount?.()
  unmount = mountApp(root, store)
}
const control = (key: string) => root.querySelector<HTMLButtonElement>(`[data-focus-key="${key}"]`)!
const panel = () => root.querySelector<HTMLElement>('.import-result')!
const press = (label: string) => [...panel().querySelectorAll('button')].find(node => node.textContent === label)!
const status = () => root.querySelector('[role=status]')!.textContent
function pick(file: File) {
  const input = root.querySelector<HTMLInputElement>('input[type=file]')!
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  input.dispatchEvent(new Event('change'))
}
async function choose(text: string) {
  pick(new File([text], 'skiers.json'))
  await vi.waitFor(() => expect(panel().childElementCount).toBeGreaterThan(0))
}
beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('scrollTo', vi.fn())
  history.replaceState(null, '', '/')
  document.body.replaceChildren(root)
  open()
})
afterEach(() => {
  unmount()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('downloads one or all skiers and reports the file and anything left out', async () => {
  expect(control('export-all').disabled).toBe(true)
  const ada = make('Ada')
  make('Bea', 321)
  open()
  const blobs: Blob[] = []
  URL.createObjectURL = vi.fn((blob: Blob) => (blobs.push(blob), 'blob:x'))
  URL.revokeObjectURL = vi.fn()
  const names: string[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download) })
  control('export-' + ada.id).click()
  expect(names[0]).toMatch(/^lets-ski-Ada-\d{4}-\d\d-\d\d\.json$/)
  expect(await blobs[0]!.text()).toBe(ok(store.exportSkier(ada.id)).text)
  expect(status()).toContain(names[0])
  localStorage.setItem(STORAGE_KEY, localStorage.getItem(STORAGE_KEY)!.replace('321', '999'))
  open()
  expect(root.textContent).toContain('changed or damaged')
  control('export-all').click()
  expect(names[1]).toContain('all-skiers')
  expect(status()).toContain('1 skier left out')
  expect(document.querySelector('a[download]')).toBeNull()
})

it('previews a new skier as text, cancels with Escape and imports the same file again', async () => {
  const skier = make('<img src=x>')
  const { text } = ok(store.exportAll())
  ok(store.delete(skier.id))
  open()
  await choose(text)
  expect(document.activeElement?.textContent).toBe('Import 1 skier?')
  expect(panel().textContent).toContain('<img src=x>')
  expect(panel().querySelector('img')).toBeNull()
  expect(panel().textContent).toContain('$500')
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  expect(panel().childElementCount).toBe(0)
  expect(document.activeElement).toBe(control('import'))
  expect(ok(store.list()).skiers).toEqual([])
  await choose(text)
  press('Import').click()
  expect(ok(store.list()).skiers).toEqual([skier])
  expect(status()).toBe('Imported <img src=x>.')
  expect(document.activeElement?.tagName).toBe('H2')
  expect(control('play-' + skier.id)).not.toBeNull()
})

it('compares both versions before replacing', async () => {
  const skier = make('Ada', 100)
  const { text } = ok(store.exportSkier(skier.id))
  const current: Skier = ok(store.save({ ...skier, money: 900, xp: 100 })).skier
  open()
  await choose(text)
  expect(panel().textContent).toMatch(/In this browser: Level 2 .*\$900.*In the file: Level 1 .*\$100/)
  expect(panel().textContent).toContain('cannot be undone')
  press('Cancel').click()
  expect(ok(store.get(skier.id)).skier).toEqual(current)
  await choose(text)
  press('Replace and import').click()
  expect(ok(store.get(skier.id)).skier).toEqual(skier)
})

it('explains full slots and offers only Close', async () => {
  const skier = make('Away')
  const { text } = ok(store.exportAll())
  ok(store.delete(skier.id))
  for (let i = 0; i < 5; i++) make('Here')
  open()
  await choose(text)
  expect(panel().textContent).toContain('needs 1 free slot, but all five are full')
  expect([...panel().querySelectorAll('button')].map(node => node.textContent)).toEqual(['Close'])
})

it('shows clear errors for edited, foreign and oversized files', async () => {
  make('Ada', 100)
  const { text } = ok(store.exportAll())
  open()
  for (const [content, message] of [[text.replace('"money": 100', '"money": 99999'), 'edited or damaged'], ['hello', "isn't a Let's Ski"]] as const) {
    await choose(content)
    expect(panel().querySelector('[role=alert]')?.textContent).toContain(message)
  }
  const big = new File(['x'], 'big.json')
  Object.defineProperty(big, 'size', { value: MAX_IMPORT_BYTES + 1 })
  const read = vi.spyOn(big, 'text')
  pick(big)
  await vi.waitFor(() => expect(panel().textContent).toContain('too large'))
  expect(read).not.toHaveBeenCalled()
})

it('ignores a slow read after another file is chosen or the screen is left', async () => {
  make('Ada')
  const { text } = ok(store.exportAll())
  open()
  let finish = (_: string) => {}
  const slow = () => {
    const file = new File(['x'], 'slow.json')
    file.text = () => new Promise(resolve => { finish = resolve })
    pick(file)
  }
  slow()
  const first = finish
  await choose('hello')
  first(text)
  await new Promise(resolve => setTimeout(resolve))
  expect(panel().textContent).toContain("isn't a Let's Ski")
  slow()
  const old = panel()
  control('play-' + ok(store.list()).skiers[0]!.id).click()
  finish(text)
  await new Promise(resolve => setTimeout(resolve))
  expect(old.childElementCount).toBe(0)
})

it('upgrades an older save at startup and tells a player whose skier was edited', () => {
  const skier = make('Ada')
  localStorage.clear()
  localStorage.setItem(LEGACY_KEY, JSON.stringify({ version: 3, skiers: [skier] }))
  open()
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).version).toBe(5)
  expect(control('play-' + skier.id)).not.toBeNull()
  localStorage.setItem(STORAGE_KEY, localStorage.getItem(STORAGE_KEY)!.replace('500', '99999'))
  history.replaceState(null, '', '/#/home/' + skier.id)
  open()
  expect(status()).toContain('changed or damaged')
  expect(control('play-' + skier.id)).toBeNull()
})

it('shows Olympic on Select, in the import preview and on Home', async () => {
  const style = document.createElement('style')
  style.textContent = readFileSync('src/styles.css', 'utf8')
  document.head.append(style)
  try {
    const { id } = ok(store.save({ ...make('Ada'), unlockedClass: 'olympic' })).skier
    open()
    const capitalized = (selector: string) => {
      const node = root.querySelector(selector)!
      expect(node.textContent).toContain('olympic')
      expect(getComputedStyle(node).textTransform).toBe('capitalize')
    }
    capitalized('.slot > p:has(+ .actions)')
    await choose(ok(store.exportAll()).text)
    expect(panel().textContent).toContain(' · Olympic · ')
    press('Cancel').click()
    control('play-' + id).click()
    capitalized('.progress h3:last-of-type')
    capitalized('.ranks li:nth-child(6)')
    expect(getComputedStyle(root.querySelector('.ranks')!).flexWrap).toBe('wrap')
  } finally { style.remove() }
})
