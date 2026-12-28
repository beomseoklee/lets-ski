import { expect, it } from 'vitest'
import { createSkierStore, type Skier } from '../skier'
import type { ScreenContext } from './context'
import { renderBuy } from './buy'

function setup(overrides: Partial<Skier> = {}) {
  localStorage.clear()
  const store = createSkierStore(localStorage)
  const created = store.create('Alex')
  if (!created.ok) throw new Error(created.message)
  const saved = store.save({ ...created.skier, ...overrides })
  if (!saved.ok) throw new Error(saved.message)
  const status = document.createElement('p')
  const screen = document.createElement('main')
  const ctx: ScreenContext = {
    skier: saved.skier, store, go() {},
    commit(result, message) {
      if (!result.ok) throw new Error(result.message)
      this.skier = result.skier
      status.textContent = message
      screen.replaceChildren(renderBuy(this))
      return true
    },
  }
  screen.append(renderBuy(ctx))
  const action = (id: string) =>
    screen.querySelector<HTMLButtonElement>(`[data-focus-key="equipment-${id}"]`)!
  function reload() {
    const result = createSkierStore(localStorage).get(ctx.skier.id)
    if (!result.ok) throw new Error(result.message)
    return result.skier
  }
  return { action, reload, status, screen }
}

it('previews, buys and equips in one click, then lets the skier switch for free', () => {
  const { action, reload, status, screen } = setup({ money: 600 })
  expect(screen.textContent).toContain('Available $600')
  const buy = action('skis-2')
  expect(buy.textContent).toBe('Buy')
  expect(buy.closest('article')?.textContent).toContain('Speed 10 to 13')
  buy.click()
  expect(status.textContent).toContain('Bought and equipped Sport skis')
  expect(reload()).toMatchObject({ money: 200, equipped: { skis: 'skis-2' } })
  expect(screen.textContent).toContain('Available $200')
  const wear = action('skis-1')
  expect(wear.textContent).toBe('Wear')
  expect(wear.closest('article')?.textContent).toContain('Speed 13 to 10')
  wear.click()
  expect(reload()).toMatchObject({ money: 200, equipped: { skis: 'skis-1' } })
  expect(action('skis-2').disabled).toBe(false)
  action('skis-2').click()
  expect(reload()).toMatchObject({ money: 200, equipped: { skis: 'skis-2' } })
})

it('disables gear above budget and shows the shortfall', () => {
  const { action } = setup()
  expect(action('boots-3').disabled).toBe(true)
  expect(action('boots-3').closest('article')?.textContent).toContain('Need $1,500 more')
})

it('distinguishes the bonus from the effective change at the cap', () => {
  const { action } = setup({ baseAbilities: { speed: 100, balance: 10, stamina: 10, strength: 10, turning: 10 } })
  const card = action('skis-2').closest('article')
  expect(card?.textContent).toContain('+3 speed')
  expect(card?.textContent).toContain('No change')
})
