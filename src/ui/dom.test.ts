import { expect, it, vi } from 'vitest'
import { artImage, button, el, formatAbility, formatMoney } from './dom'

it('builds text and accessible controls', () => {
  const click = vi.fn()
  const control = button('Go', click, { disabled: true, ariaLabel: 'Go home' })
  const parent = el('div', { text: '<b>Snow</b>' }, control)
  expect(parent.querySelector('b')).toBeNull()
  expect(control.getAttribute('aria-label')).toBe('Go home')
  control.click()
  expect(click).not.toHaveBeenCalled()
  control.disabled = false
  control.click()
  expect(click).toHaveBeenCalledOnce()
})

it('formats money and ability points', () => {
  expect(formatMoney(1234)).toBe('$1,234')
  expect(formatAbility(12.28)).toBe('12.3')
  expect(formatAbility(10)).toBe('10')
})

it('replaces missing art with a text placeholder', () => {
  const image = artImage('equipment/skis-1.png', 'Skis', 'art')
  const box = el('div', {}, image)
  expect(image.getAttribute('alt')).toBe('')
  expect(image.getAttribute('src')).toBe(import.meta.env.BASE_URL + 'art/equipment/skis-1.png')
  image.dispatchEvent(new Event('error'))
  expect(box.querySelector('span.art')?.textContent).toBe('Skis')
})
