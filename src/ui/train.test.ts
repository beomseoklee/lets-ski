import { expect, it } from 'vitest'
import { createSkierStore, type Skier } from '../skier'
import type { ScreenContext } from './context'
import { renderTrain } from './train'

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
      screen.replaceChildren(renderTrain(this))
      return true
    },
  }
  screen.append(renderTrain(ctx))
  const action = (id: string) =>
    screen.querySelector<HTMLButtonElement>(`[data-focus-key="train-${id}"]`)!
  function reload() {
    const result = createSkierStore(localStorage).get(ctx.skier.id)
    if (!result.ok) throw new Error(result.message)
    return result.skier
  }
  return { action, reload, status, screen }
}

it('persists free and paid sessions and refreshes previews and prices', () => {
  const { action, reload, screen } = setup({ money: 300 })
  expect(screen.textContent).toContain('Available $300')
  action('turning-1').click()
  expect(reload()).toMatchObject({ money: 300, xp: 1, baseAbilities: { turning: 10.2 } })
  expect(action('turning-2').closest('article')?.textContent).toContain('Turning 10.2 to 12.2')
  action('turning-2').click()
  expect(reload()).toMatchObject({ money: 150, xp: 16, baseAbilities: { turning: 12.2 } })
  expect(action('speed-3').disabled).toBe(true)
  expect(action('speed-3').closest('article')?.textContent).toContain('Need $300 more')
})

it('previews level bonuses and announces the new level', () => {
  const { action, status } = setup({ xp: 99 })
  expect(action('speed-1').closest('article')?.textContent).toContain('Turning 10 to 10.5')
  action('speed-1').click()
  expect(status.textContent).toContain('level 2')
})

it('disables maxed sessions but allows camp if another ability can improve', () => {
  const { action } = setup({
    money: 2000, baseAbilities: { speed: 100, turning: 90, balance: 100, stamina: 100, strength: 100 },
  })
  expect(action('speed-1').disabled).toBe(true)
  expect(action('speed-1').closest('article')?.textContent).toContain('Already at maximum')
  expect(action('camp-4').disabled).toBe(false)
})

it('counts down shared practice and describes exhausted buttons once', () => {
  const { action, screen } = setup({ money: 300 })
  const summary = () => screen.querySelector('h3 + p')!
  expect(summary().textContent).toBe('3 of 3 free sessions left')
  action('speed-1').click()
  expect(summary().textContent).toBe('2 of 3 free sessions left')
  action('turning-1').click()
  expect(summary().textContent).toBe('1 of 3 free session left')
  action('balance-1').click()
  const message = 'No free sessions left. Finish a race to get them back.'
  expect(summary().textContent).toBe(message)
  expect(screen.textContent?.split(message)).toHaveLength(2)
  for (const id of ['speed-1', 'turning-1', 'balance-1', 'stamina-1', 'strength-1']) {
    expect(action(id).disabled).toBe(true)
    expect(action(id).getAttribute('aria-describedby')).toBe(summary().id)
    expect(action(id).closest('article')?.textContent).toContain('None left')
  }
  expect(action('speed-2').disabled).toBe(false)
})

it('keeps the maximum warning when free practice runs out', () => {
  const { action } = setup({
    freeSessionsUsed: 3, baseAbilities: { speed: 100, turning: 10, balance: 10, stamina: 10, strength: 10 },
  })
  expect(action('speed-1').closest('article')?.textContent).toContain('Already at maximum')
})
